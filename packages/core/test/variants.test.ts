import { describe, expect, it } from 'vitest';
import { changeInWords, changesBetween } from '../src/compose/changes.ts';
import { compose } from '../src/compose/compose.ts';
import { variantNamed } from '../src/compose/lexicon.ts';
import { renderScene } from '../src/render.ts';
import { type LayerInput, layerLabel, Scene, TEXTURES } from '../src/scene.ts';
import { decodeScene, encodeScene } from '../src/share.ts';
import { findVariant, variantsOf } from '../src/variants.ts';

const EVERY = TEXTURES.flatMap((sound) =>
  variantsOf(sound)
    .slice(1)
    .map(({ id, short, label }) => ({ sound, id, short, label })),
);
const sceneOf = (...layers: LayerInput[]) => Scene.parse({ layers });
const labels = (scene: Scene) => scene.layers.map(layerLabel);
const play = async (sound: (typeof TEXTURES)[number], variant: string, seconds: number) => {
  const { left } = await renderScene(sceneOf({ kind: 'texture', sound, variant, density: 0.8, drift: 0 }), {
    seconds,
    sampleRate: 11_025,
  });
  return left;
};

describe('kinds of a sound', () => {
  it('gives every sound more than one kind, each with a name of its own', () => {
    for (const sound of TEXTURES) expect(variantsOf(sound).length, sound).toBeGreaterThan(2);
    expect(new Set(EVERY.map(({ label }) => label)).size).toBe(EVERY.length);
  });

  it.each(EVERY)('$label is heard, and is not the usual $sound', async ({ sound, id }) => {
    const samples = await play(sound, id, 12);
    expect(samples.every(Number.isFinite)).toBe(true);
    expect(samples.some((sample) => Math.abs(sample) > 0.01)).toBe(true);
    const usual = await play(sound, '', 1);
    expect(samples.slice(0, usual.length)).not.toEqual(usual);
  });

  it('plays a kind this version does not know as the usual one', async () => {
    expect(findVariant('rain', 'on mars').id).toBe('');
    expect(await play('rain', 'on mars', 1)).toEqual(await play('rain', '', 1));
  });

  it('travels in a link, and adds nothing to a link that has none', () => {
    const roof = sceneOf({ kind: 'texture', sound: 'rain', variant: 'tin roof' });
    expect(decodeScene(encodeScene(roof))).toEqual(roof);
    const usual = sceneOf({ kind: 'texture', sound: 'rain' });
    expect(encodeScene(usual).length).toBeLessThan(encodeScene(roof).length);
  });

  it.each(EVERY)('finds $label by its names', ({ sound, id, short, label }) => {
    for (const words of [id, short, label, `the ${label}`]) expect(variantNamed(sound, words)).toBe(id);
  });
});

describe('asking for a kind', () => {
  it.each<[string, string[]]>([
    ['light rain on a tin roof', ['Rain on a tin roof']],
    ['rain and hail', ['Rain', 'Hail']],
    ['birds but no doves', ['Birds']],
    ['cat and dogs', ['Purr', 'Distant dogs']],
    ['grandfather clock and a wood stove', ['Grandfather clock', 'Wood stove']],
  ])('%s', (text, expected) => {
    expect(labels(compose(text).scene)).toEqual(expected);
  });

  const start = compose('rain, birds and a campfire').scene;
  it.each<[string, string[]]>([
    ['change the rain to a tin roof', ['Rain on a tin roof', 'Birds', 'Fire']],
    ['make it a tin roof', ['Rain on a tin roof', 'Birds', 'Fire']],
    ['add hail', ['Rain', 'Birds', 'Fire', 'Hail']],
    ['turn the birds into doves', ['Rain', 'Doves', 'Fire']],
    ['remove the fireplace', ['Rain', 'Birds']],
  ])('%s, in a scene that plays', (text, expected) => {
    expect(labels(compose(text, start).scene)).toEqual(expected);
  });

  it('goes back to the usual one', () => {
    const roof = compose('change the rain to a tin roof', start).scene;
    expect(labels(compose('make the rain normal', roof).scene)).toEqual(labels(start));
  });

  it('says what changed', () => {
    const { scene } = compose('change the rain to a tin roof', start);
    expect(changesBetween(start, scene).map(changeInWords)).toEqual(['Rain on a tin roof was Rain']);
  });
});

describe('naming things', () => {
  const start = compose('rain with soft piano').scene;
  it.each([
    ['rename the melody to Night bells', 'Melody', 'Night bells'],
    ['please call the melody “McCoy’s tune”', 'Melody', 'McCoy’s tune'],
    ['name the rain attic', 'Rain', 'Attic'],
  ])('%s', (text, before, after) => {
    const { scene, mode } = compose(text, start);
    expect(mode).toBe('edit');
    expect(labels(scene)).toEqual(labels(start).map((label) => (label === before ? after : label)));
    expect(changesBetween(start, scene).map(changeInWords)).toEqual([`${after} was ${before}`]);
  });

  it.each(['call this Sunday attic', 'rename it to Sunday attic', 'title the scene Sunday attic'])(
    '%s',
    (text) => {
      expect(compose(text, start).scene.title).toBe('Sunday attic');
    },
  );

  it('says so when nothing goes by that name, and leaves the scene alone', () => {
    const { scene, notes } = compose('rename the tuba to Big one', start);
    expect(scene).toEqual(start);
    expect(notes.join()).toContain('tuba');
    expect(compose('name the drums Big beat', start).scene).toEqual(start);
  });
});
