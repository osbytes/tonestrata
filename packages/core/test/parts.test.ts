import { describe, expect, it } from 'vitest';
import { compose, partFor } from '../src/compose/compose.ts';
import { PARTS } from '../src/compose/genres.ts';
import { layerLabel, Scene } from '../src/scene.ts';
import { interpret } from '../src/strudel/interpret.ts';

const codeOf = (scene: Scene, part: (typeof PARTS)[number], seed = 1) => {
  const layer = partFor(scene, part, seed);
  if (layer.kind !== 'pattern') throw new Error('A part is a pattern');
  return layer.code;
};

describe('parts written for a scene', () => {
  const quiet = Scene.parse({ root: 'E', scale: 'minor', layers: [{ kind: 'texture', sound: 'rain' }] });

  it.each(PARTS)('writes %s that plays and has a name', (part) => {
    const layer = partFor(quiet, part, 7);
    expect(layerLabel(layer).toLowerCase()).toBe(part);
    expect(() => interpret(codeOf(quiet, part, 7))).not.toThrow();
  });

  it('writes the same part for the same seed', () => {
    expect(codeOf(quiet, 'bass', 3)).toBe(codeOf(quiet, 'bass', 3));
  });

  it('follows the chords that are already there', () => {
    const { scene } = compose('Dm7 G7 Cmaj7 piano chords, no bass');
    const chords = scene.layers.flatMap((layer) => (layer.kind === 'pattern' ? [layer.code] : [])).join('\n');
    const [, progression = 'missing'] = /chord\("([^"]+)"\)/.exec(chords) ?? [];
    expect(codeOf(scene, 'bass')).toContain(progression);
  });
});
