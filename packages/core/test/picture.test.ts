import { afterEach, describe, expect, it, vi } from 'vitest';
import { compose } from '../src/compose/compose.ts';
import { imagine } from '../src/imagine.ts';
import { listModels } from '../src/models.ts';
import { pictureIdea, withoutPicture, withPicture } from '../src/picture.ts';
import { findPreset } from '../src/presets.ts';
import { Scene } from '../src/scene.ts';
import { decodeScene, encodeScene } from '../src/share.ts';

const scene = findPreset('winter-cabin')!.scene;
const KEPT = `file:${'0a'.repeat(16)}`;

describe('a picture in a scene', () => {
  it('travels in the link, and costs nothing when there is none', () => {
    const pictured = withPicture(scene, 'https://example.com/a.jpg', { description: 'Snow' });
    expect(decodeScene(encodeScene(pictured))).toEqual(pictured);
    expect(encodeScene(withoutPicture(pictured))).toBe(encodeScene(scene));
  });

  it('tells videos from images by the address, unless told', () => {
    const kindOf = (address: string, kind?: 'image' | 'video') =>
      withPicture(scene, address, { kind }).picture.kind;
    expect(kindOf('https://example.com/fire.MP4?x=1')).toBe('video');
    expect(kindOf('https://example.com/fire.gif')).toBe('image');
    expect(kindOf('https://example.com/stream', 'video')).toBe('video');
  });

  it.each(['', 'http://example.com/a.png', 'javascript:alert(1)', 'data:image/png;base64,AA', KEPT])(
    'refuses %j as an address',
    (address) => {
      expect(() => withPicture(scene, address)).toThrow(/https/);
    },
  );

  it('can name a file kept in the browser, and nothing like it', () => {
    expect(Scene.safeParse({ picture: { source: KEPT } }).success).toBe(true);
    for (const source of ['file:///etc/passwd', 'blob:https://x.y/1', 'http://x.y/a.png'])
      expect(Scene.safeParse({ picture: { source } }).success, source).toBe(false);
  });

  it('stays when the sounds change', () => {
    const pictured = withPicture(scene, 'https://example.com/a.jpg');
    const { mode, scene: after } = compose('add owls', pictured);
    expect(mode).toBe('edit');
    expect(after.picture).toEqual(pictured.picture);
  });

  it('suggests words from the scene', () => {
    expect(pictureIdea(scene)).toContain(scene.title);
  });
});

describe('making a picture', () => {
  afterEach(() => vi.unstubAllGlobals());
  const PNG = 'iVBORw0KGgo=';
  const ask = (provider: 'openai' | 'anthropic', kind: 'image' | 'video' = 'image') =>
    imagine(kind, 'snow', { provider, model: 'm', apiKey: 'k', baseUrl: '' });

  it('asks the provider once and gives back the file', async () => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ data: [{ b64_json: PNG }] }),
    );
    vi.stubGlobal('fetch', fetched);
    const { bytes, mime } = await ask('openai');
    expect([mime, bytes[1]]).toEqual(['image/png', 0x50]);
    expect(fetched).toHaveBeenCalledOnce();
    expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toMatchObject({
      model: 'm',
      prompt: 'snow',
    });
  });

  it('says plainly what went wrong, without asking again', async () => {
    const fetched = vi.fn(async () => new Response('{"error":{"message":"no"}}', { status: 401 }));
    vi.stubGlobal('fetch', fetched);
    await expect(ask('openai')).rejects.toThrow(/did not accept this key/);
    expect(fetched).toHaveBeenCalledOnce();
    await expect(ask('anthropic')).rejects.toThrow(/does not make images/);
    await expect(ask('openai', 'video')).rejects.toThrow(/does not make videos/);
  });

  it('lists only models that make the wanted kind', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ data: ['gpt-6', 'gpt-image-2', 'sora-2', 'whisper-1'].map((id) => ({ id })) }),
    );
    const from = async (kind: 'image' | 'video') =>
      (await listModels({ provider: 'openai', apiKey: 'k', baseUrl: '' }, { kind })).map(({ id }) => id);
    expect(await from('image')).toEqual(['gpt-image-2']);
    expect(await from('video')).toEqual(['sora-2']);
  });
});
