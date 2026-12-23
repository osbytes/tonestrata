import * as z from 'zod';
import { CHAT_TIMEOUT_MS } from '../bot.ts';
import type { DISCORD_COMMANDS } from './commands.ts';

export interface DiscordReply {
  text: string;
  sound?: { name: string; bytes: Uint8Array };
  button?: { label: string; url: string };
}

/** What the bot asks of Discord. */
export interface DiscordClient {
  /** Fills in the reply that Discord was promised for this interaction. */
  reply(interactionToken: string, reply: DiscordReply): Promise<void>;
  /** Replaces the app's commands with these. */
  registerCommands(commands: typeof DISCORD_COMMANDS): Promise<void>;
}

const API = 'https://discord.com/api/v10';
/** The kind of command that opens an Activity from the app launcher. */
const ENTRY_POINT = 4;

export class DiscordHttpClient implements DiscordClient {
  private readonly appId: string;
  private readonly botToken: string;
  private readonly request: typeof fetch;

  /** Only registering commands needs `botToken`. */
  constructor(appId: string, botToken = '', request: typeof fetch = fetch) {
    this.appId = appId;
    this.botToken = botToken;
    this.request = request;
  }

  async reply(interactionToken: string, { text, sound, button }: DiscordReply): Promise<void> {
    const form = new FormData();
    form.set(
      'payload_json',
      JSON.stringify({
        content: text,
        allowed_mentions: { parse: [] },
        attachments: sound ? [{ id: 0, filename: sound.name }] : [],
        components: button ? [{ type: 1, components: [{ type: 2, style: 5, ...button }] }] : [],
      }),
    );
    if (sound)
      form.set('files[0]', new Blob([Uint8Array.from(sound.bytes)], { type: 'audio/mpeg' }), sound.name);
    await this.send(
      `webhooks/${this.appId}/${encodeURIComponent(interactionToken)}/messages/@original`,
      'the reply',
      { method: 'PATCH', body: form },
    );
  }

  async registerCommands(commands: typeof DISCORD_COMMANDS): Promise<void> {
    const path = `applications/${this.appId}/commands`;
    const headers = { authorization: `Bot ${this.botToken}`, 'content-type': 'application/json' };
    // Turning on Activities adds a launch command. Replacing the list without it would remove it.
    const present = z
      .array(z.looseObject({ type: z.number().optional() }))
      .parse(await (await this.send(path, 'the commands', { method: 'GET', headers })).json());
    const launch = present.filter(({ type }) => type === ENTRY_POINT);
    await this.send(path, 'the commands', {
      method: 'PUT',
      headers,
      body: JSON.stringify([...commands, ...launch]),
    });
  }

  /** The address of a reply holds its token, so an error names `what` was sent instead. */
  private async send(path: string, what: string, init: RequestInit): Promise<Response> {
    const response = await this.request(`${API}/${path}`, {
      ...init,
      signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
    });
    if (!response.ok)
      throw new Error(`Discord refused ${what}: ${response.status} ${(await response.text()).slice(0, 500)}`);
    return response;
  }
}
