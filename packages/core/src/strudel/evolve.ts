import { Random } from '../dsp/primitives.ts';
import { noteToMidi } from '../music.ts';
import { layerLabel, type Scene } from '../scene.ts';
import type { StrudelHap, StrudelPattern } from './interpret.ts';

/**
 * Varies what a pattern plays, bar by bar, the way a band would: fills, ghost notes, new voicings, a part sitting out.
 * Every choice comes from the scene, the bar and the note, so the same link always plays the same performance.
 */

export const PHRASE_BARS = 4;
const DRUMS = /^(bd|kick|sd|snare|rim|cp|clap|hh|hat|oh|cr|rd|sh|shaker|tb|cb|perc|lt|mt|ht|brush)$/;
const KICK = /^(bd|kick)$/;
const SNARE = /^(sd|snare|rim|cp|clap|brush)$/;
const CYMBAL = /^(hh|hat|rd|sh|shaker|brush|tb)$/;
const LOWEST_VOICED = 45;
const HIGHEST_VOICED = 84;
const DARKEST_CUTOFF = 9000;
/** Bars kept, so that asking for a bar in small steps works it out once. */
const REMEMBERED_BARS = 4;

interface Note {
  /** Position in the bar, 0 to 1. */
  at: number;
  length: number;
  value: Record<string, unknown>;
  midi: number | undefined;
}

export interface EvolveSettings {
  /** 0 to 1 */
  amount: number;
  seed: number;
  /** Set for a loop: choices repeat after this many bars. */
  loopBars?: number;
  /** Whether this part sits out in a bar. */
  sitsOut: (bar: number) => boolean;
}

export function evolvePattern(pattern: StrudelPattern, settings: EvolveSettings): StrudelPattern {
  const remembered = new Map<number, StrudelHap[]>();
  const play = (bar: number, controls?: Record<string, unknown>): StrudelHap[] => {
    const known = remembered.get(bar);
    if (known) return known;
    const notes = pattern
      .queryArc(bar, bar + 1, controls)
      .filter((hap) => hap.hasOnset() && hap.whole)
      .map((hap) => toNote(hap, bar));
    const played = evolveBar(notes, bar, settings).map((note) => toHap(note, bar));
    if (remembered.size >= REMEMBERED_BARS) remembered.delete(remembered.keys().next().value!);
    remembered.set(bar, played);
    return played;
  };
  return {
    queryArc(begin, end, controls) {
      const haps: StrudelHap[] = [];
      for (let bar = Math.floor(begin); bar < end; bar++) {
        for (const hap of play(bar, controls)) {
          const start = hap.whole!.begin.valueOf();
          if (start >= begin && start < end) haps.push(hap);
        }
      }
      return haps;
    },
  };
}

function toNote(hap: StrudelHap, bar: number): Note {
  const { value } = hap;
  const fields = typeof value === 'object' && value !== null ? { ...value } : { note: value };
  const { note } = fields as { note?: unknown };
  const midi = typeof note === 'number' ? note : typeof note === 'string' ? noteToMidi(note) : undefined;
  const start = hap.whole!.begin.valueOf();
  return { at: start - bar, length: hap.whole!.end.valueOf() - start, value: fields, midi };
}

const toHap = ({ at, length, value, midi }: Note, bar: number): StrudelHap => ({
  whole: { begin: bar + at, end: bar + at + length },
  hasOnset: () => true,
  value: midi === undefined ? value : { ...value, note: midi },
});

const soundOf = (note: Note) => (typeof note.value.s === 'string' ? note.value.s.split(':')[0]! : '');
const gainOf = (note: Note) =>
  Number.isFinite(Number(note.value.gain)) ? Number(note.value.gain ?? 0.8) : 0.8;
const withGain = (note: Note, factor: number): Note => ({
  ...note,
  value: { ...note.value, gain: Math.min(1.2, gainOf(note) * factor) },
});
const together = (a: Note, b: Note) => Math.abs(a.at - b.at) < 0.01;

function evolveBar(notes: Note[], bar: number, settings: EvolveSettings): Note[] {
  const { amount, seed, loopBars = Number.POSITIVE_INFINITY, sitsOut } = settings;
  const position = bar % loopBars;
  // The first bars state the idea; changes mean something only after that.
  if (position < 1 || notes.length === 0) return notes;
  if (sitsOut(position)) return [];
  const random = new Random(seed ^ Math.imul(position + 1, 0x9e3779b1));
  const isDrums = notes.filter((note) => DRUMS.test(soundOf(note))).length * 2 > notes.length;
  if (isDrums) return evolveDrums(notes, position, amount, random);

  const pitches = notes.flatMap((note) => (note.midi === undefined ? [] : [note.midi]));
  const isChords = notes.some((note) => notes.filter((other) => together(note, other)).length >= 3);
  const isBass = !isChords && pitches.length > 0 && average(pitches) < 48;
  const played = isChords
    ? evolveChords(notes, amount, random)
    : isBass
      ? evolveBass(notes, amount, random)
      : evolveMelody(notes, amount, random);
  const openness = wave(seed, position / 8, loopBars / 8);
  return played.map((note) =>
    withFilter(withGain(note, 1 + amount * 0.3 * (random.next() - 0.5)), amount, openness, isBass),
  );
}

function evolveDrums(notes: Note[], bar: number, amount: number, random: Random): Note[] {
  const grid = notes.filter((note) => CYMBAL.test(soundOf(note)));
  const kick = notes.find((note) => KICK.test(soundOf(note)));
  const snare = notes.find((note) => SNARE.test(soundOf(note)));
  const result = notes.flatMap((note) => {
    const isCymbal = CYMBAL.test(soundOf(note));
    if (isCymbal && random.next() < amount * 0.12) return [];
    if (KICK.test(soundOf(note)) && note.at > 0.01 && random.next() < amount * 0.12) return [];
    const varied = withGain(note, 1 + amount * 0.4 * (random.next() - 0.5));
    // A quick second hit, inside the time of the first, so it keeps the groove's swing.
    if (isCymbal && random.next() < amount * 0.1) {
      const half = { ...varied, length: varied.length / 2 };
      return [half, withGain({ ...half, at: half.at + half.length }, 0.6)];
    }
    return [varied];
  });
  for (const place of grid) {
    if (notes.some((note) => !CYMBAL.test(soundOf(note)) && together(note, place))) continue;
    const roll = random.next();
    if (kick && roll < amount * 0.09) result.push(withGain({ ...kick, at: place.at }, 0.6));
    else if (snare && roll > 1 - amount * 0.14) result.push(withGain({ ...snare, at: place.at }, 0.3));
  }
  const endsPhrase = bar % PHRASE_BARS === PHRASE_BARS - 1;
  const endsLongPhrase = bar % (PHRASE_BARS * 2) === PHRASE_BARS * 2 - 1;
  if (!snare || !endsPhrase || random.next() > amount * (endsLongPhrase ? 1.6 : 0.6)) return result;

  const from = random.next() < 0.6 ? 0.75 : 0.5;
  const places = grid.filter((note) => note.at >= from - 0.01).map((note) => note.at);
  const hits = places.length >= 2 ? places : [0, 1, 2, 3].map((step) => from + ((1 - from) * step) / 4);
  return [
    ...result.filter((note) => note.at < from - 0.01 || KICK.test(soundOf(note))),
    ...hits.map((at) => withGain({ ...snare, at, length: 1 / 16 }, 0.45 + 0.5 * at)),
  ];
}

/** The same chord with its notes in a different order, now and then with a hit left out. */
function evolveChords(notes: Note[], amount: number, random: Random): Note[] {
  const change = random.next();
  const hits: Note[][] = [];
  for (const note of notes) {
    const hit = hits.find(([first]) => together(first!, note));
    if (hit) hit.push(note);
    else hits.push([note]);
  }
  return hits.flatMap((hit, index) => {
    if (index > 0 && random.next() < amount * 0.12) return [];
    const pitches = hit.flatMap((note) => (note.midi === undefined ? [] : [note.midi]));
    if (pitches.length < 3) return hit;
    const lowest = Math.min(...pitches);
    const highest = Math.max(...pitches);
    return hit.map((note) => {
      if (change < amount * 0.35 && note.midi === lowest && lowest + 12 <= HIGHEST_VOICED)
        return { ...note, midi: lowest + 12 };
      if (change > 1 - amount * 0.35 && note.midi === highest && highest - 12 >= LOWEST_VOICED)
        return { ...note, midi: highest - 12 };
      return note;
    });
  });
}

function evolveBass(notes: Note[], amount: number, random: Random): Note[] {
  return notes.flatMap((note) => {
    if (note.at < 0.01) return [note];
    const roll = random.next();
    if (roll < amount * 0.1) return [];
    if (roll > 1 - amount * 0.12 && note.midi !== undefined && note.midi < 45)
      return [{ ...note, midi: note.midi + 12 }];
    return [note];
  });
}

/** Rests, octave leaps, echoes, and notes borrowed from the same bar, so it stays in key. */
function evolveMelody(notes: Note[], amount: number, random: Random): Note[] {
  const pitches = notes.flatMap((note) => (note.midi === undefined ? [] : [note.midi]));
  return notes.flatMap((note) => {
    const roll = random.next();
    if (roll < amount * 0.18) return [];
    if (roll < amount * 0.45 && pitches.length > 1) return [{ ...note, midi: random.pick(pitches) }];
    if (roll > 1 - amount * 0.1 && note.midi !== undefined && note.midi < 77)
      return [{ ...note, midi: note.midi + 12 }];
    if (roll > 1 - amount * 0.22 && note.length > 0.1) {
      const half = { ...note, length: note.length / 2 };
      return [half, withGain({ ...half, at: half.at + half.length }, 0.65)];
    }
    return [note];
  });
}

/** Opens and closes a filter the pattern already has; without one it only ever darkens the sound a little. */
function withFilter(note: Note, amount: number, openness: number, isBass: boolean): Note {
  const own = Number(note.value.cutoff);
  if (note.value.cutoff !== undefined && Number.isFinite(own)) {
    return { ...note, value: { ...note.value, cutoff: own * 2 ** (amount * 2 * (openness - 0.5)) } };
  }
  if (isBass || openness > 0.5) return note;
  return {
    ...note,
    value: { ...note.value, cutoff: DARKEST_CUTOFF * 2 ** (-amount * 5 * (0.5 - openness)) },
  };
}

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Smooth random movement from 0 to 1, one new value per step. Comes round again after `steps`. */
export function wave(seed: number, position: number, steps = Number.POSITIVE_INFINITY): number {
  const count = Math.max(1, Math.round(steps));
  const wrapped = Number.isFinite(count) ? ((position * count) / steps) % count : position;
  const step = Math.floor(wrapped);
  const fraction = wrapped - step;
  const at = (index: number) =>
    new Random(seed ^ Math.imul((Number.isFinite(count) ? index % count : index) + 7, 0xc2b2ae35)).next();
  return at(step) + (at(step + 1) - at(step)) * fraction * fraction * (3 - 2 * fraction);
}

export function evolveSeed(scene: Scene, name: string): number {
  let hash = scene.seed ^ Math.imul(scene.take, 0x85ebca6b);
  for (const char of name) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return hash >>> 0;
}

/**
 * Which part sits out, and when. Decided for the whole scene, so that two parts never leave together and there is
 * always something to listen to. Returns the layer index, or undefined when everyone plays.
 */
export function sittingOut(scene: Scene, bar: number): number | undefined {
  const phrase = Math.floor(bar / PHRASE_BARS);
  const parts = scene.layers.flatMap((layer, index) =>
    layer.kind === 'pattern' && !layer.mute && layer.evolve > 0 ? [index] : [],
  );
  if (phrase < 1 || parts.length < 3) return undefined;
  const random = new Random(evolveSeed(scene, 'sitting out') ^ Math.imul(phrase, 0x9e3779b1));
  if (random.next() > scene.evolve * 0.45) return undefined;
  const part = random.pick(parts);
  const bars = random.next() < 0.6 ? PHRASE_BARS / 2 : PHRASE_BARS;
  const strength = scene.layers[part]!.evolve;
  return bar % PHRASE_BARS < bars && random.next() < strength ? part : undefined;
}

export const evolveName = (scene: Scene, index: number) => layerLabel(scene.layers[index]!);
