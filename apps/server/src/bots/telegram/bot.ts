import { createHash, timingSafeEqual } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { linksFor } from '@tonestrata/core/exporters/embeds';
import { fileName } from '@tonestrata/core/exporters/names';
import { PRESETS, type Preset } from '@tonestrata/core/presets';
import type { Scene } from '@tonestrata/core/scene';
import { searchPresets } from '@tonestrata/core/search';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import * as z from 'zod';
import { problemFor } from '../../errors.ts';
import { describe, notUnderstood } from '../../page.ts';
import { PREVIEW_SECONDS } from '../../studio.ts';
import { cut } from '../../text.ts';
import { type Bot, type BotTools, presetNamed } from '../bot.ts';
import type { TelegramButton, TelegramChat, TelegramClient } from './client.ts';

const Update = z.object({
  update_id: z.number(),
  message: z
    .object({ text: z.string().optional(), chat: z.object({ id: z.number(), type: z.string() }) })
    .optional(),
  inline_query: z.object({ id: z.string(), query: z.string() }).optional(),
});

const HELP = `Describe a sound and I will make it:
“rain on a tent with soft piano”
“lo-fi beats in D minor”

/scene forest plays a ready-made scene.
In any other chat, type my name and a few words to send one there.`;

const RETRY_MS = 5000;

export class TelegramBot implements Bot {
  readonly name = 'telegram';
  readonly poll?: (stopping: AbortSignal) => Promise<void>;
  private readonly tools: BotTools;
  private readonly client: TelegramClient;
  private readonly secret: string;

  /** With a `secret` Telegram calls this server. Without one the bot asks for messages itself. */
  constructor(tools: BotTools, client: TelegramClient, secret: string) {
    this.tools = tools;
    this.client = client;
    this.secret = secret;
    if (!secret) this.poll = (stopping) => this.keepAsking(stopping);
  }

  routes(app: Hono): void {
    if (!this.secret) return;
    app.post('/telegram/webhook', bodyLimit({ maxSize: 256 * 1024 }), async (context) => {
      if (!sameText(context.req.header('x-telegram-bot-api-secret-token') ?? '', this.secret))
        return context.text('Bad secret', 401);
      const update: unknown = await context.req.json();
      // Answer first: Telegram sends the update again if this takes too long.
      this.tools.background.start('telegram update', () => this.handle(update));
      return context.body(null, 200);
    });
  }

  async register(): Promise<string> {
    if (!this.secret || !this.reachable())
      throw new Error('Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and an https PUBLIC_ORIGIN first.');
    await this.client.callHere({ url: `${this.tools.origin}/telegram/webhook`, secret: this.secret });
    await this.client.registerCommands([
      { command: 'compose', description: 'Make a sound from a description' },
      { command: 'scene', description: 'Play a ready-made scene' },
      { command: 'help', description: 'How this works' },
    ]);
    return 'Telegram now sends messages to this server.';
  }

  private async keepAsking(stopping: AbortSignal): Promise<void> {
    const { background, log } = this.tools;
    let next = 0;
    let listening = false;
    while (!stopping.aborted) {
      try {
        if (!listening) await this.client.callHere(undefined);
        listening = true;
        for (const update of await this.client.updates(next, stopping)) {
          next = update.update_id + 1;
          background.start('telegram update', () => this.handle(update));
        }
      } catch (err) {
        if (stopping.aborted) return;
        log.warn({ err, bot: this.name }, 'asking for messages failed, trying again');
        // Stopping ends the wait early.
        await wait(RETRY_MS, undefined, { signal: stopping }).catch(() => undefined);
      }
    }
  }

  private async handle(input: unknown): Promise<void> {
    const { inline_query: inline, message } = Update.parse(input);
    if (inline) await this.answerInline(inline.id, inline.query);
    else if (message?.text) await this.answerMessage(message.chat, message.text);
  }

  private async answerMessage(chat: TelegramChat, text: string): Promise<void> {
    const [, command, rest] = /^(?:\/(\w+)(?:@\w+)?)?\s*([\s\S]*)$/.exec(text)!;
    // In groups only commands are for the bot.
    if (!command && chat.type !== 'private') return;
    const words = rest!.trim();
    if (command === 'help' || (command === 'start' && !words))
      return this.client.sendText(chat, HELP, this.button(`${this.tools.origin}/`));
    if (command && !['start', 'scene', 'compose'].includes(command)) return;
    if (!words) return this.client.sendText(chat, `Add a few words, like /${command} rain at night.`);

    const { log, meters, studio } = this.tools;
    try {
      await this.client.showWorking(chat);
      const preset = command === 'compose' || !command ? undefined : presetNamed(words);
      const { scene, notes, ignored } = preset
        ? { scene: preset.scene, notes: [], ignored: [] }
        : await studio.compose(words.slice(0, 600), { model: true });
      await this.sendScene(chat, scene, [...notes, ...notUnderstood(ignored)]);
      meters.messages.add(1, { bot: this.name, result: 'answered' });
    } catch (err) {
      const problem = problemFor(err);
      meters.messages.add(1, { bot: this.name, result: problem ? 'refused' : 'failed' });
      if (!problem) log.error({ err, bot: this.name }, 'reply failed');
      await this.client.sendText(chat, problem ?? 'That did not work. Try describing it another way.');
    }
  }

  private async sendScene(chat: TelegramChat, scene: Scene, notes: string[]): Promise<void> {
    const bytes = await this.tools.studio.mp3(scene);
    const { chat: url, chatTooLong } = linksFor(scene, this.tools.origin);
    await this.client.sendSound(
      chat,
      {
        file: { name: `${fileName(scene.title)}.mp3`, bytes },
        title: cut(scene.title, 64),
        caption: cut([describe(scene), ...notes].join('\n'), 1000),
        seconds: PREVIEW_SECONDS,
      },
      chatTooLong ? undefined : this.button(url),
    );
  }

  /** Inline answers must be instant, so they offer ready-made scenes. Telegram fetches the sound from this server. */
  private async answerInline(queryId: string, query: string): Promise<void> {
    const found: readonly Preset[] = this.reachable()
      ? (query.trim() ? searchPresets(query) : PRESETS).slice(0, 12)
      : [];
    await this.client.answerInline(
      queryId,
      found.map((preset) => {
        const { mp3, chat, chatTooLong } = linksFor(preset.scene, this.tools.origin);
        return {
          // Telegram allows 64 bytes, which some presets' own names pass.
          id: createHash('sha256').update(preset.id).digest('hex').slice(0, 32),
          url: mp3,
          title: preset.scene.title,
          caption: cut(describe(preset.scene), 200),
          seconds: PREVIEW_SECONDS,
          button: chatTooLong ? undefined : this.button(chat),
        };
      }),
    );
  }

  private button(url: string): TelegramButton | undefined {
    return this.reachable() ? { text: 'Open in Tonestrata', url } : undefined;
  }

  /** Telegram only accepts https buttons and files. */
  private reachable(): boolean {
    return this.tools.origin.startsWith('https://');
  }
}

function sameText(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}
