import './quiet.ts';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import type { Config } from './config.ts';

const { ConfigError, readConfig } = await import('./config.ts');
const { createLog } = await import('./observe/log.ts');
const { startTelemetry } = await import('./observe/telemetry.ts');
const { createMeters } = await import('./observe/meters.ts');
const { createApp } = await import('./app.ts');
const { createServices } = await import('./services.ts');

let config: Config;
try {
  config = readConfig();
} catch (error) {
  createLog('info').fatal(
    error instanceof ConfigError ? { reason: error.message } : { err: error },
    'cannot start',
  );
  process.exit(1);
}

const log = createLog(config.logLevel ?? 'info');
const stopTelemetry = await startTelemetry(config.telemetry, log);
const services = createServices(config, log, createMeters());
const { studio, bots, background, limiters } = services;
const stopping = new AbortController();
const app = createApp(services, fileURLToPath(new URL('../../web/dist', import.meta.url)), stopping.signal);
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, ({ port }) =>
  log.info(
    { address: config.origin || `http://localhost:${port}`, bots: bots.map(({ name }) => name) },
    'tonestrata is ready',
  ),
);
void studio.canMakeVideo().then((works) => {
  if (!works) log.warn('ffmpeg was not found, so link previews show a picture instead of a player');
});
for (const bot of bots) {
  if (!bot.poll) continue;
  log.info({ bot: bot.name }, 'no webhook secret is set, so the bot asks for messages itself');
  void bot.poll(stopping.signal);
}

/** Lets what is under way finish, within the time the host allows, so that a new release drops nobody. */
async function stop(reason: string, exitCode: number): Promise<void> {
  if (stopping.signal.aborted) return;
  log.info({ reason }, 'stopping');
  stopping.abort();
  const answered = new Promise((resolve) => server.close(resolve));
  if ('closeIdleConnections' in server) server.closeIdleConnections();
  const finished = await Promise.race([
    answered.then(() => background.settled()).then(() => true),
    wait(config.shutdownMs, false, { ref: false }),
  ]);
  if (!finished) log.warn({ milliseconds: config.shutdownMs }, 'stopping before everything was finished');
  await Promise.allSettled([studio.close(), limiters.close(), stopTelemetry()]);
  log.info('stopped');
  process.exit(exitCode);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void stop(signal, 0));
// After either of these nobody knows what state the process is in, so the host should start another.
process.on('uncaughtException', (err) => {
  log.fatal({ err }, 'uncaught error');
  void stop('uncaught error', 1);
});
process.on('unhandledRejection', (err) => {
  log.fatal({ err }, 'unhandled rejection');
  void stop('unhandled rejection', 1);
});
