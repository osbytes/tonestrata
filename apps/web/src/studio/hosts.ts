/** An address that only this computer can open. */
export const isLocal = (origin: string) =>
  /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(new URL(origin).hostname);

/** Discord and Telegram both open the studio inside their own window and need telling that it is ready. */

export async function startInDiscord(clientId: string): Promise<void> {
  const { DiscordSDK } = await import('@discord/embedded-app-sdk');
  await new DiscordSDK(clientId).ready();
}

export const insideDiscord = () => new URLSearchParams(location.search).has('frame_id');

interface TelegramApp {
  ready: () => void;
  expand: () => void;
  disableVerticalSwipes?: () => void;
}

export const insideTelegram = () => /tgWebApp/.test(location.hash) || /tgWebApp/.test(location.search);

export function startInTelegram(): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-web-app.js';
    script.onload = () => {
      const app = (window as Window & { Telegram?: { WebApp?: TelegramApp } }).Telegram?.WebApp;
      app?.ready();
      app?.expand();
      // Dragging a fader should not drag the whole window shut.
      app?.disableVerticalSwipes?.();
      resolve();
    };
    script.onerror = () => reject(new Error('Telegram did not load.'));
    document.head.append(script);
  });
}
