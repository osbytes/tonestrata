import Fuse from 'fuse.js';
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
      return layer.variant
        ? [`texture:${layer.sound}`, `texture:${layer.sound}:${layer.variant}`]
        : [`texture:${layer.sound}`];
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
    ...scene.layers.flatMap((layer) => (layer.kind === 'texture' && layer.variant ? [layer.sound] : [])),
    ...instruments.map((name) => name.replace(/^gm_|\d+$/g, '')),
  ];
  return { also: sounds.join(' ').replaceAll('_', ' '), about: aboutScene(scene, category) };
}

/** In a name, then in what is shown beside it. */
const SCORES = { exact: [10, 5], start: [8, 4], fuzzy: [4, 2] } as const;
const MEANT = 6;
type How = keyof typeof SCORES;

/** Finds words that hold another, or are a typo away from it. */
const fuzzyWords = (words: Iterable<string>) =>
  new Fuse([...new Set(words)], {
    threshold: 0.35,
    // A match later in a word counts for less, or a short typo would be found inside a great many.
    distance: 20,
    ignoreFieldNorm: true,
    includeScore: true,
  });
const FUZZY_TERMS = fuzzyWords([...TERMS.keys()].filter((term) => term.length >= 4 && !term.includes(' ')));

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

/** Fuzzy matching is tried only for a word that is nowhere as it stands, so "rain" does not find "Train". */
function readWord(
  options: readonly Searchable[],
  fuzzy: () => Fuse<string>,
  word: string,
  kind: 'known' | 'filler' | 'other',
): Read {
  const score = (test: (words: readonly string[]) => How | undefined) =>
    options.map((option) => {
      const [label, rest] = splitOption(option);
      const inLabel = test(label);
      if (inLabel) return SCORES[inLabel][0];
      const inRest = test(rest);
      return inRest && SCORES[inRest][1];
    });

  const strict = score((words) => matches(words, word));
  if (kind !== 'other' || word.length < 3 || strict.some((value) => value !== undefined))
    return { written: strict, meanings: [] };

  const written = fuzzy().search(word);
  const meant = NOT_TYPOS.has(word) ? [] : FUZZY_TERMS.search(word);
  const closest = Math.min(...[...written, ...meant].map((result) => result.score ?? 0)) + 0.001;
  const near = (results: typeof written) =>
    new Set(results.filter((result) => (result.score ?? 0) <= closest).map(({ item }) => item));
  const nearWords = near(written);
  return {
    written: score((words) => (words.some((item) => nearWords.has(item)) ? 'fuzzy' : undefined)),
    meanings: [...near(meant)].map((term) => TERMS.get(term)!),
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
  let made: Fuse<string> | undefined;
  const fuzzy = () => {
    made ??= fuzzyWords(options.flatMap((option) => splitOption(option).flat()));
    return made;
  };
  const hasMeanings = options.some(({ about }) => about);
  const phrases = phrasesIn(words).map(({ words, meaning }) => {
    const optional = !meaning && FILLER.has(words[0]!);
    const kind = !hasMeanings ? 'other' : meaning ? 'known' : optional ? 'filler' : 'other';
    const reads = words.map((word) => readWord(options, fuzzy, word, kind));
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
