import { createHash } from 'node:crypto';
import { linksFor } from '@tonestrata/core/exporters/embeds';
import { fileName } from '@tonestrata/core/exporters/names';
import { findPreset, PRESETS, type Preset, searchPresets } from '@tonestrata/core/presets';
import type { Scene } from '@tonestrata/core/scene';
import * as z from 'zod';
import { describe, notUnderstood } from './page.ts';
import { problemFor } from './pool.ts';
import { cut, PREVIEW_SECONDS, type Studio } from './studio.ts';

const Update = z.object({
  update_id: z.number(),
  message: z
    .object({ text: z.string().optional(), chat: z.object({ id: z.number(), type: z.string() }) })
    .optional(),
  inline_query: z.object({ id: z.string(), query: z.string() }).optional(),
});
export type Update = z.infer<typeof Update>;

const HELP = `Describe a sound and I will make it:
“rain on a tent with soft piano”
“lo-fi beats in D minor”

/scene forest plays a ready-made scene.
In any other chat, type my name and a few words to send one there.`;

export class TelegramBot {
  private readonly studio: Studio;
  private readonly origin: string;
  private readonly token: string;

  constructor(studio: Studio, origin: string, token: string) {
    this.studio = studio;
    this.origin = origin;
    this.token = token;
  }

  async handle(input: unknown): Promise<void> {
    const update = Update.parse(input);
    if (update.inline_query) await this.answerInline(update.inline_query);
    else if (update.message?.text) await this.answerMessage(update.message.chat, update.message.text);
  }

  private async answerMessage(chat: { id: number; type: string }, text: string): Promise<void> {
    const [, command, rest] = /^(?:\/(\w+)(?:@\w+)?)?\s*([\s\S]*)$/.exec(text)!;
    // In groups only commands are for the bot.
    if (!command && chat.type !== 'private') return;
    const words = rest!.trim();
    if (command === 'help' || (command === 'start' && !words)) {
      await this.call('sendMessage', { chat_id: chat.id, text: HELP, ...this.studioButton(chat.type) });
      return;
    }
    if (command && !['start', 'scene', 'compose'].includes(command)) return;
    if (!words) {
      await this.call('sendMessage', {
        chat_id: chat.id,
        text: `Add a few words, like /${command} rain at night.`,
      });
      return;
    }
    await this.call('sendChatAction', { chat_id: chat.id, action: 'upload_voice' });
    try {
      const preset =
        command === 'compose' || !command ? undefined : (findPreset(words) ?? searchPresets(words)[0]);
      const { scene, notes, ignored } = preset
        ? { scene: preset.scene, notes: [], ignored: [] }
        : await this.studio.compose(words.slice(0, 600), { model: true });
      await this.sendScene(chat, scene, [...notes, ...notUnderstood(ignored)]);
    } catch (error) {
      console.error('telegram reply failed:', error);
      await this.call('sendMessage', {
        chat_id: chat.id,
        text: problemFor(error) ?? 'That did not work. Try describing it another way.',
      });
    }
  }

  private async sendScene(chat: { id: number; type: string }, scene: Scene, notes: string[]): Promise<void> {
    const mp3 = await this.studio.mp3(scene);
    const form = new FormData();
    form.set('chat_id', String(chat.id));
    form.set(
      'audio',
      new Blob([Uint8Array.from(mp3)], { type: 'audio/mpeg' }),
      `${fileName(scene.title)}.mp3`,
    );
    form.set('title', cut(scene.title, 64));
    form.set('performer', 'Tonestrata');
    form.set('duration', String(PREVIEW_SECONDS));
    form.set('caption', cut([describe(scene), ...notes].join('\n'), 1000));
    const { chat: url, chatTooLong } = linksFor(scene, this.origin);
    if (this.reachable() && !chatTooLong)
      form.set('reply_markup', JSON.stringify({ inline_keyboard: [[openButton(chat.type, url)]] }));
    await this.send('sendAudio', form);
  }

  /** Inline answers must be instant, so they offer ready-made scenes. Telegram fetches the sound from this server. */
  private async answerInline({ id, query }: { id: string; query: string }): Promise<void> {
    const found: readonly Preset[] = this.reachable()
      ? (query.trim() ? searchPresets(query) : PRESETS).slice(0, 12)
      : [];
    await this.call('answerInlineQuery', {
      inline_query_id: id,
      cache_time: 300,
      results: found.map((preset) => {
        const { mp3, chat, chatTooLong } = linksFor(preset.scene, this.origin);
        return {
          type: 'audio',
          id: createHash('sha256').update(preset.id).digest('hex').slice(0, 32),
          audio_url: mp3,
          title: preset.scene.title,
          performer: 'Tonestrata',
          audio_duration: PREVIEW_SECONDS,
          caption: cut(describe(preset.scene), 200),
          ...(chatTooLong
            ? {}
            : { reply_markup: { inline_keyboard: [[{ text: 'Open in Tonestrata', url: chat }]] } }),
        };
      }),
    });
  }

  private studioButton(chatType: string): object {
    return this.reachable()
      ? { reply_markup: { inline_keyboard: [[openButton(chatType, `${this.origin}/`)]] } }
      : {};
  }

  /** Telegram only accepts https buttons and files. */
  private reachable(): boolean {
    return this.origin.startsWith('https://');
  }

  call(method: string, body: object): Promise<unknown> {
    return this.send(method, JSON.stringify(body), { 'content-type': 'application/json' });
  }

  private async send(method: string, body: BodyInit, headers: Record<string, string> = {}): Promise<unknown> {
    const response = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST',
      body,
      headers,
    });
    const answer = (await response.json()) as { ok: boolean; result?: unknown; description?: string };
    // The address holds the token, so it is never part of an error.
    if (!answer.ok) throw new Error(`Telegram refused ${method}: ${answer.description}`);
    return answer.result;
  }

  /** Asks Telegram for messages, for a bot on a computer that the internet cannot reach. */
  async poll(signal: AbortSignal): Promise<void> {
    let offset = 0;
    let listening = false;
    while (!signal.aborted) {
      try {
        if (!listening) await this.call('deleteWebhook', {});
        listening = true;
        const updates = z.array(z.looseObject({ update_id: z.number() })).parse(
          await this.call('getUpdates', {
            offset,
            timeout: 25,
            allowed_updates: ['message', 'inline_query'],
          }),
        );
        for (const update of updates) {
          offset = update.update_id + 1;
          this.handle(update).catch((error) => console.error('telegram update failed:', error));
        }
      } catch (error) {
        console.error('telegram polling failed, trying again in 5 seconds:', error);
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
    }
  }
}

/** Mini App buttons only work in private chats; elsewhere an ordinary link opens the same page. */
function openButton(chatType: string, url: string): object {
  return chatType === 'private'
    ? { text: 'Open in Tonestrata', web_app: { url } }
    : { text: 'Open in Tonestrata', url };
}
