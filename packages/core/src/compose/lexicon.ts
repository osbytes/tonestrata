import type { DroneLayer, LayerInput, NoiseColor, Scale, Texture, Timbre } from '../scene.ts';
import type { ArrangementPart } from '../sections.ts';
import { type VariantOf, variantsOf } from '../variants.ts';
import type { GenreName, Part } from './genres.ts';

/** What a word or phrase asks for. */
export type Meaning =
  | { type: 'texture'; sound: Texture; variant?: string; tweak?: TextureTweak }
  | { type: 'noise'; color: NoiseColor }
  | { type: 'drone'; timbre: Timbre; notes?: DroneLayer['notes'] }
  | { type: 'place'; layers: readonly LayerInput[]; space?: number }
  /** `bpm`, `scale` and `lead` turn a genre into a close relative that has no recipe of its own. */
  | {
      type: 'genre';
      genre: GenreName;
      bpm?: readonly [number, number];
      scale?: Scale;
      lead?: string;
    }
  | { type: 'part'; part: Part }
  /** `closest` names the instrument that stands in for one there is no sound for. */
  | { type: 'instrument'; sound: string; closest?: string }
  | { type: 'music' }
  | { type: 'mood'; mood: Mood }
  | { type: 'purpose'; purpose: Purpose }
  | { type: 'beat'; rate: number }
  | { type: 'binaural' }
  | { type: 'reverb' }
  | { type: 'drift' }
  | { type: 'evolve' }
  | { type: 'section'; section: ArrangementPart }
  | { type: 'pomodoro' }
  /** Something people ask for that there is no sound for, so that they can be told. */
  | { type: 'missing' };

export interface TextureTweak {
  density?: number;
  tone?: number;
  motion?: number;
}

export type Purpose = 'sleep' | 'focus' | 'meditation' | 'masking' | 'baby' | 'relax';

export interface Mood {
  tone?: number;
  motion?: number;
  density?: number;
  space?: number;
  width?: number;
  tempo?: number;
  scale?: Scale;
}

const texture = (
  sound: Texture,
  level: number,
  tweak: TextureTweak & { pan?: number; send?: number; variant?: string } = {},
): LayerInput => ({ kind: 'texture', sound, level, ...tweak });
const noise = (color: NoiseColor, level: number): LayerInput => ({ kind: 'noise', color, level });

const style = (
  terms: string,
  genre: GenreName,
  rest: { bpm?: readonly [number, number]; scale?: Scale; lead?: string } = {},
): Entry => ({ terms, meaning: { type: 'genre', genre, ...rest } });
const instead = (terms: string, sound: string, closest: string): Entry => ({
  terms,
  meaning: { type: 'instrument', sound, closest },
});

/** Words for one kind of a sound, on top of the names the kind goes by. */
const kind = <Sound extends Texture>(
  terms: string,
  sound: Sound,
  variant: VariantOf<Sound>,
  tweak?: TextureTweak,
): Entry => ({ terms, meaning: { type: 'texture', sound, variant, ...(tweak && { tweak }) } });

interface Entry {
  terms: string;
  meaning: Meaning;
}

/** Terms are separated by "|". Longer phrases win over shorter ones. */
export const LEXICON: readonly Entry[] = [
  // Weather and water
  {
    terms: 'rain|raining|rainy|rainfall|raindrops|showers',
    meaning: { type: 'texture', sound: 'rain' },
  },
  {
    terms: 'drizzle|drizzling|mist|sprinkle|light rain|spitting',
    meaning: { type: 'texture', sound: 'rain', tweak: { density: 0.18, tone: 0.6 } },
  },
  {
    terms: 'shower|running shower|bathroom shower|sprinkler|sprinklers',
    meaning: { type: 'texture', sound: 'rain', tweak: { density: 0.95, tone: 0.8, motion: 0.05 } },
  },
  {
    terms: 'drips|dripping|water drops|water droplets|droplets|dripping water',
    meaning: { type: 'texture', sound: 'drips' },
  },
  {
    terms: 'dripping tap|dripping faucet|leaky tap|leaky faucet|leaking tap|leaking faucet',
    meaning: { type: 'texture', sound: 'drips', tweak: { density: 0.45, motion: 0 } },
  },
  {
    terms: 'downpour|pouring rain|torrential rain|monsoon|cloudburst|pouring|bucketing down',
    meaning: { type: 'texture', sound: 'rain', tweak: { density: 0.95, tone: 0.45 } },
  },
  { terms: 'thunder|lightning|rumble|rumbling', meaning: { type: 'texture', sound: 'thunder' } },
  {
    terms: 'thunderstorm|storm|stormy|tempest',
    meaning: {
      type: 'place',
      layers: [
        texture('rain', 0.72, { density: 0.8, tone: 0.45 }),
        texture('thunder', 0.7, { density: 0.55 }),
        texture('wind', 0.4, { tone: 0.35, motion: 0.7 }),
      ],
    },
  },
  { terms: 'ocean|sea|waves|surf|shore|tide|tides', meaning: { type: 'texture', sound: 'ocean' } },
  {
    terms: 'stream|brook|creek|water|flowing water|babbling brook',
    meaning: { type: 'texture', sound: 'stream' },
  },
  {
    terms: 'underwater|submarine|submerged',
    meaning: { type: 'texture', sound: 'underwater' },
  },
  {
    terms: 'wind|windy|breeze|breezy|gust|gusts|snowfall|snowing|snowy',
    meaning: { type: 'texture', sound: 'wind' },
  },
  { terms: 'leaves|rustling|trees|rustle|foliage|branches', meaning: { type: 'texture', sound: 'leaves' } },
  {
    terms: 'fire|campfire|fireplace|crackling fire|hearth|flames|log fire',
    meaning: { type: 'texture', sound: 'fire' },
  },
  // Animals
  {
    terms: 'seagulls|seagull|gulls|gull|seabirds',
    meaning: { type: 'texture', sound: 'gulls' },
  },
  {
    terms: 'birds|bird|birdsong|songbirds|chirping|dawn chorus|robins',
    meaning: { type: 'texture', sound: 'birds' },
  },
  { terms: 'owls|owl|hooting|hoots|hooting owl', meaning: { type: 'texture', sound: 'owls' } },
  {
    terms: 'frogs|frog|toads|toad|croaking|ribbit|ribbits',
    meaning: { type: 'texture', sound: 'frogs' },
  },
  {
    terms: 'wolves|wolf|howling wolves|howling wolf|wolf howl|wolf pack',
    meaning: { type: 'texture', sound: 'wolves' },
  },
  {
    terms: 'whales|whale|whale song|whalesong|humpback|humpback whale|humpback whales',
    meaning: { type: 'texture', sound: 'whales' },
  },
  { terms: 'cicadas|cicada|buzzing insects', meaning: { type: 'texture', sound: 'cicadas' } },
  {
    terms: 'crickets|cricket|insects|bugs|grasshoppers',
    meaning: { type: 'texture', sound: 'crickets' },
  },
  { terms: 'cat|purr|purring|purring cat', meaning: { type: 'texture', sound: 'purr' } },
  // People and machines
  {
    terms: 'chatter|babble|murmur|people talking|conversation|voices|bar|pub|people',
    meaning: { type: 'texture', sound: 'cafe' },
  },
  {
    terms: 'traffic|cars|road|street|intersection',
    meaning: { type: 'texture', sound: 'traffic' },
  },
  {
    terms: 'train|railway|railroad|train ride|train journey|sleeper train|tracks',
    meaning: { type: 'texture', sound: 'train' },
  },
  {
    terms: 'airplane|aeroplane|plane|flight|aircraft|jet|airplane cabin|plane cabin',
    meaning: { type: 'texture', sound: 'cabin' },
  },
  {
    terms: 'fan|box fan',
    meaning: { type: 'texture', sound: 'fan' },
  },
  {
    terms: 'washing machine|washer|laundry|laundromat',
    meaning: { type: 'texture', sound: 'washing machine' },
  },
  {
    terms: 'spin cycle|washing machine spinning',
    meaning: { type: 'texture', sound: 'washing machine', tweak: { density: 0.95, motion: 0.05 } },
  },
  {
    terms: 'typing|keyboard typing|typing on a keyboard|computer keyboard|keystrokes',
    meaning: { type: 'texture', sound: 'typing' },
  },
  {
    terms: 'footsteps|footstep|walking|steps',
    meaning: { type: 'texture', sound: 'footsteps' },
  },
  {
    terms: 'vinyl|record player|turntable|crackle|crackles|record crackle|vinyl crackle',
    meaning: { type: 'texture', sound: 'vinyl' },
  },
  {
    terms: 'clock|ticking|tick tock|ticking clock',
    meaning: { type: 'texture', sound: 'clock' },
  },
  { terms: 'heartbeat|heart beat|pulse|heart', meaning: { type: 'texture', sound: 'heartbeat' } },
  // Bells
  {
    terms: 'singing bowls|singing bowl|tibetan bowls|bowls',
    meaning: { type: 'texture', sound: 'bowls' },
  },
  {
    terms:
      'church bells|church bell|cathedral bells|bell tower|belfry|tolling bells|tolling bell|bell ringing',
    meaning: { type: 'texture', sound: 'church bells' },
  },
  { terms: 'wind chimes|chimes|windchimes', meaning: { type: 'texture', sound: 'chimes' } },
  // One kind of a sound
  kind(
    'tin roof|metal roof|rain on a tin roof|rain on the tin roof|rain on tin|rain on a roof|rain on the roof|rain on roof|rain on a metal roof|rain on the rooftop|rooftop rain',
    'rain',
    'tin roof',
  ),
  kind(
    'tent|umbrella|rain on a tent|rain on the tent|rain on an umbrella|rain on canvas|under an umbrella|inside a tent',
    'rain',
    'tent',
  ),
  kind(
    'rain on the window|rain on a window|rain on windows|rain on glass|rain against the window|rain on a windowpane|windowpane|window pane',
    'rain',
    'window',
  ),
  kind(
    'rain on leaves|rain on the leaves|rain in the trees|rain in the forest|rain in a forest|forest rain',
    'rain',
    'leaves',
  ),
  kind(
    'puddles|puddle|rain in puddles|rain on puddles|rain on pavement|rain on the pavement',
    'rain',
    'puddles',
  ),
  kind('hail|hailstorm|hailstones|sleet', 'rain', 'hail'),
  kind('breakers|big waves|crashing waves|waves crashing|heavy surf|huge waves', 'ocean', 'breakers'),
  kind('pebble beach|shingle beach|waves on pebbles|pebbles|shingle', 'ocean', 'pebbles'),
  kind('lake shore|lakeshore|lapping water|lapping waves|water lapping', 'ocean', 'lake'),
  kind('whistling wind|howling wind|draughty house|wind whistling|wind howling', 'wind', 'whistling'),
  kind('wind in the pines|wind in the trees|pine trees|pines|wind through the trees', 'wind', 'pines'),
  kind('gale|gale force wind|hurricane|blizzard|snowstorm|snow storm|strong winds', 'wind', 'gale'),
  kind('dry leaves|crunchy leaves', 'leaves', 'dry'),
  kind('bamboo|bamboo forest|bamboo grove', 'leaves', 'bamboo'),
  kind('palm trees|palm leaves|palms|palm tree', 'leaves', 'palms'),
  kind('river|wide river|rapids', 'stream', 'river'),
  kind('waterfall|cascade|waterfalls|niagara', 'stream', 'waterfall'),
  kind('fountain|water fountain|water feature', 'stream', 'fountain'),
  kind('aquarium|fish tank|bubbles|bubbling', 'underwater', 'aquarium'),
  kind('diver|scuba|scuba diving|scuba diver|diving', 'underwater', 'diver'),
  kind('deep sea|abyss|ocean floor|deep ocean', 'underwater', 'abyss'),
  kind('distant thunder|far off thunder', 'thunder', 'distant'),
  kind('close thunder|thunderclaps|thunderclap|thunder overhead', 'thunder', 'close'),
  kind('rolling thunder', 'thunder', 'rolling'),
  kind('bonfire|big fire|roaring fire', 'fire', 'bonfire'),
  kind('wood stove|stove|log burner|wood burner', 'fire', 'stove'),
  kind('embers|glowing embers|dying fire', 'fire', 'embers'),
  kind('blackbird|blackbirds', 'birds', 'blackbird'),
  kind('doves|dove|pigeons|pigeon|wood pigeon|cooing', 'birds', 'doves'),
  kind('cuckoo|cuckoos', 'birds', 'cuckoo'),
  kind('sparrows|sparrow|house sparrows', 'birds', 'sparrows'),
  kind('woodpecker|woodpeckers', 'birds', 'woodpecker'),
  kind('tree crickets', 'crickets', 'tree crickets'),
  kind('katydids|katydid|bush crickets', 'crickets', 'katydids'),
  kind('restaurant|busy restaurant|clinking glasses|cutlery', 'cafe', 'restaurant'),
  kind('crowd|crowds|stadium|big crowd|market|marketplace', 'cafe', 'crowd'),
  kind('whispers|whispering|whisper|hushed voices', 'cafe', 'whispers'),
  kind('playground|schoolyard|children playing|kids playing', 'cafe', 'playground'),
  kind('motorway|highway|freeway', 'traffic', 'motorway'),
  kind('wet road|cars in the rain|traffic in the rain|wet street', 'traffic', 'wet road'),
  kind('car horn|car horns|honking|city horns|traffic jam|beeping cars', 'traffic', 'horns'),
  kind('steam train|steam engine|steam locomotive|old train', 'train', 'steam'),
  kind('subway|underground train|metro|the tube|subway train', 'train', 'underground'),
  kind('high speed train|bullet train|fast train|shinkansen', 'train', 'high speed'),
  kind('propeller plane|propeller|biplane|small plane|bush plane', 'cabin', 'propeller'),
  kind('ceiling fan', 'fan', 'ceiling'),
  kind('air conditioner|air conditioning|ac unit|ventilation|hvac|aircon', 'fan', 'air conditioner'),
  kind('hair dryer|hairdryer|blow dryer', 'fan', 'hair dryer'),
  kind('vacuum|vacuum cleaner|hoover|vacuuming', 'fan', 'vacuum'),
  kind('refrigerator|fridge|freezer|humming fridge', 'fan', 'fridge'),
  kind('shellac|78 rpm|gramophone|phonograph|gramophone record', 'vinyl', 'shellac'),
  kind('tape hiss|cassette|cassette tape|tape noise', 'vinyl', 'tape'),
  kind('radio static|shortwave|shortwave radio|old radio|radio tuning', 'vinyl', 'radio'),
  kind('grandfather clock|pendulum clock|pendulum|old clock', 'clock', 'grandfather'),
  kind('pocket watch|wristwatch|stopwatch', 'clock', 'pocket watch'),
  kind('metronome|click track', 'clock', 'metronome'),
  kind('stethoscope', 'heartbeat', 'stethoscope'),
  kind(
    "ultrasound|baby heartbeat|baby's heartbeat|fetal heartbeat|foetal heartbeat",
    'heartbeat',
    'ultrasound',
  ),
  kind('kitten|kittens', 'purr', 'kitten'),
  kind('big cat|lion|tiger|leopard|panther', 'purr', 'big cat'),
  kind('crystal bowls|crystal bowl|crystal singing bowls', 'bowls', 'crystal'),
  kind('gong|gongs|gong bath', 'bowls', 'gong'),
  kind('tingsha|finger cymbals|tingshas', 'bowls', 'tingsha'),
  kind('bamboo chimes|bamboo wind chimes|wooden chimes', 'chimes', 'bamboo'),
  kind('glass chimes|glass wind chimes', 'chimes', 'glass'),
  kind('sleigh bells|jingle bells|sleigh ride|sleigh', 'chimes', 'sleigh bells'),
  kind('tawny owl|tawny owls', 'owls', 'tawny'),
  kind('great horned owl|great horned owls|horned owl', 'owls', 'great horned'),
  kind('scops owl', 'owls', 'scops'),
  kind('bullfrogs|bullfrog', 'frogs', 'bullfrogs'),
  kind('tree frogs|tree frog', 'frogs', 'tree frogs'),
  kind('spring peepers|peepers', 'frogs', 'peepers'),
  kind('gull colony|seabird colony', 'gulls', 'colony'),
  kind('terns|tern', 'gulls', 'terns'),
  kind('steady cicadas', 'cicadas', 'steady'),
  kind('evening cicadas', 'cicadas', 'evening'),
  kind('lone wolf|lonely wolf|one wolf', 'wolves', 'lone'),
  kind('coyotes|coyote', 'wolves', 'coyotes'),
  kind('dog|dogs|dog barking|dogs barking|barking|distant dogs', 'wolves', 'dogs'),
  kind('blue whale|blue whales', 'whales', 'blue'),
  kind('orcas|orca|killer whale|killer whales', 'whales', 'orcas'),
  kind('dolphins|dolphin', 'whales', 'dolphins'),
  kind('drips in a bucket|leaky roof|leaking roof|drip bucket', 'drips', 'bucket'),
  kind('gutter|dripping gutter|gutters', 'drips', 'gutter'),
  kind('tumble dryer|dryer|clothes dryer', 'washing machine', 'dryer'),
  kind('dishwasher', 'washing machine', 'dishwasher'),
  kind('mechanical keyboard|clicky keyboard', 'typing', 'mechanical'),
  kind('laptop|laptop keyboard', 'typing', 'laptop'),
  kind('typewriter|typewriters', 'typing', 'typewriter'),
  kind(
    'footsteps in snow|footsteps in the snow|walking in snow|walking in the snow|snowy footsteps|walking through snow',
    'footsteps',
    'snow',
  ),
  kind('walking on gravel|gravel path|gravel|footsteps on gravel', 'footsteps', 'gravel'),
  kind(
    'floorboards|footsteps on floorboards|wooden floor|footsteps on wood|creaky floor',
    'footsteps',
    'wood',
  ),
  kind('high heels|heels|footsteps on tiles', 'footsteps', 'heels'),
  kind('footsteps in puddles|splashing in puddles|walking in the rain', 'footsteps', 'puddles'),
  kind('carillon', 'church bells', 'carillon'),
  kind('temple bell|temple bells', 'church bells', 'temple'),
  kind('handbells|hand bells|handbell', 'church bells', 'handbells'),
  kind('ferry|car ferry', 'ship', 'ferry'),
  kind('sails|sail', 'ship', 'sails'),
  kind('rowing|rowing boat|row boat|rowboat|oars', 'ship', 'rowing'),
  // Noise
  { terms: 'white noise|static|noise', meaning: { type: 'noise', color: 'white' } },
  { terms: 'pink noise', meaning: { type: 'noise', color: 'pink' } },
  { terms: 'brown noise|brownian noise|red noise|deep noise', meaning: { type: 'noise', color: 'brown' } },
  { terms: 'blue noise|azure noise', meaning: { type: 'noise', color: 'blue' } },
  { terms: 'violet noise|purple noise', meaning: { type: 'noise', color: 'violet' } },
  { terms: 'grey noise|gray noise', meaning: { type: 'noise', color: 'grey' } },
  { terms: 'green noise', meaning: { type: 'noise', color: 'green' } },
  // Places
  {
    terms:
      'forest|woods|woodland|the woods|grove|nature|nature sounds|wilderness|hike|hiking|outdoors|national park|treehouse',
    meaning: {
      type: 'place',
      layers: [
        texture('leaves', 0.5, { motion: 0.7 }),
        texture('birds', 0.55, { density: 0.45 }),
        texture('stream', 0.35, { density: 0.35 }),
      ],
      space: 0.5,
    },
  },
  {
    terms: 'jungle|rainforest|tropical|tropics',
    meaning: {
      type: 'place',
      layers: [
        texture('rain', 0.45, { density: 0.35, tone: 0.4 }),
        texture('birds', 0.6, { density: 0.75, tone: 0.35 }),
        texture('crickets', 0.5, { density: 0.7 }),
        texture('leaves', 0.35),
      ],
    },
  },
  {
    terms: 'beach|seaside|coast|coastline|seashore|island',
    meaning: {
      type: 'place',
      layers: [
        texture('ocean', 0.75),
        texture('wind', 0.28, { tone: 0.6 }),
        texture('birds', 0.25, { density: 0.15, tone: 0.2 }),
      ],
    },
  },
  {
    terms: 'cabin|log cabin|cabin in the woods|cottage|lodge',
    meaning: {
      type: 'place',
      layers: [
        texture('fire', 0.68),
        texture('wind', 0.35, { tone: 0.3 }),
        texture('clock', 0.2, { density: 0.2, tone: 0.3 }),
      ],
      space: 0.3,
    },
  },
  {
    terms: 'cafe|coffee shop|coffeehouse|coffee|bistro|diner',
    meaning: {
      type: 'place',
      layers: [texture('cafe', 0.68), texture('fan', 0.22, { tone: 0.4 })],
      space: 0.35,
    },
  },
  {
    terms:
      'tavern|inn|alehouse|dungeons and dragons|dungeons & dragons|d&d|d and d|rpg|tabletop|campaign|medieval tavern|saloon',
    meaning: { type: 'place', layers: [texture('cafe', 0.6), texture('fire', 0.5)], space: 0.35 },
  },
  {
    terms:
      'library|study room|reading room|office|classroom|school|museum|archive|waiting room|hospital|hotel lobby|lobby',
    meaning: {
      type: 'place',
      layers: [
        texture('fan', 0.4, { tone: 0.35 }),
        texture('cafe', 0.25, { density: 0.15, tone: 0.2 }),
        texture('clock', 0.25, { density: 0.2 }),
      ],
      space: 0.55,
    },
  },
  {
    terms:
      'city|urban|downtown|city street|metropolis|new york|nyc|new york street|london|tokyo|paris|berlin|hong kong|big city|city at night|city sounds',
    meaning: {
      type: 'place',
      layers: [texture('traffic', 0.62), texture('cafe', 0.25, { tone: 0.3 }), noise('brown', 0.3)],
    },
  },
  {
    terms:
      'spaceship|space ship|starship|spacecraft|space station|space|outer space|cosmos|galaxy|sci fi|scifi|science fiction|star ship|mars|moon|planet|alien planet|astronaut|nebula|star trek|starship bridge',
    meaning: {
      type: 'place',
      layers: [
        texture('cabin', 0.6, { variant: 'spaceship' }),
        { kind: 'drone', timbre: 'glass', notes: ['D2', 'A3', 'E4'], level: 0.4, send: 0.6 },
        noise('brown', 0.4),
      ],
      space: 0.9,
    },
  },
  {
    terms: 'cave|cavern|grotto|dungeon|catacombs|crypt|mine|tomb|sewer',
    meaning: {
      type: 'place',
      layers: [
        texture('stream', 0.4, { density: 0.08, tone: 0.55, send: 0.8 }),
        { kind: 'drone', timbre: 'sub', notes: ['D2'], level: 0.45 },
        texture('wind', 0.3, { tone: 0.15, send: 0.6 }),
      ],
      space: 0.95,
    },
  },
  {
    terms: 'temple|monastery|zen garden|zen|shrine|buddhist|ashram',
    meaning: {
      type: 'place',
      layers: [
        texture('bowls', 0.6),
        texture('stream', 0.35, { density: 0.25 }),
        texture('chimes', 0.35, { density: 0.25 }),
      ],
      space: 0.8,
    },
  },
  {
    terms: 'cathedral|church|chapel|abbey',
    meaning: {
      type: 'place',
      layers: [
        { kind: 'drone', timbre: 'choir', notes: ['D3', 'A3', 'D4', 'F4'], level: 0.55, send: 0.7 },
        { kind: 'drone', timbre: 'organ', notes: ['D2', 'A2'], level: 0.35, send: 0.5 },
      ],
      space: 0.95,
    },
  },
  {
    terms:
      'night|nighttime|summer night|evening|countryside|camping|meadow at night|dusk|midnight|sunset|twilight|porch|back porch|campsite|starry night|under the stars',
    meaning: { type: 'place', layers: [texture('crickets', 0.52), texture('leaves', 0.3, { tone: 0.3 })] },
  },
  {
    terms:
      'garden|meadow|park|spring morning|morning|sunrise|dawn|spring|springtime|backyard|orchard|picnic|daybreak',
    meaning: { type: 'place', layers: [texture('birds', 0.58), texture('leaves', 0.35)] },
  },
  {
    terms:
      'mountain|mountains|mountaintop|arctic|tundra|snow|winter|antarctica|snows|glacier|igloo|ski lodge|high altitude',
    meaning: {
      type: 'place',
      layers: [texture('wind', 0.7, { tone: 0.4, motion: 0.75 }), noise('brown', 0.3)],
    },
  },
  {
    terms: 'desert|dunes|canyon',
    meaning: {
      type: 'place',
      layers: [
        texture('wind', 0.58, { tone: 0.55 }),
        { kind: 'drone', timbre: 'warm', notes: ['D2', 'A2'], level: 0.35, tone: 0.25 },
      ],
    },
  },
  {
    terms: 'womb',
    meaning: {
      type: 'place',
      layers: [
        texture('heartbeat', 0.65, { density: 0.35 }),
        texture('underwater', 0.6, { density: 0.1, tone: 0.3 }),
      ],
    },
  },
  {
    terms:
      'boat|ship|sailing|sailing ship|sailboat|wooden ship|pirate ship|below deck|pirate|pirates|viking|vikings|galleon',
    meaning: {
      type: 'place',
      layers: [texture('ship', 0.6), texture('ocean', 0.45), texture('wind', 0.3)],
    },
  },
  {
    terms: 'harbor|harbour|pier|seaside|dock|docks|marina',
    meaning: {
      type: 'place',
      layers: [
        texture('ocean', 0.6),
        texture('gulls', 0.42, { density: 0.35 }),
        texture('ship', 0.35, { density: 0.3 }),
      ],
    },
  },
  {
    terms: 'pond|swamp|marsh|bayou|wetland|wetlands|lake at night|lily pads',
    meaning: {
      type: 'place',
      layers: [
        texture('frogs', 0.6),
        texture('crickets', 0.4, { density: 0.4 }),
        texture('stream', 0.28, { density: 0.15 }),
      ],
    },
  },
  // Genres
  {
    terms:
      'lofi|lo fi|lo-fi|chillhop|lofi hip hop|chill beats|study beats|hip hop|hiphop|lofi beats|lofi girl|study music|chill hop|jazzhop|jazz hop|beat tape',
    meaning: { type: 'genre', genre: 'lofi' },
  },
  {
    terms:
      'ambient|ambient music|atmospheric|ethereal|new age|space music|dark ambient|brian eno|eno|spa music|massage music|yoga music|sleep music|meditation music|celestial|stars of the lid',
    meaning: { type: 'genre', genre: 'ambient' },
  },
  {
    terms:
      'jazz|jazzy|jazzier|swing|bebop|jazz trio|cool jazz|hard bop|modal jazz|jazz quartet|jazz standard|miles davis|bill evans|big band|jazz club|jazz bar',
    meaning: { type: 'genre', genre: 'jazz' },
  },
  {
    terms:
      'bossa|bossa nova|samba|latin|brazilian|jobim|elevator music|elevator|hold music|muzak|lounge|lounge music|easy listening|cocktail party|dinner party|dinner music|supermarket music|hotel bar|brunch|cooking',
    meaning: { type: 'genre', genre: 'bossa' },
  },
  { terms: 'blues|bluesy|shuffle|12 bar blues|twelve bar blues', meaning: { type: 'genre', genre: 'blues' } },
  {
    terms:
      'house|dance|edm|electro|electronic|club|clubbing|dance music|party|party music|dance party|nightclub',
    meaning: { type: 'genre', genre: 'house' },
  },
  {
    terms: 'techno|minimal techno|rave|dub techno|berlin techno|warehouse|industrial|hard techno',
    meaning: { type: 'genre', genre: 'techno' },
  },
  {
    terms:
      'synthwave|retrowave|vaporwave|80s|eighties|outrun|cyberpunk|blade runner|stranger things|retro|neon|night drive|driving music|road trip|darkwave|new wave|1980s|synth pop|synthpop|tron|kavinsky',
    meaning: { type: 'genre', genre: 'synthwave' },
  },
  {
    terms:
      'folk|acoustic|country|americana|singer songwriter|campfire song|indie folk|bob dylan|coffeehouse guitar',
    meaning: { type: 'genre', genre: 'folk' },
  },
  {
    terms:
      'rock|indie|classic rock|hard rock|alt rock|alternative|garage rock|band|led zeppelin|ac/dc|rock and roll|guitar band',
    meaning: { type: 'genre', genre: 'rock' },
  },
  {
    terms: 'funk|funky|groove|groovy|james brown|funk rock|jam band',
    meaning: { type: 'genre', genre: 'funk' },
  },
  {
    terms: 'reggae|dub|roots reggae|bob marley|jamaican|rocksteady',
    meaning: { type: 'genre', genre: 'reggae' },
  },
  {
    terms:
      'cinematic|epic|film score|movie score|orchestral|soundtrack|dramatic|movie|film|movie music|film music|hans zimmer|zimmer|interstellar|inception|trailer|trailer music|lord of the rings|game of thrones|symphonic|heroic',
    meaning: { type: 'genre', genre: 'cinematic' },
  },
  {
    terms:
      'classical|baroque|chamber music|sonata|nocturne|minuet|mozart|bach|chopin|beethoven|debussy|satie|classical music|recital|prelude|etude|wedding',
    meaning: { type: 'genre', genre: 'classical' },
  },
  {
    terms:
      'waltz|waltzes|viennese waltz|three four|3/4|strauss|ballroom|carousel|merry go round|fairground|carnival',
    meaning: { type: 'genre', genre: 'waltz' },
  },
  {
    terms: 'trap|drill|808|trap music|phonk|rap|rap beat|cloud rap',
    meaning: { type: 'genre', genre: 'trap' },
  },
  {
    terms: 'dnb|drum and bass|drum n bass|liquid|drum & bass|d&b|liquid dnb|neurofunk',
    meaning: { type: 'genre', genre: 'dnb' },
  },
  style('boom bap|90s hip hop|old school hip hop|old school rap|90s|1990s|nineties|mpc beat', 'lofi', {
    bpm: [86, 94],
  }),
  style('trip hop|triphop|downtempo|down tempo|portishead|massive attack', 'lofi', { bpm: [78, 90] }),
  style('neo soul|r&b|rnb|soul|slow jam|d angelo|erykah badu|smooth', 'lofi', {
    bpm: [76, 90],
    lead: 'gm_electric_guitar_clean',
  }),
  style('romantic|date night|candlelight|love song|sexy|sensual', 'jazz', { bpm: [66, 80] }),
  style(
    '50s|fifties|1950s|40s|1940s|1920s|20s|old timey|old time music|roaring twenties|noir|detective',
    'jazz',
    {
      bpm: [96, 116],
    },
  ),
  style('gypsy jazz|django|manouche|hot club', 'jazz', { bpm: [180, 210], lead: 'gm_acoustic_guitar_steel' }),
  style('deep house|chill house|organic house|lofi house|sunset house', 'house', { bpm: [118, 123] }),
  style('tech house|bass house|big room|ibiza|daft punk', 'house', { bpm: [124, 128] }),
  style('garage|uk garage|ukg|future garage|burial', 'house', { bpm: [130, 134] }),
  style('disco|nu disco|70s|seventies|1970s|motown|abba|bee gees|boogie|city pop', 'funk', {
    bpm: [108, 118],
  }),
  style('gospel', 'funk', { bpm: [84, 100], scale: 'major', lead: 'gm_drawbar_organ' }),
  style('afrobeat|afrobeats|fela kuti|highlife|amapiano', 'funk', { bpm: [106, 114], scale: 'dorian' }),
  style('salsa|cumbia|cuban|mambo|cha cha|rumba|tropical house', 'bossa', { bpm: [96, 110] }),
  style('tango|argentine tango', 'classical', { bpm: [116, 126], scale: 'harmonic minor' }),
  style('flamenco|spanish music', 'folk', {
    bpm: [104, 124],
    scale: 'phrygian dominant',
    lead: 'gm_acoustic_guitar_nylon',
  }),
  style('middle eastern|arabic|arabian|persian|turkish|egyptian|desert caravan', 'folk', {
    bpm: [88, 100],
    scale: 'phrygian dominant',
  }),
  style('anime|studio ghibli|ghibli|totoro', 'classical', {
    bpm: [68, 84],
    lead: 'piano',
  }),
  style('japanese|japan|kyoto|japanese garden music', 'ambient', {
    scale: 'hirajoshi',
    lead: 'gm_orchestral_harp',
  }),
  style('chinese|china|asian|korean|oriental', 'ambient', {
    scale: 'major pentatonic',
    lead: 'gm_orchestral_harp',
  }),
  style('indian|india|raga|bollywood', 'ambient', { scale: 'mixolydian', lead: 'gm_acoustic_guitar_steel' }),
  style('irish|celtic|scottish|irish music|celtic music|jig|gaelic', 'folk', {
    bpm: [108, 124],
    lead: 'gm_flute',
  }),
  style('medieval|renaissance|minstrel|bard|fantasy|elven|skyrim|zelda|witcher', 'folk', {
    bpm: [84, 98],
    scale: 'dorian',
    lead: 'gm_flute',
  }),
  style('bluegrass|hoedown|barn dance', 'folk', { bpm: [124, 140], lead: 'gm_acoustic_guitar_steel' }),
  style('western|cowboy|wild west|spaghetti western|ennio morricone', 'folk', {
    bpm: [92, 104],
    scale: 'minor',
    lead: 'gm_electric_guitar_clean',
  }),
  style('hawaiian|hawaii|luau|island music|beach music', 'folk', {
    bpm: [88, 100],
    lead: 'gm_acoustic_guitar_nylon',
  }),
  style('ballad|slow song|power ballad|breakup song|heartbreak song', 'folk', {
    bpm: [62, 74],
    lead: 'piano',
  }),
  style('pop|pop music|pop song|the beatles|beatles|60s|sixties|1960s|taylor swift|radio song', 'folk', {
    bpm: [98, 116],
    lead: 'piano',
  }),
  style('lullaby music|christmas|christmas music|xmas|holiday music|festive', 'waltz', {
    bpm: [104, 120],
    scale: 'major',
    lead: 'gm_music_box',
  }),
  style('birthday|birthday party|cheerful music', 'funk', { bpm: [108, 116], scale: 'major' }),
  style('dubstep|brostep|riddim', 'trap', { bpm: [139, 141], scale: 'phrygian', lead: 'sawtooth' }),
  style('trance|psytrance|goa', 'techno', { bpm: [136, 142], scale: 'minor' }),
  style('hardstyle|hardcore|gabber', 'techno', { bpm: [150, 160] }),
  style('jungle music|old school jungle|breakcore', 'dnb', { bpm: [160, 168] }),
  style('idm|glitch|aphex twin|boards of canada', 'dnb', { bpm: [96, 110] }),
  style(
    'workout|gym|exercise|cardio|run|running music|jogging|hiit|lifting|training|spin class|aerobics',
    'house',
    {
      bpm: [126, 134],
    },
  ),
  style(
    'chiptune|8 bit|8bit|videogame|video game|videogame music|video game music|arcade|nintendo|gameboy|game boy|mario|tetris',
    'synthwave',
    {
      bpm: [120, 140],
      lead: 'square',
    },
  ),
  style('minecraft|stardew valley|animal crossing|cozy game', 'ambient', { lead: 'piano' }),
  style('boss fight|boss battle|battle|battle music|fight|combat|war|action|chase|epic battle', 'cinematic', {
    bpm: [128, 146],
    scale: 'harmonic minor',
    lead: 'gm_trumpet',
  }),
  style(
    'horror|halloween|horror movie|scary|scary movie|thriller|suspense|suspenseful|haunted house|ghost|ghosts|vampire|dracula',
    'cinematic',
    {
      bpm: [54, 66],
      scale: 'phrygian',
      lead: 'gm_tubular_bells',
    },
  ),
  style('harry potter|hogwarts|magic|magical|fairy tale|fairytale|wizard|enchanted|disney', 'cinematic', {
    bpm: [80, 96],
    scale: 'harmonic minor',
    lead: 'gm_music_box',
  }),
  style('punk|punk rock|pop punk|ramones|green day', 'rock', { bpm: [160, 180], scale: 'major pentatonic' }),
  style('metal|heavy metal|thrash|metalcore|metallica', 'rock', { bpm: [140, 170], scale: 'phrygian' }),
  style('doom|doom metal|stoner rock|sludge|black sabbath', 'rock', { bpm: [58, 72], scale: 'phrygian' }),
  style('grunge|nirvana|shoegaze|post rock|dream pop|my bloody valentine|slowdive', 'rock', {
    bpm: [92, 112],
  }),
  style('ska|two tone', 'reggae', { bpm: [120, 140], scale: 'major' }),
  style('reggaeton|dancehall|dembow', 'reggae', { bpm: [90, 98] }),
  style('ragtime|scott joplin|silent film', 'classical', { bpm: [96, 110] }),
  // Parts and instruments
  {
    terms:
      'drums|drum|beat|beats|percussion|drumbeat|rhythm|drum kit|drum beat|drum machine|drum loop|rhythm section|drummer',
    meaning: { type: 'part', part: 'drums' },
  },
  { terms: 'bass|bassline|bass line|basslines|bassist', meaning: { type: 'part', part: 'bass' } },
  {
    terms:
      'chords|chord|harmony|chord progression|progression|comping|vamp|changes in the chords|rhythm guitar',
    meaning: { type: 'part', part: 'chords' },
  },
  {
    terms: 'melody|lead|solo|tune|melodies|top line|topline|riff|hook|lead line|motif',
    meaning: { type: 'part', part: 'melody' },
  },
  {
    terms:
      'music|song|track|backing track|jam|jam track|instrumental|musical|songs|tunes|play along|backing band',
    meaning: { type: 'music' },
  },
  { terms: 'piano|grand piano|felt piano|upright piano', meaning: { type: 'instrument', sound: 'piano' } },
  {
    terms: 'electric piano|rhodes|keys|keyboard|wurlitzer|wurli|e piano|epiano|fender rhodes',
    meaning: { type: 'instrument', sound: 'gm_epiano1' },
  },
  {
    terms: 'guitar|acoustic guitar|nylon guitar|spanish guitar|classical guitar|guitars',
    meaning: { type: 'instrument', sound: 'gm_acoustic_guitar_nylon' },
  },
  {
    terms: 'electric guitar|clean guitar|jazz guitar',
    meaning: { type: 'instrument', sound: 'gm_electric_guitar_clean' },
  },
  {
    terms: 'distorted guitar|overdriven guitar|heavy guitar|heavy guitars|power chords|wall of sound',
    meaning: { type: 'instrument', sound: 'gm_overdriven_guitar' },
  },
  {
    terms: 'steel guitar|steel string guitar|fingerstyle guitar|fingerpicked guitar|twelve string',
    meaning: { type: 'instrument', sound: 'gm_acoustic_guitar_steel' },
  },
  instead('banjo', 'gm_acoustic_guitar_steel', 'a steel-string guitar'),
  instead('mandolin|bouzouki|dulcimer|hurdy gurdy', 'gm_acoustic_guitar_steel', 'a steel-string guitar'),
  instead('sitar', 'gm_acoustic_guitar_steel', 'a steel-string guitar'),
  instead(
    'ukulele|uke|lute|koto|shamisen|oud|guzheng|pipa',
    'gm_acoustic_guitar_nylon',
    'a nylon-string guitar',
  ),
  instead('sax|saxophone|alto sax|tenor sax', 'gm_trumpet', 'a trumpet'),
  instead(
    'clarinet|oboe|bassoon|bagpipes|tin whistle|recorder|pan flute|ocarina|shakuhachi',
    'gm_flute',
    'a flute',
  ),
  instead('accordion|harmonica|melodica|bandoneon', 'gm_drawbar_organ', 'an organ'),
  instead('steel drums|steel drum|steelpan|steel pan|handpan|hang drum', 'gm_kalimba', 'a kalimba'),
  instead('harpsichord|clavinet|clav', 'piano', 'a piano'),
  instead('theremin|whistling', 'sine', 'a plain sine tone'),
  { terms: 'harp', meaning: { type: 'instrument', sound: 'gm_orchestral_harp' } },
  { terms: 'flute|woodwinds', meaning: { type: 'instrument', sound: 'gm_flute' } },
  {
    terms: 'trumpet|brass|horn|horns|trumpets|trombone|french horn|brass section|fanfare',
    meaning: { type: 'instrument', sound: 'gm_trumpet' },
  },
  { terms: 'kalimba|thumb piano', meaning: { type: 'instrument', sound: 'gm_kalimba' } },
  { terms: 'music box|lullaby|glockenspiel|celesta', meaning: { type: 'instrument', sound: 'gm_music_box' } },
  { terms: 'marimba|xylophone', meaning: { type: 'instrument', sound: 'gm_marimba' } },
  { terms: 'vibraphone|vibes', meaning: { type: 'instrument', sound: 'gm_vibraphone' } },
  { terms: 'bells|tubular bells', meaning: { type: 'instrument', sound: 'gm_tubular_bells' } },
  {
    terms: 'synth|synthesizer|synthesiser|arpeggio|arp|synths|arpeggiator|analog synth|sawtooth',
    meaning: { type: 'instrument', sound: 'sawtooth' },
  },
  // Drones
  {
    terms:
      'drone|drones|pad|pads|warm pad|hum|humming|sustained note|soundscape drone|synth pad|granular pad|texture pad|tanpura|shruti box',
    meaning: { type: 'drone', timbre: 'warm' },
  },
  {
    terms:
      'choir|vocals|singing|chant|chanting|monks|gregorian chant|throat singing|angels|angelic|voices singing|aahs',
    meaning: { type: 'drone', timbre: 'choir', notes: ['D3', 'A3', 'D4'] },
  },
  { terms: 'organ|pipe organ', meaning: { type: 'drone', timbre: 'organ' } },
  {
    terms: 'strings|violin|violins|cello|orchestra|string quartet|string section|viola|cellos|strings pad',
    meaning: { type: 'drone', timbre: 'strings', notes: ['D3', 'A3', 'F4'] },
  },
  {
    terms: 'crystal|glass|shimmer|shimmering',
    meaning: { type: 'drone', timbre: 'glass', notes: ['D3', 'A3', 'E4'] },
  },
  { terms: 'sub|sub bass|deep bass', meaning: { type: 'drone', timbre: 'sub', notes: ['D2'] } },
  // Moods
  {
    terms:
      'dark|darker|gloomy|moody|ominous|eerie|spooky|haunted|creepy|sinister|mysterious|tense|menacing|brooding|weird|unsettling|strange',
    meaning: { type: 'mood', mood: { tone: -0.2, space: 0.15, scale: 'phrygian' } },
  },
  {
    terms:
      'warm|warmer|cozy|cosy|snug|mellow|muffled|softer sounding|smoother|rounder|comfy|hygge|soft sounding|comforting|gentler sounding',
    meaning: { type: 'mood', mood: { tone: -0.15 } },
  },
  {
    terms: 'bright|brighter|crisp|clear|sparkling|airy|crisper|clearer|shiny|fresh|vivid|sparkly',
    meaning: { type: 'mood', mood: { tone: 0.2 } },
  },
  {
    terms:
      'happy|uplifting|cheerful|joyful|sunny|optimistic|hopeful|playful|fun|cute|positive|triumphant|feel good|whimsical|bouncy|silly|joyous',
    meaning: { type: 'mood', mood: { tone: 0.1, scale: 'major' } },
  },
  {
    terms:
      'sad|melancholy|melancholic|wistful|nostalgic|lonely|somber|sombre|heartbroken|heartbreak|dumped|broken heart|breakup|break up|grief|grieving|crying|emotional|bittersweet|tearful|miss you|depressed|feeling down|blue mood|longing',
    meaning: { type: 'mood', mood: { tone: -0.08, tempo: 0.92, scale: 'minor' } },
  },
  {
    terms:
      'dreamy|dreamier|dreamlike|floating|hazy|spacious|vast|huge|expansive|more space|more room|roomier|airier',
    meaning: { type: 'mood', mood: { space: 0.3, width: 0.3 } },
  },
  { terms: 'dry|intimate|small|close up', meaning: { type: 'mood', mood: { space: -0.25 } } },
  { terms: 'wide|wider|immersive|surround', meaning: { type: 'mood', mood: { width: 0.5 } } },
  { terms: 'narrow|narrower|mono|centered|centred', meaning: { type: 'mood', mood: { width: -0.6 } } },
  {
    terms: 'slow|slower|slowly|laid back|unhurried',
    meaning: { type: 'mood', mood: { tempo: 0.85, motion: -0.15 } },
  },
  {
    terms:
      'fast|faster|quick|upbeat|energetic|more energetic|driving|lively|uptempo|exciting|intense energy|energising|energizing|hype|high energy|motivating|motivational',
    meaning: { type: 'mood', mood: { tempo: 1.15, motion: 0.15 } },
  },
  {
    terms: 'calmer|gentler|quieter mood|more relaxed|mellower|quieten down|settle down',
    meaning: { type: 'mood', mood: { tone: -0.08, motion: -0.2, density: -0.15, tempo: 0.93 } },
  },
  { terms: 'busy|busier|bustling|dense|denser', meaning: { type: 'mood', mood: { density: 0.25 } } },
  {
    terms: 'sparse|sparser|minimal|minimalist|simple|simpler|stripped back|bare|uncluttered',
    meaning: { type: 'mood', mood: { density: -0.25 } },
  },
  {
    terms: 'steady|constant|even|consistent|still|static sounding',
    meaning: { type: 'mood', mood: { motion: -0.35 } },
  },
  { terms: 'moving|varied|dynamic|wild|restless', meaning: { type: 'mood', mood: { motion: 0.3 } } },
  // Purposes
  {
    terms:
      'sleep|sleeping|bedtime|insomnia|fall asleep|nap|sleepy|bed time|before bed|sleepless|tired|exhausted|jet lag|jetlag|power nap|napping|wind down',
    meaning: { type: 'purpose', purpose: 'sleep' },
  },
  {
    terms:
      'focus|focused|study|studying|concentration|concentrate|work|working|coding|deep work|productivity|reading|writing|homework|exam|exams|revision|revising|deadline|essay|adhd|spreadsheet|spreadsheets|programming|paperwork|thesis|studies|get things done|attention|flow state|dissertation|test tomorrow',
    meaning: { type: 'purpose', purpose: 'focus' },
  },
  {
    terms:
      'meditation|meditate|meditative|yoga|mindfulness|breathing|breathwork|prayer|praying|reiki|savasana|chakra|spiritual|grounding|stretching',
    meaning: { type: 'purpose', purpose: 'meditation' },
  },
  {
    terms:
      'mask|masking|tinnitus|block out|noisy neighbors|noisy neighbours|privacy|speech blocker|drown out|noisy|snoring|snores|roommate|roommates|loud neighbours|loud neighbors|construction|next door neighbours|open plan|open office|coworkers|colleagues|block noise|cover noise|shut out',
    meaning: { type: 'purpose', purpose: 'masking' },
  },
  {
    terms: 'baby|infant|newborn|toddler|babies|colic|colicky|fussy baby|nursery',
    meaning: { type: 'purpose', purpose: 'baby' },
  },
  {
    terms:
      'relax|relaxing|calm|calming|peaceful|soothing|chill|tranquil|serene|unwind|spa|stressed|stress|stressful|anxious|anxiety|panic|panic attack|nervous|overwhelmed|worried|worry|headache|migraine|angry|calm down|calm me down|destress|de stress|decompress|bath|bubble bath|massage|chilled|chilling|peace|self care|burnt out|burned out|rough day|long day|bad day|hangover|puppy anxiety|soothe|zen out|quiet time|therapy|sick',
    meaning: { type: 'purpose', purpose: 'relax' },
  },
  // Brainwave bands
  {
    terms: 'binaural|binaural beats|binaural beat|brainwave|brainwaves|isochronic|isochronic tones',
    meaning: { type: 'binaural' },
  },
  { terms: 'delta|delta waves', meaning: { type: 'beat', rate: 2.5 } },
  { terms: 'theta|theta waves', meaning: { type: 'beat', rate: 6 } },
  { terms: 'alpha|alpha waves', meaning: { type: 'beat', rate: 10 } },
  { terms: 'beta|beta waves', meaning: { type: 'beat', rate: 18 } },
  { terms: 'gamma|gamma waves', meaning: { type: 'beat', rate: 40 } },
  { terms: 'drift|drifting|animate|animated|shifting', meaning: { type: 'drift' } },
  {
    terms:
      'evolve|evolves|evolving|changing|variation|variations|variety|variability|varied|varies|varying|generative|dynamic|never repeats|never the same|over time',
    meaning: { type: 'evolve' },
  },
  {
    terms:
      'sections|arrangement|arranged|song structure|full song|whole song|verse and chorus|verse chorus|verse|chorus|bridge|song form|aaba|ab form|aba|a section|b section',
    meaning: { type: 'section', section: 'song' },
  },
  { terms: 'intro', meaning: { type: 'section', section: 'intro' } },
  {
    terms: 'build up|builds up|build slowly|builds slowly|buildup|builds|building up|slow build',
    meaning: { type: 'section', section: 'build' },
  },
  { terms: 'breakdown|breakdowns|break down|drop out', meaning: { type: 'section', section: 'breakdown' } },
  { terms: 'outro', meaning: { type: 'section', section: 'outro' } },
  { terms: 'reverb|reverberation|echo|echoes', meaning: { type: 'reverb' } },
  // Weather, seasons and rooms with no recording of their own, made from what there is
  {
    terms: 'summer|summer afternoon|summer day|heatwave|hot day|summertime|savanna|safari|africa',
    meaning: {
      type: 'place',
      layers: [texture('cicadas', 0.42, { density: 0.4 }), texture('birds', 0.45), texture('leaves', 0.35)],
    },
  },
  {
    terms: 'autumn|fall leaves|autumn leaves|autumn day|autumn walk|october',
    meaning: {
      type: 'place',
      layers: [
        texture('leaves', 0.62, { variant: 'dry', motion: 0.7 }),
        texture('wind', 0.4, { tone: 0.35 }),
        texture('footsteps', 0.25, { density: 0.3, tone: 0.3 }),
      ],
    },
  },
  {
    terms: 'farm|barn|barnyard|ranch|village|farmhouse',
    meaning: {
      type: 'place',
      layers: [
        texture('birds', 0.55),
        texture('wind', 0.35, { tone: 0.4 }),
        texture('crickets', 0.3, { density: 0.3 }),
      ],
    },
  },
  {
    terms: 'lake|lakeside|by the lake|riverbank|riverside|fishing|canoe|kayak',
    meaning: {
      type: 'place',
      layers: [
        texture('ocean', 0.5, { variant: 'lake' }),
        texture('leaves', 0.35),
        texture('birds', 0.4, { density: 0.3 }),
      ],
    },
  },
  {
    terms: 'kitchen|grandma|grandmas kitchen|cooking dinner|bakery|home|living room',
    meaning: {
      type: 'place',
      layers: [
        texture('clock', 0.35, { density: 0.25 }),
        texture('fan', 0.35, { tone: 0.35 }),
        texture('fire', 0.35, { density: 0.3 }),
      ],
      space: 0.3,
    },
  },
  {
    terms: 'car|inside a car|in the car|in a car|car ride|driving in the rain|van|bus|road noise|on the bus',
    meaning: {
      type: 'place',
      layers: [texture('cabin', 0.55, { variant: 'car' }), texture('traffic', 0.3, { tone: 0.2 })],
      space: 0.15,
    },
  },
  {
    terms: 'station|train station|airport|terminal|platform|shopping mall|mall',
    meaning: {
      type: 'place',
      layers: [texture('cafe', 0.55, { density: 0.6 }), texture('train', 0.3, { tone: 0.3 })],
      space: 0.8,
    },
  },
  {
    terms:
      'factory|engine room|machine room|server room|data center|data centre|basement|boiler room|laboratory|lab',
    meaning: {
      type: 'place',
      layers: [
        texture('fan', 0.6, { tone: 0.3 }),
        texture('washing machine', 0.35, { motion: 0.05 }),
        noise('brown', 0.35),
      ],
      space: 0.6,
    },
  },
  {
    terms: 'castle|ruins|old castle|graveyard|cemetery|abandoned building',
    meaning: {
      type: 'place',
      layers: [
        texture('wind', 0.5, { tone: 0.25, motion: 0.7 }),
        texture('owls', 0.35, { density: 0.3 }),
        texture('church bells', 0.22, { density: 0.15 }),
      ],
      space: 0.8,
    },
  },
  {
    terms: 'volcano|lava|earthquake|eruption',
    meaning: {
      type: 'place',
      layers: [
        texture('thunder', 0.65, { density: 0.7, tone: 0.2 }),
        texture('fire', 0.55),
        noise('brown', 0.45),
      ],
    },
  },
  {
    terms: 'lighthouse|cliff|cliffs|rocky shore|stormy sea|sea storm',
    meaning: {
      type: 'place',
      layers: [
        texture('ocean', 0.72, { density: 0.75 }),
        texture('wind', 0.5, { motion: 0.7 }),
        texture('gulls', 0.25),
      ],
    },
  },
  {
    terms: 'haunted forest|spooky forest|dark forest|creepy woods',
    meaning: {
      type: 'place',
      layers: [
        texture('wind', 0.5, { tone: 0.2, motion: 0.75 }),
        texture('owls', 0.45),
        texture('wolves', 0.35, { density: 0.25 }),
        texture('leaves', 0.35, { tone: 0.25 }),
      ],
      space: 0.7,
    },
  },
  {
    terms: 'shh|shhh|shhhh|shushing|shush|whoosh|whooshing|hiss|hissing',
    meaning: { type: 'noise', color: 'pink' },
  },
  {
    terms: 'tv static|television static|fuzz|snow on tv',
    meaning: { type: 'noise', color: 'white' },
  },
  {
    terms: 'pitter patter|patter|pattering',
    meaning: { type: 'texture', sound: 'rain', tweak: { density: 0.4, tone: 0.55 } },
  },
  {
    terms: 'record|old record|crackly record|lp',
    meaning: { type: 'texture', sound: 'vinyl' },
  },
  {
    terms:
      'cow|cows|sheep|horses|horse|chicken|chickens|rooster|pig|goat|goats|duck|ducks|monkey|monkeys|elephant|bees|bee|children|kids|laughter|applause|siren|sirens|helicopter|motorcycle|gunshot|gunshots|explosion|explosions|fireworks|doorbell|phone ringing|speech|narration|lyrics|rapping|snore|fart|farts',
    meaning: { type: 'missing' },
  },
  { terms: 'pomodoro', meaning: { type: 'pomodoro' } },
];

/** Every term in the lexicon, with what it means. */
export const PHRASES: ReadonlyMap<string, Meaning> = new Map(
  LEXICON.flatMap(({ terms, meaning }) => terms.split('|').map((term) => [term, meaning] as const)),
);

/** The kind of a sound that some words ask for: "tin roof", "on a tin roof" and "normal" are all kinds of rain. */
export function variantNamed(sound: Texture, words: string): string | undefined {
  const plain = words
    .trim()
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/^(?:an?|the|some|its?) /, '');
  if (/^(?:usual|normal|plain|regular|ordinary|default|original)(?: (?:one|kind|sound))?$/.test(plain))
    return '';
  const known = variantsOf(sound).find(({ id, short, label }) =>
    [id, short, label].some((name) => name && name.toLowerCase().replaceAll('’', "'") === plain),
  );
  if (known) return known.id;
  const meaning = PHRASES.get(plain) ?? PHRASES.get(`${sound} ${plain}`);
  return meaning?.type === 'texture' && meaning.sound === sound ? meaning.variant : undefined;
}

export interface Concepts {
  /** Names the meaning itself, so that two terms for one thing are the same. */
  own?: string;
  /** Everything that answers to it, and how much. */
  all: ReadonlyMap<string, number>;
}

/** Sounds people reach for, for a use that no sound is named after. */
const SOUNDS_FOR: Record<Purpose, Record<string, number>> = {
  sleep: { 'noise:brown': 1, 'texture:rain': 0.9, 'texture:ocean': 0.8, 'texture:fan': 0.7 },
  focus: { 'noise:brown': 1, 'texture:rain': 0.8, 'texture:cafe': 0.7, 'noise:pink': 0.6 },
  meditation: { 'texture:bowls': 1, 'drone:warm': 0.8, 'texture:chimes': 0.7, 'texture:stream': 0.6 },
  masking: { 'noise:brown': 1, 'noise:pink': 0.9, 'noise:white': 0.8, 'texture:fan': 0.7 },
  baby: { 'texture:heartbeat': 1, 'noise:pink': 0.9, 'texture:washing machine': 0.7, 'texture:fan': 0.6 },
  relax: { 'texture:ocean': 1, 'texture:stream': 0.9, 'texture:rain': 0.8, 'texture:birds': 0.6 },
};

const conceptsByMeaning = new Map(
  LEXICON.map(({ meaning }, index) => [meaning, conceptsFor(meaning, index)]),
);

/** What a meaning has in common with others, for search. */
export function conceptsOf(meaning: Meaning): Concepts {
  return conceptsByMeaning.get(meaning) ?? conceptsFor(meaning, -1);
}

function conceptsFor(meaning: Meaning, index: number): Concepts {
  const only = (own: string): Concepts => ({ own, all: new Map([[own, 1]]) });
  switch (meaning.type) {
    case 'texture':
      return meaning.variant
        ? {
            own: `texture:${meaning.sound}:${meaning.variant}`,
            all: new Map([
              [`texture:${meaning.sound}`, 1],
              [`texture:${meaning.sound}:${meaning.variant}`, 0.5],
            ]),
          }
        : only(`texture:${meaning.sound}`);
    case 'noise':
      return only(`noise:${meaning.color}`);
    case 'drone':
      return only(`drone:${meaning.timbre}`);
    case 'genre':
      return only(`genre:${meaning.genre}`);
    case 'part':
      return only(`part:${meaning.part}`);
    case 'instrument':
      return only(`instrument:${meaning.sound}`);
    case 'beat':
      return only(`beat:${[4, 8, 13, 30].filter((limit) => meaning.rate >= limit).length}`);
    case 'purpose':
      return {
        own: `purpose:${meaning.purpose}`,
        all: new Map(Object.entries(SOUNDS_FOR[meaning.purpose])),
      };
    case 'place':
      return {
        own: `place:${index}`,
        all: new Map(
          meaning.layers.flatMap((layer): (readonly [string, number])[] => {
            const level = layer.level ?? 0.5;
            if (layer.kind === 'texture') return [[`texture:${layer.sound}`, level]];
            if (layer.kind === 'noise') return [[`noise:${layer.color}`, level]];
            return layer.kind === 'drone' ? [[`drone:${layer.timbre}`, level]] : [];
          }),
        ),
      };
    case 'mood':
      return only(`mood:${index}`);
    case 'section':
      return only(`section:${meaning.section}`);
    // Being understood is not the same as being here.
    case 'missing':
      return { all: new Map() };
    default:
      return only(meaning.type);
  }
}

/** Words that change how much of the next thing is wanted. Positive is louder and busier. */
export const AMOUNTS: Record<string, number> = {
  heavy: 0.8,
  loud: 0.8,
  intense: 0.9,
  strong: 0.7,
  big: 0.6,
  powerful: 0.8,
  hard: 0.7,
  roaring: 0.9,
  massive: 0.9,
  prominent: 0.6,
  louder: 0.7,
  lots: 0.6,
  very: 0.3,
  really: 0.3,
  light: -0.6,
  soft: -0.6,
  gentle: -0.6,
  quiet: -0.8,
  faint: -1,
  subtle: -0.8,
  little: -0.6,
  bit: -0.4,
  hint: -1,
  touch: -0.8,
  slight: -0.7,
  slightly: -0.4,
  quieter: -0.7,
  softly: -0.6,
  gently: -0.6,
  low: -0.4,
  way: 0.5,
  much: 0.4,
  lot: 0.6,
  super: 0.6,
  extremely: 0.7,
  barely: -0.9,
  mild: -0.6,
  delicate: -0.7,
  huge: 0.7,
  tiny: -0.8,
  background: -0.5,
  some: -0.1,
};
export const DISTANT = new Set(['distant', 'far', 'faraway', 'away', 'remote', 'outside']);
export const NEGATIONS = new Set([
  'no',
  'without',
  'remove',
  'minus',
  'not',
  'drop',
  'delete',
  'lose',
  'kill',
  'exclude',
  'except',
]);
export const MORE = new Set(['more', 'increase', 'raise', 'boost', 'extra', 'louder', 'heavier', 'stronger']);
export const LESS = new Set([
  'less',
  'fewer',
  'reduce',
  'lower',
  'decrease',
  'quieter',
  'softer',
  'lighter',
  'weaker',
  'fainter',
]);
export const EDIT_WORDS = new Set([
  'add',
  'make',
  'more',
  'less',
  'remove',
  'increase',
  'decrease',
  'reduce',
  'raise',
  'lower',
  'boost',
  'turn',
  'drop',
  'delete',
  'lose',
  'mute',
  'unmute',
  'change',
  'swap',
  'replace',
  'also',
  'slower',
  'faster',
  'darker',
  'brighter',
  'warmer',
  'louder',
  'quieter',
  'wider',
  'narrower',
  'busier',
  'sparser',
  'simpler',
  'keep',
  'transpose',
  'set',
  'fewer',
  'extra',
  'without',
  'softer',
  'calmer',
  'gentler',
  'mellower',
  'heavier',
  'lighter',
  'stronger',
  'clearer',
  'crisper',
  'switch',
  'put',
  'bring',
  'take',
  'give',
  'louden',
  'dreamier',
  'roomier',
  'airier',
]);
/** Carry no request of their own, so they are not reported as "not understood". */
export const FILLER = new Set(
  `a an the of in on at to for from by with and or but as is it its it's i i'm im me my we us our you your that this
  these those there here please want need like would could can make give play create generate something sound sounds
  sounding soundscape scene vibe vibes feel feeling mood style kind sort type while during through over under into
  inside near some lots lot few just only so very really add more less also then than up down turn be been being
  have has old new nice good great perfect beautiful lovely let set change key bpm tempo minutes minute min mins
  hours hour hr hrs seconds hz major minor every after timer bell ring percent bit little touch hint next beside
  around between behind above below across along day all one two three keep swap replace long short room gets too
  volume tone tones waves wave late early coming going sitting walking listening person someone
  can't don't won't isn't doesn't didn't couldn't wouldn't i've i'd you're we're they're that's there's what's where's
  he she they he's she's his her am are was were do does did done get got getting gets go goes gonna help know think
  mean say said tell try any anything everything whole else thing things stuff what how when where why who which will
  should might may much today tonight tomorrow now day's moment always never ever again still maybe perhaps actually
  basically literally sure yes yeah ok okay hey hi hello thanks thank cool awesome amazing different same other
  another own myself yourself itself feels felt looking look hear heard listen used using use put bring take switch
  instead together because if after before then until without within about like likes love loves enjoy one's version
  type inspired influenced featuring ft plus including includes full real realistic day days week sunday monday
  tuesday wednesday thursday friday saturday sort stylish bpm's time times first second last part parts scale mode key's
  progression cadence shape form piece bars bar's musicians dad mom mum friend friends wife husband boyfriend girlfriend
  family guests rolling passing falling blowing crashing just im dont cant tomorrow's stop start end`.split(
    /\s+/,
  ),
);
/** Real words that are a letter or two from the name of a sound. */
export const NOT_TYPOS = new Set(
  `whole spice horse house trip whale's drier dryer driver their there three wound bound found round sound sounds
  strong string light night right might sight tight chain brain train plain drain grain could would cloud loud shout
  about those these where there which while white write trade space place peace piece bright cheap sharp shape share
  clean clear click clock block black break bread dream cream steam stream storm story store stone phone tight watch
  catch match patch batch reach teach peach beach bench french lunch punch bunch board heard beard bored tired hired
  thing think thank drink blink cheer sheer steer paper cooler colder older under other mother father brother better
  letter bitter butter matter master faster easier bathroom bedroom ballroom heavy ready study daily early nearly really finally cinema street
  simple sample temple people couple purple single double triple middle little settle bottle battle castle listen
  sweep sweeps swept snare snares kick kicks hidden sudden golden wooden winter summer spring window garden market corner center centre nature future picture
  mixture texture feature measure treasure pleasure pressure highs mids lows thinner thicker wetter bigger smaller
  tinny boomy muddy harsh annoying distracting cheap expensive ugly pretty muted panned filter filtered width stereo
  hits lands party partly wanted planted granted drowning sidechain boring`.split(/\s+/),
);
