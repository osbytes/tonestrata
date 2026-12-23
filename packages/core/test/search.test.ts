import { describe, expect, it } from 'vitest';
import { PRESETS } from '../src/presets.ts';
import { Layer, NOISE_COLORS, SCALES, TEXTURES } from '../src/scene.ts';
import { aboutLayer, search, searchPresets } from '../src/search.ts';

const options = (names: readonly string[]) => names.map((name) => ({ value: name, label: name }));
const find = (names: readonly string[], query: string) =>
  search(options(names), query).map(({ value }) => value);

describe('searching a dropdown', () => {
  it('shows everything, in order, before typing', () => {
    expect(find(TEXTURES, '  ')).toEqual([...TEXTURES]);
  });

  it.each([
    [TEXTURES, 'thundr', 'thunder'],
    [TEXTURES, 'strem', 'stream'],
    [NOISE_COLORS, 'vilet', 'violet'],
    [SCALES, 'mixolidian', 'mixolydian'],
  ] as const)('forgives a typo in %#', (names, query, wanted) => {
    expect(names).toContain(wanted);
    expect(find(names, query)[0]).toBe(wanted);
  });

  it('puts what starts with the query first', () => {
    expect(find(['A#', 'C#', 'C', 'F#'], 'c')).toEqual(['C', 'C#']);
    expect(find(['1 bar', '4 bars', '8 bars', '24 bars'], '4')[0]).toBe('4 bars');
  });

  it('needs every word, in any order, and looks at hints', () => {
    const formats = [
      { value: 'mp3', label: 'MP3', hint: 'Small file' },
      { value: 'stems', label: 'Stems', hint: 'One WAV per sound' },
    ];
    expect(search(formats, 'sound stems').map(({ value }) => value)).toEqual(['stems']);
    expect(search(formats, 'stems small')).toEqual([]);
  });

  it('finds names written as one word or as several', () => {
    expect(find(['GPT-4.1 mini', 'Claude Sonnet'], 'gpt4')).toEqual(['GPT-4.1 mini']);
  });

  it('finds nothing for nonsense', () => {
    expect(find(TEXTURES, 'qqqqzz')).toEqual([]);
  });
});

const titles = (query: string) => searchPresets(query).map(({ scene }) => scene.title);

describe('searching the scenes', () => {
  it('shows everything before typing', () => {
    expect(searchPresets(' ')).toEqual(PRESETS);
  });

  it.each([
    ['thudnerstorm', 'Thunderstorm'],
    ['campfrie', 'Campfire'],
    ['harbor', 'Harbour'],
    ['lofi', 'Lo-fi and rain'],
    ['insomnia', 'Deep sleep'],
    ['insom', 'Deep sleep'],
    ['newborn', 'Womb'],
    ['coffee shop', 'Corner café'],
    ['cofee', 'Corner café'],
    ['spaceship', 'Starship'],
    ['rave', 'Warehouse'],
    ['something to help me sleep', 'Deep sleep'],
  ])('finds "%s" near the top', (query, wanted) => {
    expect(titles(query).slice(0, 3)).toContain(wanted);
  });

  it('keeps a short typo from finding nearly everything', () => {
    expect(titles('raon')).toContain('Steady rain');
    expect(titles('raon').length).toBeLessThan(PRESETS.length / 3);
  });

  it('finds every scene by its own name first', () => {
    for (const { scene } of PRESETS) expect(titles(scene.title)[0]).toBe(scene.title);
  });

  it('gives the closest when nothing has everything', () => {
    expect(titles('cozy rainy evening').length).toBeGreaterThan(0);
    expect(titles('cozy rainy evening').length).toBeLessThan(PRESETS.length / 4);
  });

  it('finds nothing for nonsense, or for a sound there is not', () => {
    expect(titles('qqqqzz')).toEqual([]);
    expect(titles('dog barking')).toEqual([]);
  });
});

describe('searching the sounds', () => {
  const sounds = [
    ...TEXTURES.map((sound) => ({
      label: sound,
      about: aboutLayer(Layer.parse({ kind: 'texture', sound })),
    })),
    ...NOISE_COLORS.map((color) => ({
      label: color,
      group: 'Noise',
      about: aboutLayer(Layer.parse({ kind: 'noise', color })),
    })),
  ];
  const labels = (query: string) => search(sounds, query).map(({ label }) => label);

  it.each([
    ['seaside', 'ocean'],
    ['kitten', 'purr'],
    ['oceen', 'ocean'],
    ['campfrie', 'fire'],
    ['highway', 'traffic'],
    ['brown noise', 'brown'],
    ['tinnitus', 'brown'],
  ])('finds "%s" by what it means', (query, wanted) => {
    expect(labels(query)[0]).toBe(wanted);
  });

  it('does not find a word inside another when it is there on its own', () => {
    expect(labels('rain')).toEqual(['rain']);
  });
});
