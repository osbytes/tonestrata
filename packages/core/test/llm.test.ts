import { afterEach, describe, expect, it, vi } from 'vitest';
import { composeWithModel, type Revision } from '../src/llm.ts';
import { listModels, type ModelSettings } from '../src/models.ts';
import { Scene } from '../src/scene.ts';

const settings: ModelSettings = { provider: 'ollama', model: 'mock', apiKey: '', baseUrl: '' };
const layer = {
  kind: 'texture',
  name: 'Rain',
  sound: 'rain',
  level: 0.6,
  mute: false,
  pan: 0,
  density: 0.5,
  tone: 0.5,
  motion: 0.5,
  reverb: 0.1,
  notes: [] as string[],
  rate: 0,
  code: '',
  rests: [] as number[],
} as const;
const draft = {
  title: 'Mock',
  reply: 'Done.',
  description: 'A mock.',
  bpm: 90,
  root: 'C',
  scale: 'minor',
  space: 0.4,
  drift: 'off',
  evolve: 0,
  sections: [] as { name: string; bars: number }[],
  minutes: 0,
} as const;
const bass = (code: string) => ({ ...layer, kind: 'pattern', name: 'Bass', sound: '', code }) as const;

describe('model composer', () => {
  it('sends a broken pattern back once and uses the fix', async () => {
    const seen: number[] = [];
    const { scene, notes } = await composeWithModel('rain and bass', settings, {
      ask: async (turns, format) => {
        seen.push(turns.length);
        const code = turns.length === 1 ? 'note("c2").wobble()' : 'note("c2")';
        return format.parse({ ...draft, layers: [layer, bass(code)] });
      },
    });
    expect(seen).toEqual([1, 3]);
    expect(notes).toEqual([]);
    expect(scene.layers.map((item) => item.name)).toEqual(['Rain', 'Bass']);
  });

  /** Stands in for a model that answers a request to change a scene. */
  const revising = (change: Partial<Revision>) => ({
    ask: async <T>() =>
      ({ startOver: false, layers: [], remove: [], settings: [], sections: [], reply: '', ...change }) as T,
  });

  it('changes only what the model names, and keeps what it is not told about', async () => {
    const bands = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05];
    const current = Scene.parse({
      bpm: 71,
      session: { minutes: 20 },
      layers: [
        { kind: 'noise', color: 'brown', name: 'Low', bands, drift: 0.2 },
        { kind: 'beat', name: 'Beat', carrier: 300 },
        { kind: 'texture', sound: 'rain' },
        { kind: 'texture', sound: 'rain', pan: 1 },
      ],
    });
    const { scene, mode } = await composeWithModel('a little quieter', settings, {
      current,
      ...revising({
        layers: [
          { ...layer, kind: 'noise', name: 'low', sound: 'brown', level: 0.4, mute: true },
          { ...layer, kind: 'noise', name: 'New', sound: 'brown' },
        ],
        remove: ['Rain 2', 'Nothing here'],
        settings: [{ setting: 'space', value: '0.9' }],
      }),
    });
    expect(mode).toBe('edit');
    expect(scene.layers.map(({ name }) => name)).toEqual(['Low', 'Beat', '', 'New']);
    expect(scene.layers[0]).toMatchObject({ bands, drift: 0.2, level: 0.4, mute: true });
    expect(scene.layers.slice(1, 3)).toEqual(current.layers.slice(1, 3));
    expect(scene).toMatchObject({ bpm: 71, session: { minutes: 20 }, master: { space: 0.9 } });
  });

  it('keeps a part whose new pattern does not run', async () => {
    const current = Scene.parse({ layers: [{ kind: 'pattern', name: 'Bass', code: 'note("c2")' }] });
    const { scene, notes } = await composeWithModel('busier bass', settings, {
      current,
      ...revising({ layers: [bass('note("c2").wobble()')] }),
    });
    expect(scene.layers).toEqual(current.layers);
    expect(notes[0]).toMatch(/stays as it was/);
  });

  it('starts over when the request is for something else', async () => {
    const current = Scene.parse({ layers: [{ kind: 'texture', sound: 'wind' }] });
    const { scene, mode } = await composeWithModel('a busy cafe', settings, {
      current,
      ask: async (turns, format) =>
        format.parse(
          turns[0]!.content.includes('Current scene')
            ? { startOver: true, layers: [], remove: [], settings: [], sections: [], reply: '' }
            : { ...draft, layers: [layer] },
        ),
    });
    expect(mode).toBe('new');
    expect(scene.layers).toHaveLength(1);
    expect(scene.layers[0]).toMatchObject({ sound: 'rain' });
  });

  it('writes the part itself when the model cannot', async () => {
    const { scene, notes } = await composeWithModel('rain and bass', settings, {
      ask: async (_, format) => format.parse({ ...draft, layers: [layer, bass('fetch("x")')] }),
    });
    expect(notes[0]).toMatch(/“Bass” does not run/);
    expect(scene.layers[1]).toMatchObject({ kind: 'pattern', name: 'Bass' });
  });

  it('pulls out-of-range values back in', async () => {
    const { scene } = await composeWithModel('loud', settings, {
      ask: async (_, format) =>
        format.parse({
          ...draft,
          bpm: 9000,
          minutes: -4,
          layers: [{ ...layer, level: 40, pan: -9, sound: 'Heavy Rain' }],
        }),
    });
    expect(scene).toMatchObject({ bpm: 240, session: { minutes: 0 } });
    expect(scene.layers[0]).toMatchObject({ sound: 'rain', level: 1, pan: -1 });
  });
});

describe('requests to providers', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Stands in for a chat server. Each reply is a status and the message, or the error, it sends. */
  const answer = (...replies: { status?: number; content?: string; finish?: string }[]) => {
    const sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit) => {
      sent.push({
        url: String(url),
        headers: new Headers(init.headers),
        body: JSON.parse(String(init.body)),
      });
      const {
        status = 200,
        content = JSON.stringify({ ...draft, layers: [layer] }),
        finish = 'stop',
      } = replies[Math.min(sent.length, replies.length) - 1] ?? {};
      if (status !== 200) return Response.json({ error: { message: content } }, { status });
      return Response.json({
        id: 'x',
        object: 'chat.completion',
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        created: 0,
        model: 'mock',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finish }],
      });
    });
    return sent;
  };

  it('limits a local reply, because small models can loop for ever', async () => {
    const sent = answer({});
    const { scene } = await composeWithModel('rain', settings);
    expect(scene.layers[0]).toMatchObject({ sound: 'rain' });
    expect(sent[0]!.url).toBe('http://localhost:11434/v1/chat/completions');
    expect(sent[0]!.body.max_tokens).toBeGreaterThan(0);
    expect(JSON.stringify(sent[0]!.body.response_format)).toContain('"maxItems"');
  });

  it.each(['groq', 'deepseek', 'openrouter', 'together', 'cerebras', 'mistral'] as const)(
    'sends the key to %s and reads its reply',
    async (provider) => {
      const sent = answer({});
      const { scene } = await composeWithModel('rain', { ...settings, provider, apiKey: 'secret' });
      expect(sent[0]!.headers.get('authorization')).toBe('Bearer secret');
      expect(scene.layers).toHaveLength(1);
    },
  );

  it('reads JSON that comes wrapped in prose', async () => {
    answer({ content: `Here you go:\n\`\`\`json\n${JSON.stringify({ ...draft, layers: [layer] })}\n\`\`\`` });
    expect((await composeWithModel('rain', settings)).scene.layers).toHaveLength(1);
  });

  it('asks in words when a model has no strict formats', async () => {
    const sent = answer({ status: 400, content: 'response_format json_schema is not supported' }, {});
    await composeWithModel('rain', settings);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.body).not.toHaveProperty('response_format');
    expect(JSON.stringify(sent[1]!.body.messages)).toContain('fits this schema');
  });

  it.each([
    [{ finish: 'length', content: '{"title":"Ra' }, /without finishing/],
    [{ status: 401, content: 'no' }, /did not accept this key/],
    [{ status: 404, content: 'no' }, /has no model called mock/],
  ])('says plainly what went wrong: %j', async (reply, message) => {
    answer(reply);
    await expect(composeWithModel('rain', settings)).rejects.toThrow(message);
  });
});

describe('model lists', () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (pages: Record<string, unknown>) =>
    vi.stubGlobal('fetch', async (url: string) => {
      const path = Object.keys(pages).find((end) => url.endsWith(end));
      return path ? Response.json(pages[path]) : new Response('', { status: 401 });
    });
  const from = (provider: ModelSettings['provider']) => listModels({ provider, apiKey: 'k', baseUrl: '' });

  it('puts the newest first and leaves out what cannot write', async () => {
    reply({
      '/models': { data: [{ id: 'gpt-4o', created: 1 }, { id: 'whisper-1' }, { id: 'gpt-6', created: 9 }] },
    });
    expect((await from('openai')).map(({ id }) => id)).toEqual(['gpt-6', 'gpt-4o']);
  });

  it('shows prices per million', async () => {
    const pricing = { prompt: '0.000004', completion: '0.00002' };
    reply({
      '/key': {},
      '/models': { data: [{ id: 'a/b', name: 'B', context_length: 1_000_000, pricing }] },
    });
    expect(await from('openrouter')).toEqual([
      { id: 'a/b', name: 'B', note: '$4 in, $20 out per million · 1M context' },
    ]);
  });

  it('refuses a wrong key even where the list is public', async () => {
    reply({ '/models': { data: [] } });
    await expect(from('openrouter')).rejects.toThrow(/did not accept this key/);
  });

  it('reads Google’s own format', async () => {
    const supportedGenerationMethods = ['generateContent'];
    reply({
      '/models?pageSize=1000': {
        models: [
          { name: 'models/gemini-x', displayName: 'Gemini X', supportedGenerationMethods },
          { name: 'models/embedding', supportedGenerationMethods: ['embedContent'] },
        ],
      },
    });
    expect(await from('google')).toEqual([{ id: 'gemini-x', name: 'Gemini X' }]);
  });
});
