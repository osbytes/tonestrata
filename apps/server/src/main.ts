import './quiet.ts';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import type { Config } from './config.ts';

const { ConfigError, readConfig } = await import('./config.ts');
const { createApp } = await import('./app.ts');
const { Studio } = await import('./studio.ts');
const { TelegramBot } = await import('./telegram.ts');

let config: Config;
try {
  config = readConfig();
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
}

const studio = new Studio(config);
const app = createApp(studio, fileURLToPath(new URL('../../web/dist', import.meta.url)));
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, ({ port }) => {
  console.log(`Tonestrata is at ${config.origin || `http://localhost:${port}`}`);
});
void studio.canMakeVideo().then((works) => {
  if (!works) console.log('ffmpeg was not found, so link previews show a picture instead of a player.');
});

const stopping = new AbortController();
if (config.telegram && !config.telegram.secret) {
  console.log('No TELEGRAM_WEBHOOK_SECRET, so the Telegram bot asks for messages itself.');
  void new TelegramBot(studio, config.origin, config.telegram.token)
    .poll(stopping.signal)
    .catch((error) => console.error(error.message));
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    stopping.abort();
    server.close();
    void studio.close().then(() => process.exit(0));
  });
}
