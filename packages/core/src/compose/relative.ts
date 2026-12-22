import { isMinorish, rootToPitchClass } from '../music.ts';
import { ROOTS, type Root, type Scale, type Scene } from '../scene.ts';

/** Turns requests that depend on the open scene, such as "up a fifth" or "10 bpm faster", into plain ones. */

const INTERVALS: readonly (readonly [string, number])[] = [
  ['(?:an? |one |1 )?(?:half[- ]?steps?|half[- ]tones?|semi-?tones?|minor (?:2nd|second))', 1],
  ['(?:an? |one |1 )?(?:whole[- ]?steps?|whole[- ]tones?|tones?|steps?|major (?:2nd|second))', 2],
  ['(?:a )?minor (?:3rd|third)', 3],
  ['(?:a )?(?:major )?(?:3rd|third)', 4],
  ['(?:a )?(?:perfect )?(?:4th|fourth)', 5],
  ['(?:a )?tri-?tone', 6],
  ['(?:a )?(?:perfect )?(?:5th|fifth)', 7],
  ['(?:a )?minor (?:6th|sixth)', 8],
  ['(?:a )?(?:major )?(?:6th|sixth)', 9],
];
const COUNT: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
};
const ANY = INTERVALS.map(([words]) => words).join('|');
const MANY =
  '(\\d{1,2}|two|three|four|five|six|seven) (?:(half[- ]?steps?|semi-?tones?|semis?|st)|(whole[- ]?steps?|whole[- ]tones?|tones?|steps?))';
const SHIFT = new RegExp(
  `\\b(?:(?:transposed?|modulated?|shift(?:ed)?|move|key|pitch|take|bring|raise|lower|drop|change|it|the|key|everything|go|goes)\\s+)*(?:by\\s+)?(?:(up|higher|raise|\\+)|(down|lower|drop|-))\\s?(?:by\\s+)?(?:${MANY}|(${ANY}))(?!\\w)|\\b(?:${MANY}|(${ANY})) (?:(up|higher|above)|(down|lower|below))\\b`,
  'i',
);

const MODES: Record<string, Scale> = {
  ionian: 'major',
  aeolian: 'minor',
  'natural minor': 'minor',
  altered: 'locrian',
  hijaz: 'phrygian dominant',
  freygish: 'phrygian dominant',
  'spanish phrygian': 'phrygian dominant',
  'major blues': 'blues',
};
export const MODE_NAMES =
  '(?:(?:major|minor)\\s+pentatonic|pentatonic\\s+(?:major|minor)|harmonic\\s+minor|melodic\\s+minor|natural\\s+minor|jazz\\s+minor|phrygian\\s+dominant|spanish\\s+phrygian|hijaz|freygish|whole[- ]tone|hirajoshi|ionian|dorian|phrygian|lydian|mixolydian|aeolian|locrian|major|minor|blues)';

/** A scale by any of its names. */
export function scaleNamed(words: string): Scale {
  const name = words
    .toLowerCase()
    .replace(/[\s-]+/g, ' ')
    .replace(/^pentatonic (major|minor)$/, '$1 pentatonic')
    .replace('jazz minor', 'melodic minor');
  return MODES[name] ?? (name as Scale);
}

function intervalIn(words: string): number {
  return INTERVALS.find(([pattern]) => new RegExp(`^(?:${pattern})$`, 'i').test(words))?.[1] ?? 0;
}

const TEMPO_MARKS: Record<string, number> = {
  larghissimo: 24,
  grave: 40,
  largo: 50,
  larghetto: 62,
  lento: 54,
  adagio: 70,
  adagietto: 74,
  andante: 84,
  andantino: 92,
  moderato: 108,
  allegretto: 116,
  allegro: 132,
  vivace: 160,
  presto: 180,
  prestissimo: 200,
};

/** Reads what does not need an open scene: tempo marks, and scales by their other names. */
export function plainTheory(text: string): string {
  let result = text
    .replace(/\b([A-G][#b]?) ?min\b(?! ?\d)/g, '$1 minor')
    .replace(/\b([A-G][#b]?) maj\b(?! ?\d)/g, '$1 major')
    .replace(/\b3\/4(?: time| feel| waltz)?\b|\b(?:three|3)[- ]four time\b|\bwaltz time\b/gi, 'waltz')
    .replace(
      /\bdrop[- ]([A-Da-d])\b(?: tuning| tuned)?/g,
      (_all, root: string) => `in ${root.toUpperCase()} minor`,
    )
    .replace(/\b(?:in )?(?:4\/4|common time)\b/gi, '')
    // The slope of a noise is another way to say its colour.
    .replace(
      /\b(?:\w+ )?noise (?:with |at |of )?(?:a )?-3 ?db(?:\/| per )?(?:oct(?:ave)?)?\b/gi,
      'pink noise',
    )
    .replace(
      /\b(?:\w+ )?noise (?:with |at |of )?(?:a )?-6 ?db(?:\/| per )?(?:oct(?:ave)?)?\b/gi,
      'brown noise',
    );
  if (!/\d\s*bpm|\btempo\b.*\d/i.test(result))
    result = result.replace(
      new RegExp(`\\b(${Object.keys(TEMPO_MARKS).join('|')})\\b(?: tempo)?`, 'i'),
      (_all, mark: string) => ` ${TEMPO_MARKS[mark.toLowerCase()]} bpm `,
    );
  return result;
}

/** Reads what does. */
export function resolveRelative(text: string, scene: Scene): string {
  const { root, scale, bpm } = scene;
  const minor = isMinorish(scale);
  const shifted = (semitones: number): Root => ROOTS[(rootToPitchClass(root) + semitones + 120) % 12]!;
  const tempo = (value: number) => ` tempo ${Math.round(Math.min(240, Math.max(20, value)))} `;
  let result = text;
  const swap = (pattern: RegExp, use: (...groups: (string | undefined)[]) => string | undefined) => {
    result = result.replace(
      pattern,
      (all, ...groups) => use(all, ...(groups as (string | undefined)[])) ?? all,
    );
  };

  // Tempo
  const lead =
    '(?:(?:make|play|bump|push|pull|turn|bring|take|speed|slow|increase|decrease|reduce|raise|lower|drop|nudge)\\s+)?(?:(?:it|this|the (?:tempo|speed|bpm)|everything|tempo)\\s+)*';
  swap(
    new RegExp(
      `\\b${lead}(?:(faster|up|quicker)|(slower|down))?\\s*(?:by\\s+)?(\\d{1,3})\\s*bpm\\s*(?:(faster|quicker|up|more|higher)|(slower|down|less|lower))\\b`,
      'i',
    ),
    (_all, faster, slower, amount, faster2) =>
      tempo(bpm + (slower || !(faster || faster2) ? -1 : 1) * Number(amount)),
  );
  swap(
    /\b(?:(faster|quicker|speed (?:it |this )?up|(?:increase|raise|bump|push|nudge)(?: up)? the (?:tempo|speed|bpm)(?: up)?|tempo up)|(slower|slow (?:it |this )?down|(?:decrease|reduce|lower|drop|bring down|pull back) the (?:tempo|speed|bpm)(?: down)?|tempo down)) by (\d{1,3})\s*(%|percent|bpm)?/i,
    (_all, faster, _slower, amount, unit) => {
      const way = faster ? 1 : -1;
      return tempo(
        /%|percent/.test(unit ?? '') ? bpm * (1 + (way * Number(amount)) / 100) : bpm + way * Number(amount),
      );
    },
  );
  swap(/\b(\d{1,3})\s*(?:%|percent) (?:(faster|quicker)|slower)\b/i, (_all, amount, faster) =>
    tempo(bpm * (1 + ((faster ? 1 : -1) * Number(amount)) / 100)),
  );
  swap(/\b(?:double the (?:tempo|speed|bpm)|twice (?:as fast|the (?:speed|tempo)))\b/i, () => tempo(bpm * 2));
  swap(
    /\b(?:halve the (?:tempo|speed|bpm)|(?:at )?half (?:as fast|(?:the )?(?:speed|tempo))|twice as slow)\b/i,
    () => tempo(bpm / 2),
  );

  // Keys
  swap(
    /\b(?:(?:go|modulate|move|switch|change|transpose) )?(?:to |into )?(?:the |its )?relative (major|minor|key)\b/i,
    (_all, kind) =>
      // In a minor key, the relative minor is where it is.
      kind?.toLowerCase() === (minor ? 'minor' : 'major')
        ? `in ${root} ${scale}`
        : minor
          ? `in ${shifted(3)} major`
          : `in ${shifted(9)} minor`,
  );
  swap(
    /\b(?:(?:go|modulate|move|switch|change|transpose) )?(?:to |into )?(?:the |its )?parallel (major|minor|key)\b/i,
    () => `in ${root} ${minor ? 'major' : 'minor'}`,
  );
  swap(
    /\b(?:modulate|go|move) (?:to |up to )?the (dominant|subdominant)\b/i,
    (_all, where) => `transpose to ${shifted(where?.toLowerCase() === 'dominant' ? 7 : 5)}`,
  );
  if (!/\b(?:melody|bass|chords?|pad|drums?|lead|rain|octaves?)\b/i.test(text))
    swap(SHIFT, (_all, up, down, many, half, whole, one, many2, half2, whole2, one2, up2, down2) => {
      const count = many ?? many2;
      const steps = count
        ? (COUNT[count.toLowerCase()] ?? Number(count)) * ((whole ?? whole2) && !(half ?? half2) ? 2 : 1)
        : intervalIn((one ?? one2)!);
      return `transpose to ${shifted((up ?? up2) && !(down ?? down2) ? steps : -steps)}`;
    });
  swap(
    /^\s*(?:(?:add |do |put in |with )?a )?(?:(?:big |final |truck driver(?:'s)? )*(?:key change|modulation)|modulate(?: it| up)?|change (?:the )?key|try another key|different key)\s*[.!?]*$/i,
    () => `transpose to ${shifted(2)}`,
  );
  // A scale on its own keeps the root: "make it lydian", "switch to dorian", "in a minor key"
  swap(
    new RegExp(
      `\\b(?:(?:make|turn|put|change|switch|move|go|use|play|try) (?:it |this |that |everything |the (?:key|scale|mode|song|music|melody) )?(?:sound |in |to |into |with )*|(?:in|to|into) )(?:an? |the )?(?:more )?(${MODE_NAMES})(?: (?:scale|mode|key|instead|please))*\\s*(?=$|[,.;!?]|\\band\\b)`,
      'i',
    ),
    (_all, words) => `in ${root} ${scaleNamed(words!)}`,
  );
  swap(
    new RegExp(`^\\s*(?:a |the )?(${MODE_NAMES})(?: (?:scale|mode|key|instead|please))*\\s*[.!?]*$`, 'i'),
    (_all, words) => (/^blues$/i.test(words!) ? undefined : `in ${root} ${scaleNamed(words!)}`),
  );
  return result;
}
