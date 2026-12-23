import { generateKeyPairSync, sign } from 'node:crypto';
import { findPreset } from '@tonestrata/core/presets';
import { encodeScene } from '@tonestrata/core/share';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { DiscordBot } from '../src/bots/discord/bot.ts';
import { FakeDiscordClient } from '../src/bots/discord/client.fake.ts';
import { DiscordHttpClient } from '../src/bots/discord/client.ts';
import { DISCORD_COMMANDS } from '../src/bots/discord/commands.ts';
import { TelegramBot } from '../src/bots/telegram/bot.ts';
import { FakeTelegramClient } from '../src/bots/telegram/client.fake.ts';
import { TelegramHttpClient } from '../src/bots/telegram/client.ts';
import { BusyError } from '../src/errors.ts';
import { fakeServices, readableLog } from './support.ts';

const rain = findPreset('cat-on-the-bed')!.scene;
const link = `https://tonestrata.test/s/${encodeScene(rain)}`;

/** Stands in for the network, and remembers what was sent over it. */
function fakeNetwork(answer: unknown = { ok: true, result: {} }, status = 200) {
  const sent: { url: string; init: RequestInit }[] = [];
  const request = (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return Response.json(answer, { status });
  }) as typeof fetch;
  return { sent, request };
}

describe('Discord bot', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const rawKey = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
  const setUp = () => {
    const { log, lines } = readableLog();
    const { services, tools, renderer, background } = fakeServices({ log });
    const client = new FakeDiscordClient();
    services.bots.push(new DiscordBot(tools, client, { publicKey: rawKey, canRegister: true }));
    const app = createApp(services, '.');
    const send = (body: string, key = privateKey) => {
      const timestamp = '1700000000';
      const signature = sign(null, Buffer.from(timestamp + body), key).toString('hex');
      return app.request('/discord/interactions', {
        method: 'POST',
        body,
        headers: { 'x-signature-ed25519': signature, 'x-signature-timestamp': timestamp },
      });
    };
    const command = async (type: number, name: string, value = '') =>
      (
        await send(
          JSON.stringify({
            type,
            token: 'tok',
            data: { name: 'tonestrata', options: [{ name, options: [{ name: 'value', value }] }] },
          }),
        )
      ).json();
    return { app, client, renderer, background, lines, send, command };
  };

  it('answers a signed ping and refuses anything else', async () => {
    const { app, send } = setUp();
    const ping = JSON.stringify({ type: 1, token: 't' });
    expect(await (await send(ping)).json()).toEqual({ type: 1 });
    expect((await send(ping, generateKeyPairSync('ed25519').privateKey)).status).toBe(401);
    expect((await app.request('/discord/interactions', { method: 'POST', body: '{}' })).status).toBe(401);
  });

  it('takes no messages without the key that proves they are from Discord', async () => {
    const { services, tools } = fakeServices();
    const settings = { publicKey: '', canRegister: true };
    services.bots.push(new DiscordBot(tools, new FakeDiscordClient(), settings));
    const reply = await createApp(services, '.').request('/discord/interactions', {
      method: 'POST',
      body: '{}',
    });
    expect(reply.status).toBe(404);
  });

  it.each(['null', '7', '[]', '{"type":"1"}', '{'])('survives a signed %s', async (body) => {
    expect((await setUp().send(body)).status).toBe(400);
  });

  it('suggests scenes while typing', async () => {
    const reply = await setUp().command(4, 'scene', 'rain');
    expect(reply.type).toBe(8);
    expect(reply.data.choices.length).toBeGreaterThan(1);
  });

  it('replies later with a sound and a button', async () => {
    const { command, client, background } = setUp();
    expect(await command(2, 'scene', 'cat-on-the-bed')).toEqual({ type: 5 });
    await background.settled();
    expect(client.replies).toHaveLength(1);
    const { interactionToken, reply } = client.replies[0]!;
    expect(interactionToken).toBe('tok');
    expect(reply.text).toContain('**Cat on the bed**');
    expect(reply.sound?.name).toBe('cat-on-the-bed.mp3');
    expect(reply.button).toEqual({ label: 'Open in Tonestrata', url: link });
  });

  it('passes on a reason meant for people, and keeps any other to the log', async () => {
    const { command, client, renderer, background, lines } = setUp();
    renderer.failure = new BusyError('Too much is being rendered.');
    await command(2, 'scene', 'cat-on-the-bed');
    await background.settled();
    renderer.failure = new Error('disk 7 is on fire');
    await command(2, 'scene', 'cat-on-the-bed');
    await background.settled();
    const [busy, broken] = client.replies.map(({ reply }) => reply.text);
    expect(busy).toBe('Too much is being rendered.');
    expect(broken).toMatch(/^That did not work/);
    expect(JSON.stringify(lines.filter(({ msg }) => msg === 'reply failed'))).toContain('disk 7');
  });

  it('speaks to Discord as Discord expects', async () => {
    const { sent, request } = fakeNetwork();
    const client = new DiscordHttpClient('42', 'bot', request);
    await client.reply('t/k', {
      text: 'Hello',
      sound: { name: 'a.mp3', bytes: Uint8Array.of(1, 2) },
      button: { label: 'Open', url: link },
    });
    expect(sent[0]!.url).toBe('https://discord.com/api/v10/webhooks/42/t%2Fk/messages/@original');
    expect(sent[0]!.init.method).toBe('PATCH');
    const form = sent[0]!.init.body as FormData;
    expect((form.get('files[0]') as File).size).toBe(2);
    const message = JSON.parse(form.get('payload_json') as string);
    expect(message.content).toBe('Hello');
    expect(message.allowed_mentions).toEqual({ parse: [] });
    expect(message.components[0].components[0].url).toBe(link);
  });

  it('keeps the launch command when it registers its own', async () => {
    const { sent, request } = fakeNetwork([
      { id: '1', type: 4, name: 'launch' },
      { id: '2', type: 1, name: 'old' },
    ]);
    await new DiscordHttpClient('42', 'bot', request).registerCommands(DISCORD_COMMANDS);
    const names = JSON.parse(sent[1]!.init.body as string).map(({ name }: { name: string }) => name);
    expect(names).toEqual(['tonestrata', 'launch']);
  });

  it('never puts the reply’s token in an error', async () => {
    const { request } = fakeNetwork({ message: 'no' }, 404);
    const failing = new DiscordHttpClient('42', '', request).reply('private-token', { text: 'Hello' });
    await expect(failing).rejects.toThrow(/Discord refused the reply: 404/);
    await expect(failing).rejects.not.toThrow(/private-token/);
  });
});

describe('Telegram bot', () => {
  const setUp = (secret = 'secret', origin?: string) => {
    const { log, lines } = readableLog();
    const { services, tools, renderer, background } = fakeServices({ log, origin });
    const client = new FakeTelegramClient();
    const bot = new TelegramBot(tools, client, secret);
    services.bots.push(bot);
    const app = createApp(services, '.');
    const send = async (update: unknown, given = secret) => {
      const reply = await app.request('/telegram/webhook', {
        method: 'POST',
        body: JSON.stringify(update),
        headers: { 'x-telegram-bot-api-secret-token': given },
      });
      await background.settled();
      return reply;
    };
    return { bot, client, renderer, background, lines, send };
  };
  const message = (text: string, type = 'private') => ({
    update_id: 1,
    message: { text, chat: { id: 5, type } },
  });
  afterEach(() => void vi.useRealTimers());

  it('refuses a wrong secret', async () => {
    expect((await setUp().send({ update_id: 1 }, 'guess!')).status).toBe(401);
  });

  it.each([null, 7, [], { update_id: 'x' }])('survives %j', async (update) => {
    const { send, client } = setUp();
    expect((await send(update)).status).toBe(200);
    expect(client.texts).toEqual([]);
  });

  it('sends the sound for a private message', async () => {
    const { send, client } = setUp();
    await send(message('/scene cat on the bed'));
    expect(client.sounds).toHaveLength(1);
    expect(client.sounds[0]!.sound.title).toBe('Cat on the bed');
    expect(client.sounds[0]!.button?.url).toBe(link);
  });

  it('only listens to commands in a group', async () => {
    const { send, client } = setUp();
    await send(message('rain', 'group'));
    expect(client.sounds).toHaveLength(0);
    await send(message('/compose rain', 'group'));
    expect(client.sounds).toHaveLength(1);
  });

  it('answers inline searches with playable results', async () => {
    const { send, client } = setUp();
    await send({ update_id: 2, inline_query: { id: 'q', query: 'rain' } });
    const [{ sounds }] = client.inline as [(typeof client.inline)[number]];
    expect(sounds[0]!.url).toMatch(/^https:\/\/tonestrata\.test\/audio\/.*\.mp3$/);
    for (const { id } of sounds) expect(id.length).toBeLessThanOrEqual(64);
  });

  it('asks for messages itself without a secret, and carries on after a failure', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { bot, client, background, lines } = setUp('', '');
    client.pending = [new TypeError('fetch failed'), [{ ...message('/help'), update_id: 9 }]];
    const stopping = new AbortController();
    const polling = bot.poll!(stopping.signal);
    await vi.waitFor(async () => {
      await vi.advanceTimersByTimeAsync(1000);
      expect(client.asked).toEqual(['do not call', 'updates from 0', 'updates from 0', 'updates from 10']);
    }, 10_000);
    await background.settled();
    expect(client.texts[0]!.text).toContain('Describe a sound');
    expect(lines.some(({ msg }) => String(msg).includes('trying again'))).toBe(true);
    // Telegram holds the last question open. Stopping must not wait for it.
    stopping.abort();
    await polling;
  });

  it('speaks to Telegram as Telegram expects', async () => {
    const { sent, request } = fakeNetwork();
    const client = new TelegramHttpClient('123:abc', request);
    const button = { text: 'Open', url: link };
    const sound = { title: 'Rain', caption: 'Soft', seconds: 120 };
    const file = { name: 'rain.mp3', bytes: Uint8Array.of(1) };
    await client.sendSound({ id: 5, type: 'private' }, { ...sound, file }, button);
    await client.sendText({ id: 6, type: 'group' }, 'Hello', button);
    await client.answerInline('q', [{ ...sound, id: '1', url: 'https://a.test/a.mp3' }]);
    expect(sent.map(({ url }) => url)).toEqual([
      'https://api.telegram.org/bot123:abc/sendAudio',
      'https://api.telegram.org/bot123:abc/sendMessage',
      'https://api.telegram.org/bot123:abc/answerInlineQuery',
    ]);
    // Only private chats can open the studio as a Mini App.
    expect((sent[0]!.init.body as FormData).get('reply_markup')).toContain('web_app');
    expect(sent[1]!.init.body).not.toContain('web_app');
    expect(JSON.parse(sent[2]!.init.body as string).results[0].audio_url).toBe('https://a.test/a.mp3');
  });

  it('never puts its token in an error', async () => {
    const { request } = fakeNetwork({ ok: false, description: 'Unauthorized' }, 401);
    const failing = new TelegramHttpClient('123:abc', request).showWorking({ id: 1, type: 'private' });
    await expect(failing).rejects.toThrow('Telegram refused sendChatAction: Unauthorized');
  });
});
