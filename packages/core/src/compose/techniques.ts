import { BAND_HZ } from '../bands.ts';
import { rootToPitchClass } from '../music.ts';
import {
  capitalize,
  type Layer,
  type LayerInput,
  layerLabel,
  type PatternLayer,
  ROOTS,
  Scene,
} from '../scene.ts';
import { arrange } from '../sections.ts';
import { chordProgressionOf, setChords } from './chords-in-scene.ts';
import { walkingBass } from './genres.ts';
import { enrich, toTriad } from './harmony.ts';
import { transpose } from './rekey.ts';

/**
 * Requests in the words of people who make music: filters, decibels, articulation, feel, arrangement. Each one acts
 * on the sound it names, or on the whole scene.
 */
export interface Technique {
  /** What is said, as the source of a pattern. Its groups go to the functions below. */
  say: string;
  /** What may follow the name of a sound, as in "pan the drums *hard left*". */
  tail?: string;
  /** Without the tail these words mean something else. */
  needsTail?: boolean;
  /** Changes one sound. The same object back means it cannot be done to it. */
  layer?: (layer: Layer, said: Said, scene: Scene) => Layer;
  /** The sounds it is about when none is named. Without this, one has to be named. */
  whole?: (layer: Layer) => boolean;
  /** Changes the scene when no sound is named. */
  scene?: (scene: Scene, said: Said) => Scene;
  /** What was done, for the person to read. */
  means: (said: Said) => string;
  /** Also read inside the description of a new scene. A pattern here narrows what counts there. */
  anywhere?: true | string;
}
type Said = readonly (string | undefined)[];

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const round = (value: number) => Math.round(value * 100) / 100;

const isPattern = (layer: Layer): layer is PatternLayer => layer.kind === 'pattern';
const isDrums = (layer: Layer) =>
  isPattern(layer) && (layer.name === 'Drums' || /\bbd\b|\bhh\b/.test(layer.code));
const isPitched = (layer: Layer) => isPattern(layer) && !isDrums(layer);
const isPart =
  (...names: string[]) =>
  (layer: Layer) =>
    isPattern(layer) && names.includes(layer.name);

const rootAbove = ({ root }: Scene, semitones: number) =>
  ROOTS[(rootToPitchClass(root) + semitones + 12) % 12]!;

/** Something quiet that suits most scenes and is not there yet. */
function somethingMore(scene: Scene): Scene {
  const { root, layers } = scene;
  const has = (...kinds: string[]) =>
    layers.some((layer) => kinds.includes(layer.kind === 'texture' ? layer.sound : layer.name || layer.kind));
  const quiet = (sound: 'stream' | 'chimes' | 'rain' | 'birds', density: number): LayerInput => ({
    kind: 'texture',
    sound,
    level: 0.32,
    density,
  });
  const ideas: (LayerInput | false)[] = [
    !has('drone', 'Pad') && {
      kind: 'drone',
      timbre: 'warm',
      notes: [`${root}2`, `${root}3`],
      level: 0.36,
      send: 0.4,
    },
    !has('chimes') && quiet('chimes', 0.25),
    !has('stream', 'rain', 'ocean') && quiet('stream', 0.3),
    !has('birds') && quiet('birds', 0.25),
    !has('rain') && quiet('rain', 0.3),
  ];
  const idea = ideas.find(Boolean);
  if (!idea || layers.length >= 16) return scene;
  return { ...scene, layers: [...layers, ...Scene.parse({ layers: [idea] }).layers] };
}

/** Adds a call at the end of a pattern, in place of the same one added before. */
function call(layer: Layer, name: string, value: string): Layer {
  if (!isPattern(layer)) return layer;
  const code = layer.code.replace(new RegExp(`\\n  \\.${name}\\([^\\n]*\\)(?=\\n|$)`, 'g'), (line) =>
    // Only lines that hold nothing else are ours.
    /^\n {2}\.\w+\((?:[^()]|\([^()]*\))*\)$/.test(line) ? '' : line,
  );
  const changed = `${code}\n  .${name}(${value})`;
  return changed.length > 4000 ? layer : { ...layer, code: changed };
}

const NUMBER = '(\\d+(?:\\.\\d+)?)';
const FREQUENCY = `${NUMBER} ?(k|khz|hz|hertz)?`;
const AT = ` ?(?:(?:at|to|below|above|under|over|around|from|@) )?${FREQUENCY}`;
const toHz = (value: string | undefined, unit: string | undefined, fallback: number) =>
  value === undefined ? fallback : clamp(Number(value) * (/^k/i.test(unit ?? '') ? 1000 : 1), 20, 20_000);
const spokenHz = (hz: number) => (hz >= 1000 ? `${round(hz / 1000)} kHz` : `${Math.round(hz)} Hz`);

/** How much a gentle filter takes off each octave band, in dB. */
const cutPerBand = (hz: number, side: 'above' | 'below') =>
  BAND_HZ.map((band) => {
    const octaves = side === 'above' ? Math.log2(band / hz) : Math.log2(hz / band);
    return octaves <= 0 ? 0 : -Math.min(18, octaves * 12);
  });

function shapeBands(layer: Layer, decibels: readonly number[]): Layer {
  if (layer.kind === 'noise')
    return {
      ...layer,
      bands: layer.bands.map((gain, band) => round(clamp(gain * 10 ** (decibels[band]! / 20), 0, 1))),
    };
  if (layer.kind !== 'texture' && layer.kind !== 'drone') return layer;
  // Their one tone control tilts the sound, which is the closest they have to a filter.
  const tilt = decibels.reduce((sum, gain, band) => sum + gain * (band - 4.5), 0);
  return { ...layer, tone: round(clamp(layer.tone + clamp(tilt / 500, -0.4, 0.4), 0, 1)) };
}

const shapeMaster = (scene: Scene, decibels: readonly number[]): Scene => ({
  ...scene,
  master: {
    ...scene.master,
    eq: scene.master.eq.map((gain, band) => round(clamp(gain + decibels[band]!, -18, 18))),
  },
});

const filter =
  (name: 'lpf' | 'hpf', side: 'above' | 'below', fallback: number) =>
  (layer: Layer, [, value, unit]: Said): Layer => {
    const hz = toHz(value, unit, fallback);
    return isPattern(layer)
      ? call(layer, name, `${Math.round(hz)}`)
      : shapeBands(layer, cutPerBand(hz, side));
  };

const RANGES: readonly (readonly [RegExp, string, readonly number[]])[] = [
  [/^low[- ]?mids?$/, 'low mids', [0, 0, 0.5, 1, 1, 0.3, 0, 0, 0, 0]],
  [/^(?:high|upper)[- ]?mids?$|^presence$/, 'high mids', [0, 0, 0, 0, 0, 0.3, 1, 1, 0.2, 0]],
  [/^mid/, 'mids', [0, 0, 0, 0.3, 1, 1, 0.8, 0.2, 0, 0]],
  [/^(?:low|sub|bottom|bass|deep)/, 'lows', [1, 1, 0.8, 0.3, 0, 0, 0, 0, 0, 0]],
  [/^(?:air|sparkle)/, 'air', [0, 0, 0, 0, 0, 0, 0, 0, 0.6, 1]],
  [/^(?:high|top|treble|hiss)/, 'highs', [0, 0, 0, 0, 0, 0, 0.3, 0.8, 1, 1]],
];
const RANGE =
  '(low[- ]?mids?|(?:high|upper)[- ]?mids?|presence|mids?(?:[- ]?range|dles?)?|low(?:er)?[- ]?(?:end|frequencies)|lows|sub[- ]?bass|sub frequencies|bottom(?: end)?|bass (?:frequencies|end)|air|sparkle|high(?:er)?[- ]?(?:end|frequencies)|highs|top(?: end)?|treble)';
const BY = ` ?(?:(?:by|of) )?${NUMBER} ?(?:db|decibels?)`;
const rangeOf = (word = '') => RANGES.find(([pattern]) => pattern.test(word)) ?? RANGES[2]!;
const SAY_LESS =
  '(?:cut|too much|less|reduce|roll(?:ed|ing)? off|remove|lower|tame|take (?:out|off|down)|drop|no|without|pull(?: out| back| down)?|scoop(?: out)?|scooped|fewer|turn down|attenuate|dip|notch(?: out)?)';
const SAY_MORE =
  '(?:boost|more|raise|add|lift|bring (?:up|out)|bump(?: up)?|increase|extra|turn up|push|emphasi[sz]e)';

const equalize = (way: 1 | -1): Omit<Technique, 'say'> => {
  const curve = ([, range, amount]: Said) =>
    rangeOf(range)[2].map((weight) => weight * way * clamp(Number(amount ?? 5), 0.5, 18));
  return {
    tail: BY,
    layer: (layer, said) => {
      if (!isPattern(layer)) return shapeBands(layer, curve(said));
      const [, range] = rangeOf(said[1]);
      // A pattern has a filter at each end, so only the ends can be taken off.
      if (way < 0 && range === 'highs') return call(layer, 'lpf', '2200');
      if (way < 0 && /^low/.test(range)) return call(layer, 'hpf', range === 'lows' ? '180' : '350');
      return layer;
    },
    scene: (scene, said) => shapeMaster(scene, curve(said)),
    means: ([, range]) => `${way > 0 ? 'more' : 'less'} ${rangeOf(range)[1]}`,
    anywhere: true,
  };
};

/** Loudness runs with the square of a fader. */
const gain = (level: number, decibels: number) => round(clamp(level * 10 ** (decibels / 40), 0.03, 1));
const UP = '(?:up|louder|more|hotter|raised?|raise|boost|increase|bring up|turn up|\\+)';
const DOWN = '(?:down|quieter|softer|less|lower|reduced?|cut|decrease|bring down|turn down|-)';
const louderBy = (toDecibels: (said: Said) => number): Omit<Technique, 'say'> => ({
  layer: (layer, said) => ({ ...layer, level: gain(layer.level, toDecibels(said)) }),
  scene: (scene, said) => ({
    ...scene,
    master: { ...scene.master, level: gain(scene.master.level, toDecibels(said)) },
  }),
  means: (said) => {
    const decibels = toDecibels(said);
    return `${decibels > 0 ? '+' : '−'}${round(Math.abs(decibels))} dB`;
  },
});
/** Percentages of the fader, which is what people see. */
const louderByPercent = (way: 1 | -1): Omit<Technique, 'say'> => {
  const next = (level: number, [, percent]: Said) =>
    round(clamp(level * (1 + (way * Number(percent)) / 100), 0, 1));
  return {
    layer: (layer, said) => ({ ...layer, level: next(layer.level, said) }),
    scene: (scene, said) => ({
      ...scene,
      master: { ...scene.master, level: next(scene.master.level, said) },
    }),
    means: ([, percent]) => `${way > 0 ? '+' : '−'}${percent}%`,
  };
};

const moveSend =
  (change: number) =>
  (layer: Layer): Layer => ({
    ...layer,
    send: round(clamp(layer.send + change, 0, 1)),
  });
const moveSpace =
  (change: number) =>
  (scene: Scene): Scene => ({
    ...scene,
    master: { ...scene.master, space: round(clamp(scene.master.space + change, 0, 1)) },
  });

/** Drops or adds the parts of a drum pattern such as `bd ~ sd ~, hh*8`. */
const PIECES: Record<string, { sounds: RegExp; part: string; name: string }> = {
  kick: { sounds: /^(?:bd|kick)$/, part: 'bd ~ bd ~', name: 'kick' },
  snare: { sounds: /^(?:sd|snare)$/, part: '~ sd ~ sd', name: 'snare' },
  hat: { sounds: /^(?:hh|hat|oh)$/, part: 'hh*8', name: 'hats' },
  clap: { sounds: /^(?:cp|clap)$/, part: '~ cp ~ cp', name: 'claps' },
  ride: { sounds: /^rd$/, part: 'rd*4', name: 'ride' },
  crash: { sounds: /^cr$/, part: '<cr ~ ~ ~>', name: 'crash' },
  shaker: { sounds: /^(?:sh|shaker)$/, part: 'sh*8', name: 'shaker' },
  rim: { sounds: /^rim$/, part: 'rim(3,8)', name: 'rim shots' },
  tom: { sounds: /^(?:lt|mt|ht)$/, part: '~ ~ ~ [~ lt]', name: 'toms' },
  brush: { sounds: /^brush$/, part: 'brush*4', name: 'brushes' },
};
const PIECE =
  '(kick|snare|(?:hi[- ]?|high[- ]?)?hat|clap|ride(?: cymbal)?|crash(?: cymbal)?|cymbal|shaker|rim(?:[- ]?shot)?|tom|brush)(?:e?s)?(?: drums?)?';
const pieceOf = (word = '') =>
  PIECES[
    word === 'cymbal'
      ? 'crash'
      : (/kick|snare|hat|clap|ride|crash|shaker|rim|tom|brush/.exec(word)?.[0] ?? 'kick')
  ]!;

function editKit(layer: Layer, change: (parts: string[]) => string[]): Layer {
  if (!isPattern(layer)) return layer;
  let depth = 0;
  const code = layer.code.replace(/\bs\("([^"]*)"\)/, (all, kit: string) => {
    const parts = [''];
    for (const char of kit) {
      if (/[[<({]/.test(char)) depth++;
      if (/[\]>)}]/.test(char)) depth--;
      if (char === ',' && depth === 0) parts.push('');
      else parts[parts.length - 1] += char;
    }
    const changed = change(parts.map((part) => part.trim()));
    return changed.length === 0 ? all : `s("${changed.join(', ')}")`;
  });
  return code === layer.code ? layer : { ...layer, code };
}
const soundsIn = (part: string): string[] => part.match(/[a-z]+/g) ?? [];

/** Beats that go by a name. */
const GROOVES: Record<string, { say: string; code: string }> = {
  'Four on the floor': {
    say: '(?:four|4)[- ](?:on|to)[- ]the[- ]floor(?: (?:kick|beat|drums))?|4x4 (?:kick|beat)|house beat',
    code: `s("bd*4, ~ cp ~ cp, [~ oh]*4").gain("[.8 .5]*4")`,
  },
  Breakbeat: {
    say: '(?:amen(?: break)?|break ?beats?|broken beat|breaks)(?: (?:drums|beat))?',
    code: `s("[bd ~ bd ~] [~ ~ ~ ~] [~ ~ bd bd] ~, [~ ~] [sd ~ ~ sd] [~ sd ~ ~] [sd ~ ~ sd], hh*8")\n  .gain("[.7 .45]*4")`,
  },
  'Two-step beat': {
    say: '(?:2|two)[- ]?step(?: (?:beat|drums|garage))?|garage (?:beat|drums)',
    code: `s("bd ~ ~ ~ ~ bd ~ ~, ~ ~ sd ~ ~ ~ sd ~, [hh ~ hh hh]*4").gain("[.7 .4 .55 .4]*2").swingBy(1/5, 8)`,
  },
  'One drop': {
    say: 'one[- ]drop(?: (?:beat|drums))?',
    code: `s("~ ~ [bd,sd] ~, hh*8").gain(.65).swingBy(1/6, 4)`,
  },
  'Dembow beat': {
    say: 'dem ?bow(?: beat)?|reggaeton (?:beat|drums)',
    code: `s("bd*4, [~ ~ ~ sd] [~ ~ sd ~] [~ ~ ~ sd] [~ ~ sd ~], hh*8").gain("[.7 .5]*4")`,
  },
  'Trap hats': {
    say: '(?:trap hats|hi[- ]?hat rolls|hat rolls|rolling hats)',
    code: `s("bd ~ ~ ~ ~ ~ <bd ~> ~, ~ ~ ~ ~ cp ~ ~ ~, [hh*4] [hh*4] [hh*4] <[hh*8] [hh*6]>").gain(.6)`,
  },
  'Train beat': {
    say: 'train (?:beat|groove)',
    code: `s("bd ~ bd ~, [brush brush brush sd]*4").gain("[.4 .3 .35 .6]*4")`,
  },
  'Bossa clave': {
    say: '(?:son |bossa |rumba )?clave(?: (?:beat|pattern|rhythm))?',
    code: `s("rim ~ ~ rim ~ ~ rim ~ ~ ~ rim ~ rim ~ ~ ~, bd ~ ~ bd bd ~ ~ bd, sh*8").gain(.5)`,
  },
  'Backbeat drums': {
    say: 'back ?beat(?: drums)?|(?:straight|simple|basic) (?:beat|drums)|money beat',
    code: `s("bd ~ bd ~, ~ sd ~ sd, hh*8").gain("[.7 .5]*4")`,
  },
};

/** Bass sounds by the names players use. */
const BASSES: readonly (readonly [string, string, (layer: Layer) => Layer])[] = [
  [
    'acid(?: ?(?:bass ?line|bass|line|synth))?(?: 303)?|(?:tb[- ]?)?303(?: (?:bass ?line|bass|line))?(?: 303)?',
    'acid bass',
    (layer) =>
      call(
        call(
          call(call(withSound(layer, 'sawtooth'), 'lpf', 'sine.range(250, 1600).slow(8)'), 'lpq', '10'),
          'decay',
          '.16',
        ),
        'sustain',
        '0',
      ),
  ],
  [
    '808s?(?: (?:bass ?line|bass|sub|subs|kick bass))|808s|sub[- ]bass ?line',
    '808 bass',
    (layer) => call(call(withSound(layer, 'sine'), 'distort', '.4'), 'release', '.5'),
  ],
  ['(?:slap(?:ped|ping)?) bass(?: ?line)?', 'slap bass', (layer) => withSound(layer, 'gm_slap_bass_1')],
  [
    '(?:upright|double|acoustic|stand[- ]?up) bass(?: ?line)?|contrabass',
    'upright bass',
    (layer) => withSound(layer, 'gm_acoustic_bass'),
  ],
  [
    '(?:electric|finger(?:ed|style)?|picked|p|fretless) bass(?: ?line)?|bass guitar',
    'bass guitar',
    (layer) => withSound(layer, 'gm_electric_bass_finger'),
  ],
  [
    '(?:synth|moog|analog(?:ue)?|reese) bass(?: ?line)?',
    'synth bass',
    (layer) => withSound(layer, 'gm_synth_bass_1'),
  ],
];

/** Gives a pattern another instrument. */
export function withSound(layer: Layer, sound: string): Layer {
  if (!isPattern(layer) || isDrums(layer)) return layer;
  let found = false;
  const code = layer.code.replace(/\.(?:s|sound)\("[^"]*"\)/g, () => {
    found = true;
    return `.s("${sound}")`;
  });
  return { ...layer, code: found ? code : `${layer.code}\n  .s("${sound}")` };
}

const overChords =
  (change: (chord: string, scene: Scene) => string) =>
  (scene: Scene): Scene => {
    const chords = chordProgressionOf(scene);
    return chords
      ? setChords(
          scene,
          chords.map((chord) => change(chord, scene)),
        )
      : scene;
  };

const place =
  (space: number, eq?: readonly number[], width?: number) =>
  (scene: Scene): Scene => {
    const placed = { ...scene, master: { ...scene.master, space, ...(width !== undefined && { width }) } };
    return eq ? shapeMaster(placed, eq) : placed;
  };
const LIKE =
  "(?:(?:sounds?|sounding|feels?|be|is|seem) )?(?:more )?(?:(?:like|as if|as though) )?(?:(?:it(?:'s| is| was)?|i(?:'m| am| was)|we(?:'re| are)|they(?:'re| are)) )?(?:playing |coming |heard |sitting |standing )?(?:(?:on|in|through|from|at|inside|over) )?(?:(?:an?|the|some|my) )?";

function quietest(scene: Scene): Layer | undefined {
  const heard = scene.layers.filter((layer) => !layer.mute);
  return heard.length < 2
    ? undefined
    : heard.reduce((least, layer) => (layer.level < least.level ? layer : least));
}

const bars = (scene: Scene, name: RegExp, count: number): Scene => ({
  ...scene,
  sections: scene.sections.map((section) =>
    name.test(section.name) ? { ...section, bars: count } : section,
  ),
});

const toSeconds = (value: string | undefined, unit: string | undefined) =>
  Number(value) * (/^m/i.test(unit ?? '') ? 60 : 1);

/** Longer and more particular ways of saying things come first. */
export const TECHNIQUES: readonly Technique[] = [
  // Filters and tone
  {
    say: '(?:low[- ]?pass(?:ed)?|lpf|high[- ]?cut|hi[- ]?cut)(?: filter(?:ed)?)?',
    tail: AT,
    layer: filter('lpf', 'above', 1200),
    scene: (scene, [, value, unit]) => shapeMaster(scene, cutPerBand(toHz(value, unit, 1200), 'above')),
    means: ([, value, unit]) => `low-pass at ${spokenHz(toHz(value, unit, 1200))}`,
    anywhere: true,
  },
  {
    say: '(?:high[- ]?pass(?:ed)?|hi[- ]?pass(?:ed)?|hpf|low[- ]?cut)(?: filter(?:ed)?)?',
    tail: AT,
    layer: filter('hpf', 'below', 200),
    scene: (scene, [, value, unit]) => shapeMaster(scene, cutPerBand(toHz(value, unit, 200), 'below')),
    means: ([, value, unit]) => `high-pass at ${spokenHz(toHz(value, unit, 200))}`,
    anywhere: true,
  },
  {
    say: '(?:(?:slow |filter |add )*(?:lfo(?: sweeps?)?|filter sweeps?|filter movement|auto ?filter)|sweep(?:ing)? filter|filter(?:ed)? sweep|wah(?:[- ]wah)?)',
    whole: isPart('Chords', 'Pad'),
    layer: (layer) =>
      isPattern(layer)
        ? call(layer, 'lpf', 'sine.range(350, 2600).slow(8)')
        : 'motion' in layer
          ? { ...layer, motion: round(clamp(layer.motion + 0.35, 0, 1)) }
          : layer,
    means: () => 'a slow filter sweep',
    anywhere: true,
  },
  {
    say: `(boost|cut|raise|dip|notch|add|reduce)(?: (?:at|around))? ${NUMBER} ?(k|khz|hz|hertz)(?: (?:by )?${NUMBER} ?db)?`,
    scene: (scene, [, way = '', value, unit, amount]) =>
      shapeMaster(
        scene,
        bell(toHz(value, unit, 1000), (/boost|raise|add/.test(way) ? 1 : -1) * Number(amount ?? 5)),
      ),
    means: ([, way = '', value, unit]) =>
      `${/boost|raise|add/.test(way) ? 'more' : 'less'} at ${spokenHz(toHz(value, unit, 1000))}`,
  },
  {
    say: `(?:(boost|cut|add|reduce) )?([+-])? ?${NUMBER} ?db (?:at|around|@) ${FREQUENCY}`,
    scene: (scene, [, way = '', sign, amount, value, unit]) =>
      shapeMaster(
        scene,
        bell(toHz(value, unit, 1000), (sign === '-' || /cut|reduce/.test(way) ? -1 : 1) * Number(amount)),
      ),
    means: ([, , , , value, unit]) => `EQ at ${spokenHz(toHz(value, unit, 1000))}`,
  },
  { say: `${SAY_LESS} (?:some |a bit |of |the |any )*${RANGE}`, ...equalize(-1) },
  { say: `${SAY_MORE} (?:some |a bit |of |the |any )*${RANGE}`, ...equalize(1) },
  {
    say: '(?:more |much |a lot )*(brighter|crisper|clearer|sharper|shinier|darker|warmer|duller|rounder|mellower|more muffled|muffled|smoother|deeper)',
    layer: (layer, [, word = '']) => {
      const way = /bright|crisp|clear|sharp|shin/.test(word) ? 1 : -1;
      if (isPattern(layer)) return way < 0 ? call(layer, 'lpf', '1100') : withoutFilter(layer);
      return shapeBands(
        layer,
        BAND_HZ.map((_, band) => way * (band - 4.5) * 1.4),
      );
    },
    means: ([, word = '']) => word.replace('more ', ''),
  },
  // Loudness
  {
    say: `(?:(${UP}|${DOWN}) )?(?:by )?([+-])? ?${NUMBER} ?(?:db|decibels?)(?: (${UP}|${DOWN}))?`,
    ...louderBy(([, before, sign, amount, after]) => {
      const down = sign === '-' || [before, after].some((word) => word && new RegExp(`^${DOWN}$`).test(word));
      return (down ? -1 : 1) * clamp(Number(amount), 0, 40);
    }),
  },
  { say: `(?:${UP} (?:by )?${NUMBER} ?(?:%|percent))`, ...louderByPercent(1) },
  { say: `(?:${DOWN} (?:by )?${NUMBER} ?(?:%|percent))`, ...louderByPercent(-1) },
  { say: `${NUMBER} ?(?:%|percent) (?:louder|up)`, ...louderByPercent(1) },
  { say: `${NUMBER} ?(?:%|percent) (?:quieter|softer|down)`, ...louderByPercent(-1) },
  // Left, right and width
  {
    say: 'pan(?:ned|ning)?|(?=hard|far)',
    tail: ` ?(?:(?:to )?(?:the )?)?(?:(hard|far|slightly|a (?:bit|little)|half) )?(?:to )?(?:the )?(?:${NUMBER} ?(?:%|percent)? ?)?(left|right|l|r|cent(?:er|re)|middle)`,
    needsTail: true,
    layer: (layer, said) => ({ ...layer, pan: panOf(said) }),
    whole: () => false,
    means: (said) => {
      const pan = panOf(said);
      return pan === 0
        ? 'in the middle'
        : `${Math.round(Math.abs(pan) * 100)}% ${pan < 0 ? 'left' : 'right'}`;
    },
  },
  {
    say: 'auto[- ]?pan(?:ned|ning)?|pan(?:ning)? (?:back and forth|around|side to side|from side to side)|move(?:s|ing)? (?:from )?side to side',
    whole: isPart('Melody', 'Pad'),
    layer: (layer) => call(layer, 'pan', 'sine.range(.15, .85).slow(4)'),
    means: () => 'moves from side to side',
    anywhere: true,
  },
  {
    say: `(?:stereo )?(?:width|spread)(?: (?:to|at|of))? ${NUMBER} ?(?:%|percent)`,
    scene: (scene, [, percent]) => ({
      ...scene,
      master: { ...scene.master, width: round(clamp(Number(percent) / 100, 0, 2)) },
    }),
    means: ([, percent]) => `stereo width ${percent}%`,
    anywhere: true,
  },
  // Room and echo
  {
    say: '(?:less|no|without|remove|cut|reduce|take off) (?:the |some |any )*(?:reverb|verb|echo|room)|less wet|dr(?:y|ier|yer)|dry it (?:out|up)',
    layer: moveSend(-0.3),
    scene: moveSpace(-0.25),
    means: () => 'less reverb',
  },
  {
    say: '(?:(?:more|extra|lots of|heavy|big|a|some|loads of|drenched in) )*(?:reverb|verb|wetter|wet|roomier|spacious)',
    layer: moveSend(0.3),
    scene: moveSpace(0.2),
    means: () => 'more reverb',
  },
  {
    say: '(?:no|without|remove|less) (?:the )?delay',
    whole: isPitched,
    layer: (layer) => call(layer, 'delay', '0'),
    means: () => 'no delay',
  },
  {
    say: '(?:(?:more|a|some|ping[- ]pong|tape|slap ?back|dotted(?: eighth)?|dub|quarter note|eighth note) )*(?:delay(?:ed)?|echoes)',
    whole: isPart('Melody', 'Chords'),
    layer: (layer, _said, scene) =>
      call(
        call(call(layer, 'delay', '.4'), 'delaytime', `${round(clamp(45 / scene.bpm, 0.05, 1))}`),
        'delayfeedback',
        '.45',
      ),
    means: () => 'delay in time with the beat',
    anywhere: '(?:tape |ping[- ]pong |dub |slap ?back |with |lots of )+delay',
  },
  // Dirt
  {
    say: '(?:more |some |a bit of |a |tape |tube |analog(?:ue)? |warm )*(distort(?:ed|ion)?|overdriven?|saturat(?:ed|ion|e)|fuzz|crunch(?:y|ier)?|gritt?(?:y|ier)?|dirt(?:y|ier)?)(?! guitar)',
    whole: isPitched,
    layer: (layer, [, word = '']) => call(layer, 'distort', /satur/.test(word) ? '.15' : '.4'),
    means: ([, word = '']) => (/satur/.test(word) ? 'light saturation' : 'distortion'),
    anywhere: '(?:tape |tube |analog(?:ue)? |warm )*(saturation|saturated|distortion|distorted)(?! guitar)',
  },
  {
    say: 'bit[- ]?crush(?:ed|er|ing)?',
    whole: isPattern,
    layer: (layer) => call(layer, 'crush', '6'),
    means: () => 'bit-crushed',
    anywhere: true,
  },
  {
    say: '(?:slightly |a bit |a little )*(?:detuned?|out of tune|chorus(?:ed|y)?|wobbly tape|warbl(?:e|y))(?: (?:it|them|effect))*',
    whole: isPitched,
    layer: (layer) => (isPitched(layer) ? call(layer, 'superimpose', 'x => x.add(note(.12))') : layer),
    means: () => 'thickened with a detuned copy',
  },
  {
    say: '(?:more |some |a bit of )*vibrato',
    whole: isPart('Melody'),
    layer: (layer) => call(call(layer, 'vib', '5'), 'vibmod', '.3'),
    means: () => 'vibrato',
  },
  // Feel
  {
    say: '(?:straight(?:en(?:ed)?)?(?: (?:8ths|eighths|16ths|sixteenths|feel|time|out))*|no swing|less swing|without swing|unswung|on the grid)',
    whole: isPattern,
    layer: (layer) =>
      isPattern(layer) ? { ...layer, code: layer.code.replace(/\s*\.swingBy\([^()]*\)/g, '') } : layer,
    means: () => 'straight timing',
  },
  {
    say: '(?:(?:more|a bit of|some|a) )*(?:swing(?:ing|ier)?|swung|shuffled?)(?: (?:it|8ths|8th notes|eighths|16ths|16th notes|sixteenths|feel|groove|timing))*',
    whole: isPattern,
    layer: (layer, [said = '']) =>
      call(
        isPattern(layer) ? { ...layer, code: layer.code.replace(/\.swingBy\([^()]*\)/g, '') } : layer,
        'swingBy',
        /16|sixteen/.test(said) ? '1/3, 8' : '1/3, 4',
      ),
    means: () => 'swung',
    anywhere:
      '(?:swung(?: (?:8ths|8th notes|eighths|16ths|16th notes|sixteenths|drums|beat))?|(?:with |and )?(?:some |more |a bit of |a little |lots of |heavy )swing|with swing|(?:swing|shuffle|shuffled) feel|swung feel)',
  },
  {
    say: 'half[- ]?time(?: (?:feel|drums|beat|groove))?',
    whole: isDrums,
    layer: (layer) => call(layer, 'slow', '2'),
    means: () => 'half-time',
    anywhere: true,
  },
  {
    say: 'double[- ]?time(?: (?:feel|drums|beat|groove|it))?',
    whole: isDrums,
    layer: (layer) => call(layer, 'fast', '2'),
    means: () => 'double-time',
    anywhere: true,
  },
  {
    say: '(?:more |some )*(?:syncopation|syncopated?|off[- ]?beats?|on the off[- ]?beats?)',
    whole: isPart('Chords'),
    layer: (layer) => (isPitched(layer) ? call(layer, 'struct', '"~ x ~ x ~ ~ x ~"') : layer),
    means: () => 'on the off-beats',
  },
  ...(['16', '8', '4'] as const).map(
    (count): Technique => ({
      say: `(?:${{ 16: '16th|sixteenth|busier|double time|faster', 8: '8th|eighth', 4: 'quarter|4th|slower|simpler' }[count]})(?:[- ]?notes?)? (?:hi[- ]?|high[- ]?)?hats`,
      whole: isDrums,
      layer: (layer) =>
        editKit(layer, (parts) => [...parts.filter((part) => !soundsIn(part).includes('hh')), `hh*${count}`]),
      means: () => `${{ 16: '16th', 8: '8th', 4: 'quarter' }[count]}-note hats`,
      anywhere: true,
    }),
  ),
  {
    say: `(?:no|without|remove|drop|take out|lose|kill|cut|mute) (?:the |any )*${PIECE}`,
    whole: isDrums,
    layer: (layer, [, piece]) =>
      editKit(layer, (parts) =>
        parts.flatMap((part) => {
          const { sounds } = pieceOf(piece);
          const kept = part.replace(/[a-z]+(?:[*!@]\d+(?:\.\d+)?|\(\d+,\d+\))*/g, (sound) =>
            sounds.test(/^[a-z]+/.exec(sound)![0]) ? '~' : sound,
          );
          return soundsIn(kept).length > 0 ? [kept] : [];
        }),
      ),
    means: ([, piece]) => `no ${pieceOf(piece).name}`,
    anywhere: true,
  },
  {
    say: `(?:add|with|bring in|give me|throw in|put in) (?:a |an |the |some )*${PIECE}`,
    whole: isDrums,
    layer: (layer, [, piece]) => {
      const { sounds, part } = pieceOf(piece);
      return editKit(layer, (parts) =>
        parts.some((other) => soundsIn(other).some((sound) => sounds.test(sound))) ? parts : [...parts, part],
      );
    },
    means: ([, piece]) => `with ${pieceOf(piece).name}`,
    anywhere: true,
  },
  // How notes are played
  {
    say: '(?:more )?(?:staccato|choppy|choppier|stabs?|stabby|short(?:er)? notes|pluck(?:y|ier|ed)|palm[- ]muted|tight(?:er)?)',
    whole: isPart('Chords', 'Melody'),
    layer: (layer) => (isPitched(layer) ? call(layer, 'clip', '.35') : layer),
    means: () => 'short notes',
    anywhere: 'staccato|palm[- ]muted',
  },
  {
    say: '(?:more )?(?:legato|sustained|long(?:er)? notes|let (?:it|them) ring|smoother notes|held notes)',
    whole: isPart('Chords', 'Melody'),
    layer: (layer) => (isPitched(layer) ? call(layer, 'clip', '1.4') : layer),
    means: () => 'long, joined notes',
    anywhere: 'legato|sustained(?: chords| notes)?',
  },
  {
    say: '(?:slow(?:er)?|soft(?:er)?|longer|gentle|fade in) attacks?|swell(?:s|ing)?',
    whole: isPart('Chords', 'Pad', 'Melody'),
    layer: (layer) => (isPitched(layer) ? call(layer, 'attack', '.4') : layer),
    means: () => 'a slow attack',
  },
  {
    say: '(?:fast(?:er)?|quick(?:er)?|short(?:er)?|hard(?:er)?|sharp(?:er)?|snappier) attacks?',
    whole: isPart('Chords', 'Pad', 'Melody'),
    layer: (layer) => (isPitched(layer) ? call(layer, 'attack', '.005') : layer),
    means: () => 'a quick attack',
  },
  {
    say: '(?:long(?:er)?|slow(?:er)?|more) (?:release|tails?|decay)',
    whole: isPitched,
    layer: (layer) => (isPitched(layer) ? call(layer, 'release', '1.6') : layer),
    means: () => 'a longer release',
  },
  {
    say: '(?:short(?:er)?|tight(?:er)?|quick(?:er)?|less) (?:release|tails?|decay)',
    whole: isPitched,
    layer: (layer) => (isPitched(layer) ? call(layer, 'release', '.08') : layer),
    means: () => 'a shorter release',
  },
  {
    say: 'arpeggiat(?:e|ed|ing|ion)|arpeggios?|arps?|arped|(?:finger|cross)[- ]?pick(?:ed|ing)?|broken chords|broken up|one note at a time',
    whole: isPart('Chords', 'Pad'),
    layer: (layer) => {
      if (!isPattern(layer) || !layer.code.includes('.voicing()')) return layer;
      const code = layer.code
        .replace(/\s*\.(?:struct|arp)\("[^"]*"\)/g, '')
        .replace('.voicing()', '.voicing()\n  .arp("0 1 2 3 4 3 2 1")');
      return { ...layer, code };
    },
    means: () => 'played one note at a time',
    anywhere: 'arpeggiated(?: chords)?|(?:finger|cross)[- ]?picked(?: chords)?|broken chords',
  },
  ...([1, -1] as const).map(
    (way): Technique => ({
      say: `(?:(?:${way > 0 ? 'up|raise|higher(?: by)?|\\+' : 'down|drop|lower(?: by)?|-'}) (?:an|one|1|a full) octave|(?:an|one|1) octave (?:${way > 0 ? 'up|higher|above' : 'down|lower|below'})|octave ${way > 0 ? 'up' : 'down'}|${way > 0 ? '8va' : '8vb'})`,
      whole: (layer) => isPitched(layer) || layer.kind === 'drone',
      layer: (layer) => shiftOctave(layer, way),
      means: () => `an octave ${way > 0 ? 'up' : 'down'}`,
    }),
  ),
  // Harmony
  {
    say: '(?:(?:add|with|use|more) )?(?:(?:7ths?|sevenths|9ths?|ninths|extensions|tensions|extended chords|color tones|seventh chords|7th chords))|extend(?:ed)?(?: the)? (?:chords|harmony)|(?:jazzier|richer|lusher|fancier|more (?:complex|interesting|sophisticated)) (?:chords|harmony)|(?:chords|harmony) (?:jazzier|richer|lusher|fancier)',
    scene: overChords((chord, scene) => enrich(chord, scene.root)),
    means: () => 'richer chords',
  },
  {
    say: '(?:(?:only|just|plain|simple|use) )?(?:triads?|three[- ]note chords)(?: only)?|(?:simpler|plainer|simplify the|simplify|basic) (?:chords|harmony)|(?:chords|harmony) (?:simpler|plainer)',
    scene: overChords((chord) => toTriad(chord)),
    means: () => 'plain triads',
    anywhere: 'triads(?: only)?',
  },
  // Structure
  {
    say: `${NUMBER}[- ]?bars? (intro|outro|break ?down|break|build(?:[- ]?up)?)`,
    scene: (scene, [, count, name = '']) => {
      const part = /^intro/.test(name)
        ? 'intro'
        : /^outro/.test(name)
          ? 'outro'
          : /^build/.test(name)
            ? 'build'
            : 'breakdown';
      const arranged = arrange(scene, [part], chordProgressionOf(scene)?.length);
      const titles = {
        intro: /^Intro$/,
        outro: /^Outro$/,
        build: /^(?:Intro|Build)/,
        breakdown: /^Breakdown$/,
      };
      return bars(arranged, titles[part], clamp(Math.round(Number(count)), 1, 64));
    },
    means: ([, count, name]) => `${count}-bar ${name}`,
    anywhere: true,
  },
  {
    say: `(?:the )?(?:drop|drums? (?:come|comes|coming|drop) in|beat (?:drops|comes in|kicks in)|bring the (?:drums|beat) in) after ${NUMBER} bars?`,
    scene: (scene, [, count]) => {
      const length = clamp(Math.round(Number(count)), 1, 64);
      const drums = scene.layers.filter(isDrums);
      const held = drums.length > 0 ? drums : scene.layers.filter(isPart('Bass', 'Melody'));
      if (held.length === 0) return scene;
      return {
        ...scene,
        sections: [
          { name: 'Intro', bars: length },
          { name: 'Drop', bars: 16 },
        ],
        layers: scene.layers.map((layer) => ({ ...layer, rests: held.includes(layer) ? [0] : [] })),
      };
    },
    means: ([, count]) => `drops after ${count} bars`,
    anywhere: true,
  },
  {
    say: `fad(?:e|ing|es) ?in(?: slowly)?(?: (?:over|for|in|of|across))?(?: ${NUMBER} ?(s|secs?|seconds?|m|mins?|minutes?))?`,
    scene: (scene, [, value, unit]) => ({
      ...scene,
      session: { ...scene.session, fadeIn: clamp(value ? toSeconds(value, unit) : 15, 0, 600) },
    }),
    means: ([, value, unit]) => `fades in over ${value ? toSeconds(value, unit) : 15} s`,
    anywhere: true,
  },
  {
    say: `fad(?:e|ing|es) ?out(?: slowly)?(?: (?:over|for|in|of|across))?(?: ${NUMBER} ?(s|secs?|seconds?|m|mins?|minutes?))?`,
    scene: (scene, [, value, unit]) => ({
      ...scene,
      session: { ...scene.session, fadeOut: clamp(value ? toSeconds(value, unit) : 60, 0, 1800) },
    }),
    means: ([, value, unit]) => `fades out over ${value ? toSeconds(value, unit) : 60} s`,
    anywhere: true,
  },
  {
    say: '(?:without|remove (?:the )?|no|cancel (?:the )?|stop (?:the )?) ?(?:sleep )?timer',
    scene: (scene) => ({ ...scene, session: { ...scene.session, minutes: 0 } }),
    means: () => 'plays until you stop it',
    anywhere: true,
  },
  // Tuning and tape
  {
    say: '(?:tune(?:d|ing)? (?:to |of |at )?)?(?:a ?= ?)?432 ?(?:hz)?(?: tuning| pitch)?',
    scene: (scene) => ({ ...scene, master: { ...scene.master, speed: 432 / 440 } }),
    means: () => 'tuned to A = 432 Hz',
    anywhere: true,
  },
  {
    say: '(?:slowed(?: down)?(?: ?(?:and|\\+|&|n) ?reverb(?:ed)?)|chopped (?:and|&|n) screwed)',
    scene: (scene) => ({
      ...scene,
      master: { ...scene.master, speed: 0.84, space: round(clamp(scene.master.space + 0.25, 0, 1)) },
    }),
    means: () => 'slowed, with reverb',
    anywhere: true,
  },
  {
    say: 'nightcore|sped[- ]up version',
    scene: (scene) => ({ ...scene, master: { ...scene.master, speed: 1.22 } }),
    means: () => 'sped up',
    anywhere: true,
  },
  ...(['higher', 'lower'] as const).map(
    (way): Technique => ({
      say:
        way === 'higher'
          ? '(?:higher|raise the) pitch(?:ed)?|pitch(?:ed)?(?: it)? up'
          : '(?:lower|deeper|drop the) pitch(?:ed)?|pitch(?:ed)?(?: it)? down',
      layer: (layer) => shiftOctave(layer, way === 'higher' ? 1 : -1),
      scene: (scene) => {
        // Music keeps its tempo and changes key. Everything else has no key, so the tape runs faster or slower.
        if (scene.layers.some(isPitched))
          return transpose(scene, rootAbove(scene, way === 'higher' ? 3 : -3));
        const speed = round(clamp(scene.master.speed * (way === 'higher' ? 1.12 : 0.88), 0.5, 2));
        return { ...scene, master: { ...scene.master, speed } };
      },
      means: () => `${way} pitch`,
    }),
  ),
  // What it should sound like, for people who go by ear
  {
    say: `${LIKE}(?:old |vintage |cheap |tiny |little |am |fm )*(?:radio|telephone|phone|walkie[- ]talkie|gramophone|phonograph|megaphone|transistor)(?: call| speaker| station)?`,
    scene: place(0.15, bandPass(350, 3000), 0.1),
    layer: (layer) => call(call(layer, 'hpf', '350'), 'lpf', '3000'),
    means: () => 'like an old radio',
  },
  {
    say: `${LIKE}(?:next door|(?:the )?(?:other side of )?(?:a |the )?walls?|(?:another|the next|a different) room|behind (?:a |the )?(?:wall|door)|(?:upstairs|downstairs)|a blanket|a pillow|muffled)`,
    scene: place(0.45, cutPerBand(350, 'above')),
    layer: (layer) =>
      isPattern(layer) ? call(layer, 'lpf', '450') : shapeBands(layer, cutPerBand(350, 'above')),
    means: () => 'heard through a wall',
  },
  {
    say: `${LIKE}(?:under ?water|the deep end|a fish ?bowl)`,
    scene: place(0.7, cutPerBand(450, 'above')),
    means: () => 'as if under water',
  },
  {
    say: `${LIKE}(?:far(?:ther)? away|in the distance|miles away|distant|across the (?:street|valley|lake|field))`,
    scene: (scene) => {
      const moved = shapeMaster(moveSpace(0.25)(scene), cutPerBand(2500, 'above'));
      return { ...moved, master: { ...moved.master, level: gain(moved.master.level, -5) } };
    },
    means: () => 'far away',
  },
  {
    say: `${LIKE}(?:outside|outdoors|open air|a field|nature)`,
    scene: place(0.12, undefined, 1.4),
    means: () => 'out in the open',
  },
  {
    say: `${LIKE}(?:bathroom|shower|tunnel|stairwell|garage|parking garage|swimming pool|empty (?:room|hall|building))`,
    scene: place(0.7),
    means: () => 'in a hard, echoing room',
  },
  {
    say: `(?!cave|cathedral|church|dungeon)${LIKE}(?:cave|cathedral|church|(?:huge |big |large |concert )?(?:hall|arena|stadium)|canyon|big room|huge room)`,
    scene: place(0.95, undefined, 1.3),
    means: () => 'in a huge space',
  },
  {
    say: `${LIKE}(?:small|tiny|little|bedroom|closet|car|cosy|cozy)(?: room| space)?`,
    scene: place(0.15, undefined, 0.8),
    means: () => 'in a small room',
  },
  {
    say: '(?:make it |sound(?:s|ing)? |more )*(?:bigger|fuller|richer|fatter|thicker|larger(?: than life)?|full|big|lush(?:er)?|epic|grander)(?: sound(?:ing)?)?',
    scene: (scene) => {
      const { space, width } = scene.master;
      const wide = {
        ...scene,
        master: {
          ...scene.master,
          space: round(clamp(space + 0.12, 0, 1)),
          width: round(clamp(width + 0.25, 0, 2)),
        },
      };
      return shapeMaster(wide, [2, 2, 1.5, 0.5, 0, 0, 0, 0, 0, 0]);
    },
    means: () => 'bigger and fuller',
  },
  {
    say: '(?:make it |sound(?:s|ing)? )*(?:smaller|thinner|lighter|more delicate)(?: sound(?:ing)?)?',
    scene: (scene) => shapeMaster(moveSpace(-0.12)(scene), [-3, -3, -2, -1, 0, 0, 0, 0, 0, 0]),
    means: () => 'lighter',
  },
  {
    say: '(?:make it |much |even |more )*(?:deep(?:er)?|bassier|heavier|weightier)(?: sound(?:ing)?)?',
    scene: (scene) => shapeMaster(scene, [4, 4, 3, 1, 0, 0, -1, -1.5, -2, -2]),
    means: () => 'deeper',
  },
  {
    say: "(?:something|anything)(?: (?:nice|else|new|more|extra|cool|pretty|subtle|soft|quiet|(?:'s|is) missing|in (?:the )?back(?:ground)?))*|something's missing|missing something|too (?:empty|sparse|bare)|less empty",
    scene: somethingMore,
    means: () => 'one quiet sound more',
  },
  {
    say: '(?:make it |more |hit )*(?:punch(?:y|ier)?|hard(?:er)?[- ]hitting|harder|thump(?:y|ier)?|groovier|bouncier)(?: drums)?',
    scene: (scene) => {
      const rhythm = scene.layers.filter((layer) => isDrums(layer) || isPart('Bass')(layer));
      if (rhythm.length === 0) return scene;
      const layers = scene.layers.map((layer) =>
        rhythm.includes(layer)
          ? { ...layer, level: gain(layer.level, 3), send: round(clamp(layer.send - 0.1, 0, 1)) }
          : layer,
      );
      return shapeMaster({ ...scene, layers }, [1, 2.5, 1.5, 0, 0, 0, 1, 1, 0, 0]);
    },
    layer: (layer) => ({ ...layer, level: gain(layer.level, 3), send: round(clamp(layer.send - 0.1, 0, 1)) }),
    means: () => 'more punch',
  },
  {
    say: '(?:make it |more )*(?:interesting|variety|variation|varied|alive|less predictable|spic(?:e|ier|y)(?: (?:it|things|this))?(?: up)?|mix (?:it|things) up|liven (?:it|things) up|jazz it up)(?: up)?',
    scene: (scene) => ({
      ...scene,
      evolve: round(clamp(scene.evolve + (scene.evolve > 0 ? 0.25 : 0.6), 0, 1)),
    }),
    means: () => 'changes more as it plays',
  },
  {
    say: '(?:make it |sound(?:s|ing)? |a bit |much )*(?:better|nicer|prettier|more (?:beautiful|pretty|musical|professional|polished)|improve(?: it)?|polish(?: it)?|fix(?: it)?)',
    scene: (scene) => {
      const { space, width } = scene.master;
      return {
        ...scene,
        evolve: round(Math.max(scene.evolve, 0.4)),
        master: {
          ...scene.master,
          // Towards a room that flatters most things, from either side.
          space: round(space + (0.55 - space) * 0.6),
          width: round(Math.max(width, 1.25)),
        },
      };
    },
    means: () => 'a kinder room, a wider picture, and small changes as it plays',
  },
  // One sound at a time
  {
    say: '(?:much |even |more )*(gentler|gentle|calmer|calm|smoother|less aggressive|less intense|more subtle|subtler)',
    layer: (layer) => {
      const softer = { ...layer, level: gain(layer.level, -3) };
      if ('tone' in softer) softer.tone = round(clamp(softer.tone - 0.1, 0, 1));
      if ('motion' in softer) softer.motion = round(clamp(softer.motion - 0.2, 0, 1));
      return softer;
    },
    means: () => 'gentler',
  },
  ...([1, -1] as const).map(
    (way): Technique => ({
      say:
        way > 0
          ? '(?:much |a lot |more )*(faster|quicker|busier|denser|busy|frequent|often|active|complex|complicated)'
          : '(?:much |a lot |less )*(slower|sparser|simpler|emptier|busy|frequent|often|active|complex|complicated)',
      layer: (layer, [, word = '']) => {
        if (isPattern(layer)) {
          if (/fast|quick|slow/.test(word)) return call(layer, way > 0 ? 'fast' : 'slow', '2');
          return call(layer, way > 0 ? 'sometimesBy' : 'degradeBy', way > 0 ? '.35, x => x.ply(2)' : '.35');
        }
        if (layer.kind !== 'texture') return layer;
        return { ...layer, density: round(clamp(layer.density + way * 0.25, 0, 1)) };
      },
      means: ([, word = '']) => (/fast|quick|slow/.test(word) ? word : way > 0 ? 'busier' : 'sparser'),
    }),
  ),
  {
    say: '(?:strip (?:it|this|things) (?:back|down)|simplify(?: it| this)?|less (?:stuff|going on|cluttered|crowded)|take (?:something|one|a sound|a layer) (?:away|out|off)|remove (?:something|one|a sound|a layer)|declutter(?: it)?|cleaner|fewer (?:sounds|things|layers|instruments))',
    scene: (scene) => {
      const least = quietest(scene);
      return least ? { ...scene, layers: scene.layers.filter((layer) => layer !== least) } : scene;
    },
    means: () => 'one sound fewer',
  },
];

function bell(hz: number, decibels: number): number[] {
  return BAND_HZ.map((band) => decibels * Math.max(0, 1 - Math.abs(Math.log2(band / hz)) / 1.5));
}

function bandPass(low: number, high: number): number[] {
  const above = cutPerBand(high, 'above');
  return cutPerBand(low, 'below').map((cut, band) => cut + above[band]!);
}

function panOf([, how = '', percent, side = '']: Said): number {
  if (/^[cm]/.test(side)) return 0;
  const amount = percent
    ? clamp(Number(percent), 0, 100) / 100
    : /hard|far/.test(how)
      ? 1
      : /slightly|a |half/.test(how)
        ? 0.3
        : 0.6;
  return round(side.startsWith('l') ? -amount : amount);
}

function withoutFilter(layer: PatternLayer): Layer {
  const cutoff = /\.lpf\((\d+(?:\.\d+)?)\)(?![\s\S]*\.lpf\()/.exec(layer.code)?.[1];
  return call(layer, 'lpf', `${Math.round(clamp(Number(cutoff ?? 6000) * 2, 2000, 16_000))}`);
}

function shiftOctave(layer: Layer, way: 1 | -1): Layer {
  if (layer.kind === 'drone') {
    const notes = layer.notes.map((note) =>
      note.replace(/\d$/, (octave) => `${clamp(Number(octave) + way, 1, 6)}`),
    );
    return { ...layer, notes };
  }
  if (!isPattern(layer) || isDrums(layer)) return layer;
  // Going up and then down again leaves the pattern as it was.
  const before = Number(/\n {2}\.transpose\((-?\d+)\)/.exec(layer.code)?.[1] ?? 0);
  const total = before + way * 12;
  if (Math.abs(total) > 36) return layer;
  if (total === 0) return { ...layer, code: layer.code.replace(/\n {2}\.transpose\(-?\d+\)/, '') };
  return call(layer, 'transpose', `${total}`);
}

/** A technique found in some words, ready to use on a scene. */
export interface Move {
  text: string;
  meaning: string;
  apply: (scene: Scene) => Scene;
}

const moveOf = (technique: Technique, text: string, said: Said): Move => ({
  text,
  meaning: capitalize(technique.means(said)),
  apply: (scene) => {
    const { whole, layer: change } = technique;
    if (technique.scene) return technique.scene(scene, said);
    if (!change || !whole) return scene;
    return onLayers(scene, whole, (layer) => change(layer, said, scene));
  },
});

function onLayers(scene: Scene, fits: (layer: Layer) => boolean, change: (layer: Layer) => Layer): Scene {
  let changed = false;
  const layers = scene.layers.map((layer) => {
    if (!fits(layer)) return layer;
    const next = change(layer);
    if (next !== layer) changed = true;
    return next;
  });
  return changed ? { ...scene, layers } : scene;
}

const LEAD =
  "(?:(?:please|can|could|would|will|you|we|i|just|now|then|also|let's|lets|i'd|like|want|need|needs|try|maybe|to|it|this|that|everything|the whole thing|the mix|the scene|the music|the song|the track|the sound|overall|add|put|apply|use|make|give|set|do|have|play|get|got|turn|should|a|an|the|some|little|bit|of|go|be|with|on|even|slightly|is|are|and|sounds?|feel) )*";
const LINK =
  '(?: (?:is|are|be|should|to|sounds?|sounding|go|goes|a|an|bit|little|lot|much|way|even|with|have|has|get|gets|on|played|play|slightly|in|the|some|by|it|them|up|of|you|we|more))*';
const AFTER =
  '(?: (?:please|overall|a bit|a little|a lot|too|again|instead|now|then|thanks|for me|it|this|everything|to it|on it|to everything|on everything|the whole thing|the mix|the scene|to the whole thing|in the mix))*';

interface Forms {
  technique: Technique;
  alone: RegExp;
  before: RegExp;
  after: RegExp;
  inner: RegExp;
  anywhere: RegExp | undefined;
}

const FORMS: readonly Forms[] = TECHNIQUES.map((technique) => {
  const { say, tail = '', needsTail, anywhere } = technique;
  const optional = needsTail ? '' : '?';
  const end = tail ? `(?<tail>${tail})${optional}` : '(?<tail>)';
  const plain = (source: string) => source.replace(/\((?![?])/g, '(?:');
  const said = plain(say);
  const ending = plain(end);
  const somewhere = anywhere === true ? say : anywhere;
  return {
    technique,
    alone: new RegExp(`^${plain(LEAD)}(?<said>${said})${ending}${AFTER}$`),
    before: new RegExp(
      `^${plain(LEAD)}(?<said>${said})(?: (?:on|to|for|in|from|with|of|at|off))?(?: (?:the|my|all the))? (?<target>.+?)${ending}$`,
    ),
    after: new RegExp(`^${plain(LEAD)}(?<target>.+?)${LINK}[ ]?(?<=[ ])(?<said>${said})${ending}${AFTER}$`),
    inner: new RegExp(`^(?:${say})(?:${tail})?$`),
    anywhere: somewhere
      ? new RegExp(`(?<![\\w-])(?:${somewhere})(?:${tail})${optional}(?![\\w-])`, 'i')
      : undefined,
  };
});

export interface Applied {
  scene: Scene;
  meaning: string;
}

/** Reads one request about the open scene. `find` gives the positions of the sounds that some words name. */
export function useTechnique(
  clause: string,
  scene: Scene,
  find: (words: string) => number[],
): Applied | undefined {
  for (const { technique, alone, before, after, inner } of FORMS) {
    if (technique.layer) {
      for (const form of [before, after]) {
        const groups = form.exec(clause)?.groups;
        if (!groups?.target) continue;
        const named = find(groups.target);
        const said = named.length > 0 ? inner.exec(`${groups.said}${groups.tail ?? ''}`) : null;
        if (!said) continue;
        const { layer: change, means } = technique;
        const wanted = new Set(named.map((index) => scene.layers[index]!));
        const changed = onLayers(
          scene,
          (layer) => wanted.has(layer),
          (layer) => change(layer, said, scene),
        );
        const names = [...wanted].map(layerLabel).join(', ');
        const meaning =
          changed === scene ? `${names} cannot do that: ${means(said)}` : `${names}: ${means(said)}`;
        return { scene: changed, meaning };
      }
    }
    const groups = alone.exec(clause)?.groups;
    const said = groups && inner.exec(`${groups.said}${groups.tail ?? ''}`);
    if (!said || !(technique.scene || technique.whole)) continue;
    const move = moveOf(technique, clause, said);
    const changed = move.apply(scene);
    // Nothing here for it to act on, so another reading may fit better.
    if (changed === scene) continue;
    return { scene: changed, meaning: move.meaning };
  }
  return undefined;
}

const LEFT_OUT = /\b(?:no|not|without|minus|remove|lose|drop)\s+(?:the |an? |any )?$/i;

/** Takes the techniques out of a description. They are used once the scene is there. */
export function takeTechniques(text: string): { rest: string; moves: Move[] } {
  let rest = ` ${text} `;
  const moves: Move[] = [];
  const parts: string[] = [];
  const take = (pattern: RegExp, use: (match: RegExpExecArray) => { move: Move; leave: string }) => {
    const match = pattern.exec(rest);
    if (!match || LEFT_OUT.test(rest.slice(0, match.index))) return;
    const { move, leave } = use(match);
    // In front, so that "without drums, walking bass" does not leave the bass out as well.
    if (leave) parts.push(leave);
    rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
    moves.push(move);
  };

  for (const [name, { say, code }] of Object.entries(GROOVES))
    take(new RegExp(`(?<![\\w-])(?:${say})(?![\\w-])`, 'i'), ([words]) => ({
      leave: 'drums',
      move: {
        text: words,
        meaning: name,
        apply: (scene) =>
          onLayers(scene, isPart('Drums'), (layer) => (isPattern(layer) ? { ...layer, code } : layer)),
      },
    }));
  take(
    /(?<![\w-])walking[- ]bass(?:[- ]?line)?(?![\w-])|(?<![\w-])bass(?:[- ]?line)? (?:that )?walks?(?:ing)?(?![\w-])/i,
    ([words]) => ({
      leave: 'bass',
      move: {
        text: words,
        meaning: 'Walking bass',
        apply: (scene) => {
          const chords = chordProgressionOf(scene) ?? [`${scene.root}m7`];
          const line = `${walkingBass(chords, 'swing')}\n  .s("gm_acoustic_bass").clip(.95).gain(.7)`;
          return onLayers(scene, isPart('Bass'), (layer) =>
            isPattern(layer) ? { ...layer, code: line } : layer,
          );
        },
      },
    }),
  );
  for (const [say, name, change] of BASSES)
    take(new RegExp(`(?<![\\w-])(?:${say})(?![\\w-])`, 'i'), ([words]) => ({
      leave: 'bass',
      move: {
        text: words,
        meaning: capitalize(name),
        apply: (scene) => onLayers(scene, isPart('Bass'), change),
      },
    }));
  for (const { technique, anywhere, inner } of FORMS) {
    if (!anywhere) continue;
    take(anywhere, ([words]) => ({
      leave: /drums|beat/.test(words) ? 'drums' : /chords/.test(words) ? 'chords' : '',
      move: moveOf(technique, words.trim(), inner.exec(words.trim().toLowerCase()) ?? [words]),
    }));
  }
  return { rest: [...new Set(parts), rest.trim()].filter(Boolean).join(', '), moves };
}

/** Things people ask for that the engine has no way to do. Said plainly, so nobody waits to hear them. */
export const CANNOT: readonly (readonly [RegExp, string])[] = [
  [/\bside[- ]?chain(?:ed|ing)?\b|\bduck(?:ed|ing)\b|\bpumping\b/i, 'Sidechain ducking is not available.'],
  [
    /\b(?:multi ?band |parallel |bus |glue )?compress(?:ion|or|ed|ing)?\b(?: it)?/i,
    'There is no compressor. Try “more punch” or set levels in dB.',
  ],
  [/\blimiter\b|\blimiting\b/i, 'The limiter is built in and always on.'],
  [
    /\b(?:phaser|flanger|chorus effect|tremolo|noise gate|vocoder|auto ?tune)\b/i,
    'That effect is not available.',
  ],
  [/\b(?:5|7|9|11)\/(?:4|8)\b/, 'Odd time signatures are not available, so this plays in 4/4.'],
  [/\bmono (?:below|under) \d+ ?(?:hz)?/i, 'Width is for the whole scene, not only for the lows.'],
  [/\b(?:6|12)\/8\b/, 'There is no 6/8 yet. A waltz (3/4) or a shuffle is the closest.'],
];
