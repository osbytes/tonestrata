import type { TelegramButton, TelegramChat, TelegramClient } from './client.ts';

/** Remembers what was sent, and hands out the updates it was given. */
export class FakeTelegramClient implements TelegramClient {
  readonly texts: { chat: TelegramChat; text: string; button?: TelegramButton }[] = [];
  readonly sounds: {
    chat: TelegramChat;
    sound: Parameters<TelegramClient['sendSound']>[1];
    button?: TelegramButton;
  }[] = [];
  readonly inline: { queryId: string; sounds: Parameters<TelegramClient['answerInline']>[1] }[] = [];
  readonly asked: string[] = [];
  address: { url: string; secret: string } | undefined;
  /** What each question for updates brings: a list, or a failure. Then it waits until stopped, as Telegram would. */
  pending: ({ update_id: number }[] | Error)[] = [];

  async sendText(chat: TelegramChat, text: string, button?: TelegramButton): Promise<void> {
    this.texts.push({ chat, text, button });
  }

  async showWorking(): Promise<void> {}

  async sendSound(
    chat: TelegramChat,
    sound: Parameters<TelegramClient['sendSound']>[1],
    button?: TelegramButton,
  ): Promise<void> {
    this.sounds.push({ chat, sound, button });
  }

  async answerInline(queryId: string, sounds: Parameters<TelegramClient['answerInline']>[1]): Promise<void> {
    this.inline.push({ queryId, sounds });
  }

  async updates(from: number, stopping: AbortSignal): Promise<{ update_id: number }[]> {
    this.asked.push(`updates from ${from}`);
    const next = this.pending.shift();
    if (next instanceof Error) throw next;
    if (next) return next;
    return new Promise((_, reject) =>
      stopping.addEventListener('abort', () => reject(stopping.reason), { once: true }),
    );
  }

  async callHere(address: { url: string; secret: string } | undefined): Promise<void> {
    this.address = address;
    this.asked.push(address ? 'call here' : 'do not call');
  }

  async registerCommands(): Promise<void> {
    this.asked.push('commands');
  }
}
