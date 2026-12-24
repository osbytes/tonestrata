import { distance } from 'fastest-levenshtein';
import { clamp, Random } from '../dsp/primitives.ts';
import { isMinorish, midiToNote, noteToMidi, rootToPitchClass } from '../music.ts';
import {
  capitalize,
  type Layer,
  type LayerInput,
  layerLabel,
  type Root,
  type Scale,
  Scene,
} from '../scene.ts';
import { arrange, withoutSections } from '../sections.ts';
import { tidyScene } from '../share.ts';
import { findVariant } from '../variants.ts';
import { adjust, INSTRUMENT, instrumentSound } from './adjust.ts';
import { changesBetween } from './changes.ts';
import { chordProgressionOf, setChords } from './chords-in-scene.ts';
import { buildBand, GENRES, type Genre, type GenreName, PARTS, type Part } from './genres.ts';
import { chordsFit, findChords, findProgression, modalChords, spell } from './harmony.ts';
import {
  AMOUNTS,
  DISTANT,
  EDIT_WORDS,
  FILLER,
  LESS,
  type Meaning,
  MORE,
  NEGATIONS,
  NOT_TYPOS,
  PHRASES,
  type Purpose,
} from './lexicon.ts';
import { plainWords } from './phrasing.ts';
import { describedSound, nameDescribed, plainWishes } from './plain.ts';
import { rescale, transpose } from './rekey.ts';
import { MODE_NAMES, plainTheory, resolveRelative, scaleNamed } from './relative.ts';
import { rename } from './rename.ts';
import { surpriseFor } from './surprise.ts';
import { CANNOT, type Move, takeTechniques, withSound } from './techniques.ts';

/** One thing the composer took from the text, so people can see how they were read. */
export interface Understood {
  text: string;
  meaning: string;
}

export interface Composition {
  scene: Scene;
  mode: 'new' | 'edit';
  understood: Understood[];
  /** Words that had no effect. */
  ignored: string[];
  /** Said plainly to the person: what was done instead of what they asked, and what cannot be done. */
  notes: string[];
}

interface Match {
  text: string;
  meaning: Meaning;
  /** −1 very little, 0 normal, 1 a lot. */
  amount: number;
  distant: boolean;
  negated: boolean;
  direction: 'more' | 'less' | undefined;
  /** Follows "and" or "with", so it is a thing of its own beside what came before. */
  besides?: boolean;
  /** Set by "mute" and "unmute". */
  mute?: boolean;
}

const LONGEST_PHRASE = 5;
const SINGLE_WORDS = [...PHRASES.keys()].filter((term) => !term.includes(' ') && term.length >= 4);

const ROOT_NAMES: Record<string, Root> = {
  c: 'C',
  'c#': 'C#',
  db: 'C#',
  d: 'D',
  'd#': 'Eb',
  eb: 'Eb',
  e: 'E',
  f: 'F',
  'f#': 'F#',
  gb: 'F#',
  g: 'G',
  'g#': 'Ab',
  ab: 'Ab',
  a: 'A',
  'a#': 'Bb',
  bb: 'Bb',
  b: 'B',
};

/**
 * Turns a description into a scene, or changes the current scene. Runs offline and always gives the same answer.
 * New scenes still need `levelScene` to set their overall loudness.
 */
export function compose(text: string, current?: Scene, seed = seedFrom(text)): Composition {
  const surprise = surpriseFor(text, seed);
  if (surprise) return composeWords(surprise, undefined, seed, { title: surprise });
  const renamed = current && rename(text, current);
  if (renamed) return { ...renamed, mode: 'edit', ignored: [] };
  const wishes = plainWishes(text);
  if (!current || current.layers.length === 0) return composeWords(wishes, current, seed, { title: text });

  const positions = (scene: Scene, fits: (layer: Layer) => boolean) =>
    scene.layers.flatMap((layer, index) => (fits(layer) ? [index] : []));
  const isPlaying = (word: string) => {
    const meaning = PHRASES.get(word);
    return meaning !== undefined && current.layers.some((layer) => concerns(layer, meaning));
  };
  // With nobody playing bass, the word means the low end.
  const lowEnd = current.layers.some((layer) => layer.kind === 'pattern')
    ? /\b(less|too much) bass\b/gi
    : /\b(less|more|too much) bass\b/gi;
  const spoken = current.layers.some(({ name }) => name === 'Bass')
    ? wishes
    : wishes.replace(lowEnd, '$1 low end');
  const request = nameDescribed(resolveRelative(spoken, current), current, isPlaying);
  const adjusted = adjust(request, current, (said) => {
    const words = said.replace(/^(?:bring|take|turn|put|pull|push|make|get|set) (?=\w)/, '');
    // Part of another sentence, as in "cut the lows and I can't hear the bass".
    if (/\b(?:i|we|you|it|is|are|hear|can't|don't)\b/.test(words)) return [];
    // The name on the sound beats what the word means: "warm drone" is that one, not every drone.
    const name = words.replace(/^the /, '');
    const named = positions(current, (layer) => layerLabel(layer).toLowerCase() === name);
    if (named.length > 0) return named;
    const read = matchWords(tokenize(words));
    // "Piano and remove the crickets" is two requests, and "darker and slower" names no sound.
    if (
      read.asked.length > 0 ||
      read.matches.some(({ meaning, negated }) => negated || !NAMES_A_SOUND.has(meaning.type))
    )
      return [];
    const { ignored } = read;
    // "More" alone is about the scene, not about a sound.
    const matches = read.matches.filter(({ text: said }) => !MORE.has(said) && !LESS.has(said));
    // Words nobody knows may be the important ones, so guessing which sound is meant would be rash.
    if (ignored.length === 0) {
      const named = matches.flatMap(({ meaning }) => concerned(current.layers, meaning));
      const meant = positions(current, (layer) => named.includes(layer));
      if (meant.length > 0) return meant;
    }
    const described = describedSound(words, current);
    return described === undefined ? [] : [described];
  });
  if (!adjusted) return composeWords(request, current, seed, { title: text });
  const { scene, understood, rest } = adjusted;
  if (!rest) {
    const same = changesBetween(current, scene).length === 0;
    const notes = same ? ['It is like that already.'] : [];
    return { scene: tidyScene(scene), mode: 'edit', understood, ignored: [], notes };
  }
  const after = composeWords(rest, scene, seed, { title: text, keep: true });
  return { ...after, understood: [...understood, ...after.understood] };
}

/** What makes sound, as opposed to what changes the sound there is. */
const CREATIVE = new Set<Meaning['type']>([
  'texture',
  'noise',
  'drone',
  'place',
  'genre',
  'part',
  'instrument',
  'music',
  'beat',
  'binaural',
  'purpose',
  'missing',
]);
/** What can pick a sound out of a scene. A kind of music is about all of it. */
const NAMES_A_SOUND = new Set<Meaning['type']>(
  [...CREATIVE].filter((type) => type !== 'genre' && type !== 'purpose'),
);
const ASKS_FOR_NEW =
  /^\s*(?:(?:please|can you|could you|now|ok|okay|hey)[,\s]+)*(?:(?:make|give|play|find|get)\s+(?:me|us)|create|generate|compose|build|write|make|play|i(?:'d like| want| need))\s+(?:me |us )?(?:an?|some)\s+(?!bit|little|lot)/i;
const CHANGES_WHAT_IS_THERE =
  /\b(?:instead|give it|it needs?|needs (?:a|some|more)|bring in|put in|throw in|hear)\b/i;

/** `keep` holds on to the open scene whatever the words are. */
function composeWords(
  text: string,
  current: Scene | undefined,
  seed: number,
  options: { title: string; keep?: boolean },
): Composition {
  const understood: Understood[] = [];
  const note = (words: string, meaning: string) => understood.push({ text: words, meaning });
  const notes: string[] = [];
  let wanted = plainWords(plainTheory(text));
  for (const [pattern, reason] of CANNOT) {
    if (!pattern.test(wanted)) continue;
    notes.push(reason);
    wanted = wanted.replace(pattern, ' ');
  }
  // Chords are read before anything else can take their letters.
  const { rest: described, moves } = takeTechniques(wanted);
  const { rest: withParts, moves: players } = takePlayers(described);
  const settings = readSettings(withParts, note, current);
  const words = tokenize(settings.rest);
  const { matches, ignored, asked } = matchWords(words);
  // "techno 130": a bare number beside music is its tempo.
  const tempo = ignored.find((word) => /^\d{2,3}$/.test(word) && Number(word) >= 50 && Number(word) <= 200);
  if (
    tempo &&
    !settings.bpm &&
    (settings.chords || matches.some(({ meaning }) => ['genre', 'part', 'music'].includes(meaning.type)))
  ) {
    settings.bpm = Number(tempo);
    ignored.splice(ignored.indexOf(tempo), 1);
    note(tempo, `Tempo ${tempo} BPM`);
  }

  const mode = current && current.layers.length > 0 && isAboutOpenScene() ? 'edit' : 'new';
  function isAboutOpenScene(): boolean {
    if (options.keep || CHANGES_WHAT_IS_THERE.test(text)) return true;
    // "Make me some jazz" is a new scene; "make it jazzier" is not.
    if (ASKS_FOR_NEW.test(text) && asked.every((word) => word === 'make')) return false;
    if (asked.length > 0 || matches.length === 0) return true;
    // Only naming what should go is about the scene that is open, too.
    if (matches.every((match) => match.negated)) return true;
    const creative = matches.filter(({ meaning }) => CREATIVE.has(meaning.type));
    if (creative.length === 0)
      return !/^\s*(?:something|anything|some|an?\b.*\b(?:scene|soundscape|place|world|mood|vibe|atmosphere))\b/i.test(
        text,
      );
    if (creative.some(({ meaning }) => meaning.type === 'genre' || meaning.type === 'music')) return false;
    // "Slow filter sweep on the pad" asks for a pad here, not for a scene that is only a pad.
    if (moves.length > 0 && creative.every(({ meaning }) => ['part', 'drone'].includes(meaning.type)))
      return true;
    const playing = creative.every(({ meaning }) =>
      current!.layers.some((layer) => concerns(layer, meaning)),
    );
    // "The drums sound cheap" is about these drums, even though "cheap" means nothing here.
    return playing && (ignored.length > 0 || moves.length > 0 || players.length > 0);
  }

  const random = new Random(seed);
  const base = mode === 'edit' && current ? rekey(current, settings, random) : Scene.parse({ seed });

  let scene: Scene = {
    ...base,
    ...(settings.root && { root: settings.root }),
    ...(settings.scale && { scale: settings.scale }),
    ...(settings.bpm && { bpm: settings.bpm }),
    session: { ...base.session, ...settings.session },
  };
  for (const match of matches) {
    note(match.text, describe(match));
    const reason = standIn(match);
    if (reason && !notes.includes(reason)) notes.push(reason);
  }

  scene = mode === 'edit' ? edit(scene, matches, settings, random) : create(scene, matches, settings, random);
  scene = tuneBeats(scene, settings);
  for (const move of [...players, ...moves]) {
    const changed = move.apply(scene);
    if (changed === scene) notes.push(`Nothing here for “${move.text.trim()}” to change.`);
    else note(move.text.trim(), move.meaning);
    scene = changed;
  }
  if (settings.slash)
    notes.push('Bass notes after a slash are not available, so the chords play without them.');
  if (mode === 'edit' && notes.length === 0 && ignored.length === 0 && current) {
    if (understood.length === 0) notes.push(EXAMPLES);
    else if (!options.keep && changesBetween(current, scene).length === 0)
      notes.push('That changes nothing in this scene.');
  }
  if (mode === 'new') {
    scene.title = titleFrom(options.title);
    scene.description = options.title.trim().slice(0, 280);
    if (understood.length === 0 && text.trim())
      notes.push(
        'Nothing in that is a sound, so this is a calm place to start. Try a place, a mood, an instrument or a kind of music.',
      );
  }
  return { scene: tidyScene(scene), mode, understood, ignored, notes };
}

const EXAMPLES =
  'Say what to add, leave out or change: “add owls”, “less echo”, “play the chords on piano”, “up a fifth”.';

/** "Piano chords" and "flute melody" say who plays what. */
function takePlayers(text: string): { rest: string; moves: Move[] } {
  const moves: Move[] = [];
  const parts: Record<string, string> = {
    chords: 'Chords',
    comping: 'Chords',
    melody: 'Melody',
    lead: 'Melody',
    solo: 'Melody',
    pad: 'Pad',
    bassline: 'Bass',
  };
  const pair = new RegExp(`(?<![\\w-])(${INSTRUMENT}) (${Object.keys(parts).join('|')})s?(?![\\w-])`, 'gi');
  const rest = text.replace(pair, (all, played: string, part: string) => {
    const sound = instrumentSound(played.toLowerCase());
    const name = parts[part.toLowerCase()]!;
    if (!sound) return all;
    moves.push({
      text: all,
      meaning: `${name} on ${played}`,
      apply: (scene) => ({
        ...scene,
        layers: scene.layers.map((layer) => (layer.name === name ? withSound(layer, sound) : layer)),
      }),
    });
    return part;
  });
  return { rest, moves };
}

/** Says so when something close is used in place of what was asked for. */
function standIn({ meaning, text, negated }: Match): string | undefined {
  if (negated) return undefined;
  if (meaning.type === 'missing') return `There is no sound for “${text}” yet.`;
  if (meaning.type === 'instrument' && meaning.closest)
    return `There is no ${text} yet, so ${meaning.closest} plays it.`;
  return undefined;
}

/** A tone at an exact pitch, such as 528 Hz. */
const toneAt = (hertz: number): LayerInput => ({
  kind: 'pattern',
  name: `${hertz} Hz tone`,
  code: `freq(${hertz}).slow(2).s("sine").attack(1.5).release(1.5).clip(1.1).gain(.35)`,
  level: 0.45,
  drift: 0,
  evolve: 0,
});

function tuneBeats(scene: Scene, { carrier, beatMode, tone }: Settings): Scene {
  let result = scene;
  if (carrier || beatMode)
    result = {
      ...result,
      layers: result.layers.map((layer) =>
        layer.kind === 'beat'
          ? { ...layer, ...(carrier && { carrier }), ...(beatMode && { mode: beatMode }) }
          : layer,
      ),
    };
  if (!tone) return result;
  const added = Scene.parse({ layers: [toneAt(tone)] }).layers;
  return {
    ...result,
    layers: [...result.layers.filter(({ name }) => !/ Hz tone$/.test(name)), ...added].slice(-16),
  };
}

interface Settings {
  rest: string;
  bpm?: number;
  root?: Root;
  scale?: Scale;
  /** The scale was asked for by its own name, as "D dorian" is, so the chords should let it be heard. */
  modal?: boolean;
  chords?: string[];
  slash?: boolean;
  beatRate?: number;
  beatMode?: 'binaural' | 'monaural' | 'isochronic';
  carrier?: number;
  /** Hz of a steady tone. */
  tone?: number;
  session: Partial<Scene['session']>;
}

/** Pulls out numbers, keys and chords, which follow fixed forms. */
function readSettings(
  text: string,
  note: (words: string, meaning: string) => void,
  current: Scene | undefined,
): Settings {
  const settings: Settings = { rest: ` ${text} `, session: {} };
  const take = (pattern: RegExp, use: (match: RegExpMatchArray) => string | undefined) => {
    const match = settings.rest.match(pattern);
    if (!match) return;
    const meaning = use(match);
    if (meaning === undefined) return;
    settings.rest = settings.rest.replace(match[0], ' ');
    note(match[0].trim(), meaning);
  };

  for (const pattern of [
    /\b(\d{2,3})\s*(?:bpm|beats per minute)\b/i,
    /\b(?:bpm|tempo)(?:\s+(?:of|to|at|is))?\s+(\d{2,3})\b/i,
  ])
    take(pattern, (match) => {
      settings.bpm = clamp(Number(match[1]), 20, 240);
      return `Tempo ${settings.bpm} BPM`;
    });
  take(
    /\bbell\s+every\s+(\d+(?:\.\d+)?)(?:\s*(?:-|to|~)\s*(\d+(?:\.\d+)?))?\s*(?:min(?:ute)?s?)\b/i,
    (match) => {
      settings.session.bell = match[2] ? `${match[1]}~${match[2]}` : `${match[1]}`;
      return `Bell every ${match[2] ? `${match[1]} to ${match[2]}` : match[1]} min`;
    },
  );
  take(
    /\b(?:for\s+)?(\d+(?:\.\d+)?|an|one|two|three|eight)\s*-?\s*(hours?|hrs?|minutes?|mins?)\b/i,
    (match) => {
      const spelled: Record<string, number> = { an: 1, one: 1, two: 2, three: 3, eight: 8 };
      const amount = spelled[match[1]!.toLowerCase()] ?? Number(match[1]);
      const minutes = clamp(/^h/i.test(match[2]!) ? amount * 60 : amount, 1, 1440);
      settings.session.minutes = minutes;
      settings.session.fadeOut = clamp(minutes * 6, 5, 300);
      return `Stops after ${minutes} min`;
    },
  );
  take(
    /\b(?:(?:at|with|on|using)\s+)?(?:an?\s+)?(\d{2,4})\s*hz\s+carrier\b|\bcarrier\s+(?:of|at)\s+(\d{2,4})\s*hz\b/i,
    (match) => {
      settings.carrier = clamp(Number(match[1] ?? match[2]), 40, 1000);
      return `${settings.carrier} Hz carrier`;
    },
  );
  take(
    /\b(?:solfeggio\s+)?(\d{2,4}(?:\.\d+)?)\s*hz\s+(?:(?:solfeggio|pure|healing|sine|steady|test|miracle|love)\s*)*(?:tone|frequency|wave|sine|solfeggio|healing|note)\b|\bsolfeggio\s+(\d{3})(?:\s*hz)?\b|\b(174|285|396|417|528|639|741|852|963)\s*hz\b/i,
    (match) => {
      const hertz = Number(match[1] ?? match[2] ?? match[3]);
      // Below this it is a rhythm, not a pitch.
      if (hertz <= 50) return undefined;
      settings.tone = clamp(hertz, 40, 8000);
      return `${settings.tone} Hz tone`;
    },
  );
  const mode = /\b(isochronic|monaural)\b/i.exec(settings.rest)?.[1]?.toLowerCase();
  if (mode) settings.beatMode = mode as 'isochronic' | 'monaural';
  take(/\b(?:7\.83\s*hz\s+)?schumann(?:\s+resonance)?(?:\s+(?:at\s+)?7\.83\s*hz)?\b/i, () => {
    settings.beatRate = 7.83;
    return '7.83 Hz beat';
  });
  take(/\b(\d+(?:\.\d+)?)\s*hz\b/i, (match) => {
    const rate = Number(match[1]);
    if (rate < 0.5 || rate > 50) return undefined;
    settings.beatRate = rate;
    return `${rate} Hz beat`;
  });
  take(new RegExp(`\\b([A-Ga-g](?:#|b)?)[\\s-]+(${MODE_NAMES})\\b`, 'i'), (match) => {
    const root = ROOT_NAMES[match[1]!.toLowerCase()];
    // "a minor" can be plain English; a lone lower-case "a" only counts next to the word "in" or "key".
    if (match[1] === 'a' && !/\b(in|key of)\s+a\b/.test(settings.rest)) return undefined;
    if (!root) return undefined;
    settings.root = root;
    settings.scale = scaleNamed(match[2]!);
    settings.modal = isModal(settings.scale);
    return `Key of ${root} ${settings.scale}`;
  });
  take(/\bkey of ([A-G](?:#|b)?)(m)?(?=[\s.,;!]|$)/, (match) => {
    const root = ROOT_NAMES[match[1]!.toLowerCase()];
    if (!root || settings.root) return undefined;
    settings.root = root;
    settings.scale = match[2] ? 'minor' : 'major';
    return `Key of ${root} ${settings.scale}`;
  });

  take(/\bin\s+([A-Gb-g](?:#|b)?)(m)?(?=[\s.,;!]|$)/, (match) => {
    const root = ROOT_NAMES[match[1]!.toLowerCase()];
    if (!root || settings.root) return undefined;
    settings.root = root;
    if (match[2]) settings.scale = 'minor';
    return `Key of ${root}${match[2] ? ' minor' : ''}`;
  });

  take(/\b(?:key|transposed?)(?:\s+(?:to|is))?\s+([A-Ga-g](?:#|b)?)(m)?(?=[\s.,;!]|$)/, (match) => {
    const root = ROOT_NAMES[match[1]!.toLowerCase()];
    if (!root || settings.root) return undefined;
    settings.root = root;
    if (match[2]) settings.scale = 'minor';
    return `Key of ${root}${match[2] ? ' minor' : ''}`;
  });

  if (!settings.scale)
    take(
      /\b(harmonic minor|melodic minor|jazz minor|phrygian dominant|spanish phrygian|hijaz|freygish|whole[- ]tone(?: scale)?|hirajoshi|ionian|dorian|phrygian|lydian|mixolydian|aeolian|locrian|(?:major|minor) pentatonic|pentatonic (?:major|minor))\b/i,
      (match) => {
        settings.scale = scaleNamed(match[1]!.replace(/ scale$/i, ''));
        settings.modal = isModal(settings.scale);
        return `${capitalize(settings.scale)} scale`;
      },
    );
  if (!settings.scale)
    take(/\b(?:in )?(?:an? )?(major|minor) key\b|\bin (major|minor)\b/i, (match) => {
      settings.scale = (match[1] ?? match[2])!.toLowerCase() as Scale;
      return `${capitalize(settings.scale)} key`;
    });

  const run = findChords(settings.rest);
  // Letters beat numerals: in "Am F C G" nothing else is meant.
  const jazzy =
    /\b(?:jazz\w*|lo-?\s?fi|bossa|soul|r&b|rnb|funk|house|ambient|sevenths|7ths|chillhop|bebop|swing)\b/i.test(
      text,
    );
  const known = settings.scale ?? (settings.root ? undefined : current?.scale);
  const progression = run ? undefined : findProgression(settings.rest, known, jazzy);
  if (progression) {
    settings.root ??= current?.root ?? 'C';
    settings.scale ??=
      current && isMinorish(current.scale) === isMinorish(progression.scale!)
        ? current.scale
        : progression.scale;
    settings.chords = spell(progression, settings.root);
    settings.rest = settings.rest
      .replace(progression.text, ' ')
      .replace(/\b(?:chord )?(?:progressions?|changes|cadence|chords?|vamp)\b/i, ' ');
    note(progression.text.trim(), `Chords ${settings.chords.join(' ')}`);
  }
  if (run) {
    settings.chords = run.chords;
    settings.slash = run.slash;
    settings.rest = settings.rest.replace(run.text, ' ');
    note(run.text.trim(), `Chords ${run.chords.join(' ')}`);
    if (!settings.root) {
      const first = /^([A-G](?:#|b)?)(.*)$/.exec(homeOf(run.chords));
      const root = ROOT_NAMES[(first?.[1] ?? 'c').toLowerCase()];
      if (root) settings.root = root;
      settings.scale = /^(m(?!aj)|-)/.test(first?.[2] ?? '') ? 'minor' : 'major';
    }
  }
  return settings;
}

/** The chord a progression comes to rest on: "Dm7 G7 C^7" is in C, though it starts on D. The first, otherwise. */
function homeOf(chords: readonly string[]): string {
  const read = (chord = '') => /^([A-G](?:#|b)?)(.*)$/.exec(chord);
  const last = read(chords.at(-1));
  const before = read(chords.at(-2));
  if (!last || !before) return chords[0]!;
  const pitch = (name = 'C') => rootToPitchClass(ROOT_NAMES[name.toLowerCase()] ?? 'C');
  const fourthUp = (pitch(last[1]) - pitch(before[1]) + 12) % 12 === 5;
  const isDominant = (quality = '') => /^(?:7|9|13)/.test(quality);
  return fourthUp && isDominant(before[2]) && !isDominant(last[2]) ? last[0] : chords[0]!;
}

/** Plain major and minor are what every genre's own chords are in already. */
const isModal = (scale: Scale) => !/^(?:major|minor|blues|major pentatonic|minor pentatonic)$/.test(scale);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z0-9&'/\s,-]/g, ' ')
    .replace(/([a-z])\/([a-z])/g, '$1 $2')
    .replace(/,/g, ' , ')
    .replace(/(\w)-(\w)/g, '$1 $2')
    .split(/\s+/)
    .filter(Boolean);
}

function matchWords(words: string[]): { matches: Match[]; ignored: string[]; asked: string[] } {
  const matches: Match[] = [];
  const ignored: string[] = [];
  /** Words that ask for a change. */
  const asked: string[] = [];
  let amount = 0;
  let distant = false;
  let negated = false;
  let direction: Match['direction'];
  let mute: boolean | undefined;
  let besides = false;
  /** Where the last match ended. */
  let ended = -1;
  /** For each match, whether only "and the" stands between it and the one before, as in "the owls and the rain". */
  const joined: boolean[] = [];
  const reset = () => {
    amount = 0;
    distant = false;
    direction = undefined;
    mute = undefined;
    besides = false;
  };

  for (let index = 0; index < words.length; ) {
    const word = words[index]!;
    if (EDIT_WORDS.has(word)) asked.push(word);

    const phrase = longestPhrase(words, index);
    const meaning = phrase?.meaning ?? (FILLER.has(word) || word in AMOUNTS ? undefined : fuzzy(word));
    if (meaning) {
      const length = phrase?.length ?? 1;
      const text = words.slice(index, index + length).join(' ');
      const joins =
        matches.length > 0 && words.slice(ended, index).every((between) => /^(?:and|the|,)$/.test(between));
      // "fan noise" is a fan, not a fan and noise.
      const before = matches.at(-1)?.meaning.type;
      if (/^noises?$/.test(text) && ended === index && (before === 'texture' || before === 'place')) {
        index++;
        continue;
      }
      index += length;
      ended = index;
      // Words after can qualify too: "thunder in the distance", "rain, very soft".
      const after = words.slice(index, index + 4).join(' ');
      if (/^(in the distance|far away|far off|outside)/.test(after)) distant = true;
      // "mute the thunder and the rain" mutes both.
      if (joins) mute ??= matches.at(-1)?.mute;
      joined.push(joins);
      matches.push({
        text,
        meaning,
        amount: clamp(amount, -1, 1),
        distant,
        negated,
        direction,
        besides,
        mute,
      });
      reset();
      const next = words[index];
      // "no birds or thunder" and "no birds, thunder" both exclude thunder; "no birds with thunder" does not.
      if (next !== 'or' && next !== 'and' && next !== 'nor' && next !== ',') negated = false;
      continue;
    }

    if (/^(?:and|with|plus|also|add|another)$/.test(word)) besides = true;
    if (NEGATIONS.has(word) || word === "don't") negated = true;
    else if (word === 'mute' || word === 'unmute') mute = word === 'mute';
    else if (MORE.has(word) || LESS.has(word)) {
      const wanted = MORE.has(word) ? 'more' : 'less';
      const previous = matches.at(-1);
      // "the rain louder" is about what came before it, "louder rain" about what comes after.
      const follows = words.slice(index + 1, index + 4).find((next) => next !== 'the' && next !== 'a');
      const leads = follows !== undefined && longestPhrase([follows], 0) !== undefined;
      if (
        /^(louder|quieter|softer|heavier|stronger|lighter|fainter|weaker)$/.test(word) &&
        previous &&
        !previous.direction &&
        !leads
      ) {
        // "the owls and the rain quieter" is about both.
        for (let at = matches.length - 1; at >= 0; at--) {
          matches[at]!.direction ??= wanted;
          if (!joined[at]) break;
        }
      } else direction = wanted;
    } else if (word in AMOUNTS) amount += AMOUNTS[word]!;
    else if (DISTANT.has(word) || word === 'distance') distant = true;
    else if (['but', 'with', 'then', 'add', 'plus', 'just', 'only', 'instead'].includes(word))
      negated = false;
    else if (word === ',') {
      if (!matches.at(-1)?.negated) negated = false;
    } else if (!FILLER.has(word) && !EDIT_WORDS.has(word)) ignored.push(word);
    index++;
  }
  // "make it louder" names no sound: it is about the whole scene.
  if (direction && matches.length === 0 && ignored.length === 0) {
    matches.push({
      text: direction,
      meaning: { type: 'music' },
      amount: 0,
      distant: false,
      negated: false,
      direction,
    });
  }
  return { matches, ignored: [...new Set(ignored)], asked };
}

function longestPhrase(words: string[], start: number): { meaning: Meaning; length: number } | undefined {
  for (let length = Math.min(LONGEST_PHRASE, words.length - start); length > 0; length--) {
    const phrase = words.slice(start, start + length).join(' ');
    const meaning = PHRASES.get(phrase);
    if (meaning) return { meaning, length };
  }
  return undefined;
}

/** Forgives typing mistakes, and plurals or endings the lexicon does not list. */
function fuzzy(word: string): Meaning | undefined {
  if (word.length < 5 || NOT_TYPOS.has(word)) return undefined;
  const stem = word.replace(/(ing|ed|es|s|y)$/, '');
  const exact = PHRASES.get(stem) ?? PHRASES.get(`${stem}s`) ?? PHRASES.get(`${stem}e`);
  if (exact && stem.length >= 4) return exact;
  const allowed = word.length >= 9 ? 2 : 1;
  let best: string | undefined;
  let bestDistance = allowed + 1;
  for (const candidate of SINGLE_WORDS) {
    if (
      candidate[0] !== word[0] ||
      (candidate.length < 5 && word.length > 5) ||
      Math.abs(candidate.length - word.length) > allowed
    )
      continue;
    const apart = distance(candidate, word);
    if (apart < bestDistance) {
      bestDistance = apart;
      best = candidate;
    }
  }
  return best ? PHRASES.get(best) : undefined;
}

function describe(match: Match): string {
  const { meaning } = match;
  const name = (() => {
    switch (meaning.type) {
      case 'texture':
        return findVariant(meaning.sound, meaning.variant ?? '').label || capitalize(meaning.sound);
      case 'noise':
        return `${capitalize(meaning.color)} noise`;
      case 'drone':
        return `${capitalize(meaning.timbre)} drone`;
      case 'place':
        return meaning.layers
          .map((layer) => layerLabel(Scene.parse({ layers: [layer] }).layers[0]!))
          .join(', ');
      case 'genre':
        return `${capitalize(meaning.genre)} band`;
      case 'part':
        return capitalize(meaning.part);
      case 'instrument':
        return `Plays ${meaning.sound
          .replace(/^gm_/, '')
          .replace(/_?\d*$/, '')
          .replace(/_/g, ' ')}`;
      case 'music':
        return match.direction ? 'Whole scene' : 'Music';
      case 'mood':
        return 'Mood';
      case 'purpose':
        return `For ${meaning.purpose}`;
      case 'beat':
        return `${meaning.rate} Hz beat`;
      case 'binaural':
        return 'Binaural beat';
      case 'reverb':
        return 'Reverb';
      case 'drift':
        return 'Slow automatic changes';
      case 'evolve':
        return 'Evolves as it plays';
      case 'section':
        if (meaning.section === 'song') return 'Played in sections';
        return meaning.section === 'build' ? 'Builds up' : capitalize(meaning.section);
      case 'missing':
        return 'Not available';
      case 'pomodoro':
        return 'Bell after 25 min, then 5';
    }
  })();
  if (match.mute !== undefined) return `${match.mute ? 'Mute' : 'Unmute'}: ${name}`;
  if (match.negated) return `Leave out: ${name}`;
  if (match.direction) return `${capitalize(match.direction)}: ${name}`;
  if (match.distant) return `${name}, far away`;
  if (match.amount > 0.25) return `${name}, strong`;
  if (match.amount < -0.25) return `${name}, soft`;
  return name;
}

/** Applies "heavy", "faint" and "distant" to a layer. */
function qualify(layer: LayerInput, match: Match): LayerInput {
  let level = clamp((layer.level ?? 0.6) + match.amount * 0.18, 0.12, 0.95);
  const result = { ...layer };
  if (result.kind === 'texture') {
    result.density = clamp((result.density ?? 0.5) + match.amount * 0.35, 0.02, 1);
    if (match.distant) result.tone = clamp((result.tone ?? 0.5) - 0.25, 0, 1);
  }
  if (match.distant) {
    level *= 0.68;
    result.send = clamp((result.send ?? 0.15) + 0.35, 0, 1);
  }
  return { ...result, level: round(level) };
}

function layersFor(match: Match, scene: Scene): LayerInput[] {
  const { meaning } = match;
  switch (meaning.type) {
    case 'texture': {
      const { sound, variant, tweak } = meaning;
      return [qualify({ kind: 'texture', sound, level: 0.6, ...(variant && { variant }), ...tweak }, match)];
    }
    case 'noise':
      return [qualify({ kind: 'noise', color: meaning.color, level: 0.6 }, match)];
    case 'drone':
      return [
        qualify(
          {
            kind: 'drone',
            timbre: meaning.timbre,
            level: 0.5,
            send: 0.4,
            notes: inKey(meaning.notes ?? ['D2', 'A2', 'D3'], scene),
          },
          match,
        ),
      ];
    case 'place':
      return meaning.layers.map((layer) =>
        qualify(
          layer.kind === 'drone' ? { ...layer, notes: inKey(layer.notes ?? ['D2'], scene) } : layer,
          match,
        ),
      );
    case 'beat':
      return [qualify({ kind: 'beat', rate: meaning.rate, level: 0.4, drift: 0, send: 0 }, match)];
    default:
      return [];
  }
}

/** The lexicon writes drones in D; move them to the scene's root by the shorter way round. */
function inKey(notes: readonly string[], scene: Scene): string[] {
  const up = (rootToPitchClass(scene.root) - 2 + 12) % 12;
  const shift = up > 6 ? up - 12 : up;
  return notes.map((note) => midiToNote((noteToMidi(note) ?? 38) + shift));
}

function identity(layer: LayerInput): string {
  if (layer.kind === 'texture') return `texture:${layer.sound}:${layer.variant ?? ''}`;
  if (layer.kind === 'noise') return `noise:${layer.color}`;
  if (layer.kind === 'pattern') return `pattern:${layer.name}`;
  return layer.kind;
}

/** Whether two layers are of one sound, whichever kind of it they are. */
const sameSound = (one: LayerInput, other: LayerInput) =>
  one.kind === 'texture' && other.kind === 'texture'
    ? one.sound === other.sound
    : identity(one) === identity(other);

/** `replaces` picks, among layers of the same sound but another kind, the ones an addition stands in for. */
function merge(
  layers: LayerInput[],
  additions: LayerInput[],
  replaces: (layer: LayerInput) => boolean = () => false,
): LayerInput[] {
  const result = [...layers];
  for (const addition of additions) {
    let index = result.findIndex((layer) => identity(layer) === identity(addition));
    if (index < 0) index = result.findIndex((layer) => sameSound(layer, addition) && replaces(layer));
    // Something named on its own beats the same thing implied by a place.
    if (index >= 0) result[index] = addition;
    else result.push(addition);
  }
  return result;
}

/** "D dorian" played over plain minor chords is just D minor, so a mode brings chords of its own. */
const chordsForMode = ({ modal }: Settings, { root, scale }: Scene): string[] | undefined =>
  modal ? modalChords(scale, root) : undefined;

const DEFAULT_GENRE: GenreName = 'ambient';

function create(base: Scene, matches: Match[], settings: Settings, random: Random): Scene {
  let scene = { ...base };
  const wanted = matches.filter((match) => !match.negated);
  const genreMatch = wanted.find((match) => match.meaning.type === 'genre');
  let genre = genreMatch?.meaning.type === 'genre' ? genreMatch.meaning.genre : undefined;
  const purposes = wanted.flatMap((match) =>
    match.meaning.type === 'purpose' ? [match.meaning.purpose] : [],
  );
  const parts = wanted.flatMap((match) => (match.meaning.type === 'part' ? [match.meaning.part] : []));
  const instrument = wanted.flatMap((match) =>
    match.meaning.type === 'instrument' ? [match.meaning.sound] : [],
  )[0];
  const wantsMusic =
    wanted.some((match) => match.meaning.type === 'music') ||
    settings.chords ||
    instrument ||
    parts.length > 0;
  if (!genre && wantsMusic)
    genre = settings.chords
      ? parts.includes('drums')
        ? 'lofi'
        : 'folk'
      : parts.includes('drums')
        ? 'lofi'
        : wanted.some(({ text }) => /^(backing|jam)/.test(text))
          ? 'rock'
          : DEFAULT_GENRE;

  let music: LayerInput[] = [];
  if (genre) {
    const recipe: Genre = GENRES[genre];
    const mood = wanted.flatMap((match) =>
      match.meaning.type === 'mood' && match.meaning.mood.scale ? [match.meaning.mood.scale] : [],
    )[0];
    const style = genreMatch?.meaning.type === 'genre' ? genreMatch.meaning : undefined;
    const bpm = style?.bpm ?? recipe.bpm;
    scene.scale = settings.scale ?? mood ?? style?.scale ?? recipe.scale;
    scene.root = settings.root ?? random.pick<Root>(['C', 'D', 'Eb', 'E', 'F', 'G', 'A', 'Bb']);
    scene.bpm = settings.bpm ?? Math.round(random.between(bpm[0], bpm[1]));
    scene.master = { ...scene.master, space: recipe.space };
    const excluded = excludedParts(matches);
    // Naming parts with a genre ("jazz with drums") adds emphasis; naming them alone asks for only those.
    const chosen =
      genreMatch || parts.length === 0
        ? PARTS
        : settings.chords
          ? [...new Set<Part>([...parts, 'chords'])]
          : parts;
    music = buildBand({
      genre,
      root: scene.root,
      scale: scene.scale,
      random,
      chords: settings.chords ?? chordsForMode(settings, scene),
      lead: instrument ?? style?.lead,
      parts: chosen.filter((part) => !excluded.has(part)),
    });
    if (music.length === 0)
      music = buildBand({ genre, root: scene.root, scale: scene.scale, random, parts: PARTS });
    if (genreMatch)
      music = music.map((layer) => ({
        ...layer,
        level: clamp((layer.level ?? 0.6) + genreMatch.amount * 0.12, 0.2, 0.95),
      }));
    if (genreMatch) {
      const already = new Set(
        wanted.flatMap((match) => (match.meaning.type === 'texture' ? [match.meaning.sound] : [])),
      );
      music.push(
        ...(recipe.textures ?? [])
          .filter(({ sound }) => !already.has(sound))
          .map(({ sound, level }): LayerInput => ({ kind: 'texture', sound, level })),
      );
    }
  }

  let layers: LayerInput[] = [];
  const places = wanted.filter((match) => match.meaning.type === 'place');
  const named = wanted.filter((match) => match.meaning.type !== 'place');
  for (const match of places) layers = merge(layers, layersFor(match, scene), () => true);
  const implied = new Set(layers);
  for (const match of named) {
    const { meaning, besides } = match;
    // "Light rain on a tin roof" is one rain; "rain and hail" is two.
    const says =
      meaning.type === 'texture' && meaning.variant && !besides
        ? layers.find((layer) => layer.kind === 'texture' && layer.sound === meaning.sound && !layer.variant)
        : undefined;
    const additions = layersFor(match, scene).map((layer) =>
      says && !implied.has(says) ? { ...says, ...meaningTweak(meaning), level: says.level } : layer,
    ) as LayerInput[];
    layers = merge(layers, additions, (layer) => implied.has(layer) || layer === says);
  }
  for (const place of places) {
    if (place.meaning.type === 'place' && place.meaning.space !== undefined && !genre) {
      scene.master = { ...scene.master, space: place.meaning.space };
    }
  }

  const askedForBeat =
    settings.beatRate ??
    (wanted.some((match) => match.meaning.type === 'binaural') ? beatFor(purposes) : undefined);
  const beatLayer = layers.find((layer) => layer.kind === 'beat');
  if (askedForBeat && beatLayer?.kind === 'beat') {
    if (settings.beatRate) beatLayer.rate = settings.beatRate;
  } else if (askedForBeat) {
    layers.push({ kind: 'beat', rate: askedForBeat, level: 0.4, drift: 0, send: 0 });
  }
  if (layers.some((layer) => layer.kind === 'beat') && layers.length === 1 && !genre) {
    layers.unshift({ kind: 'noise', color: 'brown', level: 0.6 });
  }

  // Behind music, environments step back so the music leads.
  if (music.length > 0 && layers.length > 0) {
    layers = layers.map((layer) => ({ ...layer, level: round((layer.level ?? 0.6) * 0.82) }));
  }
  layers = [...layers, ...music];
  if (layers.length === 0 && settings.tone) return { ...scene, layers: [] };
  if (layers.length === 0) layers = startingPoint(purposes, random);
  const left = removeNegated(layers, matches, true);
  // Asking for a thing and against it leaves nothing. A scene without it is closer to what was meant.
  layers = left.length > 0 ? left : removeNegated(startingPoint(purposes, random), matches, true);

  scene = { ...scene, layers: Scene.parse({ layers: layers.slice(0, 16) }).layers };
  scene = applyPurposes(scene, purposes, settings);
  scene = applyMoods(scene, wanted, false);
  return scene;
}

function beatFor(purposes: Purpose[]): number {
  if (purposes.includes('sleep')) return 2.5;
  if (purposes.includes('meditation')) return 6;
  if (purposes.includes('focus')) return 14;
  return 10;
}

/** When only a purpose is given ("help me sleep"), a good first scene for it. */
function startingPoint(purposes: Purpose[], random: Random): LayerInput[] {
  const purpose = purposes.includes('baby') ? 'baby' : purposes[0];
  switch (purpose) {
    case 'sleep':
      return [
        { kind: 'noise', color: 'brown', level: 0.68 },
        { kind: 'texture', sound: 'rain', level: 0.45, density: 0.35, tone: 0.3 },
      ];
    case 'focus':
      return [
        { kind: 'noise', color: 'pink', level: 0.45 },
        { kind: 'texture', sound: 'cafe', level: 0.42, density: 0.4, tone: 0.35 },
        { kind: 'texture', sound: 'rain', level: 0.45 },
      ];
    case 'meditation':
      return [
        { kind: 'texture', sound: 'bowls', level: 0.6, density: 0.3 },
        { kind: 'drone', timbre: 'warm', notes: ['D2', 'A2', 'D3'], level: 0.45, tone: 0.25, send: 0.4 },
        { kind: 'texture', sound: 'stream', level: 0.35, density: 0.3 },
      ];
    case 'masking':
      return [
        { kind: 'noise', color: 'green', level: 0.62 },
        { kind: 'noise', color: 'brown', level: 0.5 },
        { kind: 'texture', sound: 'cafe', level: 0.38, density: 0.7 },
      ];
    case 'baby':
      return [
        { kind: 'texture', sound: 'heartbeat', level: 0.5, density: 0.35 },
        {
          kind: 'noise',
          color: 'pink',
          level: 0.55,
          bands: [0.6, 0.6, 0.6, 0.55, 0.5, 0.45, 0.35, 0.2, 0.1, 0.05],
        },
      ];
    default:
      return random.pick<LayerInput[]>([
        [
          { kind: 'texture', sound: 'ocean', level: 0.66 },
          { kind: 'drone', timbre: 'warm', notes: ['D2', 'A2', 'E3'], level: 0.42, send: 0.4 },
        ],
        [
          { kind: 'texture', sound: 'stream', level: 0.55 },
          { kind: 'texture', sound: 'birds', level: 0.48 },
          { kind: 'texture', sound: 'leaves', level: 0.4 },
        ],
        [
          { kind: 'texture', sound: 'rain', level: 0.62 },
          { kind: 'drone', timbre: 'glass', notes: ['D3', 'A3', 'E4'], level: 0.4, send: 0.5 },
        ],
      ]);
  }
}

function applyPurposes(scene: Scene, purposes: Purpose[], settings: Settings): Scene {
  let result = scene;
  for (const purpose of purposes) {
    if (purpose === 'sleep' || purpose === 'baby') {
      result = shiftTone(result, -0.12, -0.15);
      if (settings.session.minutes === undefined && result.session.minutes === 0 && purpose === 'sleep') {
        result = { ...result, session: { ...result.session, minutes: 60, fadeOut: 300 } };
      }
    }
    if (purpose === 'relax' || purpose === 'meditation') result = shiftTone(result, -0.05, -0.05);
    if (purpose === 'focus') result = shiftTone(result, 0, -0.12);
  }
  return result;
}

function shiftTone(scene: Scene, tone: number, motion = 0, density = 0): Scene {
  return {
    ...scene,
    layers: scene.layers.map((layer): Layer => {
      if (layer.kind === 'texture') {
        return {
          ...layer,
          tone: round(clamp(layer.tone + tone, 0, 1)),
          motion: round(clamp(layer.motion + motion, 0, 1)),
          density: round(clamp(layer.density + density, 0, 1)),
        };
      }
      if (layer.kind === 'drone') {
        return {
          ...layer,
          tone: round(clamp(layer.tone + tone, 0, 1)),
          motion: round(clamp(layer.motion + motion, 0, 1)),
        };
      }
      if (layer.kind === 'noise' && tone !== 0) {
        const bands = layer.bands.map((value, band) =>
          round(clamp(value * (1 + (tone * (band - 4.5)) / 2.5), 0, 1)),
        );
        return { ...layer, bands };
      }
      return layer;
    }),
  };
}

function applyMoods(scene: Scene, matches: Match[], editing: boolean): Scene {
  let result = scene;
  for (const { meaning, amount, direction } of matches) {
    const way = direction === 'less' ? -1 : 1;
    if (meaning.type === 'reverb') {
      const space = round(clamp(result.master.space + way * (0.2 + amount * 0.1), 0, 1));
      result = { ...result, master: { ...result.master, space } };
    }
    if (meaning.type === 'drift') {
      const mode = result.drift.mode === 'off' ? 'soft' : result.drift.mode;
      result = { ...result, drift: { ...result.drift, mode } };
    }
    if (meaning.type === 'evolve') {
      const evolve = editing && result.evolve > 0 ? result.evolve + 0.2 + amount * 0.4 : 0.6 + amount * 0.35;
      result = { ...result, evolve: round(clamp(evolve, 0.15, 1)) };
    }
    if (meaning.type === 'pomodoro') result = { ...result, session: { ...result.session, bell: '25+5' } };
    if (meaning.type !== 'mood') continue;
    const { mood } = meaning;
    const strength = (1 + amount * 0.5) * way;
    result = shiftTone(
      result,
      (mood.tone ?? 0) * strength,
      (mood.motion ?? 0) * strength,
      (mood.density ?? 0) * strength,
    );
    const tempo = mood.tempo ? 1 + (mood.tempo - 1) * strength : 1;
    const eq = result.master.eq.map((gain, band) =>
      round(clamp(gain + (mood.tone ?? 0) * strength * (band - 4.5) * 2.2, -18, 18)),
    );
    result = {
      ...result,
      bpm: Math.round(clamp(result.bpm * tempo, 20, 240)),
      master: {
        ...result.master,
        space: round(clamp(result.master.space + (mood.space ?? 0) * strength, 0, 1)),
        width: round(clamp(result.master.width + (mood.width ?? 0) * strength, 0, 2)),
        // Pattern layers carry their own filters, so the master tilt is what darkens or brightens music.
        eq: mood.tone && result.layers.some((layer) => layer.kind === 'pattern') ? eq : result.master.eq,
      },
    };
    // The same kind of scale already suits the chords, so only a change between major and minor rewrites them.
    if (editing && mood.scale && way > 0 && isMinorish(mood.scale) !== isMinorish(result.scale))
      result = rekey(result, { scale: mood.scale }, new Random(result.seed));
  }
  return applySections(result, matches);
}

function applySections(scene: Scene, matches: Match[]): Scene {
  const wanted = matches.flatMap(({ meaning }) => (meaning.type === 'section' ? [meaning.section] : []));
  return wanted.length > 0 ? arrange(scene, wanted, existingChords(scene)?.length) : scene;
}

function excludedParts(matches: Match[]): Set<Part> {
  return new Set(
    matches.flatMap((match) => (match.negated && match.meaning.type === 'part' ? [match.meaning.part] : [])),
  );
}

/** What a word for one kind of a sound sets on a layer that has another kind of it. */
const meaningTweak = (meaning: Meaning) =>
  meaning.type === 'texture' ? { variant: meaning.variant ?? '', ...meaning.tweak } : {};

const isExactly = (layer: LayerInput, meaning: Meaning) =>
  meaning.type === 'texture' &&
  layer.kind === 'texture' &&
  layer.sound === meaning.sound &&
  (layer.variant ?? '') === (meaning.variant ?? '');

/** The layers some words are about. With hail and rain playing, "hail" is only the hail. */
function concerned<T extends LayerInput>(layers: readonly T[], meaning: Meaning): T[] {
  const all = layers.filter((layer) => concerns(layer, meaning));
  if (meaning.type !== 'texture' || !meaning.variant) return all;
  const exact = all.filter((layer) => isExactly(layer, meaning));
  return exact.length > 0 ? exact : all;
}

function concerns(layer: LayerInput, meaning: Meaning): boolean {
  switch (meaning.type) {
    case 'texture':
      return layer.kind === 'texture' && layer.sound === meaning.sound;
    case 'noise':
      // Plain "noise" means whichever noise is there.
      return layer.kind === 'noise' && (meaning.color === 'white' || layer.color === meaning.color);
    case 'drone':
      return layer.kind === 'drone';
    case 'place':
      return meaning.layers.some((other) => sameSound(other, layer));
    case 'part':
      return layer.kind === 'pattern' && layer.name === capitalize(meaning.part);
    case 'instrument':
      return (
        layer.kind === 'pattern' &&
        new RegExp(`["'\\s<[(]${meaning.sound.replace(/_?\d*$/, '')}`).test(layer.code ?? '')
      );
    case 'genre':
      return layer.kind === 'pattern';
    case 'music':
      return layer.kind === 'pattern' || layer.kind === 'drone';
    case 'beat':
    case 'binaural':
      return layer.kind === 'beat';
    default:
      return false;
  }
}

/** `strictly` keeps the birds in "birds but no doves". In a scene that plays, "no fireplace" means the fire there is. */
function removeNegated<T extends LayerInput>(layers: T[], matches: Match[], strictly = false): T[] {
  const removed = matches
    .filter((match) => match.negated)
    .flatMap(({ meaning }) => {
      const found = concerned(layers, meaning);
      return strictly && meaning.type === 'texture' && meaning.variant
        ? found.filter((layer) => isExactly(layer, meaning))
        : found;
    });
  return layers.filter((layer) => !removed.includes(layer));
}

function edit(base: Scene, matches: Match[], settings: Settings, random: Random): Scene {
  let scene: Scene = { ...base, layers: removeNegated(base.layers, matches) };
  for (const { meaning, negated } of matches) {
    if (negated && meaning.type === 'reverb') scene = { ...scene, master: { ...scene.master, space: 0 } };
    if (negated && meaning.type === 'evolve') scene = { ...scene, evolve: 0 };
    if (negated && meaning.type === 'section') scene = withoutSections(scene);
  }
  const active = matches.filter((match) => !match.negated);
  for (const match of active) {
    const { meaning, direction } = match;
    let targets = concerned(scene.layers, meaning);
    if (match.mute !== undefined) {
      const { mute } = match;
      scene = {
        ...scene,
        layers: scene.layers.map((layer) => (targets.includes(layer) ? { ...layer, mute } : layer)),
      };
      continue;
    }
    if (direction && meaning.type === 'music' && matches.length === 1) {
      const change = direction === 'more' ? 0.12 : -0.12;
      scene = {
        ...scene,
        master: { ...scene.master, level: round(clamp(scene.master.level + change, 0.1, 1)) },
      };
      continue;
    }
    // "Make it a tin roof" is about the rain there is. "Add hail" and "and hail" want it as well.
    if (meaning.type === 'texture' && meaning.variant && targets.length > 0 && direction !== 'less') {
      const { sound, variant, tweak } = meaning;
      const [first] = targets;
      if (!targets.some((layer) => isExactly(layer, meaning))) {
        if (match.besides) targets = [];
        else {
          const changed = { ...first, sound, variant, ...tweak } as Layer;
          scene = { ...scene, layers: scene.layers.map((layer) => (layer === first ? changed : layer)) };
          targets = [changed];
        }
      }
    }
    // Less of what is not there is what there is.
    if (targets.length === 0 && direction === 'less') continue;
    // "More cinematic" wants that kind of music, not the music there is louder.
    const restyles = meaning.type === 'genre' && direction !== 'less';
    if (targets.length > 0 && !restyles && (direction || match.amount !== 0 || match.distant)) {
      const way = direction === 'more' ? 1 : direction === 'less' ? -1 : 0;
      // "A bit louder" is a smaller step than "louder", and "a lot quieter" a bigger one.
      const change = way === 0 ? match.amount * 0.15 : way * 0.15 * clamp(1 + match.amount * 0.8, 0.35, 1.8);
      scene = {
        ...scene,
        layers: scene.layers.map((layer): Layer => {
          if (!targets.includes(layer)) return layer;
          const level = round(clamp(layer.level + change - (match.distant ? 0.15 : 0), 0.05, 1));
          return layer.kind === 'texture'
            ? { ...layer, level, density: round(clamp(layer.density + change * 0.8, 0, 1)) }
            : { ...layer, level };
        }),
      };
      continue;
    }
    if (targets.length > 0 && meaning.type !== 'genre') continue;
    let additions = layersFor(match, scene);
    if (meaning.type === 'genre') {
      const recipe: Genre = GENRES[meaning.genre];
      const bpm = meaning.bpm ?? recipe.bpm;
      if (!settings.bpm) scene = { ...scene, bpm: Math.round(random.between(bpm[0], bpm[1])) };
      scene = { ...scene, layers: scene.layers.filter((layer) => layer.kind !== 'pattern') };
      additions = buildBand({
        genre: meaning.genre,
        root: scene.root,
        scale: scene.scale,
        random,
        chords: settings.chords ?? chordsForMode(settings, scene),
        lead: meaning.lead,
      });
    } else if (meaning.type === 'part' || meaning.type === 'instrument' || meaning.type === 'music') {
      const parts: Part[] =
        meaning.type === 'part'
          ? [meaning.part]
          : meaning.type === 'instrument'
            ? ['melody']
            : ['chords', 'pad', 'bass', 'melody'];
      additions = buildBand({
        genre: guessGenre(scene, parts),
        root: scene.root,
        scale: scene.scale,
        random,
        chords: existingChords(scene),
        lead: meaning.type === 'instrument' ? meaning.sound : undefined,
        parts,
      });
      if (meaning.type === 'instrument')
        scene = {
          ...scene,
          layers: scene.layers.filter((layer) => layer.kind !== 'pattern' || layer.name !== 'Melody'),
        };
    }
    scene = { ...scene, layers: Scene.parse({ layers: merge(scene.layers, additions).slice(0, 16) }).layers };
  }
  if (settings.chords) scene = replaceChords(scene, settings.chords, random);
  if (settings.beatRate) {
    const rate = settings.beatRate;
    const layers = scene.layers.filter((layer) => layer.kind !== 'beat');
    scene = {
      ...scene,
      layers: Scene.parse({
        layers: [...layers, { kind: 'beat', rate, level: 0.4, drift: 0, send: 0 }].slice(-16),
      }).layers,
    };
  }
  const purposes = active.flatMap(({ meaning }) => (meaning.type === 'purpose' ? [meaning.purpose] : []));
  return applyMoods(applyPurposes(scene, purposes, settings), active, true);
}

/** Moves a scene to another key, and gives it new chords when it goes between major and minor. */
function rekey(
  scene: Scene,
  wanted: Pick<Settings, 'root' | 'scale' | 'chords' | 'modal'>,
  random: Random,
): Scene {
  const { root = scene.root, scale = scene.scale } = wanted;
  const moved = root === scene.root ? scene : transpose(scene, root);
  if (scale === scene.scale) return moved;
  const result = rescale(moved, scale);
  const playing = existingChords(moved);
  const modal = wanted.modal && !wanted.chords ? modalChords(scale, root) : undefined;
  if (modal && playing)
    return chordsFit(playing, root, scale) ? result : replaceChords(result, modal, random);
  if (isMinorish(scale) === isMinorish(scene.scale) || wanted.chords || !existingChords(scene)) return result;
  const genre = guessGenre(scene, ['chords']);
  const fresh = buildBand({ genre, root, scale, random, parts: ['chords'] });
  const chords = existingChords(Scene.parse({ layers: fresh }));
  return chords ? replaceChords(result, chords, random) : result;
}

/** One part of a band in the scene's key and tempo, over its chords. Another `seed` writes another. */
export function partFor(scene: Scene, part: Part, seed: number): Layer {
  const [written] = buildBand({
    genre: guessGenre(scene, [part]),
    root: scene.root,
    scale: scene.scale,
    random: new Random(seed),
    chords: existingChords(scene),
    parts: [part],
  });
  return Scene.parse({ layers: [written ?? { kind: 'pattern', name: capitalize(part) }] }).layers[0]!;
}

/** Finds a genre that has the wanted part and suits the tempo already set. */
export function guessGenre(scene: Scene, parts: readonly Part[]): GenreName {
  const names: GenreName[] =
    scene.bpm < 66
      ? ['ambient', 'cinematic', 'lofi']
      : scene.bpm < 100
        ? ['lofi', 'folk', 'cinematic']
        : ['house', 'bossa', 'folk'];
  return names.find((name) => parts.some((part) => part in GENRES[name].parts)) ?? 'lofi';
}

/** New parts follow the chords that are already playing. */
export const existingChords = chordProgressionOf;

function replaceChords(scene: Scene, chords: string[], random: Random): Scene {
  const changed = setChords(scene, chords);
  if (changed !== scene) return changed;
  const added = buildBand({
    genre: guessGenre(scene, ['chords']),
    root: scene.root,
    scale: scene.scale,
    random,
    chords,
    parts: ['chords', 'bass'],
  });
  return { ...scene, layers: Scene.parse({ layers: [...scene.layers, ...added].slice(0, 16) }).layers };
}

export function titleFrom(text: string): string {
  const clean = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(please\s+)?(make|create|generate|give|play)(\s+me)?\s+(an?\s+|some\s+)?/i, '');
  if (!clean) return 'Untitled';
  const short = clean.length <= 60 ? clean : `${clean.slice(0, 57).replace(/\s+\S*$/, '')}…`;
  const title = short.replace(/[.,;:!]+$/, '');
  // Small Roman numerals are minor chords, so "ii-V-I" stays as it is.
  return /^[iv]+[°ø7]?[\s-]+[iv]/i.test(title) ? title : capitalize(title);
}

export function seedFrom(text: string): number {
  let hash = 0x811c9dc5;
  for (const char of text.trim().toLowerCase()) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return hash >>> 0;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
