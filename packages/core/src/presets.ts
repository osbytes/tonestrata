import { buildBand, type GenreName, type Part } from './compose/genres.ts';
import { Random } from './dsp/primitives.ts';
import { PRESET_LEVELS } from './preset-levels.generated.ts';
import {
  type DroneLayer,
  type LayerInput,
  type NoiseColor,
  type Root,
  type Scale,
  Scene,
  type SceneInput,
  type Texture,
  type Timbre,
} from './scene.ts';
import { arrange } from './sections.ts';
import { tidyScene } from './share.ts';

export const CATEGORIES = [
  'Places',
  'Weather',
  'Nature',
  'Sleep',
  'Focus',
  'Music',
  'Backing tracks',
  'Meditation',
  'Noise',
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Preset {
  /** Used in links and bot commands, so it never changes once released. */
  id: string;
  category: Category;
  scene: Scene;
}

type Options<K extends LayerInput['kind']> = Omit<
  Partial<Extract<LayerInput, { kind: K }>>,
  'kind' | 'level'
>;

const noise = (color: NoiseColor, level: number, options: Options<'noise'> = {}): LayerInput => ({
  kind: 'noise',
  color,
  level,
  ...options,
});
const texture = (sound: Texture, level: number, options: Options<'texture'> = {}): LayerInput => ({
  kind: 'texture',
  sound,
  level,
  ...options,
});
const drone = (
  timbre: Timbre,
  notes: DroneLayer['notes'],
  level: number,
  options: Options<'drone'> = {},
): LayerInput => ({
  kind: 'drone',
  timbre,
  notes,
  level,
  send: 0.4,
  ...options,
});
const beat = (rate: number, level: number, options: Options<'beat'> = {}): LayerInput => ({
  kind: 'beat',
  rate,
  level,
  drift: 0,
  send: 0,
  ...options,
});
const pattern = (
  name: string,
  code: string,
  level: number,
  options: Options<'pattern'> = {},
): LayerInput => ({ kind: 'pattern', name, code, level, ...options });

function preset(
  id: string,
  category: Category,
  title: string,
  description: string,
  scene: SceneInput,
): Preset {
  const parsed = Scene.parse({ ...scene, title, description, seed: seedOf(id) });
  const level = PRESET_LEVELS[id] ?? 0.8;
  return { id, category, scene: tidyScene({ ...parsed, master: { ...parsed.master, level } }) };
}

function seedOf(id: string): number {
  let hash = 7;
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return hash;
}

interface BandOptions {
  genre: GenreName;
  root: Root;
  scale: Scale;
  bpm: number;
  chords?: string;
  parts?: Part[];
  lead?: string;
  /** Environment behind the band. */
  behind?: LayerInput[];
  space?: number;
  /** Chooses among the genre's variations. */
  variation?: number;
}

function band(options: BandOptions): SceneInput {
  const { genre, root, scale, bpm, chords, parts, lead, behind = [], space = 0.4, variation = 1 } = options;
  const random = new Random(variation * 7919);
  return {
    bpm,
    root,
    scale,
    master: { space },
    layers: [
      ...behind,
      ...buildBand({ genre, root, scale, random, chords: chords?.split(' '), parts, lead }),
    ],
  };
}

/** A track to play along with: the lead part is left out for the player. */
const backing = (options: BandOptions) =>
  band({ ...options, parts: options.parts ?? ['drums', 'bass', 'chords', 'pad'] });

export const PRESETS: readonly Preset[] = [
  // Noise
  preset('white-noise', 'Noise', 'White noise', 'Flat and bright. Covers the widest range of sounds.', {
    layers: [noise('white', 0.7)],
  }),
  preset('pink-noise', 'Noise', 'Pink noise', 'Even across octaves, like steady rain.', {
    layers: [noise('pink', 0.75)],
  }),
  preset('brown-noise', 'Noise', 'Brown noise', 'Deep and soft, like a distant waterfall.', {
    layers: [noise('brown', 0.8)],
  }),
  preset('green-noise', 'Noise', 'Green noise', 'Centred on the middle, like wind through grass.', {
    layers: [noise('green', 0.72)],
  }),
  preset('grey-noise', 'Noise', 'Grey noise', 'Shaped so every pitch seems equally loud.', {
    layers: [noise('grey', 0.7)],
  }),
  preset('blue-noise', 'Noise', 'Blue noise', 'Mostly highs, like a hiss of steam.', {
    layers: [noise('blue', 0.55)],
  }),
  preset('violet-noise', 'Noise', 'Violet noise', 'The very top end. Some people use it for ringing ears.', {
    layers: [noise('violet', 0.5)],
  }),
  preset('drifting-noise', 'Noise', 'Drifting pink', 'Pink noise whose bands slowly rise and fall.', {
    layers: [noise('pink', 0.75)],
    drift: { mode: 'soft', period: 60 },
  }),
  preset(
    'speech-blocker',
    'Noise',
    'Speech blocker',
    'Energy where voices sit, with a faint crowd to blur words.',
    {
      layers: [
        noise('pink', 0.72, { bands: [0.3, 0.35, 0.45, 0.55, 0.65, 0.7, 0.65, 0.5, 0.35, 0.2] }),
        texture('cafe', 0.4, { density: 0.9, tone: 0.45, motion: 0.15 }),
      ],
    },
  ),
  preset(
    'low-rumble-mask',
    'Noise',
    'Upstairs neighbour',
    'Heavy lows that hide footsteps and bass through walls.',
    {
      layers: [
        noise('brown', 0.8, { bands: [0.6, 0.7, 0.68, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05] }),
        drone('sub', ['A1'], 0.3, { motion: 0.15 }),
      ],
    },
  ),

  // Sleep
  preset('deep-sleep', 'Sleep', 'Deep sleep', 'Brown noise and soft rain that fade out after an hour.', {
    layers: [noise('brown', 0.7), texture('rain', 0.45, { density: 0.35, tone: 0.25, motion: 0.2 })],
    session: { minutes: 60, fadeIn: 8, fadeOut: 300 },
  }),
  preset('night-train', 'Sleep', 'Night train', 'A sleeper carriage on a long, straight line.', {
    layers: [
      texture('train', 0.62, { density: 0.35, tone: 0.3, motion: 0.3 }),
      noise('brown', 0.5),
      texture('rain', 0.25, { density: 0.3, tone: 0.3 }),
    ],
  }),
  preset('long-haul', 'Sleep', 'Long haul', 'Cruising altitude, lights off, window seat.', {
    layers: [texture('cabin', 0.75, { density: 0.6, tone: 0.35, motion: 0.15 }), noise('brown', 0.45)],
  }),
  preset(
    'womb',
    'Sleep',
    'Womb',
    'A slow heartbeat through water, for newborns. Keep it quiet and across the room.',
    {
      layers: [
        texture('heartbeat', 0.62, { density: 0.35, tone: 0.3 }),
        texture('underwater', 0.5, { density: 0.08, tone: 0.3 }),
        noise('brown', 0.45),
      ],
    },
  ),
  preset('bedroom-fan', 'Sleep', 'Bedroom fan', 'A box fan on low, all night.', {
    layers: [texture('fan', 0.72, { density: 0.4, tone: 0.4, motion: 0.15 })],
  }),
  preset('cat-on-the-bed', 'Sleep', 'Cat on the bed', 'Purring close by, rain far away.', {
    layers: [texture('purr', 0.85), texture('rain', 0.55, { density: 0.35, tone: 0.3, send: 0.4 })],
  }),
  preset(
    'delta-drift',
    'Sleep',
    'Delta drift',
    'A 2.5 Hz binaural beat under brown noise. Needs headphones.',
    {
      layers: [
        noise('brown', 0.62),
        beat(2.5, 0.38, { carrier: 140 }),
        drone('warm', ['A1', 'E2', 'A2'], 0.4, { tone: 0.15, motion: 0.2 }),
      ],
      session: { minutes: 45, fadeOut: 300 },
    },
  ),
  preset('lullaby-box', 'Sleep', 'Lullaby box', 'A music box winding down over a soft pad.', {
    bpm: 58,
    root: 'F',
    scale: 'major pentatonic',
    master: { space: 0.65 },
    layers: [
      pattern(
        'Music box',
        'n("<[4 2 0 2] [4 4 4 ~] [2 1 0 1] [2 ~ ~ ~]>").scale("F5:major:pentatonic").s("gm_music_box").gain(.35).room(.4)',
        0.55,
        { send: 0.3 },
      ),
      drone('warm', ['F2', 'C3', 'F3'], 0.42, { tone: 0.2 }),
      noise('pink', 0.25),
    ],
    session: { minutes: 30, fadeOut: 240 },
  }),

  preset('laundry-day', 'Sleep', 'Laundry day', 'The washing machine through a wall, turning and turning.', {
    layers: [
      texture('washing machine', 0.72, { density: 0.35, tone: 0.35, motion: 0.05 }),
      noise('brown', 0.4),
    ],
  }),

  // Focus
  preset('night-writer', 'Focus', 'Night writer', 'Somebody else working late, rain on the glass.', {
    layers: [
      texture('typing', 0.45, { tone: 0.35 }),
      texture('rain', 0.5, { variant: 'window', density: 0.4, tone: 0.35 }),
      texture('clock', 0.2, { density: 0.2, tone: 0.3 }),
      noise('brown', 0.35),
    ],
    master: { space: 0.35 },
  }),
  preset('deep-work', 'Focus', 'Deep work', 'Steady, dull and even, so there is nothing to follow.', {
    layers: [
      noise('pink', 0.5, { bands: [0.5, 0.55, 0.55, 0.5, 0.5, 0.45, 0.4, 0.3, 0.2, 0.15] }),
      texture('fan', 0.4, { tone: 0.35, motion: 0.1 }),
      texture('rain', 0.42, { motion: 0.15 }),
    ],
  }),
  preset('corner-cafe', 'Focus', 'Corner café', 'Low chatter, cups, and rain on the window.', {
    layers: [
      texture('cafe', 0.65, { density: 0.55 }),
      texture('rain', 0.4, { variant: 'window', tone: 0.35 }),
      texture('fan', 0.2, { tone: 0.4 }),
    ],
    master: { space: 0.35 },
  }),
  preset('pomodoro', 'Focus', 'Pomodoro', '25 minutes on, 5 off, with a bell between them.', {
    layers: [noise('brown', 0.55), texture('stream', 0.42, { density: 0.4 }), texture('leaves', 0.3)],
    session: { bell: '25+5' },
  }),
  preset('old-library', 'Focus', 'Old library', 'A big quiet room with a clock on the far wall.', {
    layers: [
      texture('fan', 0.55, { tone: 0.3 }),
      texture('cafe', 0.35, { density: 0.12, tone: 0.2, send: 0.5 }),
      texture('clock', 0.34, { density: 0.2, send: 0.5 }),
    ],
    master: { space: 0.8 },
  }),
  preset(
    'alpha-stream',
    'Focus',
    'Alpha stream',
    'A 10 Hz binaural beat beside running water. Needs headphones.',
    {
      layers: [texture('stream', 0.55), beat(10, 0.36), noise('pink', 0.3)],
    },
  ),
  preset('forty-hertz', 'Focus', 'Forty hertz', 'A 40 Hz pulse that works on speakers too.', {
    layers: [
      beat(40, 0.35, { mode: 'isochronic', carrier: 220 }),
      noise('brown', 0.62),
      drone('sub', ['A1'], 0.35),
    ],
  }),
  preset('server-room', 'Focus', 'Server room', 'Racks of fans and a faint electrical hum.', {
    layers: [
      texture('fan', 0.7, { density: 0.8, tone: 0.65, motion: 0.1 }),
      texture('cabin', 0.45, { tone: 0.5, motion: 0.1 }),
      drone('organ', ['B1', 'B2'], 0.22, { motion: 0.05, send: 0.1 }),
    ],
  }),

  preset('typing-pool', 'Focus', 'Typing pool', 'Typewriters, a ceiling fan, and a deadline in 1962.', {
    layers: [
      texture('typing', 0.5, { variant: 'typewriter', density: 0.55 }),
      texture('fan', 0.45, { variant: 'ceiling', density: 0.35 }),
      texture('clock', 0.22, { variant: 'grandfather', density: 0.25, send: 0.4 }),
    ],
    master: { space: 0.4 },
  }),

  // Weather
  preset('steady-rain', 'Weather', 'Steady rain', 'An afternoon that never quite clears.', {
    layers: [texture('rain', 0.75, { density: 0.55 })],
  }),
  preset('tin-roof', 'Weather', 'Tin roof', 'Fat drops on metal, close overhead.', {
    layers: [
      texture('rain', 0.7, { variant: 'tin roof', density: 0.7 }),
      texture('drips', 0.45, { variant: 'gutter', density: 0.6 }),
    ],
  }),
  preset('thunderstorm', 'Weather', 'Thunderstorm', 'Heavy rain with thunder rolling in from a mile away.', {
    layers: [
      texture('rain', 0.72, { density: 0.85, tone: 0.45 }),
      texture('thunder', 0.7, { density: 0.5 }),
      texture('wind', 0.38, { tone: 0.35, motion: 0.7 }),
    ],
  }),
  preset(
    'storm-passing',
    'Weather',
    'Storm passing',
    'Thunder on the horizon, drips from the trees, birds coming back.',
    {
      layers: [
        texture('rain', 0.42, { density: 0.18 }),
        texture('thunder', 0.42, { density: 0.3, tone: 0.2, send: 0.5 }),
        texture('birds', 0.4, { density: 0.3 }),
        texture('leaves', 0.3),
      ],
      master: { space: 0.7 },
    },
  ),
  preset('blizzard', 'Weather', 'Blizzard', 'Wind howling around a hut that is holding up fine.', {
    layers: [
      texture('wind', 0.72, { variant: 'whistling', density: 0.8, tone: 0.55, motion: 0.9 }),
      noise('brown', 0.45),
      texture('fire', 0.35, { variant: 'stove', density: 0.4 }),
    ],
  }),
  preset('breeze', 'Weather', 'Breeze', 'Warm air through tall trees.', {
    layers: [texture('leaves', 0.65, { motion: 0.7 }), texture('wind', 0.35, { tone: 0.6, motion: 0.6 })],
  }),

  preset('snow-walk', 'Weather', 'Walk in the snow', 'Boots breaking a crust of snow, and little else.', {
    layers: [
      texture('footsteps', 0.6, { variant: 'snow', density: 0.32, tone: 0.4, motion: 0.85 }),
      texture('wind', 0.45, { tone: 0.4, motion: 0.5 }),
      noise('pink', 0.15),
    ],
  }),

  // Nature
  preset('ocean-shore', 'Nature', 'Ocean shore', 'Long waves on sand.', {
    layers: [texture('ocean', 0.78), texture('wind', 0.2, { tone: 0.6 })],
  }),
  preset('mountain-stream', 'Nature', 'Mountain stream', 'Cold water over stones.', {
    layers: [
      texture('stream', 0.7, { density: 0.6, tone: 0.6 }),
      texture('birds', 0.3, { density: 0.2, send: 0.4 }),
    ],
  }),
  preset('waterfall', 'Nature', 'Waterfall', 'Standing close enough to feel the spray.', {
    layers: [
      texture('stream', 0.75, { variant: 'waterfall', density: 0.8, tone: 0.55 }),
      noise('brown', 0.4),
    ],
  }),
  preset('dawn-chorus', 'Nature', 'Dawn chorus', 'Every bird in the wood at five in the morning.', {
    layers: [
      texture('birds', 0.68, { density: 0.8 }),
      texture('leaves', 0.32),
      texture('stream', 0.25, { density: 0.3 }),
    ],
    master: { space: 0.6 },
  }),
  preset('deep-forest', 'Nature', 'Deep forest', 'Leaves, a few birds, and water somewhere below.', {
    layers: [
      texture('leaves', 0.55, { motion: 0.65 }),
      texture('birds', 0.45, { density: 0.3, send: 0.4 }),
      texture('stream', 0.3, { density: 0.3, send: 0.3 }),
    ],
    master: { space: 0.65 },
  }),
  preset('rainforest', 'Nature', 'Rainforest', 'Dripping canopy, insects and unseen birds.', {
    layers: [
      texture('rain', 0.48, { density: 0.3, tone: 0.4 }),
      texture('crickets', 0.45, { density: 0.75, tone: 0.65 }),
      texture('birds', 0.5, { density: 0.65, tone: 0.3, send: 0.35 }),
      texture('leaves', 0.3),
    ],
    master: { space: 0.6 },
  }),
  preset('summer-night', 'Nature', 'Summer night', 'Crickets in the long grass.', {
    layers: [texture('crickets', 0.62), texture('leaves', 0.28, { tone: 0.3 }), noise('brown', 0.25)],
  }),
  preset('under-the-sea', 'Nature', 'Under the sea', 'Pressure, bubbles and slow currents.', {
    layers: [texture('underwater', 0.75), drone('warm', ['D2', 'A2'], 0.35, { tone: 0.15, motion: 0.6 })],
    master: { space: 0.75 },
  }),

  preset('owl-wood', 'Nature', 'Owls after dark', 'Two owls talking across a wood, with crickets below.', {
    layers: [
      texture('owls', 0.6, { send: 0.45 }),
      texture('crickets', 0.38, { density: 0.35, tone: 0.4 }),
      texture('leaves', 0.35, { tone: 0.3 }),
    ],
    master: { space: 0.75 },
  }),
  preset('frog-pond', 'Nature', 'Frog pond', 'Croaks and peeps from the reeds after rain.', {
    layers: [
      texture('frogs', 0.65),
      texture('crickets', 0.35, { density: 0.4 }),
      texture('stream', 0.32, { density: 0.12, tone: 0.35 }),
    ],
    master: { space: 0.5 },
  }),
  preset('cicada-noon', 'Nature', 'Cicada noon', 'Too hot to move, and every tree is buzzing.', {
    layers: [
      texture('cicadas', 0.55, { density: 0.7 }),
      texture('leaves', 0.35, { tone: 0.4 }),
      texture('birds', 0.25, { density: 0.12, send: 0.4 }),
    ],
  }),
  preset('wolf-moon', 'Nature', 'Wolf moon', 'A pack on the far ridge, and wind over snow.', {
    layers: [
      texture('wolves', 0.55, { send: 0.6 }),
      texture('wind', 0.5, { tone: 0.35, motion: 0.6 }),
      noise('brown', 0.3),
    ],
    master: { space: 0.9 },
  }),
  preset('whale-song', 'Nature', 'Whale song', 'Humpbacks calling through a mile of dark water.', {
    layers: [
      texture('whales', 0.65, { send: 0.55 }),
      texture('underwater', 0.45, { density: 0.15, tone: 0.3 }),
      drone('sub', ['D1', 'D2'], 0.3),
    ],
    master: { space: 0.95 },
  }),

  // Places
  preset('back-seat', 'Places', 'Back seat', 'Nearly home, rain on the window, somebody else driving.', {
    layers: [
      texture('cabin', 0.65, { variant: 'car', tone: 0.35 }),
      texture('rain', 0.4, { variant: 'window', density: 0.4 }),
      texture('traffic', 0.25, { variant: 'wet road', density: 0.3, send: 0.3 }),
    ],
    master: { space: 0.3 },
  }),
  preset(
    'hillside-temple',
    'Places',
    'Hillside temple',
    'Bamboo in the wind, a fountain, and one great bell.',
    {
      layers: [
        texture('leaves', 0.5, { variant: 'bamboo' }),
        texture('stream', 0.32, { variant: 'fountain', density: 0.4 }),
        texture('church bells', 0.4, { variant: 'temple', density: 0.3, send: 0.5 }),
        texture('birds', 0.25, { variant: 'cuckoo', density: 0.25, send: 0.4 }),
      ],
      master: { space: 0.7 },
    },
  ),
  preset('sleigh-ride', 'Places', 'Sleigh ride', 'Bells at a trot, pines on both sides, snow all round.', {
    bpm: 92,
    layers: [
      texture('chimes', 0.42, { variant: 'sleigh bells', density: 0.45, tone: 0.4 }),
      texture('wind', 0.45, { variant: 'pines', tone: 0.4 }),
      texture('footsteps', 0.25, { variant: 'snow', density: 0.5 }),
    ],
    master: { space: 0.5 },
  }),
  preset('seaside-pier', 'Places', 'Seaside pier', 'Gulls after somebody’s chips, waves under the boards.', {
    layers: [
      texture('ocean', 0.6),
      texture('gulls', 0.45),
      texture('cafe', 0.28, { density: 0.3, tone: 0.4 }),
      texture('footsteps', 0.25, { density: 0.3, tone: 0.3, motion: 0.1 }),
    ],
  }),
  preset('below-deck', 'Places', 'Below deck', 'A hammock on an old ship, timbers creaking as she rolls.', {
    layers: [
      texture('ship', 0.7),
      texture('ocean', 0.35, { tone: 0.2, density: 0.4 }),
      texture('wind', 0.25, { tone: 0.3 }),
    ],
    master: { space: 0.35 },
  }),
  preset(
    'village-sunday',
    'Places',
    'Village Sunday',
    'Church bells over the rooftops, birds in the hedge.',
    {
      layers: [
        texture('church bells', 0.55, { motion: 0.8, density: 0.6, send: 0.5 }),
        texture('birds', 0.4, { density: 0.35 }),
        texture('footsteps', 0.28, { density: 0.35 }),
        texture('leaves', 0.25),
      ],
      master: { space: 0.7 },
    },
  ),
  preset('limestone-cave', 'Places', 'Limestone cave', 'Drops falling into a pool you cannot see.', {
    layers: [
      texture('drips', 0.6, { density: 0.45, motion: 0.8, send: 0.8 }),
      texture('stream', 0.22, { density: 0.1, tone: 0.3, send: 0.6 }),
      drone('sub', ['C2'], 0.3),
      noise('brown', 0.25),
    ],
    master: { space: 1 },
  }),
  preset('campfire', 'Places', 'Campfire', 'Logs settling, crickets beyond the light.', {
    layers: [
      texture('fire', 0.72),
      texture('crickets', 0.35, { density: 0.4 }),
      texture('wind', 0.2, { tone: 0.3 }),
    ],
  }),
  preset(
    'winter-cabin',
    'Places',
    'Winter cabin',
    'Fire in the grate, snow wind outside, clock on the shelf.',
    {
      layers: [
        texture('fire', 0.65),
        texture('wind', 0.42, { tone: 0.35, motion: 0.75 }),
        texture('clock', 0.24, { density: 0.2, tone: 0.3 }),
      ],
    },
  ),
  preset('city-window', 'Places', 'City window', 'Traffic several floors down, after midnight.', {
    layers: [
      texture('traffic', 0.6, { density: 0.35, tone: 0.35 }),
      noise('brown', 0.4),
      texture('rain', 0.3, { density: 0.3 }),
    ],
  }),
  preset('starship', 'Places', 'Starship', 'Engine core two decks below.', {
    layers: [
      texture('cabin', 0.6, { density: 0.8, tone: 0.3, motion: 0.2 }),
      drone('sub', ['D1', 'D2'], 0.5),
      drone('glass', ['A3', 'E4'], 0.28, { motion: 0.7, send: 0.7 }),
      noise('brown', 0.42),
    ],
    master: { space: 0.85 },
  }),
  preset('sea-cave', 'Places', 'Sea cave', 'Swell booming in the dark, drips from the roof.', {
    layers: [
      texture('ocean', 0.6, { tone: 0.25, send: 0.6 }),
      texture('stream', 0.32, { density: 0.08, send: 0.8 }),
      drone('sub', ['D2'], 0.35),
    ],
    master: { space: 0.95 },
  }),
  preset('harbour', 'Places', 'Harbour', 'Hulls knocking, water slapping, wind in the lines.', {
    layers: [
      texture('ocean', 0.5, { density: 0.35 }),
      texture('underwater', 0.35, { density: 0.35 }),
      texture('wind', 0.38, { tone: 0.65 }),
      texture('chimes', 0.22, { density: 0.15, tone: 0.3 }),
    ],
  }),
  preset('haunted-house', 'Places', 'Haunted house', 'Something is upstairs.', {
    layers: [
      texture('wind', 0.55, { tone: 0.3, motion: 0.95 }),
      drone('strings', ['D2', 'Eb3', 'A3'], 0.38, { tone: 0.25, motion: 0.8, send: 0.7 }),
      texture('clock', 0.3, { density: 0.1, send: 0.6 }),
      texture('heartbeat', 0.35, { density: 0.3 }),
      texture('thunder', 0.35, { density: 0.2 }),
    ],
    master: { space: 0.9 },
  }),
  preset('tavern', 'Places', 'Tavern', 'Voices, a good fire, and someone with a lute.', {
    bpm: 96,
    root: 'D',
    scale: 'dorian',
    master: { space: 0.45 },
    layers: [
      texture('cafe', 0.52, { tone: 0.35 }),
      texture('fire', 0.45),
      pattern(
        'Lute',
        'n("<[0 2 4 6] [7 6 4 2] [3 5 7 5] [4 2 1 0]>").scale("D4:dorian").s("gm_acoustic_guitar_nylon").degradeBy(.1).gain(.4).room(.3)',
        0.5,
      ),
    ],
  }),

  // Meditation
  preset('singing-bowls', 'Meditation', 'Singing bowls', 'Bronze bowls, struck and left to ring.', {
    layers: [texture('bowls', 0.72, { density: 0.35 })],
    master: { space: 0.85 },
  }),
  preset('temple-garden', 'Meditation', 'Temple garden', 'Bowls, chimes and a bamboo fountain.', {
    layers: [
      texture('bowls', 0.55, { density: 0.25 }),
      texture('chimes', 0.35, { density: 0.25 }),
      texture('stream', 0.35, { density: 0.25 }),
      texture('birds', 0.25, { density: 0.15 }),
    ],
    master: { space: 0.75 },
  }),
  preset(
    'sit-twenty',
    'Meditation',
    'Twenty-minute sit',
    'A quiet drone with a bell every five minutes, then silence.',
    {
      layers: [drone('warm', ['C2', 'G2', 'C3'], 0.55, { tone: 0.25, motion: 0.3 }), noise('brown', 0.35)],
      session: { minutes: 20, bell: '5', fadeIn: 10, fadeOut: 30 },
      master: { space: 0.7 },
    },
  ),
  preset(
    'theta-temple',
    'Meditation',
    'Theta temple',
    'A 6 Hz binaural beat within slow voices. Needs headphones.',
    {
      layers: [
        beat(6, 0.36, { carrier: 180 }),
        drone('choir', ['D3', 'A3', 'D4'], 0.45, { tone: 0.3, send: 0.6 }),
        texture('bowls', 0.35, { density: 0.2 }),
      ],
      master: { space: 0.9 },
    },
  ),
  preset('cathedral', 'Meditation', 'Cathedral', 'Choir and organ holding one long chord.', {
    layers: [
      drone('choir', ['D3', 'A3', 'D4', 'F#4'], 0.55, { send: 0.7 }),
      drone('organ', ['D2', 'A2'], 0.38, { send: 0.5 }),
    ],
    master: { space: 1 },
  }),
  preset('shifting-drone', 'Meditation', 'Shifting drone', 'Three drones trading places over a minute.', {
    layers: [
      drone('warm', ['E2', 'B2'], 0.55),
      drone('strings', ['G3', 'B3'], 0.42, { tone: 0.35 }),
      drone('glass', ['F#4', 'B4'], 0.35, { send: 0.6 }),
    ],
    drift: { mode: 'solo', low: 0.35, high: 1.25, period: 60 },
    master: { space: 0.85 },
  }),
  preset('wind-chimes', 'Meditation', 'Wind chimes', 'A porch, a light wind, nowhere to be.', {
    layers: [
      texture('chimes', 0.6, { density: 0.45 }),
      texture('wind', 0.35, { tone: 0.5 }),
      texture('birds', 0.25, { density: 0.2 }),
    ],
    master: { space: 0.55 },
  }),

  // Music
  preset(
    'lofi-long-night',
    'Music',
    'Lo-fi, long night',
    'Lo-fi beats that build, break down and never play a bar quite the same way.',
    {
      ...arrange(
        Scene.parse(
          band({
            genre: 'lofi',
            root: 'A',
            scale: 'minor',
            bpm: 78,
            behind: [texture('rain', 0.36), texture('vinyl', 0.4)],
            variation: 3,
          }),
        ),
        ['song'],
      ),
      evolve: 0.65,
    },
  ),
  preset(
    'living-weather',
    'Weather',
    'Living weather',
    'Rain, wind and far thunder that keep changing their minds.',
    {
      evolve: 0.8,
      layers: [texture('rain', 0.6), texture('wind', 0.45), texture('thunder', 0.5), texture('leaves', 0.35)],
    },
  ),
  preset(
    'lofi-rain',
    'Music',
    'Lo-fi and rain',
    'Dusty keys, lazy drums, wet window.',
    band({
      genre: 'lofi',
      root: 'D',
      scale: 'minor',
      bpm: 76,
      behind: [texture('rain', 0.42), texture('vinyl', 0.42)],
    }),
  ),
  preset(
    'last-waltz',
    'Music',
    'Last waltz',
    'Piano, strings and a flute, three beats at a time.',
    band({ genre: 'waltz', root: 'F', scale: 'major', bpm: 128, space: 0.5 }),
  ),
  preset(
    'lofi-sunday',
    'Music',
    'Sunday lo-fi',
    'The same record player, better weather.',
    band({
      genre: 'lofi',
      root: 'F',
      scale: 'major',
      bpm: 72,
      lead: 'gm_kalimba',
      behind: [texture('vinyl', 0.45), texture('birds', 0.25, { density: 0.25 })],
      variation: 4,
    }),
  ),
  preset(
    'ambient-tide',
    'Music',
    'Ambient tide',
    'Slow chords over slow waves.',
    band({
      genre: 'ambient',
      root: 'E',
      scale: 'major pentatonic',
      bpm: 60,
      space: 0.9,
      behind: [texture('ocean', 0.45)],
    }),
  ),
  preset(
    'ambient-glass',
    'Music',
    'Glasshouse',
    'Kalimba falling at random into a long reverb.',
    band({
      genre: 'ambient',
      root: 'A',
      scale: 'minor pentatonic',
      bpm: 64,
      space: 0.95,
      lead: 'gm_celesta',
      behind: [drone('glass', ['A3', 'E4'], 0.3)],
      variation: 3,
    }),
  ),
  preset(
    'midnight-jazz',
    'Music',
    'Midnight jazz',
    'A trio in a small club, nearly closing.',
    band({
      genre: 'jazz',
      root: 'C',
      scale: 'dorian',
      bpm: 112,
      behind: [texture('cafe', 0.35, { density: 0.3 })],
    }),
  ),
  preset(
    'bossa-terrace',
    'Music',
    'Bossa terrace',
    'Nylon guitar and flute by the sea.',
    band({ genre: 'bossa', root: 'D', scale: 'major', bpm: 124, behind: [texture('ocean', 0.3)] }),
  ),
  preset(
    'night-drive',
    'Music',
    'Night drive',
    'Neon arpeggios on an empty motorway.',
    band({ genre: 'synthwave', root: 'A', scale: 'minor', bpm: 96, space: 0.5 }),
  ),
  preset(
    'deep-house',
    'Music',
    'Deep house',
    'Four on the floor, warm chords.',
    band({ genre: 'house', root: 'G', scale: 'minor', bpm: 122 }),
  ),
  preset(
    'warehouse',
    'Music',
    'Warehouse',
    'Techno with the lights off.',
    band({ genre: 'techno', root: 'F', scale: 'phrygian', bpm: 130, space: 0.6 }),
  ),
  preset(
    'string-quartet',
    'Music',
    'Chamber music',
    'Gentle broken chords for strings and piano.',
    band({ genre: 'classical', root: 'G', scale: 'major', bpm: 84, space: 0.6 }),
  ),
  preset(
    'trailer',
    'Music',
    'Rising action',
    'Low drums and wide strings.',
    band({ genre: 'cinematic', root: 'D', scale: 'minor', bpm: 72, space: 0.8 }),
  ),
  preset(
    'liquid-dnb',
    'Music',
    'Liquid',
    'Fast drums under slow pads.',
    band({ genre: 'dnb', root: 'F', scale: 'minor', bpm: 172, space: 0.55 }),
  ),
  preset('phase-piano', 'Music', 'Phase piano', 'Two pianos play one figure at slightly different speeds.', {
    bpm: 90,
    root: 'E',
    scale: 'dorian',
    master: { space: 0.5 },
    layers: [
      pattern('Left piano', 'note("[e4 f#4 b4 c#5 d5 f#4 e4 c#5 b4 f#4 d5 c#5]").s("piano").gain(.4)', 0.6, {
        pan: -0.6,
      }),
      pattern(
        'Right piano',
        'note("[e4 f#4 b4 c#5 d5 f#4 e4 c#5 b4 f#4 d5 c#5]").s("piano").gain(.4).fast(1.02)',
        0.6,
        { pan: 0.6 },
      ),
    ],
  }),
  preset('generative-bells', 'Music', 'Bell garden', 'Euclidean rhythms that take minutes to line up.', {
    bpm: 72,
    root: 'D',
    scale: 'major pentatonic',
    master: { space: 0.85 },
    layers: [
      pattern(
        'High',
        'n("<0 3 5 7>(5,13)").scale("D5:major:pentatonic").s("gm_music_box").gain(.3).pan(sine.slow(7)).room(.5)',
        0.5,
      ),
      pattern(
        'Middle',
        'n("<4 2 6>(3,11)").scale("D4:major:pentatonic").s("gm_vibraphone").gain(.4).room(.4)',
        0.55,
      ),
      pattern('Low', 'n("<0 -2 1>(2,7)").scale("D3:major:pentatonic").s("gm_marimba").gain(.45)', 0.55),
      drone('warm', ['D2', 'A2'], 0.38, { tone: 0.2 }),
    ],
  }),

  // Backing tracks
  preset(
    'blues-in-a',
    'Backing tracks',
    '12-bar blues in A',
    'Shuffle at 88. Solo over A blues.',
    backing({ genre: 'blues', root: 'A', scale: 'blues', bpm: 88, space: 0.3 }),
  ),
  preset(
    'blues-in-e',
    'Backing tracks',
    'Slow blues in E',
    'Plenty of room at 72. Solo over E blues.',
    backing({ genre: 'blues', root: 'E', scale: 'blues', bpm: 72, space: 0.4 }),
  ),
  preset(
    'two-five-one',
    'Backing tracks',
    'ii–V–I in C',
    'The jazz turnaround to practise in every key.',
    backing({ genre: 'jazz', root: 'C', scale: 'major', bpm: 120, chords: 'Dm9 G13 C^9 C69', space: 0.3 }),
  ),
  preset(
    'minor-swing',
    'Backing tracks',
    'Minor swing in A',
    'Medium swing. Solo over A dorian or harmonic minor.',
    backing({
      genre: 'jazz',
      root: 'A',
      scale: 'dorian',
      bpm: 132,
      chords: 'Am9 Dm9 Bm7b5 E7b9',
      space: 0.3,
    }),
  ),
  preset(
    'dorian-jam',
    'Backing tracks',
    'Dorian jam in D',
    'Two chords, Dm7 and G7, for as long as you like.',
    backing({ genre: 'funk', root: 'D', scale: 'dorian', bpm: 100, chords: 'Dm7 Dm7 G7 G7', space: 0.25 }),
  ),
  preset(
    'rock-in-e',
    'Backing tracks',
    'Rock in E minor',
    'Straight eighths. Solo over E minor pentatonic.',
    backing({ genre: 'rock', root: 'E', scale: 'minor', bpm: 118, space: 0.3 }),
  ),
  preset(
    'pop-in-g',
    'Backing tracks',
    'Four chords in G',
    'G D Em C, the ones you already know.',
    backing({ genre: 'folk', root: 'G', scale: 'major', bpm: 92, chords: 'G D Em C', space: 0.3 }),
  ),
  preset(
    'reggae-in-a',
    'Backing tracks',
    'One drop in A minor',
    'Off-beat chords and a heavy bass.',
    backing({ genre: 'reggae', root: 'A', scale: 'minor', bpm: 74, space: 0.45 }),
  ),
  preset(
    'bossa-in-g',
    'Backing tracks',
    'Bossa in G',
    'Guitar, bass and light percussion.',
    backing({ genre: 'bossa', root: 'G', scale: 'major', bpm: 126, space: 0.3 }),
  ),
  preset(
    'trap-in-f',
    'Backing tracks',
    'Trap in F minor',
    'Half-time drums and sliding low end.',
    backing({ genre: 'trap', root: 'F', scale: 'minor', bpm: 140, space: 0.4 }),
  ),
  preset(
    'drums-only-90',
    'Backing tracks',
    'Drums at 90',
    'A plain groove to practise with instead of a metronome.',
    backing({ genre: 'funk', root: 'C', scale: 'major', bpm: 90, parts: ['drums'], space: 0.2 }),
  ),
  preset('drone-in-d', 'Backing tracks', 'Tuning drone in D', 'Root and fifth for intonation and scales.', {
    layers: [drone('strings', ['D2', 'A2', 'D3'], 0.6, { tone: 0.45, motion: 0.15, send: 0.25 })],
    root: 'D',
    scale: 'major',
  }),
];

const BY_ID = new Map(PRESETS.map((item) => [item.id, item]));

export function findPreset(id: string): Preset | undefined {
  return BY_ID.get(id);
}
