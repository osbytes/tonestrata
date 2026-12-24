import type { Texture } from './scene.ts';

/**
 * The kinds each sound comes in. A kind is named by what it is saved as; the label is what it is called on its own,
 * when nothing around it says which sound it is a kind of. `usual` names the one that needs no kind: it is saved as
 * an empty string, so scenes from before there were kinds sound as they did.
 */
export const VARIANTS = {
  rain: {
    usual: 'Open air',
    kinds: {
      'tin roof': 'Rain on a tin roof',
      tent: 'Rain on a tent',
      window: 'Rain on a window',
      leaves: 'Rain on leaves',
      puddles: 'Rain in puddles',
      hail: 'Hail',
    },
  },
  ocean: {
    usual: 'Long waves',
    kinds: { breakers: 'Big breakers', pebbles: 'Waves on pebbles', lake: 'Lake shore' },
  },
  wind: {
    usual: 'Open air',
    kinds: { whistling: 'Whistling wind', pines: 'Wind in the pines', gale: 'Gale' },
  },
  leaves: {
    usual: 'Green leaves',
    kinds: { dry: 'Dry leaves', bamboo: 'Bamboo grove', palms: 'Palm leaves' },
  },
  stream: {
    usual: 'Stream',
    kinds: { river: 'Wide river', waterfall: 'Waterfall', fountain: 'Fountain' },
  },
  underwater: {
    usual: 'Open water',
    kinds: { aquarium: 'Aquarium', diver: 'Diver breathing', abyss: 'Deep sea' },
  },
  thunder: {
    usual: 'Passing storm',
    kinds: { distant: 'Distant thunder', close: 'Close thunder', rolling: 'Rolling thunder' },
  },
  fire: {
    usual: 'Campfire',
    kinds: { bonfire: 'Bonfire', stove: 'Wood stove', embers: 'Glowing embers' },
  },
  birds: {
    usual: 'Mixed songbirds',
    kinds: {
      blackbird: 'Blackbird',
      doves: 'Doves',
      cuckoo: 'Cuckoo',
      sparrows: 'Sparrows',
      woodpecker: 'Woodpecker',
    },
  },
  crickets: {
    usual: 'Field crickets',
    kinds: { 'tree crickets': 'Tree crickets', katydids: 'Katydids' },
  },
  cafe: {
    usual: 'Café',
    kinds: {
      restaurant: 'Restaurant',
      crowd: 'Big crowd',
      whispers: 'Whispers',
      playground: 'Children playing',
    },
  },
  traffic: {
    usual: 'Street',
    kinds: { motorway: 'Motorway', 'wet road': 'Cars on a wet road', horns: 'City horns' },
  },
  train: {
    usual: 'Over rail joints',
    kinds: { steam: 'Steam train', underground: 'Underground train', 'high speed': 'High-speed train' },
  },
  cabin: {
    usual: 'Jet',
    kinds: { propeller: 'Propeller plane', car: 'Inside a car', spaceship: 'Spaceship' },
  },
  fan: {
    usual: 'Box fan',
    kinds: {
      ceiling: 'Ceiling fan',
      'air conditioner': 'Air conditioner',
      'hair dryer': 'Hair dryer',
      vacuum: 'Vacuum cleaner',
      fridge: 'Fridge',
    },
  },
  vinyl: {
    usual: 'Record',
    kinds: { shellac: 'Old shellac record', tape: 'Tape hiss', radio: 'Radio static' },
  },
  clock: {
    usual: 'Kitchen clock',
    kinds: { grandfather: 'Grandfather clock', 'pocket watch': 'Pocket watch', metronome: 'Metronome' },
  },
  heartbeat: {
    usual: 'Resting',
    kinds: { stethoscope: 'Heart through a stethoscope', ultrasound: 'Baby’s heartbeat' },
  },
  purr: {
    usual: 'Cat',
    kinds: { kitten: 'Kitten', 'big cat': 'Big cat' },
  },
  bowls: {
    usual: 'Bronze bowls',
    kinds: { crystal: 'Crystal bowls', gong: 'Gong', tingsha: 'Tingsha cymbals' },
  },
  chimes: {
    usual: 'Metal tubes',
    kinds: { bamboo: 'Bamboo chimes', glass: 'Glass chimes', 'sleigh bells': 'Sleigh bells' },
  },
  owls: {
    usual: 'Three owls',
    kinds: { tawny: 'Tawny owl', 'great horned': 'Great horned owl', scops: 'Scops owl' },
  },
  frogs: {
    usual: 'Mixed pond',
    kinds: { bullfrogs: 'Bullfrogs', 'tree frogs': 'Tree frogs', peepers: 'Spring peepers' },
  },
  gulls: {
    usual: 'Harbour gulls',
    kinds: { colony: 'Gull colony', terns: 'Terns' },
  },
  cicadas: {
    usual: 'Swelling',
    kinds: { steady: 'Steady cicadas', evening: 'Evening cicadas' },
  },
  wolves: {
    usual: 'Pack',
    kinds: { lone: 'Lone wolf', coyotes: 'Coyotes', dogs: 'Distant dogs' },
  },
  whales: {
    usual: 'Humpbacks',
    kinds: { blue: 'Blue whale', orcas: 'Orcas', dolphins: 'Dolphins' },
  },
  drips: {
    usual: 'Still water',
    kinds: { bucket: 'Drips in a bucket', gutter: 'Dripping gutter' },
  },
  'washing machine': {
    usual: 'Washing',
    kinds: { dryer: 'Tumble dryer', dishwasher: 'Dishwasher' },
  },
  typing: {
    usual: 'Keyboard',
    kinds: { mechanical: 'Mechanical keyboard', laptop: 'Laptop keys', typewriter: 'Typewriter' },
  },
  footsteps: {
    usual: 'Path',
    kinds: {
      snow: 'Footsteps in snow',
      gravel: 'Footsteps on gravel',
      wood: 'Footsteps on floorboards',
      heels: 'Heels on tiles',
      puddles: 'Footsteps in puddles',
    },
  },
  'church bells': {
    usual: 'Tower bells',
    kinds: { carillon: 'Carillon', temple: 'Temple bell', handbells: 'Handbells' },
  },
  ship: {
    usual: 'Below deck',
    kinds: { ferry: 'Ferry engine', sails: 'Sails', rowing: 'Rowing boat' },
  },
} as const satisfies Record<Texture, { usual: string; kinds: Record<string, string> }>;

/** The kinds a sound has, besides its usual one. */
export type VariantOf<Sound extends Texture> = keyof (typeof VARIANTS)[Sound]['kinds'] & string;

export interface Variant {
  /** What it is saved as. Empty for the usual one. */
  id: string;
  /** What it is called beside the other kinds of its sound. */
  short: string;
  /** What it is called on its own. Empty for the usual one, which goes by the name of its sound. */
  label: string;
}

/** Every kind of a sound, its usual one first. */
export function variantsOf(sound: Texture): readonly Variant[] {
  return KINDS[sound];
}

/** The kind a layer asks for. A kind this version does not know plays as the usual one. */
export function findVariant(sound: Texture, id: string): Variant {
  return KINDS[sound].find((variant) => variant.id === id) ?? KINDS[sound][0]!;
}

/** Every sound with its kinds, one to a line, for people and programs that cannot look at a menu. */
export const soundsInWords = (sounds: readonly Texture[]): string[] =>
  sounds.map(
    (sound) => `${sound}: ${KINDS[sound].map(({ id, short }) => id || `${short} (usual)`).join(', ')}`,
  );

const KINDS = Object.fromEntries(
  Object.entries(VARIANTS).map(([sound, { usual, kinds }]) => [
    sound,
    [
      { id: '', short: usual, label: '' },
      ...Object.entries(kinds).map(([id, label]) => ({
        id,
        short: id.charAt(0).toUpperCase() + id.slice(1),
        label,
      })),
    ],
  ]),
) as unknown as Record<Texture, readonly Variant[]>;
