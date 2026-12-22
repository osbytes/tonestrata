import { isMinorish, midiToNote, noteToMidi, rootToPitchClass } from '../music.ts';
import { type Layer, ROOTS, type Root, type Scale, type Scene } from '../scene.ts';

const FLAT_MAJORS = new Set(['F', 'Bb', 'Eb', 'Ab', 'C#']);
const FLAT_MINORS = new Set(['D', 'G', 'C', 'F', 'Bb', 'Eb']);
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Moves everything pitched to another root: chords, scales, written notes and drones. */
export function transpose(scene: Scene, root: Root): Scene {
  const up = (rootToPitchClass(root) - rootToPitchClass(scene.root) + 12) % 12;
  if (up === 0) return { ...scene, root };
  const shift = up > 6 ? up - 12 : up;
  const names = (isMinorish(scene.scale) ? FLAT_MINORS : FLAT_MAJORS).has(root) ? FLAT : SHARP;
  const rename = (name: string) => names[(rootToPitchClass(name as Root) + up) % 12]!;
  const moveNote = (note: string) => {
    const midi = noteToMidi(note);
    if (midi === undefined) return note;
    const moved = midiToNote(midi + shift).toLowerCase();
    return /\d$/.test(note) ? moved : moved.replace(/-?\d+$/, '');
  };
  const inCall = (code: string, call: string, change: (text: string) => string) =>
    code.replace(
      new RegExp(`(\\b${call}\\(\\s*)(["'\`])([^"'\`]*)\\2`, 'g'),
      (_all, start: string, quote: string, text: string) => `${start}${quote}${change(text)}${quote}`,
    );
  const moveCode = (code: string) => {
    let result = inCall(code, 'chord', (text) =>
      text.replace(/(?<![\w^#])([A-G][#b]?)/g, (_all, name: string) => rename(name)),
    );
    result = inCall(result, 'scale', (text) =>
      text.replace(
        /(?<![\w:])([A-Ga-g][#b]?)(\d?)(?=:)/g,
        (_all, name: string, octave: string) => `${rename(name[0]!.toUpperCase() + name.slice(1))}${octave}`,
      ),
    );
    return inCall(result, 'note', (text) =>
      text.replace(/(?<![\w#])([a-gA-G](?:#|b|s)?(?:-?\d)?)(?![\w#])/g, (note) => moveNote(note)),
    );
  };
  return {
    ...scene,
    root,
    layers: scene.layers.map((layer): Layer => {
      if (layer.kind === 'drone')
        return { ...layer, notes: layer.notes.map((note) => midiToNote(noteToMidi(note)! + shift)) };
      return layer.kind === 'pattern' ? { ...layer, code: moveCode(layer.code) } : layer;
    }),
  };
}

/** Changes the scale that melodies run through, where a pattern names a single one. */
export function rescale(scene: Scene, scale: Scale): Scene {
  const written = scale.replace(/ /g, ':');
  const names = ROOTS.join('|').replace(/#/g, '\\#');
  return {
    ...scene,
    scale,
    layers: scene.layers.map((layer) =>
      layer.kind === 'pattern'
        ? {
            ...layer,
            code: layer.code.replace(
              new RegExp(`(\\bscale\\(\\s*["'\`](?:${names}|[A-G][#b]?)\\d?):[a-z: ]+(?=["'\`])`, 'g'),
              (_all, start: string) => `${start}:${written}`,
            ),
          }
        : layer,
    ),
  };
}
