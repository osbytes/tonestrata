import type { Root, Scale } from './scene.ts';

const PITCH_CLASS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const SCALE_STEPS: Record<Scale, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  'major pentatonic': [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  blues: [0, 3, 5, 6, 7, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  'melodic minor': [0, 2, 3, 5, 7, 9, 11],
  'phrygian dominant': [0, 1, 4, 5, 7, 8, 10],
  'whole tone': [0, 2, 4, 6, 8, 10],
  hirajoshi: [0, 2, 3, 7, 8],
};

/** Scales in which the plain pentatonics would clash get their own quiet notes. */
const GENTLE_STEPS: Partial<Record<Scale, number[]>> = {
  locrian: [0, 3, 5, 6, 10],
  'melodic minor': [0, 2, 3, 7, 9],
  'phrygian dominant': [0, 4, 5, 7, 10],
  'whole tone': [0, 2, 4, 6, 8],
  hirajoshi: [0, 2, 3, 7, 8],
};

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** "c#3", "Eb2", "a" (octave 3, as in Strudel). Undefined when the text is not a note. */
export function noteToMidi(note: string): number | undefined {
  const match = /^([a-g])([#bs]*)(-?\d)?$/i.exec(note.trim());
  if (!match) return undefined;
  const [, letter = 'c', accidentals = '', octave = '3'] = match;
  let pitch = PITCH_CLASS[letter.toLowerCase()] ?? 0;
  for (const accidental of accidentals) pitch += accidental === 'b' ? -1 : 1;
  return pitch + (Number(octave) + 1) * 12;
}

export function midiToNote(midi: number): string {
  return `${SHARP_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function rootToPitchClass(root: Root): number {
  return ((noteToMidi(`${root}0`) ?? 12) + 120) % 12;
}

export function scaleSteps(scale: Scale): number[] {
  return SCALE_STEPS[scale];
}

/** The pentatonic closest to a scale: random notes from it never clash. */
export function gentleSteps(scale: Scale): number[] {
  const own = GENTLE_STEPS[scale];
  if (own) return own;
  return SCALE_STEPS[scale].includes(3) ? SCALE_STEPS['minor pentatonic'] : SCALE_STEPS['major pentatonic'];
}

export function isMinorish(scale: Scale): boolean {
  return SCALE_STEPS[scale].includes(3);
}
