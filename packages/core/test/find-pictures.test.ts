import { describe, expect, it, vi } from 'vitest';
import { chosenPictures, type FoundPicture, findPictures, pictureSearch } from '../src/find-pictures.ts';
import { withPicture } from '../src/picture.ts';
import { findPreset, PRESETS } from '../src/presets.ts';
import { Scene, TEXTURES } from '../src/scene.ts';
import { decodeScene, encodeScene } from '../src/share.ts';

const page = (title: string, file: Record<string, unknown> = {}, artist = title) => ({
  title: `File:${title}.jpg`,
  videoinfo: [
    {
      mime: 'image/jpeg',
      width: 4000,
      height: 2500,
      thumburl: `https://thumb.wikimedia.org/${title}/1920px-${title}.jpg?utm_source=x`,
      descriptionurl: `https://commons.wikimedia.org/wiki/${title}`,
      extmetadata: {
        Artist: { value: `<a href="//x">${artist}</a> &amp; co` },
        LicenseShortName: { value: 'CC BY-SA 4.0' },
      },
      ...file,
    },
  ],
});
const hand = new Set(
  (['image', 'video'] as const)
    .flatMap((kind) => ['fireplace', 'snow', 'rain'].flatMap((name) => chosenPictures(kind, name)))
    .map(({ credit }) => credit),
);
const commons = (...pages: unknown[]) => Response.json({ query: { pages } });
const busy = () => Response.json({ error: { code: 'cirrussearch-too-busy-error' } });
const openverse = () =>
  Response.json({
    results: [
      {
        title: 'Hut',
        url: 'https://live.staticflickr.com/hut.jpg',
        thumbnail: 'https://api.openverse.org/thumb',
        foreign_landing_url: 'https://flickr.com/hut',
        creator: 'Bo',
        license: 'by-nd',
        license_version: '2.0',
        width: 1024,
        height: 683,
      },
    ],
  });
/** What the libraries gave, without the pictures chosen by hand that come before it. */
const live = (found: FoundPicture[]) => found.filter(({ credit }) => !hand.has(credit));
/** Answers by what the address holds, the first match winning. */
const answering = (answers: Record<string, () => Response>) =>
  vi.fn(async (address: RequestInfo | URL) => {
    const text = decodeURIComponent(String(address)).replaceAll('+', ' ');
    const match = Object.keys(answers).find((part) => text.includes(part));
    return match ? answers[match]!() : new Response('', { status: 500 });
  });

describe('what to look for', () => {
  it('comes from the title, the description and the sounds', () => {
    expect(pictureSearch(findPreset('winter-cabin')!.scene)).toBe('snow, fireplace, clocks, clouds');
    expect(pictureSearch(Scene.parse({ layers: [{ kind: 'texture', sound: 'owls' }] }))).toBe('owls');
  });

  it('leaves out muted sounds, and has something for every scene', () => {
    const muted = Scene.parse({ layers: [{ kind: 'texture', sound: 'owls', mute: true }] });
    expect(pictureSearch(muted)).toBe(pictureSearch(Scene.parse({})));
    for (const { id, scene } of PRESETS) expect(pictureSearch(scene), id).not.toBe('');
  });
});

describe('pictures chosen by hand', () => {
  it('are there for every scene, as images and as videos, without asking anyone', () => {
    const ask = vi.spyOn(globalThis, 'fetch');
    for (const { id, scene } of PRESETS)
      for (const kind of ['image', 'video'] as const)
        expect(chosenPictures(kind, pictureSearch(scene)).length, `${id} ${kind}`).toBeGreaterThan(0);
    for (const sound of TEXTURES)
      for (const kind of ['image', 'video'] as const) {
        const search = pictureSearch(Scene.parse({ layers: [{ kind: 'texture', sound }] }));
        expect(chosenPictures(kind, search).length, `${sound} ${kind}`).toBeGreaterThan(0);
      }
    expect(ask).not.toHaveBeenCalled();
    ask.mockRestore();
  });

  it('take turns between subjects, each once, with a credit and a page', () => {
    const [first, second] = chosenPictures('image', 'snow, whales');
    expect(first).toEqual(chosenPictures('image', 'snow')[0]);
    expect(second).toEqual(chosenPictures('image', 'whales')[0]);
    const found = chosenPictures('image', 'forest, path, mountains, fog');
    expect(new Set(found.map(({ source }) => source)).size).toBe(found.length);
    for (const picture of found) {
      expect(picture.credit).toMatch(/^\S.*, (CC|Public domain)/);
      expect(picture.page).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      expect(withPicture(Scene.parse({}), picture.source, picture).picture.source).toBe(picture.source);
    }
  });

  it('come before what the libraries give, and stand in when they do not answer', async () => {
    const [first] = chosenPictures('image', 'snow');
    const ask = answering({ Category: () => commons(page('Deep snow')) });
    expect((await findPictures('image', 'snow', { ask }))[0]).toEqual(first);
    expect(await findPictures('image', 'snow', { ask: answering({}) })).toEqual(
      chosenPictures('image', 'snow'),
    );
  });
});

describe('finding pictures', () => {
  it('takes turns between subjects, and keeps the credit in the link', async () => {
    const ask = answering({
      'Category:Fireplaces': () => commons(page('Hearth'), page('Stove')),
      'Category:Quality images of snow': () => commons(page('Snow')),
    });
    const found = live(await findPictures('image', 'fireplace, snow', { ask }));
    expect(found.map(({ description }) => description)).toEqual(['Hearth', 'Snow', 'Stove']);
    expect(found[0]).toMatchObject({
      source: 'https://thumb.wikimedia.org/Hearth/1920px-Hearth.jpg',
      preview: 'https://thumb.wikimedia.org/Hearth/500px-Hearth.jpg',
      credit: 'Hearth & co, CC BY-SA 4.0',
    });
    const scene = withPicture(Scene.parse({}), found[0]!.source, found[0]);
    expect(decodeScene(encodeScene(scene))).toEqual(scene);
    expect(scene.picture).not.toHaveProperty('preview');
  });

  it('leaves out what does not suit a screen, has no licence, or is more of the same', async () => {
    const ask = answering({
      Category: () =>
        commons(
          page('Tall', { width: 2500, height: 4000 }),
          page('Scan', { mime: 'image/tiff' }),
          page('Unclear', { extmetadata: {} }),
          { broken: true },
          ...['One', 'Two', 'Three'].map((title) => page(title, {}, 'Ann')),
        ),
    });
    const found = live(await findPictures('image', 'snow', { ask }));
    expect(found.map(({ description }) => description)).toEqual(['One', 'Two']);
  });

  it('takes a video in a form browsers play', async () => {
    const derivative = (height: number, type = 'video/webm; codecs="vp9, opus"') => ({
      src: `https://upload.wikimedia.org/${height}.webm?utm_source=x`,
      type,
      width: height * 2,
      height,
    });
    const video = (title: string, duration: number) =>
      page(title, {
        mime: 'application/ogg',
        duration,
        derivatives: [
          derivative(240),
          derivative(720),
          derivative(1080, 'video/quicktime'),
          derivative(2160),
        ],
      });
    const ask = answering({ 'Videos of rain': () => commons(video('Rain', 20), video('Film', 5000)) });
    const found = live(await findPictures('video', 'rain', { ask }));
    expect(found.map(({ source }) => source)).toEqual(['https://upload.wikimedia.org/720.webm']);
  });

  it('asks Openverse while the search on Commons is too busy', async () => {
    const ask = answering({ 'intitle:winter intitle:hut': busy, 'api.openverse.org': openverse });
    const [found] = await findPictures('image', 'winter hut', { ask });
    expect(found).toMatchObject({ description: 'Hut', credit: 'Bo, CC BY-ND 2.0' });
  });

  it('shows what one subject gives when another fails, and says so when all do', async () => {
    const ask = answering({ 'Category:Fireplaces': () => commons(page('Hearth')) });
    expect(live(await findPictures('image', 'fireplace, snow', { ask }))).toHaveLength(1);
    await expect(findPictures('image', 'otters', { ask })).rejects.toThrow(/did not answer/);
    await expect(findPictures('image', ' , ', { ask })).rejects.toThrow(/what to look for/);
  });

  it('puts files named after the subject first', async () => {
    const ask = answering({ Category: () => commons(page('Village'), page('Deep snow')) });
    const found = live(await findPictures('image', 'snow', { ask }));
    expect(found.map(({ description }) => description)).toEqual(['Deep snow', 'Village']);
  });

  it('stops when told to', async () => {
    const signal = AbortSignal.abort();
    const ask = answering({ Category: () => commons(page('Snow')) });
    await expect(findPictures('image', 'snow', { ask, signal })).rejects.toThrow(/abort/i);
  });
});
