import { createPublicKey, verify } from 'node:crypto';
import { linksFor } from '@tonestrata/core/exporters/embeds';
import { fileName } from '@tonestrata/core/exporters/names';
import { PRESETS } from '@tonestrata/core/presets';
import type { Scene } from '@tonestrata/core/scene';
import { searchPresets } from '@tonestrata/core/search';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import * as z from 'zod';
import { problemFor, RequestError } from '../../errors.ts';
import { describe, notUnderstood } from '../../page.ts';
import { cut } from '../../text.ts';
import { type Bot, type BotTools, presetNamed } from '../bot.ts';
import type { DiscordClient } from './client.ts';
import { DISCORD_COMMANDS } from './commands.ts';

/** The fixed header that turns a raw 32-byte Ed25519 key into the DER form Node reads. */
const ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

const PING = 1;
const COMMAND = 2;
const AUTOCOMPLETE = 4;
const REPLY = 4;
const REPLY_LATER = 5;
const CHOICES = 8;
const LAUNCH_ACTIVITY = 12;
const EPHEMERAL = 64;
/** A link button holds this many characters. */
const LONGEST_BUTTON = 512;
const TRY_ANOTHER_WAY = 'That did not work. Try describing it another way, like “rain with soft piano”.';

const Option = z.object({
  name: z.string(),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
});
const Interaction = z.object({
  type: z.number(),
  token: z.string(),
  data: z
    .object({
      name: z.string(),
      options: z.array(Option.extend({ options: z.array(Option).optional() })).default([]),
    })
    .optional(),
});

type Made = { scene: Scene; notes: string[]; ignored?: string[] };

export class DiscordBot implements Bot {
  readonly name = 'discord';
  private readonly tools: BotTools;
  private readonly client: DiscordClient;
  private readonly publicKey: string;
  private readonly canRegister: boolean;

  constructor(tools: BotTools, client: DiscordClient, settings: { publicKey: string; canRegister: boolean }) {
    this.tools = tools;
    this.client = client;
    this.publicKey = settings.publicKey;
    this.canRegister = settings.canRegister;
  }

  routes(app: Hono): void {
    // Without the key nobody could tell Discord from anyone else.
    if (!this.publicKey) return;
    app.post('/discord/interactions', bodyLimit({ maxSize: 64 * 1024 }), async (context) => {
      const body = await context.req.text();
      const headers = {
        signature: context.req.header('x-signature-ed25519'),
        timestamp: context.req.header('x-signature-timestamp'),
      };
      if (!isFromDiscord(this.publicKey, headers, body)) return context.text('Bad signature', 401);
      return context.json(this.answer(Interaction.parse(JSON.parse(body))));
    });
  }

  async register(): Promise<string> {
    if (!this.canRegister) throw new Error('Set DISCORD_APP_ID and DISCORD_BOT_TOKEN first.');
    await this.client.registerCommands(DISCORD_COMMANDS);
    return 'The /tonestrata command is registered.';
  }

  /** Answers at once, as Discord allows three seconds. A sound follows when it is ready. */
  private answer({ type, token, data }: z.infer<typeof Interaction>): object {
    if (type === PING) return { type: PING };
    const [command] = data?.options ?? [];
    const value = String(command?.options?.[0]?.value ?? '');

    if (type === AUTOCOMPLETE) {
      const found = value.trim() ? searchPresets(value) : PRESETS;
      const choices = found.slice(0, 25).map(({ id, scene }) => ({ name: cut(scene.title, 100), value: id }));
      return { type: CHOICES, data: { choices } };
    }
    if (type !== COMMAND) return say('This version of Tonestrata does not know that action.');

    switch (command?.name) {
      case 'open':
        return { type: LAUNCH_ACTIVITY };
      case 'scene': {
        const preset = presetNamed(value);
        if (!preset) return say(`No scene matches “${cut(value, 80)}”. Try \`/tonestrata compose\` instead.`);
        return this.replyLater(token, async () => ({ scene: preset.scene, notes: [] }));
      }
      case 'compose':
        return this.replyLater(token, () => this.tools.studio.compose(value, { model: true }));
      default:
        return say('Try `/tonestrata compose`, `/tonestrata scene` or `/tonestrata open`.');
    }
  }

  private replyLater(token: string, make: () => Promise<Made>): object {
    const { background, log, meters } = this.tools;
    background.start('discord reply', async () => {
      try {
        await this.sendScene(token, await make());
        meters.messages.add(1, { bot: this.name, result: 'answered' });
      } catch (err) {
        const problem = problemFor(err);
        meters.messages.add(1, { bot: this.name, result: problem ? 'refused' : 'failed' });
        if (!problem) log.error({ err, bot: this.name }, 'reply failed');
        await this.client.reply(token, { text: problem ?? TRY_ANOTHER_WAY });
      }
    });
    return { type: REPLY_LATER };
  }

  private async sendScene(token: string, { scene, notes, ignored = [] }: Made): Promise<void> {
    if (scene.layers.length === 0) throw new RequestError(TRY_ANOTHER_WAY);
    const bytes = await this.tools.studio.mp3(scene);
    const { chat, chatTooLong } = linksFor(scene, this.tools.origin);
    const fitsButton = chat.length <= LONGEST_BUTTON;
    const lines = [
      `**${cut(scene.title, 80)}**`,
      cut(describe(scene), 200),
      ...notes,
      ...notUnderstood(ignored),
    ];
    // A message holds 2000 characters, so a link too long for a button may still fit there.
    if (!fitsButton && !chatTooLong && chat.length < 1500) lines.push(`[Open in Tonestrata](<${chat}>)`);
    await this.client.reply(token, {
      text: lines.join('\n').slice(0, 2000),
      sound: { name: `${fileName(scene.title)}.mp3`, bytes },
      ...(fitsButton && { button: { label: 'Open in Tonestrata', url: chat } }),
    });
  }
}

const say = (content: string) => ({
  type: REPLY,
  data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } },
});

function isFromDiscord(
  publicKey: string,
  headers: { signature?: string; timestamp?: string },
  body: string,
): boolean {
  const { signature, timestamp } = headers;
  if (!signature || !timestamp || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  try {
    const key = createPublicKey({
      key: Buffer.concat([ED25519_PREFIX, Buffer.from(publicKey, 'hex')]),
      format: 'der',
      type: 'spki',
    });
    return verify(null, Buffer.from(timestamp + body), key, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}
