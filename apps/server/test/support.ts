import { pino } from 'pino';
import { Background } from '../src/background.ts';
import type { BotTools } from '../src/bots/bot.ts';
import { MemoryStore } from '../src/cache/memory-store.ts';
import { RenderCache } from '../src/cache/render-cache.ts';
import { readConfig } from '../src/config.ts';
import { MemoryLimiters } from '../src/limits/memory-limiters.ts';
import type { Log } from '../src/observe/log.ts';
import { createMeters } from '../src/observe/meters.ts';
import { FakePictures } from '../src/pictures/picture-finder.fake.ts';
import { FakeRenderer } from '../src/renderer.fake.ts';
import type { Services } from '../src/services.ts';
import { Studio } from '../src/studio.ts';
import { FakeVideoMaker } from '../src/video/video-maker.fake.ts';

export const silent = pino({ level: 'silent' });

/** The whole server on fakes: nothing is rendered, written to disk or sent. */
export function fakeServices({
  log = silent,
  origin = 'https://tonestrata.test',
}: {
  log?: Log;
  origin?: string;
} = {}) {
  const meters = createMeters();
  const renderer = new FakeRenderer();
  const videoMaker = new FakeVideoMaker();
  const pictures = new FakePictures();
  const studio = new Studio({
    pictures,
    renderer,
    videoMaker,
    cache: new RenderCache(new MemoryStore(1_000_000), log, meters),
  });
  const background = new Background(log);
  const services: Services = {
    config: readConfig({ PUBLIC_ORIGIN: origin }),
    studio,
    bots: [],
    limiters: new MemoryLimiters(),
    background,
    log,
    meters,
  };
  const tools: BotTools = { studio, background, log, meters, origin };
  return { services, tools, renderer, videoMaker, background };
}

/** A log that can be read back. */
export function readableLog(onLine?: (line: Record<string, unknown>) => void): {
  log: Log;
  lines: Record<string, unknown>[];
} {
  const lines: Record<string, unknown>[] = [];
  const log = pino(
    { level: 'debug', base: null },
    {
      write: (text: string) => {
        const line = JSON.parse(text);
        lines.push(line);
        onLine?.(line);
      },
    },
  );
  return { log, lines };
}
