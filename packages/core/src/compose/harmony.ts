import { isMinorish, noteToMidi, rootToPitchClass, scaleSteps } from '../music.ts';
import type { Root, Scale } from '../scene.ts';
import { chordTones, spellProgression } from './genres.ts';

/** Reads and rewrites chords the way musicians write them: symbols, Roman numerals and progressions by name. */

const QUALITY =
  '(?:(?:maj|min|dim|aug|sus|add|alt|mi|ma|M|m|o|h|ø|°|Δ|\\^|-|\\+)*(?:69|6\\/9|11|13|2|4|5|6|7|9)?(?:sus[24]?|alt|add9)?(?:[b#](?:5|9|11|13))*)';
const CHORD = new RegExp(`^([A-G][#b]?)(${QUALITY})(?:\\/([A-G][#b]?))?$`);

/** Ways of writing a chord that the voicing book spells differently. */
const SPELLINGS: readonly (readonly [RegExp, string])[] = [
  [/6\/9/, '69'],
  [/^(?:Δ|ma|maj|M)(?=\d)/, '^'],
  [/^(?:Δ|ma|maj|M)$/, ''],
  [/^(?:min|mi|-)/, 'm'],
  [/^m(?:Δ|maj|ma|M)(?=\d)/, 'm^'],
  [/^(?:ø7?|h)$/, 'h7'],
  [/^(?:dim|°)/, 'o'],
  [/^(?:\+7|aug7)/, '7#5'],
  [/^\+$/, 'aug'],
  [/^alt$/, '7alt'],
  [/^m13$/, 'm11'],
  [/sus[24]/, 'sus'],
  [/^4$/, 'sus'],
];

export function normalizeChord(chord: string): string | undefined {
  const match = CHORD.exec(chord);
  if (!match) return undefined;
  const quality = SPELLINGS.reduce((text, [pattern, plain]) => text.replace(pattern, plain), match[2]!);
  return `${match[1]}${quality}`;
}

/** A run of at least two chord symbols, like "Am F C G", "Dm7 | G7 | Cmaj7 | %" or "D7alt - Gm". */
export function findChords(text: string): { text: string; chords: string[]; slash: boolean } | undefined {
  const tokens = [...text.matchAll(/[^\s,|]+/g)];
  let start = -1;
  let end = 0;
  let chords: string[] = [];
  let slash = false;
  for (const token of [...tokens, undefined]) {
    const word = token?.[0] ?? '';
    // "Am-F-C-G" is written without spaces as often as with them.
    const parts = /^[A-G][^-–]*(?:[-–][A-G][^-–]*)+$/.test(word) ? word.split(/[-–]/) : [word];
    const read = parts.map((part) => normalizeChord(part.replace(/[.;!?]$/, '')));
    if (token && read.every((chord) => chord !== undefined)) {
      if (start < 0) start = token.index;
      chords.push(...(read as string[]));
      slash ||= /\/[A-G]/.test(word);
      end = token.index + word.length;
    } else if (token && start >= 0 && /^[%x]$/.test(word)) {
      chords.push(chords.at(-1)!);
      end = token.index + word.length;
    } else if (!/^(?:-|–|→|>|\/)$/.test(word) && start >= 0) {
      if (chords.length >= 2) return { text: text.slice(start, end), chords, slash };
      start = -1;
      chords = [];
      slash = false;
    }
  }
  return undefined;
}

const MAJOR_DEGREES = [0, 2, 4, 5, 7, 9, 11];
const MINOR_DEGREES = [0, 2, 3, 5, 7, 8, 10];
const DEGREES = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];
const IN_MAJOR = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
const IN_MINOR = ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII'];

const NUMERAL =
  '[b#♭♯]?(?:VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(?:°|o|dim|ø|\\+|aug)?(?:maj7|maj9|M7|m7b5|7b9|7#9|7alt|7sus4?|sus[24]?|69|6|7|9|11|13)?';
const JOIN = '(?:\\s*[-–—→>,|]+\\s*|\\s+)';
const NUMERALS = new RegExp(`(?<![\\w'’#])${NUMERAL}(?:${JOIN}${NUMERAL})+(?![\\w'’])`, 'g');
const NUMBERS =
  /(?<![\d.:/])[1-7](?:\s*[-–,]\s*[1-7]|\s+[1-7]){2,11}(?![\d.:/%]|\s*(?:hz|bpm|db|min|hour|%))/i;

/** Progressions that go by a name. Written in the major key, or the minor one when they start on "i". */
const NAMED: readonly (readonly [RegExp, string])[] = [
  [/andalusian(?: cadence)?(?: progression)?|flamenco (?:cadence|progression)/i, 'i VII VI V'],
  [
    /(?:pachelbel(?:['’]s)?(?: canon)?|canon in [a-g]|canon)(?: (?:chords?|progression|changes))|pachelbel(?:['’]s canon)?/i,
    'I V vi iii IV I IV V',
  ],
  [
    /(?:the )?(?:axis|four[- ]chords?|4[- ]chords?|pop(?:[- ]punk)?) (?:progression|song|changes|chords)/i,
    'I V vi IV',
  ],
  [/(?:doo[- ]?wop|50s|fifties|stand by me|ice cream) (?:progression|changes|chords)/i, 'I vi IV V'],
  [/rhythm changes/i, 'I^7 vi7 ii7 V7 iii7 vi7 ii7 V7'],
  [/(?:jazz )?turnaround/i, 'I^7 vi7 ii7 V7'],
  [/circle (?:of fifths |of 5ths )?(?:progression|chords)|circle of (?:fifths|5ths)/i, 'vi7 ii7 V7 I^7'],
  [/royal road(?: progression)?/i, 'IV^7 V7 iii7 vi7'],
  [/coltrane changes|giant steps(?: changes)?/i, 'I^7 bIII7 bVI^7 VII7 III^7 V7 I^7 V7'],
  [/autumn leaves (?:changes|chords|progression)/i, 'iv7 VII7 III^7 VI^7 iiø V7 i7 i7'],
  [/backdoor(?: (?:cadence|progression|turnaround))?/i, 'iv7 bVII7 I^7 I^7'],
  [/plagal cadence/i, 'IV I'],
  [/(?:epic|cinematic) (?:progression|chords)/i, 'i VI III VII'],
  [/(?:lament|descending) (?:progression|chords)/i, 'i VII VI V7'],
];

export interface Progression {
  /** The words it was read from. */
  text: string;
  scale: Scale | undefined;
  /** `semitones above the root : quality`, as the genres write theirs. */
  steps: string;
}

/**
 * Finds "ii-V-I", "1 5 6 4" or "rhythm changes". `scale` is the key it is in, when that is known.
 * `rich` gives plain numerals their sevenths, as in jazz.
 */
export function findProgression(
  text: string,
  scale: Scale | undefined,
  rich: boolean,
): Progression | undefined {
  for (const [pattern, numerals] of NAMED) {
    const match = pattern.exec(text);
    if (match) return read(match[0], numerals.split(' '), undefined, rich);
  }
  for (const [match] of text.matchAll(NUMERALS)) {
    const numerals = match.split(new RegExp(JOIN)).filter(Boolean);
    const degrees = numerals.map((numeral) => numeral.replace(/[^iv]/gi, '').toLowerCase());
    // "I, I" is somebody talking. "I V" needs a dash to be sure.
    if (degrees.every((degree) => degree === 'i')) continue;
    if (numerals.length === 2 && !/[-–—→>|]/.test(match) && degrees.includes('i')) continue;
    return read(match, numerals, scale, rich);
  }
  const numbers = NUMBERS.exec(text);
  if (!numbers) return undefined;
  const degrees = [...numbers[0].matchAll(/[1-7]/g)].map(([digit]) => Number(digit) - 1);
  // Counting is not a chord progression.
  if (
    degrees.length > 2 &&
    degrees.every((degree, index) => index === 0 || degree === degrees[index - 1]! + 1)
  )
    return undefined;
  const names = scale && isMinorish(scale) ? IN_MINOR : IN_MAJOR;
  return read(
    numbers[0],
    degrees.map((degree) => names[degree]!),
    scale,
    rich,
  );
}

function read(text: string, written: string[], scale: Scale | undefined, rich: boolean): Progression {
  let numerals = written;
  const plain = numerals.map((numeral) => numeral.replace(/[^iv]/gi, ''));
  let minor = scale
    ? isMinorish(scale)
    : plain.includes('i') || (plain.includes('iv') && plain.includes('III'));
  if (numerals.every((numeral) => numeral === numeral.toLowerCase()) && numerals.length > 2) {
    // All in small letters, nobody bothered with capitals: "ii-v-i" and "i v vi iv" are major, "i vi iii vii" minor.
    const has = (degree: string) => plain.includes(degree);
    if (!scale)
      minor = !has('ii') && (!has('vi') || (has('iii') && has('vii')) || (has('vii') && !has('iv')));
    const names = minor ? IN_MINOR : IN_MAJOR;
    numerals = numerals.map((numeral, index) =>
      /^[iv]+$/.test(numeral) ? names[DEGREES.indexOf(plain[index]!)]! : numeral,
    );
    // A minor "ii-v-i" has a major five.
    if (minor && has('ii')) numerals = numerals.map((numeral) => (numeral === 'v' ? 'V' : numeral));
  }
  const cadence = numerals.some(
    (numeral, index) => /^ii(?!i)/i.test(numeral) && /^V(?!I)/i.test(numerals[index + 1] ?? ''),
  );
  const steps = numerals.map((numeral) => {
    const [, accidental = '', degree = 'I', mark = '', added = ''] =
      /^([b#♭♯]?)([iv]+)(°|o|dim|ø|\+|aug)?(.*)$/i.exec(numeral) ?? [];
    const index = DEGREES.indexOf(degree.toLowerCase());
    const low = degree === degree.toLowerCase();
    // Marked degrees count from the major scale whatever the key.
    const from = accidental || !minor ? MAJOR_DEGREES : MINOR_DEGREES;
    const semitones = (from[index]! + (/[b♭]/.test(accidental) ? -1 : accidental ? 1 : 0) + 12) % 12;
    return `${semitones}:${quality({ index, low, mark, added, minor, sevenths: rich || cadence })}`;
  });
  return { text, scale: scale ?? (minor ? 'minor' : 'major'), steps: steps.join(' ') };
}

function quality(chord: {
  index: number;
  low: boolean;
  mark: string;
  added: string;
  minor: boolean;
  sevenths: boolean;
}): string {
  const { index, low, mark, minor, sevenths } = chord;
  const added = chord.added.replace(/^(?:maj|M)(?=\d)/, '^').replace(/sus[24]/, 'sus');
  const half =
    mark === 'ø' ||
    added === 'm7b5' ||
    (low && sevenths && !added && (index === 6 || (minor && index === 1)));
  if (half) return 'm7b5';
  if (/°|o|dim/.test(mark)) return added === '7' ? 'o7' : 'o';
  if (mark) return added === '7' ? '7#5' : 'aug';
  if (added) return low ? `m${added.replace(/sus|7b9|7#9|7alt/, '7')}` : added;
  if (!sevenths) return low ? 'm' : '';
  if (low) return 'm7';
  return index === 4 || index === 6 ? '7' : '^7';
}

export const spell = ({ steps }: Pick<Progression, 'steps'>, root: Root): string[] =>
  spellProgression(steps, root);

/** Two or three chords that let each mode be heard. Stock progressions are plain major or minor. */
const MODAL: Partial<Record<Scale, string>> = {
  dorian: '0:m7 0:m7 5:7 5:7',
  phrygian: '0:m7 1:^7 0:m7 10:m7',
  lydian: '0:^7 0:^7 2:7 2:7',
  mixolydian: '0:7 10:^7 5:^7 0:7',
  locrian: '0:m7b5 1:^7 0:m7b5 10:m7',
  'harmonic minor': '0:m 5:m 7:7 0:m',
  'melodic minor': '0:m6 5:7 0:m6 7:7',
  'phrygian dominant': '0:7 1:^7 0:7 10:m7',
  'whole tone': '0:aug 2:aug',
  hirajoshi: '0:m 8:^7 0:m 7:m',
};

export function modalChords(scale: Scale, root: Root): string[] | undefined {
  const steps = MODAL[scale];
  return steps ? spellProgression(steps, root) : undefined;
}

/** Whether the chords stay on the notes of a scale. */
export function chordsFit(chords: readonly string[], root: Root, scale: Scale): boolean {
  const steps = new Set(scaleSteps(scale).map((step) => (step + rootToPitchClass(root)) % 12));
  return chords.every((chord) => {
    const { root: bass, third, top } = chordTones(chord);
    const seventh = /7|9|11|13|\^/.test(chord.slice(1)) ? [top] : [];
    return [0, third, ...seventh].every((step) => steps.has((bass + step) % 12));
  });
}

const RICHER: Record<string, string> = {
  m: 'm7',
  m7: 'm9',
  '^7': '^9',
  '7': '9',
  '9': '13',
  m9: 'm11',
  '6': '69',
  m6: 'm69',
  o: 'o7',
  '5': '7',
};

/** The same chord with one more note: a triad gets its seventh, a seventh chord its ninth. */
export function enrich(chord: string, root: Root): string {
  const [, name = 'C', kind = ''] = /^([A-G][b#]?)(.*)$/.exec(chord) ?? [];
  if (kind !== '') return `${name}${RICHER[kind] ?? kind}`;
  const degree = ((noteToMidi(`${name}0`) ?? 12) - rootToPitchClass(root) + 24) % 12;
  return `${name}${degree === 7 || degree === 10 ? '7' : '^7'}`;
}

export function toTriad(chord: string): string {
  const [, name = 'C', kind = ''] = /^([A-G][b#]?)(.*)$/.exec(chord) ?? [];
  if (/^(?:o|h|m7b5)/.test(kind)) return `${name}o`;
  if (/^(?:aug|7#5)/.test(kind)) return `${name}aug`;
  return `${name}${/^m/.test(kind) ? 'm' : ''}`;
}
