import { afterEach, describe, expect, it, vi } from 'vitest';
import { changesBetween } from '../src/compose/changes.ts';
import { compose } from '../src/compose/compose.ts';
import { suggestionsFor } from '../src/compose/suggest.ts';
import { PRESETS } from '../src/presets.ts';
import { layerLabel, type Scene, TEXTURE_GROUPS, TEXTURES } from '../src/scene.ts';
import { createVoiceModel, runVoiceTool, type VoiceEvent, VoiceSession, voiceSession } from '../src/voice.ts';

const start = compose('rain on a tin roof with distant thunder and soft piano').scene;
const layerOf = (scene: Scene, name: string) => scene.layers.find((layer) => layerLabel(layer) === name)!;
const said = (text: string, scene = start) => {
  const result = compose(text, scene);
  return changesBetween(scene, result.scene).map(({ kind, what, how }) => `${kind} ${what} ${how}`.trim());
};

describe('talking about the open scene', () => {
  it.each([
    ['bring the rain closer', 'Rain on a tin roof', 1],
    ['Can you move the thunder further away?', 'Distant thunder', -1],
    ['push the rain into the background', 'Rain on a tin roof', -1],
  ])('%s', (text, name, way) => {
    const { scene, mode } = compose(text, start);
    expect(mode).toBe('edit');
    expect(scene.layers).toHaveLength(start.layers.length);
    const [from, to] = [layerOf(start, name), layerOf(scene, name)];
    expect(Math.sign(to.level - from.level)).toBe(way);
    expect(Math.sign(from.send - to.send)).toBe(way);
  });

  it('sets levels and places by name', () => {
    expect(layerOf(compose('rain at 30%', start).scene, 'Rain on a tin roof').level).toBe(0.3);
    expect(layerOf(compose('bring the piano to the left', start).scene, 'Melody').pan).toBeLessThan(0);
  });

  it('plays one sound on its own without losing the others', () => {
    const { scene } = compose('only the rain', start);
    expect(scene.layers.filter((layer) => !layer.mute).map(layerLabel)).toEqual(['Rain on a tin roof']);
    expect(scene.layers).toHaveLength(start.layers.length);
  });

  it('does several things at once', () => {
    expect(said('move the rain further away, and add owls')).toEqual([
      'added Owls',
      expect.stringContaining('changed Rain'),
    ]);
  });

  it('still takes a tempo for a tempo, and a description for a new scene', () => {
    expect(compose('tempo to 90', start).scene.bpm).toBe(90);
    expect(compose('ocean waves and seagulls', start).mode).toBe('new');
  });

  it('never suggests something it cannot do', () => {
    for (const { id, scene } of PRESETS)
      for (let turn = 0; turn < 3; turn++)
        for (const suggestion of suggestionsFor(scene, turn)) {
          const { mode, scene: after } = compose(suggestion, scene);
          expect(mode, `${id}: ${suggestion}`).toBe('edit');
          expect(changesBetween(scene, after), `${id}: ${suggestion}`).not.toEqual([]);
        }
  });
});

describe('live voice', () => {
  afterEach(() => vi.unstubAllGlobals());

  const hostOf = () => {
    const shown: Scene[] = [];
    return {
      shown,
      scene: () => shown.at(-1) ?? start,
      show: (scene: Scene) => void shown.push(scene),
      control: vi.fn(),
    };
  };

  it('tells the model what changed, and what did not', () => {
    const host = hostOf();
    expect(runVoiceTool('change', '{"request":"add owls"}', host)).toEqual({ changes: ['Added Owls'] });
    expect(runVoiceTool('change', '{"request":"flibbertigibbet"}', host)).toMatchObject({
      not_understood: ['flibbertigibbet'],
    });
    expect(host.shown).toHaveLength(1);
    expect(runVoiceTool('change', 'not json', host)).toHaveProperty('error');
    expect(runVoiceTool('control', '{"action":"undo"}', host)).toEqual({ done: 'undo' });
    expect(host.control).toHaveBeenCalledWith('undo');
  });

  it.each(['openai', 'google', 'xai'] as const)('holds a conversation with %s', async (provider) => {
    const calls: { url: string; headers: Headers }[] = [];
    vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit) => {
      calls.push({ url: String(url), headers: new Headers(init.headers) });
      return Response.json({ value: 'short-lived', name: 'short-lived', expires_at: 1 });
    });
    const sockets: FakeSocket[] = [];
    class FakeSocket {
      readyState = 1;
      sent: string[] = [];
      onopen?: () => void;
      onmessage?: (event: { data: string }) => void;
      constructor(readonly url: string) {
        sockets.push(this);
      }
      send(message: string) {
        this.sent.push(message);
      }
      close() {}
    }
    vi.stubGlobal('WebSocket', FakeSocket);

    const host = hostOf();
    const events: VoiceEvent[] = [];
    const settings = { provider, model: 'voice', apiKey: 'long-lived', baseUrl: '' };
    const session = new VoiceSession(
      await createVoiceModel(settings),
      voiceSession(start, provider),
      host,
      (event) => events.push(event),
    );
    await session.connect();
    // The key itself goes only in a header, and never into the conversation.
    expect(calls[0]!.url).not.toContain('long-lived');
    expect([...calls[0]!.headers.values()].join()).toContain('long-lived');
    const socket = sockets[0]!;
    expect(socket.url).toMatch(/^wss:/);
    socket.onopen!();
    session.hear('AAAA');
    await vi.waitFor(() => expect(socket.sent).toHaveLength(2));
    expect(socket.sent[0]).toContain('write_scene');
    expect(socket.sent.join()).not.toContain('long-lived');

    const from = (message: unknown) => socket.onmessage!({ data: JSON.stringify(message) });
    if (provider === 'google') {
      from({ setupComplete: {} });
      from({ toolCall: { functionCalls: [{ id: 'a', name: 'change', args: { request: 'add owls' } }] } });
    } else {
      from({ type: 'session.updated', session: {} });
      from({
        type: 'response.function_call_arguments.done',
        response_id: 'r',
        item_id: 'i',
        call_id: 'a',
        name: 'change',
        arguments: '{"request":"add owls"}',
      });
      from({ type: 'response.done', response: { id: 'r', status: 'completed' } });
    }
    expect(host.shown.at(-1)!.layers.map(layerLabel)).toContain('Owls');
    await vi.waitFor(() => expect(socket.sent.join()).toContain('Added Owls'));
    expect(events).toContainEqual({ type: 'ready' });
    session.close();
    expect(events.at(-1)).toEqual({ type: 'ended' });
  });
});

describe('several sounds in one request', () => {
  const scene = compose('add owls', compose('rain with thunder').scene).scene;
  const changed = (text: string) =>
    changesBetween(scene, compose(text, scene).scene).map(({ what, how }) => `${what} ${how}`);
  it('changes every sound that is named', () => {
    const quieter = changed('make the owls and the rain quieter');
    expect(quieter).toHaveLength(2);
    expect(quieter.join()).toMatch(/Rain.*Owls/);
    expect(changed('mute the thunder and the rain')).toHaveLength(2);
  });
  it('leaves alone what another word separates', () => {
    expect(changed('make the rain quieter')).toHaveLength(1);
  });
});

describe('the sound groups', () => {
  it('show every texture once', () => {
    const grouped = Object.values(TEXTURE_GROUPS).flat();
    expect([...grouped].sort()).toEqual([...TEXTURES].sort());
  });
  it.each(['owls', 'frogs', 'gulls'])('understands %s', (word) => {
    expect(compose(word).scene.layers.some((layer) => layer.kind === 'texture')).toBe(true);
  });
  it('understands a waltz', () => {
    const { ignored } = compose('a slow piano waltz');
    expect(ignored).toEqual([]);
  });
});
