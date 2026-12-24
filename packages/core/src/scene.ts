import * as z from 'zod';
import { findVariant } from './variants.ts';

export const NOISE_COLORS = ['white', 'pink', 'brown', 'blue', 'violet', 'grey', 'green'] as const;
export const TEXTURES = [
  'rain',
  'ocean',
  'wind',
  'leaves',
  'stream',
  'underwater',
  'thunder',
  'fire',
  'birds',
  'crickets',
  'cafe',
  'traffic',
  'train',
  'cabin',
  'fan',
  'vinyl',
  'clock',
  'heartbeat',
  'purr',
  'bowls',
  'chimes',
  'owls',
  'frogs',
  'gulls',
  'cicadas',
  'wolves',
  'whales',
  'drips',
  'washing machine',
  'typing',
  'footsteps',
  'church bells',
  'ship',
] as const;
/** How menus sort the textures. */
export const TEXTURE_GROUPS: Record<string, readonly (typeof TEXTURES)[number][]> = {
  'Weather and water': [
    'rain',
    'thunder',
    'wind',
    'leaves',
    'ocean',
    'stream',
    'underwater',
    'drips',
    'fire',
  ],
  Animals: ['birds', 'owls', 'gulls', 'crickets', 'cicadas', 'frogs', 'wolves', 'whales', 'purr'],
  'People and travel': ['cafe', 'footsteps', 'typing', 'traffic', 'train', 'cabin', 'ship'],
  'Home and bells': [
    'fan',
    'washing machine',
    'vinyl',
    'clock',
    'heartbeat',
    'bowls',
    'chimes',
    'church bells',
  ],
};
export const TIMBRES = ['warm', 'glass', 'choir', 'organ', 'strings', 'sub'] as const;
export const BEAT_MODES = ['binaural', 'monaural', 'isochronic'] as const;
export const DRIFT_MODES = ['off', 'soft', 'hard', 'solo', 'duo', 'trio'] as const;
export const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
export const SCALES = [
  'major',
  'minor',
  'dorian',
  'phrygian',
  'lydian',
  'mixolydian',
  'major pentatonic',
  'minor pentatonic',
  'harmonic minor',
  'blues',
  'locrian',
  'melodic minor',
  'phrygian dominant',
  'whole tone',
  'hirajoshi',
] as const;

const unit = (fallback: number) => z.number().min(0).max(1).default(fallback);

const NOTE_NAME = /^[A-Ga-g](#|b)?[0-8]$/;
/** "10" rings every 10 min, "5~15" at a random gap, "25+5" alternates two gaps. */
export const BELL_PATTERN = /^(\d{1,3}(\.\d+)?)([~+]\d{1,3}(\.\d+)?)?$/;

const layerBase = {
  name: z.string().max(60).default(''),
  /** Perceptual fader: amplitude is level squared, and level 1 is loudness-matched across sources. */
  level: unit(0.6),
  pan: z.number().min(-1).max(1).default(0),
  mute: z.boolean().default(false),
  /** Reverb send. */
  send: unit(0.15),
  /** How strongly the scene-wide drift moves this layer. */
  drift: unit(1),
  /** How strongly the scene's `evolve` changes this layer. */
  evolve: unit(1),
  /** Sections this layer is silent in, by position in the scene's `sections`. */
  rests: z.array(z.number().int().min(0).max(15)).max(16).default([]),
};

export const NoiseLayer = z.object({
  kind: z.literal('noise'),
  ...layerBase,
  color: z.enum(NOISE_COLORS).default('pink'),
  /** One slider per octave band; 0.5 leaves the colour's own spectrum untouched. */
  bands: z.array(z.number().min(0).max(1)).length(10).default(Array(10).fill(0.5)),
});

export const TextureLayer = z.object({
  kind: z.literal('texture'),
  ...layerBase,
  sound: z.enum(TEXTURES).default('rain'),
  /** Which kind of the sound, from variants.ts. Empty is the usual one, and so is one this version does not know. */
  variant: z.string().max(40).default(''),
  density: unit(0.5),
  tone: unit(0.5),
  motion: unit(0.5),
});

export const DroneLayer = z.object({
  kind: z.literal('drone'),
  ...layerBase,
  timbre: z.enum(TIMBRES).default('warm'),
  notes: z.array(z.string().regex(NOTE_NAME)).min(1).max(6).default(['D2', 'A2']),
  tone: unit(0.4),
  motion: unit(0.4),
});

export const BeatLayer = z.object({
  kind: z.literal('beat'),
  ...layerBase,
  mode: z.enum(BEAT_MODES).default('binaural'),
  carrier: z.number().min(40).max(1000).default(200),
  rate: z.number().min(0.5).max(50).default(10),
});

export const PatternLayer = z.object({
  kind: z.literal('pattern'),
  ...layerBase,
  /** A Strudel expression. Interpreted, never eval'd: see strudel/interpret.ts. */
  code: z.string().max(4000).default('note("c3 e3 g3 b3").s("gm_epiano1")'),
});

export const Layer = z.discriminatedUnion('kind', [
  NoiseLayer,
  TextureLayer,
  DroneLayer,
  BeatLayer,
  PatternLayer,
]);

export const Master = z.object({
  level: unit(0.8),
  /** Size of the shared reverb. */
  space: unit(0.5),
  width: z.number().min(0).max(2).default(1),
  /** Tape speed: shifts pitch and tempo together. */
  speed: z.number().min(0.5).max(2).default(1),
  /** dB per octave band. */
  eq: z.array(z.number().min(-18).max(18)).length(10).default(Array(10).fill(0)),
});

export const Drift = z.object({
  mode: z.enum(DRIFT_MODES).default('off'),
  low: z.number().min(0).max(1).default(0.5),
  high: z.number().min(0.5).max(2).default(1.25),
  /** Seconds for one full movement. */
  period: z.number().min(2).max(600).default(40),
});

/** A stretch of the scene. Which sounds play in it is set on each layer, in `rests`. */
export const Section = z.object({
  name: z.string().max(40).default(''),
  bars: z.number().int().min(1).max(64).default(8),
});

export const Session = z.object({
  /** 0 plays until stopped. */
  minutes: z.number().min(0).max(1440).default(0),
  fadeIn: z.number().min(0).max(600).default(2),
  fadeOut: z.number().min(0).max(1800).default(20),
  bell: z.union([z.literal(''), z.string().regex(BELL_PATTERN)]).default(''),
});

export const PICTURE_KINDS = ['image', 'video'] as const;
/** What a picture kept in one browser is called, where its address would be. */
export const KEPT_PICTURE = /^file:[0-9a-f]{32}$/;

/** Something to look at instead of the strata. It never changes the sound. */
export const Picture = z.object({
  kind: z.enum(PICTURE_KINDS).default('image'),
  /** An https address, or `file:` and an id for one kept in a single browser. Empty means there is none. */
  source: z
    .union([z.literal(''), z.string().regex(KEPT_PICTURE), z.url({ protocol: /^https$/ }).max(2000)])
    .default(''),
  /** What it shows, for people who cannot see it. */
  description: z.string().max(300).default(''),
  /** Who made it and under what licence, which open licences ask to be shown. */
  credit: z.string().max(300).default(''),
  /** Where it was found, for the credit to lead to. */
  page: z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(2000)]).default(''),
});

export const Scene = z.object({
  v: z.literal(1).default(1),
  title: z.string().max(80).default('Untitled'),
  description: z.string().max(280).default(''),
  seed: z.number().int().min(0).max(0xffffffff).default(1),
  bpm: z.number().min(20).max(240).default(80),
  root: z.enum(ROOTS).default('D'),
  scale: z.enum(SCALES).default('minor pentatonic'),
  layers: z.array(Layer).max(16).default([]),
  master: Master.default(Master.parse({})),
  drift: Drift.default(Drift.parse({})),
  session: Session.default(Session.parse({})),
  /** How much the scene varies as it plays. 0 repeats patterns exactly as written. */
  evolve: unit(0),
  /** Another number is another performance of the same scene: every random choice comes out differently. */
  take: z.number().int().min(0).max(9999).default(0),
  /** Played in order, then from the top. Empty plays everything throughout. */
  sections: z.array(Section).max(16).default([]),
  picture: Picture.default(Picture.parse({})),
});

export type Scene = z.infer<typeof Scene>;
export type SceneInput = z.input<typeof Scene>;
export type Layer = z.infer<typeof Layer>;
export type LayerInput = z.input<typeof Layer>;
export type LayerKind = Layer['kind'];
export type Drift = z.infer<typeof Drift>;
export type Section = z.infer<typeof Section>;
export type Session = z.infer<typeof Session>;
export type Picture = z.infer<typeof Picture>;
export type PictureKind = Picture['kind'];
export type NoiseLayer = z.infer<typeof NoiseLayer>;
export type TextureLayer = z.infer<typeof TextureLayer>;
export type DroneLayer = z.infer<typeof DroneLayer>;
export type BeatLayer = z.infer<typeof BeatLayer>;
export type PatternLayer = z.infer<typeof PatternLayer>;
export type NoiseColor = (typeof NOISE_COLORS)[number];
export type Texture = (typeof TEXTURES)[number];
export type Timbre = (typeof TIMBRES)[number];
export type DriftMode = (typeof DRIFT_MODES)[number];
export type Root = (typeof ROOTS)[number];
export type Scale = (typeof SCALES)[number];

export function layerLabel(layer: Layer): string {
  if (layer.name) return layer.name;
  switch (layer.kind) {
    case 'noise':
      return `${capitalize(layer.color)} noise`;
    case 'texture':
      return findVariant(layer.sound, layer.variant).label || capitalize(layer.sound);
    case 'drone':
      return `${capitalize(layer.timbre)} drone`;
    case 'beat':
      return `${layer.rate} Hz ${layer.mode}`;
    case 'pattern':
      return 'Pattern';
  }
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
