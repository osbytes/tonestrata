import type { Layer, Scene, Section } from './scene.ts';

/** Bars in one time through all sections. 0 when the scene has none. */
export const formBars = (scene: Scene): number =>
  scene.sections.reduce((total, section) => total + section.bars, 0);

/** Index of the section playing at a bar. The sections start again after the last. */
export function sectionAt(scene: Scene, bar: number): number | undefined {
  const total = formBars(scene);
  if (total === 0) return undefined;
  let left = ((bar % total) + total) % total;
  for (const [index, section] of scene.sections.entries()) {
    if (left < section.bars) return index;
    left -= section.bars;
  }
  return scene.sections.length - 1;
}

/** Where a bar falls: the section's name, and the bar within it counted from 1. */
export function placeInForm(
  scene: Scene,
  bar: number,
): { name: string; bar: number; bars: number } | undefined {
  const index = sectionAt(scene, bar);
  if (index === undefined) return undefined;
  const { name, bars } = scene.sections[index]!;
  const before = scene.sections.slice(0, index).reduce((total, section) => total + section.bars, 0);
  return {
    name: name || `Section ${index + 1}`,
    bar: (Math.floor(bar) % formBars(scene)) - before + 1,
    bars,
  };
}

export function playsAt(scene: Scene, layer: Layer, bar: number): boolean {
  if (layer.rests.length === 0) return true;
  const section = sectionAt(scene, bar);
  return section === undefined || !layer.rests.includes(section);
}

/** Takes a section out and renumbers what each sound sits out of. */
export function removeSection(scene: Scene, removed: number): Scene {
  return {
    ...scene,
    sections: scene.sections.filter((_, index) => index !== removed),
    layers: scene.layers.map((layer) => ({
      ...layer,
      rests: layer.rests.flatMap((rest) => (rest === removed ? [] : [rest > removed ? rest - 1 : rest])),
    })),
  };
}

export const withoutSections = (scene: Scene): Scene => ({
  ...scene,
  sections: [],
  layers: scene.layers.map((layer) => ({ ...layer, rests: [] })),
});

export type ArrangementPart = 'song' | 'intro' | 'build' | 'breakdown' | 'outro';

/** Most essential first: the order in which parts come in. */
const ENTRANCES = ['Chords', 'Pad', 'Bass', 'Drums', 'Melody'];
const RHYTHM = ['Drums', 'Bass'];

/**
 * Lays a scene out in sections. Lengths are whole passes of the chord progression, so a section never cuts one short.
 */
export function arrange(scene: Scene, wanted: readonly ArrangementPart[], progressionBars = 4): Scene {
  const wants = (part: ArrangementPart) => wanted.includes(part);
  const whole = wants('song') || wanted.length === 0;
  const patterns = scene.layers.filter((layer) => layer.kind === 'pattern');
  // With a band, the surroundings stay throughout. Without one, the surroundings are the parts.
  const parts = patterns.length >= 2 ? patterns : scene.layers;
  if (parts.length < 2) return scene;
  const place = (layer: Layer) => {
    const index = ENTRANCES.indexOf(layer.name);
    return index < 0 ? ENTRANCES.length : index;
  };
  const ordered = patterns.length >= 2 ? [...parts].sort((a, b) => place(a) - place(b)) : parts;
  const pass = progressionBars > 0 && progressionBars <= 16 ? progressionBars : 4;
  const short = pass < 4 ? pass * Math.ceil(4 / pass) : pass;
  const long = short >= 12 ? short : short * 2;

  const plan: { section: Section; playing: Layer[] }[] = [];
  const add = (name: string, bars: number, playing: Layer[]) =>
    plan.push({ section: { name, bars }, playing });
  if (wants('build')) {
    // At most four steps, so a big band does not take minutes to arrive.
    const steps = Math.min(4, ordered.length);
    for (let step = 1; step < steps; step++)
      add(
        step === 1 ? 'Intro' : `Build ${step - 1}`,
        short,
        ordered.slice(0, Math.ceil((ordered.length * step) / steps)),
      );
  } else if (whole || wants('intro')) add('Intro', short, ordered.slice(0, 1));
  add('Main', long, ordered);
  if (whole || wants('breakdown')) {
    const quiet = ordered.filter((layer) => !RHYTHM.includes(layer.name));
    const calm = quiet.length > 0 && quiet.length < ordered.length ? quiet : ordered.slice(0, 1);
    add('Breakdown', short, calm);
    add('Return', long, ordered);
  }
  if (wants('outro')) add('Outro', short, ordered.slice(0, 1));
  return {
    ...scene,
    sections: plan.map(({ section }) => section),
    layers: scene.layers.map((layer) => ({
      ...layer,
      rests: parts.includes(layer)
        ? plan.flatMap(({ playing }, index) => (playing.includes(layer) ? [] : [index]))
        : [],
    })),
  };
}
