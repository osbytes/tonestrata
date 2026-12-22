import { NOISE_COLORS, SCALES, TEXTURES } from '@tonestrata/core/scene';
import { describe, expect, it } from 'vitest';
import { fuzzySearch } from '../src/studio/fuzzy.ts';

const options = (names: readonly string[]) => names.map((name) => ({ value: name, label: name }));
const find = (names: readonly string[], query: string) =>
  fuzzySearch(options(names), query).map(({ value }) => value);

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
    expect(fuzzySearch(formats, 'sound stems').map(({ value }) => value)).toEqual(['stems']);
    expect(fuzzySearch(formats, 'stems small')).toEqual([]);
  });

  it('finds nothing for nonsense', () => {
    expect(find(TEXTURES, 'qqqqzz')).toEqual([]);
  });
});
