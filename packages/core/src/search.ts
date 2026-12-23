import { conceptsOf, FILLER, type Meaning, NOT_TYPOS, PHRASES } from './compose/lexicon.ts';
import { type Category, PRESETS, type Preset } from './presets.ts';
import { type Layer, layerLabel, type Scene } from './scene.ts';

/** What something is about, and how much, from 0 to 1. Lets a search find it by meaning. */
export type About = ReadonlyMap<string, number>;

export interface Searchable {
  label: string;
  /** Shown beside the label, and searched too. */
  hint?: string;
  group?: string;
  /** Other words people may type for it. Never shown. */
  also?: string;
  about?: About;
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}|['’]/gu, '')
    .toLowerCase();
const wordsOf = (text: string): string[] => plain(text).match(/[\p{L}\p{N}#&]+/gu) ?? [];
const singular = (word: string) => (word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word);

const TERMS = new Map<string, Meaning>();
const SINGULAR_TERMS = new Map<string, Meaning>();
for (const [term, meaning] of PHRASES) {
  const words = wordsOf(term);
  TERMS.set(words.join(' '), meaning);
  const key = words.map(singular).join(' ');
  if (!SINGULAR_TERMS.has(key)) SINGULAR_TERMS.set(key, meaning);
}
const LONGEST_TERM = Math.max(...[...TERMS.keys()].map((term) => term.split(' ').length));

interface Phrase {
  words: string[];
  meaning: Meaning | undefined;
}

/** Splits words into the longest phrases that mean something, and single words. */
function phrasesIn(words: readonly string[]): Phrase[] {
  const phrases: Phrase[] = [];
  for (let start = 0; start < words.length; ) {
    let length = Math.min(LONGEST_TERM, words.length - start);
    let meaning: Meaning | undefined;
    for (; length > 0; length--) {
      const some = words.slice(start, start + length);
      meaning = TERMS.get(some.join(' '));
      if (!meaning && !(length === 1 && FILLER.has(some[0]!)))
        meaning = SINGULAR_TERMS.get(some.map(singular).join(' '));
      if (meaning) break;
    }
    phrases.push({ words: words.slice(start, start + Math.max(1, length)), meaning });
    start += Math.max(1, length);
  }
  return phrases;
}

/** What the words say outright. "Beach" is about beaches here, not about every sound of one. */
function aboutText(text: string, types?: readonly Meaning['type'][]): [string, number][] {
  return phrasesIn(wordsOf(text)).flatMap(({ meaning }) => {
    if (!meaning || (types && !types.includes(meaning.type))) return [];
    const { own } = conceptsOf(meaning);
    return own ? [[own, 1] as [string, number]] : [];
  });
}

const instrumentsIn = (code: string) => code.match(/\b(?:gm_\w+|piano|sawtooth|square|sine)\b/g) ?? [];

function aboutSound(layer: Layer): string[] {
  switch (layer.kind) {
    case 'texture':
      return [`texture:${layer.sound}`];
    case 'noise':
      return [`noise:${layer.color}`];
    case 'drone':
      return [`drone:${layer.timbre}`];
    case 'beat':
      return [
        ...conceptsOf({ type: 'binaural' }).all.keys(),
        ...conceptsOf({ type: 'beat', rate: layer.rate }).all.keys(),
      ];
    case 'pattern':
      return [
        ...aboutText(layer.name, ['part']).map(([concept]) => concept),
        ...instrumentsIn(layer.code).map((sound) => `instrument:${sound}`),
      ];
  }
}

/** `name` is what the sound is shown as, where that says more than the layer does. */
export function aboutLayer(layer: Layer, name = layerLabel(layer)): About {
  return new Map([
    ...aboutText(name, ['purpose']),
    ...aboutSound(layer).map((concept) => [concept, 1] as const),
  ]);
}

/** Its sounds count by how loud they are. */
function aboutScene(scene: Scene, category = ''): About {
  const about = new Map<string, number>([
    // Descriptions mention things in passing, such as a small club, so only what they say of its use or feeling counts.
    ...aboutText(scene.description, ['purpose', 'mood', 'evolve']),
    ...aboutText(`${category} ${scene.title}`, ['purpose', 'mood', 'evolve', 'genre', 'place', 'music']),
  ]);
  const loudest = Math.max(...scene.layers.map(({ level }) => level), 0.01);
  for (const layer of scene.layers)
    for (const concept of aboutSound(layer))
      about.set(concept, Math.max(about.get(concept) ?? 0, layer.level / loudest));
  return about;
}

/** What a search needs to know of a scene, whether ready-made or somebody's own. */
export function searchableScene(
  scene: Scene,
  category?: Category,
): Required<Pick<Searchable, 'also' | 'about'>> {
  const instruments = scene.layers.flatMap((layer) =>
    layer.kind === 'pattern' ? instrumentsIn(layer.code) : [],
  );
  const sounds = [
    ...scene.layers.map(layerLabel),
    ...instruments.map((name) => name.replace(/^gm_|\d+$/g, '')),
  ];
  return { also: sounds.join(' ').replaceAll('_', ' '), about: aboutScene(scene, category) };
}

/** In a name, then in what is shown beside it. */
const SCORES = { exact: [10, 5], start: [8, 4], inside: [5, 2.5], typo: [4, 2] } as const;
const MEANT = 6;
type How = keyof typeof SCORES;

const splitOptions = new WeakMap<Searchable, readonly [string[], string[]]>();
function splitOption(option: Searchable): readonly [string[], string[]] {
  let fields = splitOptions.get(option);
  if (!fields) {
    fields = [
      wordsOf(option.label),
      [option.hint, option.group, option.also].flatMap((text) => wordsOf(text ?? '')),
    ];
    splitOptions.set(option, fields);
  }
  return fields;
}

/** The fewest slips that turn `word` into `target`, where two swapped letters are one. */
function slips(word: string, target: string, unfinished: boolean): number {
  let before: number[] = [];
  let last = Array.from({ length: target.length + 1 }, (_, index) => index);
  for (let row = 1; row <= word.length; row++) {
    const next = [row];
    for (let column = 1; column <= target.length; column++) {
      const same = word[row - 1] === target[column - 1];
      let best = Math.min(last[column]! + 1, next[column - 1]! + 1, last[column - 1]! + (same ? 0 : 1));
      if (word[row - 1] === target[column - 2] && word[row - 2] === target[column - 1])
        best = Math.min(best, before[column - 2]! + 1);
      next.push(best);
    }
    before = last;
    last = next;
  }
  return unfinished ? Math.min(...last) : last.at(-1)!;
}

const slipsAllowed = (word: string) => (word.length < 4 || /\d/.test(word) ? 0 : word.length < 7 ? 1 : 2);

/** Infinity when they are too far apart to be a typo. */
function typo(word: string, target: string, unfinished: boolean): number {
  const allowed = slipsAllowed(word);
  if (!allowed || target.length < word.length - allowed || !target.slice(0, 2).includes(word[0]!))
    return Infinity;
  if (!unfinished && target.length > word.length + allowed) return Infinity;
  const apart = slips(word, target.slice(0, word.length + allowed), unfinished);
  return apart <= allowed ? apart : Infinity;
}

/** "gpt4" and "lofi" are written as several words elsewhere. */
const startsAcross = (words: readonly string[], word: string) =>
  word.length >= 4 &&
  words.some((_, index) =>
    words
      .slice(index, index + word.length)
      .join('')
      .startsWith(word),
  );

function matches(words: readonly string[], word: string): 'exact' | 'start' | undefined {
  const one = singular(word);
  if (words.some((item) => item === word || singular(item) === one)) return 'exact';
  return words.some((item) => item.startsWith(word)) || startsAcross(words, word) ? 'start' : undefined;
}

interface Read {
  /** How well each option has this word written on it. */
  written: (number | undefined)[];
  /** What an unfinished or misspelt word may mean. */
  meanings: Meaning[];
}

/** Looser ways of matching a word are tried only when stricter ones find nothing, so "rain" does not find "Train". */
function readWord(options: readonly Searchable[], word: string, kind: 'known' | 'filler' | 'other'): Read {
  const score = (test: (words: readonly string[]) => How | undefined) =>
    options.map((option) => {
      const [label, rest] = splitOption(option);
      const inLabel = test(label);
      if (inLabel) return SCORES[inLabel][0];
      const inRest = test(rest);
      return inRest && SCORES[inRest][1];
    });
  const found = (written: Read['written']) => written.some((value) => value !== undefined);

  const strict = score((words) => matches(words, word));
  if (found(strict) || kind === 'filler') return { written: strict, meanings: [] };

  const holds = (words: readonly string[]) => words.some((item) => item.includes(word));
  const inside = word.length < 3 ? [] : score((words) => (holds(words) ? 'inside' : undefined));
  // Its meaning is known, so only a name may have it inside: "rave" is not "travel".
  if (kind === 'known')
    return { written: inside.map((value) => (value === SCORES.inside[0] ? value : undefined)), meanings: [] };
  const begun =
    word.length < 4 ? [] : [...TERMS].filter(([term]) => term.startsWith(word)).map(([, meaning]) => meaning);
  if (begun.length > 0 || found(inside)) return { written: inside, meanings: begun };

  const terms = NOT_TYPOS.has(word)
    ? []
    : [...TERMS].flatMap(([term, meaning]) => {
        const apart = term.length < 4 || term.includes(' ') ? Infinity : typo(word, term, false);
        return apart < Infinity ? [{ apart, meaning }] : [];
      });
  const closest = Math.min(
    ...terms.map(({ apart }) => apart),
    ...options.flatMap((option) =>
      splitOption(option)
        .flat()
        .map((item) => typo(word, item, true)),
    ),
  );
  if (closest === Infinity) return { written: [], meanings: [] };
  return {
    written: score((words) =>
      words.some((item) => typo(word, item, true) === closest) ? 'typo' : undefined,
    ),
    meanings: terms.filter(({ apart }) => apart === closest).map(({ meaning }) => meaning),
  };
}

/**
 * How well something fits a meaning, from 0 to 1. A place fits what has its main sound and at least half the others. A
 * use, such as sleep, fits what is mostly one of the sounds for it.
 */
function fits(about: About, meaning: Meaning): number {
  const { own, all } = conceptsOf(meaning);
  const said = own ? about.get(own) : undefined;
  if (said) return said;
  const present = [...all].filter(([concept]) => about.has(concept));
  if (present.length === 0) return 0;
  if (meaning.type === 'purpose')
    return 0.8 * Math.max(0, ...present.map(([concept, level]) => (about.get(concept) === 1 ? level : 0)));
  if (about.size > 1) {
    const [main] = [...all].sort(([, one], [, two]) => two - one)[0]!;
    if (!about.has(main) || present.length < all.size / 2) return 0;
  }
  const total = [...all.values()].reduce((sum, level) => sum + level, 0);
  return 0.8 * (present.reduce((sum, [concept, level]) => sum + level * about.get(concept)!, 0) / total);
}

/**
 * Options that match every word, best first. Words match in any order and forgive typos. An option that says what it is
 * `about` is also found by meaning: "seaside" finds the ocean. When none of those has everything asked for, the ones
 * with the most of it are given.
 */
export function search<T extends Searchable>(options: readonly T[], query: string): T[] {
  if (!query.trim()) return [...options];
  const words = wordsOf(query);
  if (words.length === 0) return [];
  const phrases = phrasesIn(words).map(({ words, meaning }) => {
    const optional = !meaning && FILLER.has(words[0]!);
    const kind = meaning ? 'known' : optional ? 'filler' : 'other';
    const reads = words.map((word) => readWord(options, word, kind));
    return {
      reads,
      meanings: [...(meaning ? [meaning] : []), ...reads.flatMap(({ meanings }) => meanings)],
      optional,
    };
  });
  const required = phrases.filter(({ optional }) => !optional).length || phrases.length;
  const allOptional = phrases.every(({ optional }) => optional);

  const results = options.flatMap((option, index) => {
    let met = 0;
    let score = splitOption(option)[0][0]?.startsWith(words[0]!) ? 1 : 0;
    for (const { reads, meanings, optional } of phrases) {
      const written = reads.map((read) => read.written[index]);
      const spelled = written.every((value) => value !== undefined)
        ? written.reduce<number>((sum, value) => sum + value!, 0)
        : 0;
      const meant = option.about
        ? Math.max(0, ...meanings.map((meaning) => fits(option.about!, meaning))) * MEANT
        : 0;
      const best = Math.max(spelled, meant);
      score += best;
      if (best > 0 && (!optional || allOptional || !option.about)) met++;
    }
    const complete = met === (option.about ? required : phrases.length);
    return met > 0 && (complete || option.about) ? [{ option, index, met, complete, score }] : [];
  });
  const complete = results.filter((result) => result.complete);
  const most = Math.max(...results.map(({ met }) => met));
  return (complete.length > 0 ? complete : results.filter(({ met }) => met === most))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ option }) => option);
}

let presets: (Searchable & { preset: Preset })[] | undefined;

/** Ready-made scenes that fit the words, best first. */
export function searchPresets(query: string): Preset[] {
  presets ??= PRESETS.map((preset) => {
    const { also, about } = searchableScene(preset.scene, preset.category);
    return {
      preset,
      label: preset.scene.title,
      hint: preset.scene.description,
      group: preset.category,
      also: `${preset.id} ${also}`,
      about,
    };
  });
  return search(presets, query).map(({ preset }) => preset);
}
