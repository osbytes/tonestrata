import { describe, expect, it } from 'vitest';
import { contrast, inkOn, layerColor } from '../src/cover.ts';
import { Layer, NOISE_COLORS, Scene, TEXTURES, TIMBRES } from '../src/scene.ts';
import { placeInForm } from '../src/sections.ts';

describe('rock colours', () => {
  const layers = [
    ...TEXTURES.map((sound) => ({ kind: 'texture', sound })),
    ...NOISE_COLORS.map((color) => ({ kind: 'noise', color })),
    ...TIMBRES.map((timbre) => ({ kind: 'drone', timbre })),
    { kind: 'beat' },
    ...['Drums', 'Bass', 'Chords', 'Pad', 'Melody'].map((name) => ({ kind: 'pattern', name })),
  ].map((layer) => Layer.parse(layer));

  it('all carry readable text', () => {
    const faint = layers.map(layerColor).filter((color) => contrast(color, inkOn(color)) < 4.5);
    expect(faint).toEqual([]);
  });
});

describe('placeInForm', () => {
  const scene = Scene.parse({
    sections: [
      { name: 'Intro', bars: 2 },
      { name: '', bars: 4 },
    ],
  });
  it('names the section and counts its bars from one', () => {
    expect(placeInForm(scene, 0)).toEqual({ name: 'Intro', bar: 1, bars: 2 });
    expect(placeInForm(scene, 5.5)).toEqual({ name: 'Section 2', bar: 4, bars: 4 });
    expect(placeInForm(scene, 7)).toEqual({ name: 'Intro', bar: 2, bars: 2 });
  });
  it('is nothing without sections', () => {
    expect(placeInForm(Scene.parse({}), 3)).toBeUndefined();
  });
});
