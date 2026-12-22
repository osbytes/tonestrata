/** Maps Strudel sound names to the synthesis recipes in notes.ts. */

export type Recipe = OscRecipe | ModalRecipe | StringRecipe | DrumRecipe;

interface Envelope {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export interface OscRecipe extends Envelope {
  engine: 'osc';
  wave: 'sine' | 'triangle' | 'saw' | 'square' | 'supersaw' | 'noise' | 'pink' | 'brown' | 'crackle';
  gain: number;
  cutoff?: number;
  /** Filter envelope depth in octaves. */
  sweep?: number;
  sub?: number;
  breath?: number;
  fm?: { ratio: number; index: number; decay: number };
  /** The bright strike of an electric piano: a second, much higher modulator that fades quickly. */
  tine?: { ratio: number; index: number; decay: number };
}

export interface ModalRecipe {
  engine: 'modal';
  /** [frequency ratio, amplitude, seconds to fall 60 dB at middle C] */
  partials: readonly (readonly [number, number, number])[];
  gain: number;
  knock?: number;
  /** How bright the knock is, from 0 dull to 1 a click. */
  knockTone?: number;
  attack?: number;
  /** Seconds the note takes to stop once released. */
  release?: number;
  /** Rotary speaker: turns a second and depth. */
  rotary?: { rate: number; depth: number };
  /** An overdriven amplifier, and the top frequency its speaker passes. */
  amp?: { drive: number; cutoff: number };
  /** Seconds between the notes of a chord, as a hand rolls across them. */
  strum?: number;
  /** Rings after the note ends, like a bell. */
  rings?: boolean;
}

export interface StringRecipe {
  engine: 'string';
  brightness: number;
  sustain: number;
  gain: number;
  strum?: number;
}

export type DrumName =
  'kick' | 'snare' | 'rim' | 'clap' | 'hat' | 'openhat' | 'ride' | 'crash' | 'tom' | 'shaker' | 'brush';
export interface DrumRecipe {
  engine: 'drum';
  drum: DrumName;
  pitch: number;
  gain: number;
}

const pad: Envelope = { attack: 0.5, decay: 0.3, sustain: 0.85, release: 0.9 };
const basic: Envelope = { attack: 0.005, decay: 0.06, sustain: 0.7, release: 0.06 };

/**
 * Harmonics of a string plucked at one point and heard by a pickup at another, both as fractions of its length.
 * Each point silences the harmonics that stand still there, which is most of what tells one instrument from
 * another. `warmth` is the harmonic where the tone starts to roll off.
 */
function pluckedString(options: {
  pluck: number;
  pickup: number;
  warmth: number;
  seconds: number;
  damping: number;
  count: number;
}): ModalRecipe['partials'] {
  const { pluck, pickup, warmth, seconds, damping, count } = options;
  const partials = Array.from({ length: count }, (_, index) => {
    const n = index + 1;
    const amplitude =
      (Math.sin(n * Math.PI * pluck) * Math.sin(n * Math.PI * pickup)) / n / (1 + (n / warmth) ** 2);
    // Stiff strings run slightly sharp in their upper harmonics.
    return [n * Math.sqrt(1 + 0.00012 * n * n), amplitude, seconds / (1 + damping * n ** 1.4)] as const;
  });
  const total = Math.sqrt(partials.reduce((sum, [, amplitude]) => sum + amplitude ** 2, 0));
  return partials.map(([ratio, amplitude, time]) => [ratio, amplitude / total, time] as const);
}

const GUITAR_STRUM = 0.011;

const INSTRUMENTS = {
  sine: { engine: 'osc', wave: 'sine', gain: 0.5, ...basic },
  triangle: { engine: 'osc', wave: 'triangle', gain: 0.5, ...basic },
  sawtooth: { engine: 'osc', wave: 'saw', gain: 0.28, ...basic },
  square: { engine: 'osc', wave: 'square', gain: 0.24, ...basic },
  supersaw: { engine: 'osc', wave: 'supersaw', gain: 0.3, ...basic },
  white: { engine: 'osc', wave: 'noise', gain: 0.2, ...basic },
  pink: { engine: 'osc', wave: 'pink', gain: 0.4, ...basic },
  brown: { engine: 'osc', wave: 'brown', gain: 0.8, ...basic },
  crackle: { engine: 'osc', wave: 'crackle', gain: 0.5, ...basic },
  piano: {
    engine: 'modal',
    gain: 0.42,
    knock: 0.05,
    knockTone: 0.25,
    strum: 0.003,
    partials: [
      [1, 0.75, 7],
      // The second string of each note is a hair out of tune, which gives the slow shimmer.
      [1.0009, 0.4, 5.5],
      [2.001, 0.4, 5],
      [2.0035, 0.2, 4],
      [3.004, 0.3, 3.4],
      [4.01, 0.16, 2.4],
      [5.02, 0.09, 1.6],
      [6.04, 0.06, 1.1],
      [7.06, 0.03, 0.8],
    ],
  },
  epiano: {
    engine: 'osc',
    wave: 'sine',
    gain: 0.5,
    attack: 0.003,
    decay: 4.5,
    sustain: 0,
    release: 0.22,
    fm: { ratio: 1, index: 0.9, decay: 1.1 },
    tine: { ratio: 14, index: 0.22, decay: 0.09 },
  },
  organ: {
    engine: 'modal',
    gain: 0.2,
    attack: 0.012,
    release: 0.09,
    knock: 0.02,
    knockTone: 0.3,
    rotary: { rate: 5.6, depth: 0.16 },
    // Drawbars 16', 8', 5 1/3', 4', 2 2/3' and 2'.
    partials: [
      [0.5, 0.6, 60],
      [1, 1, 60],
      [1.5, 0.45, 60],
      [2, 0.35, 60],
      [3, 0.16, 60],
      [4, 0.1, 60],
    ],
  },
  vibraphone: {
    engine: 'modal',
    gain: 0.45,
    rings: true,
    partials: [
      [1, 1, 5],
      [4, 0.25, 1.6],
      [9.6, 0.05, 0.4],
    ],
  },
  marimba: {
    engine: 'modal',
    gain: 0.65,
    rings: true,
    knock: 0.08,
    partials: [
      [1, 1, 0.9],
      [3.93, 0.28, 0.25],
      [9.2, 0.08, 0.1],
    ],
  },
  kalimba: {
    engine: 'modal',
    gain: 0.6,
    rings: true,
    knock: 0.06,
    partials: [
      [1, 1, 1.8],
      [2.02, 0.1, 0.9],
      [5.4, 0.18, 0.3],
    ],
  },
  bells: {
    engine: 'modal',
    gain: 0.35,
    rings: true,
    partials: [
      [0.5, 0.35, 7],
      [1, 1, 6],
      [1.19, 0.4, 4.5],
      [2, 0.45, 3.6],
      [2.76, 0.25, 2.5],
      [5.4, 0.14, 1.2],
    ],
  },
  musicbox: {
    engine: 'modal',
    gain: 0.45,
    rings: true,
    partials: [
      [1, 1, 2.6],
      [3.01, 0.22, 1.2],
      [6.2, 0.1, 0.5],
    ],
  },
  nylon: { engine: 'string', brightness: 0.42, sustain: 0.55, gain: 1.35, strum: GUITAR_STRUM },
  steel: { engine: 'string', brightness: 0.68, sustain: 0.7, gain: 1.25, strum: GUITAR_STRUM },
  harp: { engine: 'string', brightness: 0.55, sustain: 0.95, gain: 0.8 },
  electricguitar: {
    engine: 'modal',
    gain: 0.4,
    knock: 0.03,
    knockTone: 0.35,
    strum: GUITAR_STRUM,
    partials: pluckedString({ pluck: 0.19, pickup: 0.26, warmth: 9, seconds: 4.5, damping: 0.1, count: 16 }),
  },
  overdrive: {
    engine: 'modal',
    gain: 0.4,
    knock: 0.02,
    knockTone: 0.3,
    strum: 0.006,
    amp: { drive: 7, cutoff: 3400 },
    partials: pluckedString({ pluck: 0.16, pickup: 0.12, warmth: 8, seconds: 6, damping: 0.06, count: 12 }),
  },
  uprightbass: {
    engine: 'modal',
    gain: 0.62,
    attack: 0.006,
    knock: 0.16,
    knockTone: 0.05,
    release: 0.09,
    partials: pluckedString({
      pluck: 0.24,
      pickup: 0.31,
      warmth: 6,
      seconds: 2.3,
      damping: 0.2,
      count: 10,
    }),
  },
  electricbass: {
    engine: 'modal',
    gain: 0.56,
    attack: 0.004,
    knock: 0.1,
    knockTone: 0.09,
    release: 0.07,
    partials: pluckedString({ pluck: 0.2, pickup: 0.17, warmth: 6, seconds: 3, damping: 0.14, count: 14 }),
  },
  slapbass: {
    engine: 'modal',
    gain: 0.5,
    attack: 0.0015,
    knock: 0.22,
    knockTone: 0.45,
    release: 0.05,
    partials: pluckedString({
      pluck: 0.08,
      pickup: 0.13,
      warmth: 11,
      seconds: 2.4,
      damping: 0.09,
      count: 18,
    }),
  },
  synthbass: {
    engine: 'osc',
    wave: 'saw',
    gain: 0.36,
    cutoff: 260,
    sweep: 2.4,
    sub: 0.7,
    ...basic,
    decay: 0.25,
    sustain: 0.55,
  },
  warmpad: { engine: 'osc', wave: 'supersaw', gain: 0.26, cutoff: 1100, ...pad },
  strings: { engine: 'osc', wave: 'supersaw', gain: 0.24, cutoff: 2600, ...pad, attack: 0.28, release: 0.5 },
  choir: { engine: 'osc', wave: 'triangle', gain: 0.42, cutoff: 1300, breath: 0.06, ...pad, attack: 0.35 },
  brass: {
    engine: 'osc',
    wave: 'saw',
    gain: 0.27,
    cutoff: 700,
    sweep: 1.6,
    ...basic,
    attack: 0.05,
    decay: 0.3,
    sustain: 0.75,
    release: 0.12,
  },
  flute: {
    engine: 'osc',
    wave: 'sine',
    gain: 0.45,
    breath: 0.09,
    ...basic,
    attack: 0.06,
    sustain: 0.9,
    release: 0.12,
  },
  lead: {
    engine: 'osc',
    wave: 'square',
    gain: 0.2,
    cutoff: 2400,
    ...basic,
    attack: 0.01,
    sustain: 0.8,
    release: 0.1,
  },
} satisfies Record<string, Recipe>;

type InstrumentName = keyof typeof INSTRUMENTS;

const DRUMS = {
  bd: { engine: 'drum', drum: 'kick', pitch: 48, gain: 0.95 },
  sd: { engine: 'drum', drum: 'snare', pitch: 185, gain: 0.6 },
  rim: { engine: 'drum', drum: 'rim', pitch: 1700, gain: 0.5 },
  cp: { engine: 'drum', drum: 'clap', pitch: 1200, gain: 0.7 },
  hh: { engine: 'drum', drum: 'hat', pitch: 8200, gain: 0.4 },
  oh: { engine: 'drum', drum: 'openhat', pitch: 7600, gain: 0.36 },
  rd: { engine: 'drum', drum: 'ride', pitch: 5200, gain: 0.3 },
  cr: { engine: 'drum', drum: 'crash', pitch: 5600, gain: 0.45 },
  lt: { engine: 'drum', drum: 'tom', pitch: 82, gain: 0.8 },
  mt: { engine: 'drum', drum: 'tom', pitch: 118, gain: 0.75 },
  ht: { engine: 'drum', drum: 'tom', pitch: 165, gain: 0.7 },
  sh: { engine: 'drum', drum: 'shaker', pitch: 6200, gain: 0.35 },
  brush: { engine: 'drum', drum: 'brush', pitch: 2600, gain: 0.5 },
} satisfies Record<string, DrumRecipe>;

/** General MIDI names used by Strudel's soundfonts, matched by the start of the name. */
const GM_PREFIXES: readonly (readonly [string, InstrumentName])[] = [
  ['gm_epiano', 'epiano'],
  ['gm_piano', 'piano'],
  ['gm_harpsichord', 'steel'],
  ['gm_clavinet', 'steel'],
  ['gm_celesta', 'musicbox'],
  ['gm_glockenspiel', 'musicbox'],
  ['gm_music_box', 'musicbox'],
  ['gm_vibraphone', 'vibraphone'],
  ['gm_marimba', 'marimba'],
  ['gm_xylophone', 'marimba'],
  ['gm_tubular_bells', 'bells'],
  ['gm_kalimba', 'kalimba'],
  ['gm_steel_drums', 'kalimba'],
  ['gm_koto', 'nylon'],
  ['gm_sitar', 'steel'],
  ['gm_shamisen', 'nylon'],
  ['gm_banjo', 'steel'],
  ['gm_acoustic_guitar_nylon', 'nylon'],
  ['gm_acoustic_guitar', 'steel'],
  ['gm_electric_guitar', 'electricguitar'],
  ['gm_overdriven_guitar', 'overdrive'],
  ['gm_distortion_guitar', 'overdrive'],
  ['gm_orchestral_harp', 'harp'],
  ['gm_acoustic_bass', 'uprightbass'],
  ['gm_electric_bass', 'electricbass'],
  ['gm_fretless_bass', 'electricbass'],
  ['gm_slap_bass', 'slapbass'],
  ['gm_synth_bass', 'synthbass'],
  ['gm_pad_choir', 'choir'],
  ['gm_pad_bowed', 'strings'],
  ['gm_pad', 'warmpad'],
  ['gm_voice', 'choir'],
  ['gm_choir', 'choir'],
  ['gm_string', 'strings'],
  ['gm_synth_strings', 'strings'],
  ['gm_tremolo_strings', 'strings'],
  ['gm_violin', 'strings'],
  ['gm_viola', 'strings'],
  ['gm_cello', 'strings'],
  ['gm_contrabass', 'uprightbass'],
  ['gm_drawbar_organ', 'organ'],
  ['gm_percussive_organ', 'organ'],
  ['gm_rock_organ', 'organ'],
  ['gm_church_organ', 'organ'],
  ['gm_reed_organ', 'organ'],
  ['gm_accordion', 'organ'],
  ['gm_flute', 'flute'],
  ['gm_recorder', 'flute'],
  ['gm_pan_flute', 'flute'],
  ['gm_shakuhachi', 'flute'],
  ['gm_ocarina', 'flute'],
  ['gm_whistle', 'flute'],
  ['gm_piccolo', 'flute'],
  ['gm_trumpet', 'brass'],
  ['gm_trombone', 'brass'],
  ['gm_french_horn', 'brass'],
  ['gm_brass', 'brass'],
  ['gm_synth_brass', 'brass'],
  ['gm_alto_sax', 'brass'],
  ['gm_tenor_sax', 'brass'],
  ['gm_clarinet', 'lead'],
  ['gm_oboe', 'lead'],
  ['gm_lead', 'lead'],
];

const ALIASES: Record<string, string> = {
  tri: 'triangle',
  saw: 'sawtooth',
  sqr: 'square',
  sin: 'sine',
  noise: 'white',
  kick: 'bd',
  snare: 'sd',
  hat: 'hh',
  clap: 'cp',
  shaker: 'sh',
  cb: 'rim',
  perc: 'rim',
  tb: 'sh',
};

export interface Resolved {
  recipe: Recipe;
  /** False when the name is unknown and a plain triangle stands in for it. */
  known: boolean;
}

const FALLBACK: Resolved = { recipe: INSTRUMENTS.triangle, known: false };
const cache = new Map<string, Resolved>();

export function resolveSound(sound: string): Resolved {
  const cached = cache.get(sound);
  if (cached) return cached;
  const name = ALIASES[sound] ?? sound;
  const table: Record<string, Recipe> = { ...INSTRUMENTS, ...DRUMS };
  const prefix = GM_PREFIXES.find(([start]) => name.startsWith(start));
  const recipe = Object.hasOwn(table, name) ? table[name] : prefix ? INSTRUMENTS[prefix[1]] : undefined;
  const resolved = recipe ? { recipe, known: true } : FALLBACK;
  if (cache.size < 500) cache.set(sound, resolved);
  return resolved;
}

/** Names worth offering in the editor and to language models. */
export const SOUND_NAMES = [
  ...Object.keys(DRUMS),
  'sine',
  'triangle',
  'sawtooth',
  'square',
  'supersaw',
  'piano',
  'gm_epiano1',
  'gm_vibraphone',
  'gm_marimba',
  'gm_kalimba',
  'gm_music_box',
  'gm_tubular_bells',
  'gm_acoustic_guitar_nylon',
  'gm_acoustic_guitar_steel',
  'gm_electric_guitar_clean',
  'gm_overdriven_guitar',
  'gm_orchestral_harp',
  'gm_acoustic_bass',
  'gm_electric_bass_finger',
  'gm_slap_bass_1',
  'gm_synth_bass_1',
  'gm_pad_warm',
  'gm_string_ensemble_1',
  'gm_choir_aahs',
  'gm_drawbar_organ',
  'gm_flute',
  'gm_trumpet',
  'gm_lead_1_square',
];
