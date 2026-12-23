/** Each interface has one list of promises, and every implementation keeps them, the fakes included. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PictureError, withPicture } from '@tonestrata/core/picture';
import { findPreset } from '@tonestrata/core/presets';
import { Scene } from '@tonestrata/core/scene';
import { afterAll, describe, expect, it } from 'vitest';
import { DiskStore } from '../src/cache/disk-store.ts';
import type { FileStore } from '../src/cache/file-store.ts';
import { MemoryStore } from '../src/cache/memory-store.ts';
import { drawCover } from '../src/cover.ts';
import { BusyError } from '../src/errors.ts';
import { MemoryLimiters } from '../src/limits/memory-limiters.ts';
import type { RateLimiters } from '../src/limits/rate-limiter.ts';
import { RedisLimiters } from '../src/limits/redis-limiters.ts';
import { OpenPictures } from '../src/pictures/open-pictures.ts';
import { FakePictures } from '../src/pictures/picture-finder.fake.ts';
import type { PictureFinder } from '../src/pictures/picture-finder.ts';
import { RenderPool } from '../src/pool.ts';
import { FakeRenderer } from '../src/renderer.fake.ts';
import type { Renderer } from '../src/renderer.ts';
import { Ffmpeg } from '../src/video/ffmpeg.ts';
import { FakeVideoMaker } from '../src/video/video-maker.fake.ts';
import type { VideoMaker } from '../src/video/video-maker.ts';
import { readableLog, silent } from './support.ts';

const folder = mkdtempSync(join(tmpdir(), 'tonestrata-contract-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const redisUrl = process.env.TEST_REDIS_URL;
const rain = findPreset('cat-on-the-bed')!.scene;
const key = (digit: string) => digit.repeat(64);

const stores: Record<string, (limit: number) => FileStore> = {
  memory: (limit) => new MemoryStore(limit),
  disk: (limit) => new DiskStore(mkdtempSync(join(folder, 'store-')), limit),
};
describe.each(Object.entries(stores))('FileStore: %s', (_name, create) => {
  it('gives back what was written, and nothing for what was not', async () => {
    const store = create(1000);
    expect(await store.read(key('a'))).toBeUndefined();
    await store.write(key('a'), Uint8Array.of(1, 2, 3));
    await store.write(key('a'), Uint8Array.of(4, 5));
    expect([...(await store.read(key('a')))!]).toEqual([4, 5]);
  });

  it('forgets what was unused for longest when it is full', async () => {
    const store = create(250);
    const later = () => new Promise((resolve) => setTimeout(resolve, 20));
    await store.write(key('a'), new Uint8Array(100));
    await later();
    await store.write(key('b'), new Uint8Array(100));
    await later();
    await store.read(key('a'));
    await later();
    await store.write(key('c'), new Uint8Array(100));
    expect(await store.read(key('a'))).toBeDefined();
    expect(await store.read(key('b'))).toBeUndefined();
    expect(await store.read(key('c'))).toBeDefined();
  });
});

/** Until it is connected it counts in memory, which would pass these tests without testing Redis. */
function connected(): Promise<RateLimiters> {
  return new Promise((resolve) => {
    const { log } = readableLog((line) => {
      if (line.msg === 'redis is connected') resolve(all);
    });
    const all = new RedisLimiters(redisUrl!, log);
  });
}

const limiters: Record<string, () => RateLimiters | Promise<RateLimiters>> = {
  memory: () => new MemoryLimiters(),
  // Nothing listens there, so this is what happens while Redis is away.
  'redis, unreachable': () => new RedisLimiters('redis://127.0.0.1:1', silent),
  ...(redisUrl && { redis: connected }),
};
describe.each(Object.entries(limiters))('RateLimiters: %s', (_name, create) => {
  it('refuses a visitor over the limit, and says when to come back', async () => {
    const all = await create();
    const name = `test-${Math.random()}`;
    const limiter = all.perMinute(name, 2);
    expect(await limiter.take('a')).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect((await limiter.take('a')).allowed).toBe(true);
    const refused = await limiter.take('a');
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBeGreaterThan(0);
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(60);
    expect((await limiter.take('b')).allowed).toBe(true);
    expect((await all.perMinute(`${name}-other`, 2).take('a')).allowed).toBe(true);
    await all.close();
  });
});
it.skipIf(!redisUrl)('two servers on one Redis share a limit', async () => {
  const servers = await Promise.all([connected(), connected()]);
  const name = `shared-${Math.random()}`;
  const [first, second] = servers.map((server) => server.perMinute(name, 1));
  expect((await first!.take('a')).allowed).toBe(true);
  expect((await second!.take('a')).allowed).toBe(false);
  await Promise.all(servers.map((server) => server.close()));
});

const renderers: Record<string, () => Renderer> = {
  fake: () => new FakeRenderer(),
  pool: () => new RenderPool({ ffmpeg: 'ffmpeg', size: 1 }),
};
describe.each(Object.entries(renderers))('Renderer: %s', (_name, create) => {
  it('exports and levels a scene, then takes no more once closed', async () => {
    const renderer = create();
    const file = await renderer.run('export', { scene: rain, format: 'mp3', seconds: 1, sampleRate: 44_100 });
    expect(file.mime).toBe('audio/mpeg');
    expect(file.name).toMatch(/^cat-on-the-bed.*\.mp3$/);
    expect(file.bytes.length).toBeGreaterThan(0);
    expect(Scene.parse(await renderer.run('level', { scene: rain })).layers).toHaveLength(rain.layers.length);
    expect(renderer.waiting()).toBe(0);
    await renderer.close();
    await expect(renderer.run('level', { scene: rain })).rejects.toBeInstanceOf(BusyError);
  });
});

const COMMONS = {
  query: {
    pages: [
      {
        title: 'File:Fire.jpg',
        videoinfo: [
          {
            mime: 'image/jpeg',
            width: 4000,
            height: 2500,
            thumburl: 'https://thumb.wikimedia.org/a/1920px-Fire.jpg?utm_source=x',
            descriptionurl: 'https://commons.wikimedia.org/wiki/File:Fire.jpg',
            extmetadata: { Artist: { value: 'Ann' }, LicenseShortName: { value: 'CC BY 4.0' } },
          },
        ],
      },
    ],
  },
};
const finders: Record<string, () => PictureFinder> = {
  fake: () => new FakePictures(),
  open: () => new OpenPictures(async () => Response.json(COMMONS)),
};
describe.each(Object.entries(finders))('PictureFinder: %s', (_name, create) => {
  it('finds pictures a scene can show, each with its credit, and refuses an empty search', async () => {
    const found = await create().find('image', 'campfire');
    expect(found).not.toHaveLength(0);
    for (const picture of found) {
      expect(withPicture(rain, picture.source, picture).picture).toMatchObject({ kind: 'image' });
      expect(picture.credit).toMatch(/CC|Public domain/);
      expect(picture.page).toMatch(/^https:/);
    }
    await expect(create().find('image', ' , ')).rejects.toBeInstanceOf(PictureError);
  });
});

const makers: Record<string, () => VideoMaker> = {
  fake: () => new FakeVideoMaker(),
  ...(hasFfmpeg && { ffmpeg: () => new Ffmpeg('ffmpeg') }),
};
describe.each(Object.entries(makers))('VideoMaker: %s', (_name, create) => {
  it('makes an MP4', async () => {
    const maker = create();
    expect(await maker.available()).toBe(true);
    const pool = new RenderPool({ ffmpeg: 'ffmpeg', size: 1 });
    const sound = await pool.run('export', { scene: rain, format: 'wav', seconds: 1, sampleRate: 44_100 });
    await pool.close();
    const video = await maker.still(drawCover(rain), sound.bytes, 1);
    expect(new TextDecoder().decode(video.subarray(4, 8))).toBe('ftyp');
  });
});
it('knows when ffmpeg is missing', async () => {
  expect(await new Ffmpeg('no-such-ffmpeg').available()).toBe(false);
});
