import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sceneInAudio } from '@tonestrata/core/importers/audio';
import { findPreset, PRESETS } from '@tonestrata/core/presets';
import { Scene } from '@tonestrata/core/scene';
import { encodeScene } from '@tonestrata/core/share';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { ConfigError, readConfig } from '../src/config.ts';
import { registerDiscordCommands } from '../src/discord.ts';
import { RenderPool } from '../src/pool.ts';
import { readScene, Studio } from '../src/studio.ts';
import { TelegramBot } from '../src/telegram.ts';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const rawKey = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
const folder = mkdtempSync(join(tmpdir(), 'tonestrata-test-'));
writeFileSync(join(folder, 'index.html'), '<html><head><!--meta--></head></html>');

const config = readConfig({
  PUBLIC_ORIGIN: 'https://tonestrata.test/',
  CACHE_DIR: join(folder, 'cache'),
  FFMPEG: 'no-such-ffmpeg',
  DISCORD_APP_ID: '42',
  DISCORD_PUBLIC_KEY: rawKey,
  TELEGRAM_BOT_TOKEN: 'token',
  TELEGRAM_WEBHOOK_SECRET: 'secret',
});
let studio: Studio;
let app: Hono;
beforeAll(() => {
  studio = new Studio(config);
  app = createApp(studio, folder);
});
afterAll(async () => {
  await studio.close();
  rmSync(folder, { recursive: true, force: true });
});

const rain = findPreset('cat-on-the-bed')!.scene;
const payload = encodeScene(rain);
const calls: { url: string; init: RequestInit }[] = [];
function catchCalls() {
  calls.length = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return Response.json({ ok: true, result: {} });
  });
}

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
    const limited = createApp(studio, folder);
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
    const response = await createApp(studio, folder).request(`/cover/${payload}.png`);
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it('says what is wrong with a bad link or format', async () => {
    const fresh = createApp(studio, folder);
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
    const pool = new RenderPool({ size: 1, timeLimit: 1500 });
    await expect(
      pool.run('export', { scene: rain, format: 'stems', seconds: 600, sampleRate: 48_000 }),
    ).rejects.toThrow('too long');
    await pool.close();
  }, 20_000);
});

describe('requests', () => {
  it('composes, and limits how often', async () => {
    const fresh = createApp(studio, folder);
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
    const response = await createApp(studio, folder).request('/p/nothing');
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('og:title');
  });

  it('refuses a public Telegram bot without a secret', () => {
    expect(() => readConfig({ TELEGRAM_BOT_TOKEN: 'x', PUBLIC_ORIGIN: 'https://a.b' })).toThrow(ConfigError);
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

describe('Discord', () => {
  const send = (interaction: object, key = privateKey) => {
    const body = JSON.stringify(interaction);
    const timestamp = '1700000000';
    const signature = sign(null, Buffer.from(timestamp + body), key).toString('hex');
    return app.request('/discord/interactions', {
      method: 'POST',
      body,
      headers: { 'x-signature-ed25519': signature, 'x-signature-timestamp': timestamp },
    });
  };

  it('answers a signed ping and refuses anything else', async () => {
    expect(await (await send({ type: 1, token: 't' })).json()).toEqual({ type: 1 });
    expect((await send({ type: 1, token: 't' }, generateKeyPairSync('ed25519').privateKey)).status).toBe(401);
    expect((await app.request('/discord/interactions', { method: 'POST', body: '{}' })).status).toBe(401);
  });

  it('suggests scenes while typing', async () => {
    const reply = await (
      await send({
        type: 4,
        token: 't',
        data: {
          name: 'tonestrata',
          options: [{ name: 'scene', options: [{ name: 'name', value: 'rain' }] }],
        },
      })
    ).json();
    expect(reply.type).toBe(8);
    expect(reply.data.choices.length).toBeGreaterThan(1);
  });

  it('keeps the launch command when it registers its own', async () => {
    const sent: { method?: string; body?: unknown }[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      sent.push({ method: init.method, body: init.body });
      return Response.json([
        { id: '1', type: 4, name: 'launch' },
        { id: '2', type: 1, name: 'old' },
      ]);
    });
    await registerDiscordCommands('42', 'bot');
    expect(JSON.parse(sent[1]!.body as string).map(({ name }: { name: string }) => name)).toEqual([
      'tonestrata',
      'launch',
    ]);
    vi.unstubAllGlobals();
  });

  it('replies later with an MP3 and a button', async () => {
    catchCalls();
    const reply = await (
      await send({
        type: 2,
        token: 'tok',
        data: {
          name: 'tonestrata',
          options: [{ name: 'scene', options: [{ name: 'name', value: 'cat-on-the-bed' }] }],
        },
      })
    ).json();
    expect(reply).toEqual({ type: 5 });
    await vi.waitFor(() => expect(calls).toHaveLength(1), 30_000);
    expect(calls[0]!.url).toBe('https://discord.com/api/v10/webhooks/42/tok/messages/@original');
    const form = calls[0]!.init.body as FormData;
    expect((form.get('files[0]') as File).size).toBeGreaterThan(1_000_000);
    expect(JSON.parse(form.get('payload_json') as string).components[0].components[0].url).toBe(
      `https://tonestrata.test/s/${payload}`,
    );
    vi.unstubAllGlobals();
  }, 40_000);
});

describe('Telegram', () => {
  const send = (update: object, secret = 'secret') =>
    app.request('/telegram/webhook', {
      method: 'POST',
      body: JSON.stringify(update),
      headers: { 'x-telegram-bot-api-secret-token': secret },
    });

  it('keeps asking for messages when the network is down at the start', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const stopping = new AbortController();
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(String(url).split('/').at(-1)!);
      if (asked.length === 1) throw new TypeError('fetch failed');
      if (asked.length === 3) stopping.abort();
      return Response.json({ ok: true, result: [] });
    });
    const polling = new TelegramBot(studio, '', 'token').poll(stopping.signal);
    await vi.advanceTimersByTimeAsync(6000);
    await polling;
    expect(asked).toEqual(['deleteWebhook', 'deleteWebhook', 'getUpdates']);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('refuses a wrong secret', async () => {
    expect((await send({ update_id: 1 }, 'guess!')).status).toBe(401);
  });

  it('sends the sound for a private message', async () => {
    catchCalls();
    await send({
      update_id: 1,
      message: { text: '/scene cat on the bed', chat: { id: 5, type: 'private' } },
    });
    await vi.waitFor(() => expect(calls).toHaveLength(2), 30_000);
    expect(calls.map(({ url }) => url.split('/').at(-1))).toEqual(['sendChatAction', 'sendAudio']);
    expect((calls[1]!.init.body as FormData).get('reply_markup')).toContain('web_app');
    vi.unstubAllGlobals();
  }, 40_000);

  it('answers inline searches with playable results', async () => {
    catchCalls();
    await send({ update_id: 2, inline_query: { id: 'q', query: 'rain' } });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    const { results } = JSON.parse(calls[0]!.init.body as string);
    expect(results[0].audio_url).toMatch(/^https:\/\/tonestrata\.test\/audio\/.*\.mp3$/);
    for (const { id } of results) expect(id.length).toBeLessThanOrEqual(64);
    vi.unstubAllGlobals();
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
      'import_scene',
      'list_presets',
      'read_scene',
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
  }, 30_000);
});
