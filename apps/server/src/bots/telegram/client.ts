import * as z from 'zod';
import { CHAT_TIMEOUT_MS } from '../bot.ts';

export interface TelegramChat {
  id: number;
  type: string;
}
export interface TelegramButton {
  text: string;
  url: string;
}
export interface TelegramSound {
  title: string;
  caption: string;
  seconds: number;
}

/** What the bot asks of Telegram. */
export interface TelegramClient {
  sendText(chat: TelegramChat, text: string, button?: TelegramButton): Promise<void>;
  /** Shows that something is on its way, for a few seconds. */
  showWorking(chat: TelegramChat): Promise<void>;
  sendSound(
    chat: TelegramChat,
    sound: TelegramSound & { file: { name: string; bytes: Uint8Array } },
    button?: TelegramButton,
  ): Promise<void>;
  /** Telegram fetches each sound from its address. */
  answerInline(
    queryId: string,
    sounds: (TelegramSound & { id: string; url: string; button?: TelegramButton })[],
  ): Promise<void>;
  /** Waits for updates from number `from` on, for a server that Telegram cannot reach. */
  updates(from: number, stopping: AbortSignal): Promise<{ update_id: number }[]>;
  /** Telegram either calls an address or can be asked for updates, never both. */
  callHere(address: { url: string; secret: string } | undefined): Promise<void>;
  registerCommands(commands: { command: string; description: string }[]): Promise<void>;
}

const UPDATES = ['message', 'inline_query'];
/** How long Telegram holds a question for updates open when there are none. */
const POLL_SECONDS = 25;

export class TelegramHttpClient implements TelegramClient {
  private readonly token: string;
  private readonly request: typeof fetch;

  constructor(token: string, request: typeof fetch = fetch) {
    this.token = token;
    this.request = request;
  }

  async sendText(chat: TelegramChat, text: string, button?: TelegramButton): Promise<void> {
    await this.call('sendMessage', {
      chat_id: chat.id,
      text,
      ...(button && { reply_markup: keyboard(button, chat.type) }),
    });
  }

  async showWorking(chat: TelegramChat): Promise<void> {
    await this.call('sendChatAction', { chat_id: chat.id, action: 'upload_voice' });
  }

  async sendSound(
    chat: TelegramChat,
    { file, title, caption, seconds }: Parameters<TelegramClient['sendSound']>[1],
    button?: TelegramButton,
  ): Promise<void> {
    const form = new FormData();
    form.set('chat_id', String(chat.id));
    form.set('audio', new Blob([Uint8Array.from(file.bytes)], { type: 'audio/mpeg' }), file.name);
    form.set('title', title);
    form.set('performer', 'Tonestrata');
    form.set('duration', String(seconds));
    form.set('caption', caption);
    if (button) form.set('reply_markup', JSON.stringify(keyboard(button, chat.type)));
    await this.send('sendAudio', { body: form });
  }

  async answerInline(queryId: string, sounds: Parameters<TelegramClient['answerInline']>[1]): Promise<void> {
    await this.call('answerInlineQuery', {
      inline_query_id: queryId,
      cache_time: 300,
      results: sounds.map(({ id, url, title, caption, seconds, button }) => ({
        type: 'audio',
        id,
        audio_url: url,
        title,
        performer: 'Tonestrata',
        audio_duration: seconds,
        caption,
        ...(button && { reply_markup: keyboard(button) }),
      })),
    });
  }

  async updates(from: number, stopping: AbortSignal): Promise<{ update_id: number }[]> {
    const answer = await this.call(
      'getUpdates',
      { offset: from, timeout: POLL_SECONDS, allowed_updates: UPDATES },
      stopping,
    );
    return z.array(z.looseObject({ update_id: z.number() })).parse(answer);
  }

  async callHere(address: { url: string; secret: string } | undefined): Promise<void> {
    if (!address) await this.call('deleteWebhook', {});
    else
      await this.call('setWebhook', {
        url: address.url,
        secret_token: address.secret,
        allowed_updates: UPDATES,
      });
  }

  async registerCommands(commands: { command: string; description: string }[]): Promise<void> {
    await this.call('setMyCommands', { commands });
  }

  private call(method: string, body: object, stopping?: AbortSignal): Promise<unknown> {
    return this.send(
      method,
      { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } },
      stopping,
    );
  }

  private async send(method: string, init: RequestInit, stopping?: AbortSignal): Promise<unknown> {
    const timeout = AbortSignal.timeout(CHAT_TIMEOUT_MS);
    const response = await this.request(`https://api.telegram.org/bot${this.token}/${method}`, {
      ...init,
      method: 'POST',
      signal: stopping ? AbortSignal.any([timeout, stopping]) : timeout,
    });
    const answer = z
      .object({ ok: z.boolean(), result: z.unknown().optional(), description: z.string().optional() })
      .parse(await response.json());
    // The address holds the token, so it is never part of an error.
    if (!answer.ok) throw new Error(`Telegram refused ${method}: ${answer.description}`);
    return answer.result;
  }
}

/** Mini App buttons only work in private chats; elsewhere an ordinary link opens the same page. */
function keyboard({ text, url }: TelegramButton, chatType?: string): object {
  return { inline_keyboard: [[chatType === 'private' ? { text, web_app: { url } } : { text, url }]] };
}
