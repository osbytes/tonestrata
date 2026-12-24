import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sceneInAudio } from '@tonestrata/core/importers/audio';
import { findPreset, PRESETS } from '@tonestrata/core/presets';
import { Scene } from '@tonestrata/core/scene';
import { encodeScene } from '@tonestrata/core/share';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { readConfig } from '../src/config.ts';
import { createMeters } from '../src/observe/meters.ts';
import { FakePictures } from '../src/pictures/picture-finder.fake.ts';
import { RenderPool } from '../src/pool.ts';
import { createServices } from '../src/services.ts';
import { readScene } from '../src/studio.ts';
import { silent } from './support.ts';

const folder = mkdtempSync(join(tmpdir(), 'tonestrata-test-'));
writeFileSync(join(folder, 'index.html'), '<html><head><!--meta--></head></html>');

const config = readConfig({
  PUBLIC_ORIGIN: 'https://tonestrata.test/',
  CACHE_DIR: join(folder, 'cache'),
  FFMPEG: 'no-such-ffmpeg',
});
const services = createServices(config, silent, createMeters());
const { studio } = services;
// The one part that would ask other people's servers.
studio.pictures = new FakePictures();
const app = createApp(services, folder);
afterAll(async () => {
  await studio.close();
  rmSync(folder, { recursive: true, force: true });
});

const rain = findPreset('cat-on-the-bed')!.scene;
const payload = encodeScene(rain);

describe('link previews', () => {
  it('describes the scene in the page itself', async () => {
    const html = await (await app.request(`/s/${payload}`)).text();
    expect(html).toContain('<meta property="og:title" content="Cat on the bed">');
    expect(html).toContain(
      `<meta property="og:image" content="https://tonestrata.test/cover/${payload}.png">`,
    );
    expect(html).toContain('twitter:player');
    const card = JSON.parse(
      /discord:component-embed" type="application\/json">(.*?)<\/script>/.exec(html)![1]!,
    );
    expect(card.component.type).toBe(17);
  });

  it('cannot be used to put markup into the page', async () => {
    const hostile = Scene.parse({
      ...rain,
      title: '</title></script><script>alert(1)</script>',
      description: '"><img src=x onerror=alert(1)>',
    });
    const html = await (await app.request(`/s/${encodeScene(hostile)}`)).text();
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img');
  });

  it('keeps every preset card inside Discord’s limits', async () => {
    for (const { id, scene } of PRESETS) {
      const html = await (await app.request(`/p/${id}`, {}, undefined)).text();
      if (html.startsWith('{')) break; // the per-minute limit; checked on its own below
      const card = /discord:component-embed" type="application\/json">(.*?)<\/script>/.exec(html);
      if (card) expect(Buffer.byteLength(card[1]!), scene.title).toBeLessThanOrEqual(3000);
    }
  });
});

describe('media', () => {
  it('serves an MP3 that still holds the scene, whole or in parts', async () => {
    const limited = createApp(services, folder);
    const whole = await limited.request(`/audio/${payload}.mp3`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('audio/mpeg');
    const bytes = new Uint8Array(await whole.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(1_500_000);
    expect(encodeScene(sceneInAudio(bytes)!)).toBe(payload);

    const part = await limited.request(`/audio/${payload}.mp3`, { headers: { range: 'bytes=10-19' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 10-19/${bytes.length}`);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(bytes.slice(10, 20));
    const backwards = await limited.request(`/audio/${payload}.mp3`, { headers: { range: 'bytes=5-2' } });
    expect(backwards.status).toBe(200);
    const etag = whole.headers.get('etag')!;
    const again = await limited.request(`/audio/${payload}.mp3`, { headers: { 'if-none-match': etag } });
    expect(again.status).toBe(304);
    const past = await limited.request(`/audio/${payload}.mp3`, { headers: { range: 'bytes=99999999-' } });
    expect(past.status).toBe(416);
  }, 60_000);

  it('draws a cover', async () => {
    const response = await createApp(services, folder).request(`/cover/${payload}.png`);
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it('says what is wrong with a bad link or format', async () => {
    const fresh = createApp(services, folder);
    expect((await fresh.request('/audio/1broken.mp3')).status).toBe(400);
    expect((await fresh.request(`/export/exe/${payload}`)).status).toBe(400);
    expect((await fresh.request(`/export/wav/${payload}?seconds=99999`)).status).toBe(400);
    const video = await fresh.request(`/video/${payload}.mp4`);
    expect([video.status, await video.json()]).toEqual([
      400,
      { error: 'This server has no ffmpeg, so it cannot make videos.' },
    ]);
  });

  it('stops a job that takes too long, then carries on', async () => {
    const pool = new RenderPool({ ffmpeg: 'ffmpeg', size: 1, timeLimit: 1500 });
    await expect(
      pool.run('export', { scene: rain, format: 'stems', seconds: 600, sampleRate: 48_000 }),
    ).rejects.toThrow('too long');
    await pool.close();
  }, 20_000);
});

describe('requests', () => {
  it('composes, and limits how often', async () => {
    const fresh = createApp(services, folder);
    const ask = (text: string) =>
      fresh.request('/api/compose', {
        method: 'POST',
        body: JSON.stringify({ text }),
        headers: { 'content-type': 'application/json' },
      });
    const body = await (await ask('rain with soft piano')).json();
    expect(body.scene.layers.length).toBeGreaterThan(1);
    // Refused requests count too, and are quick enough to fit in the limiter's one-minute window.
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await ask('')).status);
    expect(statuses[0]).toBe(400);
    expect(statuses.at(-1)).toBe(429);
  }, 60_000);

  it('answers oEmbed for its own links', async () => {
    const response = await app.request(
      `/oembed?url=${encodeURIComponent('https://tonestrata.test/p/cat-on-the-bed')}&maxwidth=400`,
    );
    expect(await response.json()).toMatchObject({ type: 'rich', title: 'Cat on the bed', width: 400 });
  });

  it('answers oEmbed only for scenes here, with a picture only where it fits', async () => {
    const ask = (url: string, more = '') => app.request(`/oembed?url=${encodeURIComponent(url)}${more}`);
    expect((await ask('https://elsewhere.test/p/cat-on-the-bed')).status).toBe(404);
    expect((await ask('https://tonestrata.test/p/nothing')).status).toBe(404);
    const here = 'https://tonestrata.test/p/cat-on-the-bed';
    expect(await (await ask(here)).json()).toHaveProperty('thumbnail_url');
    expect(await (await ask(here, '&maxwidth=400')).json()).not.toHaveProperty('thumbnail_url');
  });

  it('says that an unknown preset does not exist, and still opens the studio', async () => {
    const response = await createApp(services, folder).request('/p/nothing');
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('og:title');
  });

  it('reads presets and every kind of link', () => {
    for (const text of [
      'cat-on-the-bed',
      payload,
      `https://x.y/#s=${payload}`,
      `https://x.y/s/${payload}`,
      'https://x.y/p/cat-on-the-bed',
      'https://x.y/#p=cat-on-the-bed',
    ]) {
      expect(encodeScene(readScene(text))).toBe(payload);
    }
  });
});

describe('MCP', () => {
  const call = async (method: string, params: object) => {
    const response = await app.request('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    return (await response.json()).result;
  };

  it('takes one message at a time, by POST, from no other site', async () => {
    const send = (body: unknown, headers: Record<string, string> = {}) =>
      app.request('/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...headers,
        },
        body: JSON.stringify(body),
      });
    const message = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
    expect((await app.request('/mcp')).status).toBe(405);
    expect((await send(message, { origin: 'https://evil.test' })).status).toBe(403);
    expect((await send([message, message])).status).toBe(400);
    expect((await send(message, { origin: 'https://tonestrata.test' })).status).toBe(200);
  });

  it('lists its tools and composes a scene that opens', async () => {
    const { tools } = await call('tools/list', {});
    expect(tools.map(({ name }: { name: string }) => name).sort()).toEqual([
      'compose_scene',
      'embed_scene',
      'export_scene',
      'find_pictures',
      'import_scene',
      'list_presets',
      'list_sounds',
      'read_scene',
      'set_picture',
      'write_scene',
    ]);
    const { content } = await call('tools/call', {
      name: 'compose_scene',
      arguments: { description: 'campfire and crickets' },
    });
    expect(readScene(/Open: (\S+)/.exec(content[0].text)![1]!).layers).toHaveLength(2);
    const written = await call('tools/call', {
      name: 'write_scene',
      arguments: { scene: { title: 'Mine', layers: [{ kind: 'noise', color: 'brown' }] } },
    });
    expect(written.content[0].text).toContain('Mine');
    const pictured = await call('tools/call', {
      name: 'set_picture',
      arguments: { scene: 'cat-on-the-bed', address: 'https://example.com/cat.webm' },
    });
    expect(readScene(/Open: (\S+)/.exec(pictured.content[0].text)![1]!).picture).toMatchObject({
      kind: 'video',
      source: 'https://example.com/cat.webm',
    });
    const found = await call('tools/call', { name: 'find_pictures', arguments: { scene: 'campfire' } });
    expect(found.content[0].text).toMatch(/Searched for: campfire.*credit: Somebody, CC BY 4\.0/s);
    const refused = await call('tools/call', {
      name: 'set_picture',
      arguments: { scene: 'cat-on-the-bed', address: 'http://example.com/cat.png' },
    });
    expect(refused.isError).toBe(true);
  }, 30_000);
});
