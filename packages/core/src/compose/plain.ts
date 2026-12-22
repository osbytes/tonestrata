import { type Layer, layerLabel, type Scene } from '../scene.ts';

/**
 * How people talk when they do not know the names of things: what they hear, what bothers them and how they feel,
 * turned into requests the composer reads. Order matters.
 */

const SOUNDS_LIKE = "(?:(?:it|that|this|everything)(?:'s| is)? )?(?:sounds? |feels? |seems? |is |gets? )?";
const VERY =
  '(?:a (?:bit|little|tad|touch) |way |much |far |really |so |very |kind of |kinda |sort of |just )*';
/** "it's too boomy", "a bit boomy", "sounds boomy" and "less boomy" all want the same. */
const complaint = (words: string, wish: string): readonly [RegExp, string] => [
  new RegExp(
    `\\b(?:${SOUNDS_LIKE}${VERY}too ${VERY}|${SOUNDS_LIKE.replace(/\)\?$/, ')')}${VERY}|\\b(?:it|that|this)(?:'s| is) ${VERY}|less )(?:${words})\\b`,
    'g',
  ),
  wish,
];

const SPELLING: readonly (readonly [RegExp, string])[] = [
  [/[’‘]/g, "'"],
  [/\b(can|don|won|isn|doesn|didn|couldn|wouldn|shouldn|aren)t\b/g, "$1't"],
  [/\bi m\b|\bim\b/g, "i'm"],
  [/\bive\b/g, "i've"],
  [/\bits\b(?! (?:own|relative|parallel|parent))/g, "it's"],
  [/\bcannot\b/g, "can't"],
  [/\b(that|there|where|what)s\b/g, "$1's"],
  [/\balot\b/g, 'a lot'],
  [/\babit\b/g, 'a bit'],
  [/\b(?:pls|plz)\b/g, 'please'],
  [/\bgonna\b/g, 'going to'],
  [/\bwanna\b/g, 'want to'],
  [/\bgimme\b/g, 'give me'],
  [/\bw\/o\b/g, 'without'],
  [/\bw\/ ?(?=[a-z])/g, 'with '],
  [/\bneighbou?r'?s are (?:so |too |really |very )*(?:loud|noisy)\b/g, 'noisy neighbours'],
];

const WISHES: readonly (readonly [RegExp, string])[] = [
  // How much
  [/\b(?:but )?not too (?:much|loud|heavy|strong|intense)\b/g, 'but gentle'],
  [/\b(?:but )?not too (?:dark|bright|busy|fast|slow|boring|sad|happy|crazy)\b/g, ''],
  [/\bbut not (?:boring|annoying|distracting|cheesy)\b/g, ''],
  // What bothers them about the whole sound
  [
    /\bthe (\w+) (?:bit|part|sound|bits|parts) (?:is|are) (?:too much|annoying|too loud|bothering me)\b/g,
    'too $1',
  ],
  complaint('muddy|murky|cloudy|unclear|boxy|cluttered sounding', 'cut the low mids'),
  complaint('boomy|bassy|bass heavy|bass-heavy|rumbly', 'cut the lows'),
  complaint('tinny|thin|weak sounding|hollow|like tin', 'boost the lows'),
  complaint(
    'harsh|piercing|shrill|sharp|hissy|screechy|scratchy|sibilant|trebly|ear[- ]piercing|high[- ]pitched',
    'cut the highs',
  ),
  [/\b(?:it )?hurts? my (?:ears?|head)\b|\bgiv(?:es|ing) me a headache\b/g, 'cut the highs, calmer'],
  complaint('echoey|echoy|reverby|washy|washed out|roomy', 'less reverb'),
  complaint('dull|flat sounding|lifeless|dead sounding', 'brighter'),
  [/\btoo dry\b/g, 'more reverb'],
  // "The rain is too bright" is about the rain, so only the word changes here.
  [/\bnot (?:loud|strong) enough\b|\btoo (?:quiet|soft|faint|weak)\b/g, 'louder'],
  [/\bnot (?:bright|clear|crisp) enough\b|\btoo (?:dark|dull|muffled)\b/g, 'brighter'],
  [/\bnot (?:fast|energetic|upbeat|lively) enough\b|\btoo (?:slow|sleepy)\b/g, 'faster'],
  [/\bnot (?:dark|warm) enough\b|\btoo bright\b/g, 'darker'],
  [/\btoo (?:fast|hectic|frantic|rushed)\b/g, 'slower'],
  [/\btoo loud\b/g, 'quieter'],
  [/\btoo (?:heavy|intense|strong|aggressive)\b/g, 'gentler'],
  [/\btoo (?:busy|crowded|chaotic|full|messy)\b/g, 'simpler'],
  [/\btoo (?:sad|gloomy|depressing)\b/g, 'happier'],
  [/\btoo (?:happy|cheerful|cheesy)\b/g, 'sadder'],
  [/\btoo (?:scary|creepy|spooky)\b/g, 'happier, calmer'],
  [
    /\b(?:(?:it(?:'s| is)?|this(?: is)?|that's) )?(?:gets? |getting |sounds? )?(?:(?:a bit|a little|so|too|kind of|kinda|really|very) )*(?:boring|repetitive|monotonous|samey|the same(?: thing)? over and over|dull and boring)\b/g,
    'more interesting',
  ],
  [/\bless more interesting\b/g, 'more interesting'],
  [
    /\b(?:there(?:'s| is) )?(?:just |way )?too much(?: stuff| things| sounds?)?(?: going on| happening| at once)\b/g,
    'strip it back',
  ],
  // Comparatives of the moods the composer knows
  [/\b(?:make (?:it|this) )?(?:more cheerful|cheerier|jollier|more joyful)\b/g, 'happier'],
  [
    /\bmore energy\b|\b(?:livelier|more lively|more upbeat|peppier|hype(?: it)?(?: up)?|pump it up)\b/g,
    'more energetic',
  ],
  [/\bless energy\b|\bless energetic\b|\bless upbeat\b/g, 'calmer'],
  [
    /\b(?:chiller|more chill|more relaxing|more peaceful|more soothing|more calming|less stressful)\b/g,
    'calmer',
  ],
  [/\b(?:sleepier|more sleepy|drowsier)\b/g, 'calmer, darker'],
  [/\b(?:scarier|creepier|spookier|eerier)\b/g, 'more spooky'],
  [/\b(?:sadder|gloomier|moodier)\b/g, 'more sad'],
  [/\bhappier\b/g, 'more happy'],
  [/\b(?:cozier|cosier)\b/g, 'warmer'],
  // Louder and quieter
  [
    /\bturn (?:it|this|everything|the volume) down\b|\btone it down\b|\bkeep it down\b|\bvolume down\b/g,
    'quieter',
  ],
  [/\b(?:turn|crank) (?:it|this|everything|the volume) up\b|\bcrank it\b|\bvolume up\b/g, 'louder'],
  [/\b(?:a |one )?(?:notch|smidge|smidgen|tad|hair|touch)\b/g, 'a bit'],
  [
    /\b(slower|faster|louder|quieter|darker|brighter|warmer|calmer|softer)(?: by)? (a lot|a little bit|a little|a bit|slightly|much)\b/g,
    '$2 $1',
  ],
  // How long
  [
    /\b(?:go on|play|keep going|loop|last) (?:for ?ever|endlessly|all night|non-?stop)\b|\bnever stop\b|\bno timer\b/g,
    'without timer',
  ],
  [
    /\b(?:make it )?(?:stop|turn off|switch off|end) (?:by itself|on its own|after a while|eventually|when i(?:'m| am| fall) asleep)\b/g,
    'for 45 minutes',
  ],
  [/\b(?:turn|switch) (?:it )?off (?:in|after) (?=\d)/g, 'for '],
  // Its pace
  [/\b(evolv\w*|chang(?:e|es|ing)|drift\w*) (?:very |really )?slowly\b/g, '$1'],
  [
    /\bslow(?: (?:it|this|things|everything|the (?:whole )?(?:thing|song|track|music|beat|scene)))? down\b(?: (a lot|a little|a bit))?/g,
    '$1 slower',
  ],
  [
    /\bspeed(?: (?:it|this|things|everything|the (?:whole )?(?:thing|song|track|music|beat|scene)))? up\b(?: (a lot|a little|a bit))?(?! version)/g,
    '$1 faster',
  ],
  // How they are
  [
    /\bcan't (?:fall a|get to )?sleep\b|\bhelp (?:me|us) (?:to )?(?:fall a)?sleep\b|\b(?:put|send) me to sleep\b/g,
    'sleep',
  ],
  [/\b(?:doesn't|won't|can't) (?:sleep|settle|stop crying)\b/g, 'sleep'],
];

/** Fixes spelling, then says the wish behind a complaint. Case is kept, since "Am" and "am" differ. */
export function plainWishes(text: string): string {
  const apply = (result: string, [pattern, plain]: readonly [RegExp, string]) =>
    result.replace(new RegExp(pattern.source, 'gi'), plain);
  return WISHES.reduce(apply, SPELLING.reduce(apply, text)).replace(/ {2,}/g, ' ').trim();
}

type Fits = (layer: Layer) => boolean;
const named =
  (...names: string[]): Fits =>
  (layer) =>
    names.includes(
      layer.kind === 'texture' ? layer.sound : layer.kind === 'pattern' ? layer.name : layer.kind,
    );

/** What people call a sound when they cannot place it, and what it is likely to be, best guess first. */
const DESCRIBED: readonly (readonly [RegExp, readonly Fits[]])[] = [
  [
    /thump(?:y|ing|s)?|thud(?:ding|s)?|boom(?:ing|s)?|pounding|banging/,
    [named('Drums'), named('heartbeat'), named('Bass'), named('thunder')],
  ],
  [/kick(?: drum)?|snare(?: drum)?|(?:hi[- ]?)?hats?|cymbals?|claps?|drummer|drumming/, [named('Drums')]],
  [
    /hiss(?:ing|y)?|fuzz(?:y|ing)?|static|shh+(?:ing)?|whit(?:e|ish) sound/,
    [named('noise'), named('vinyl'), named('rain'), named('fan'), named('wind')],
  ],
  [
    /whoosh(?:ing|y)?|swoosh(?:ing)?|blowing/,
    [named('wind'), named('ocean'), named('fan'), named('traffic')],
  ],
  [
    /tap(?:ping|s)?|patter(?:ing)?|pitter[- ]patter|click(?:ing|y|s)?|clack(?:ing|s)?/,
    [named('typing'), named('clock'), named('rain'), named('drips'), named('Drums'), named('vinyl')],
  ],
  [/tick(?:ing|s)?/, [named('clock'), named('Drums')]],
  [
    /rumbl(?:e|y|ing)|growl(?:ing)?|low (?:hum|sound|noise|note|notes)|deep (?:hum|sound|noise|note|notes)/,
    [named('thunder'), named('Bass'), named('traffic'), named('cabin'), named('drone'), named('noise')],
  ],
  [/pads?|background chords?/, [named('Pad'), named('drone'), named('Chords')]],
  [
    /humm?(?:ing)?|buzz(?:ing|y)?|droning|whirr?(?:ing)?/,
    [named('drone'), named('fan'), named('cabin'), named('cicadas'), named('Pad')],
  ],
  [
    /twinkl(?:y|ing)|tinkl(?:y|ing)|plink(?:y|ing)?|dingy?|high (?:notes?|sounds?)|ping(?:ing|y|s)?/,
    [named('chimes'), named('Melody'), named('bowls'), named('Chords')],
  ],
  [/people|talking|voices|chatt(?:er|ering)|murmur(?:ing|s)?/, [named('cafe')]],
  [
    /tweet(?:ing|s)?|chirp(?:ing|s|y)?|cheep(?:ing)?|squawk(?:ing)?/,
    [named('birds'), named('gulls'), named('crickets')],
  ],
  [/crackl(?:e|es|y|ing)|popping|pops/, [named('fire'), named('vinyl')]],
  [
    /splash(?:ing|es|y)?|water(?:y)?|trickl(?:e|ing)/,
    [named('stream'), named('ocean'), named('rain'), named('drips')],
  ],
  [/creak(?:ing|s|y)?|squeak(?:ing|s|y)?/, [named('ship')]],
  [
    /wobbl(?:e|y|ing)|puls(?:e|ing|ating)|throbb(?:ing)?/,
    [named('beat'), named('heartbeat'), named('drone'), named('Bass')],
  ],
  [/tunes?|singing|plucky|strumm(?:ing)?|plinky/, [named('Melody'), named('Chords')]],
];

const THING = '(?: (?:thing|thingy|sound|sounds|noise|noises|bit|part|one|stuff))?';

/** The sound in this scene that a description such as "the thumpy thing" is about, by position. */
export function describedSound(words: string, scene: Scene): number | undefined {
  const plain = words.trim().replace(/^(?:the|that|this|those|these|all the) /, '');
  for (const [pattern, guesses] of DESCRIBED) {
    if (!new RegExp(`^(?:${pattern.source})${THING}$`).test(plain)) continue;
    for (const fits of guesses) {
      const index = scene.layers.findIndex(fits);
      if (index >= 0) return index;
    }
  }
  return undefined;
}

/** Puts the names of sounds in the scene in place of descriptions of them. */
export function nameDescribed(text: string, scene: Scene, known: (word: string) => boolean): string {
  let result = text;
  for (const [pattern] of DESCRIBED) {
    // One drum of a kit is not the kit: "remove the snare" keeps the rest.
    if (pattern.test('snare') && /\b(?:remove|take|drop|lose|kill|cut|mute|no|without|add)\b/i.test(text))
      continue;
    const phrase = new RegExp(`\\b(?:the|that|this) (${pattern.source})${THING}\\b`, 'gi');
    result = result.replace(phrase, (all, word: string) => {
      const index = describedSound(all.toLowerCase(), scene);
      if (index === undefined || known(word.toLowerCase())) return all;
      return `the ${spokenName(scene.layers[index]!)}`;
    });
  }
  return result;
}

function spokenName(layer: Layer): string {
  // "Cabin" on its own means a log cabin.
  if (layer.kind === 'texture') return layer.sound === 'cabin' ? 'airplane' : layer.sound;
  if (layer.kind === 'noise') return `${layer.color} noise`;
  return layer.kind === 'beat' ? 'binaural' : layerLabel(layer).toLowerCase();
}
