import * as z from 'zod';
import { PictureError } from './picture.ts';
import { picksFor } from './picture-picks.ts';
import type { Picture, PictureKind, Scene, TextureLayer } from './scene.ts';

/** A picture somebody shares under an open licence, with what crediting them takes. */
export interface FoundPicture extends Picture {
  /** A small image of it, for choosing. */
  preview: string;
}

interface Subject {
  name: string;
  /** Words in a title or description that mean it. */
  words: RegExp;
  sounds?: TextureLayer['sound'][];
  /** Categories on Wikimedia Commons, chosen by hand: they answer even while its search is too busy. */
  image: string;
  video?: string;
}

/** The more particular come first, because a scene is searched for only a few of them. */
const SUBJECTS: readonly Subject[] = [
  {
    name: 'rain on glass',
    words: /\b(window|glass)\b.*\brain|\brain\b.*\b(window|glass)\b/,
    image: 'Raindrops on windows',
    video: 'Videos of rain',
  },
  {
    name: 'campfire',
    words: /\b(campfires?|bonfires?|camping)\b/,
    image: 'Campfires',
  },
  {
    name: 'fireplace',
    words: /\b(fireplaces?|hearth|grate|fireside|fire)\b/,
    sounds: ['fire'],
    image: 'Fireplaces',
    video: 'Videos of fire',
  },
  {
    name: 'lightning',
    words: /\b(thunder\w*|lightning|storms?|stormy)\b/,
    sounds: ['thunder'],
    image: 'Quality images of lightning',
    video: 'Videos of thunderstorms',
  },
  {
    name: 'snow',
    words: /\b(snow\w*|winter\w*|blizzards?|ice|icy|frost\w*)\b/,
    image: 'Quality images of snow',
    video: 'Videos of snow',
  },
  {
    name: 'café',
    words: /\b(caf[eé]s?|coffee\w*|espresso)(?!\w)/,
    sounds: ['cafe'],
    image: 'Interiors of cafés',
  },
  {
    name: 'library',
    words: /\b(librar\w+|books?|reading)\b/,
    image: 'Quality images of libraries',
  },
  { name: 'pub', words: /\b(taverns?|pubs?|inn)\b/, image: 'Interiors of pubs' },
  {
    name: 'waterfall',
    words: /\bwaterfalls?\b/,
    image: 'Quality images of waterfalls',
    video: 'Videos of waterfalls',
  },
  {
    name: 'cave',
    words: /\b(caves?|caverns?|grotto)\b/,
    sounds: ['drips'],
    image: 'Quality images of caves',
  },
  {
    name: 'whales',
    words: /\b(whales?|humpbacks?)\b/,
    sounds: ['whales'],
    image: 'Megaptera novaeangliae',
    video: 'Videos of whales',
  },
  {
    name: 'underwater',
    words: /\b(underwater|under the sea|reefs?|submarine|aquarium)\b/,
    sounds: ['underwater'],
    image: 'Underwater photographs',
    video: 'Underwater videos',
  },
  {
    name: 'sailing',
    words: /\b(ships?|sail\w*|boats?|harbou?rs?|deck)\b/,
    sounds: ['ship'],
    image: 'Quality images of sailboats',
  },
  {
    name: 'beach',
    words: /\b(ocean|sea|seaside|shore\w*|beach\w*|waves?|surf|tides?|coast\w*)\b/,
    sounds: ['ocean', 'gulls'],
    image: 'Quality images of beaches',
    video: 'Videos of beaches',
  },
  {
    name: 'stream',
    words: /\b(streams?|brooks?|creeks?|rivers?)\b/,
    sounds: ['stream'],
    image: 'Quality images of streams',
    video: 'Videos of streams',
  },
  {
    name: 'wolves',
    words: /\b(wolf|wolves)\b/,
    sounds: ['wolves'],
    image: 'Quality images of wolves',
    video: 'Videos of wolves',
  },
  { name: 'owls', words: /\bowls?\b/, sounds: ['owls'], image: 'Strix aluco' },
  { name: 'frogs', words: /\b(frogs?|toads?)\b/, sounds: ['frogs'], image: 'Quality images of Anura' },
  {
    name: 'cats',
    words: /\b(cats?|kittens?|purr\w*)\b/,
    sounds: ['purr'],
    image: 'Sleeping cats',
    video: 'Videos of cats',
  },
  {
    name: 'train',
    words: /\b(trains?|railways?|carriage|sleeper)\b/,
    sounds: ['train'],
    image: 'Views from trains',
    video: 'Videos of trains',
  },
  {
    name: 'space',
    words: /\b(space\w*|starships?|orbit\w*|galax\w+|nebulas?|cosm\w+)\b/,
    image: 'Nebulae',
    video: 'Videos of Earth from space',
  },
  {
    name: 'view from a plane',
    words: /\b(plane|aeroplane|airplane|aircraft|flight|cruising)\b/,
    image: 'Aerial photographs of clouds',
    video: 'Videos of clouds',
  },
  {
    name: 'city lights',
    words: /\b(city|cities|traffic|neon|motorway|street\w*|urban|drive)\b/,
    sounds: ['traffic'],
    image: 'Light trails',
    video: 'Videos of road traffic',
  },
  {
    name: 'rainforest',
    words: /\b(rainforests?|jungles?|tropical)\b/,
    image: 'Rainforests',
    video: 'Videos of forests',
  },
  {
    name: 'rain',
    words: /\b(rain\w*|drizzle|downpour)\b/,
    sounds: ['rain'],
    image: 'Quality images of rain',
    video: 'Videos of rain',
  },
  {
    name: 'zen garden',
    words: /\b(zen|temples?|bamboo|meditat\w+)\b/,
    sounds: ['bowls'],
    image: 'Zen gardens',
  },
  { name: 'garden', words: /\bgardens?\b/, sounds: ['chimes'], image: 'Quality images of gardens' },
  {
    name: 'cathedral',
    words: /\b(cathedrals?|church\w*|choirs?|abbey)\b/,
    image: 'Quality images of church interiors',
  },
  { name: 'church bells', words: /\bbells?\b/, sounds: ['church bells'], image: 'Quality images of bells' },
  { name: 'server room', words: /\b(server room|data cent\w+|racks?)\b/, image: 'Server rooms' },
  { name: 'typewriter', words: /\b(typewriters?|typing|writer)\b/, sounds: ['typing'], image: 'Typewriters' },
  {
    name: 'washing machine',
    words: /\b(laundry|washing machines?)\b/,
    sounds: ['washing machine'],
    image: 'Washing machines',
  },
  {
    name: 'records',
    words: /\b(vinyl|record player|lo-?fi)\b/,
    sounds: ['vinyl'],
    image: 'Vinyl records',
  },
  {
    name: 'forest',
    words: /\b(forests?|woods?|woodland|trees?|leaves)\b/,
    sounds: ['leaves', 'birds', 'cicadas'],
    image: 'Quality images of trees',
    video: 'Videos of forests',
  },
  {
    name: 'mountains',
    words: /\b(mountains?|ridge|peaks?|alps|alpine)\b/,
    image: 'Quality images of mountains',
    video: 'Videos of nature',
  },
  {
    name: 'path',
    words: /\b(walk\w*|paths?|hik\w+|footsteps)\b/,
    sounds: ['footsteps'],
    image: 'Quality images of trails',
  },
  {
    name: 'clocks',
    words: /\bclocks?\b/,
    sounds: ['clock'],
    image: 'Pendulum clocks',
    video: 'Videos of clocks',
  },
  {
    name: 'piano',
    words: /\b(pianos?|chamber|quartet|waltz|jazz)\b/,
    image: 'Grand pianos',
  },
  {
    name: 'concert',
    words: /\b(concerts?|techno|deep house|club|rock|blues|reggae)\b/,
    image: 'Quality images of concerts',
  },
  {
    name: 'candles',
    words: /\b(candles?|candlelight|cosy|cozy)\b/,
    image: 'Quality images of candles',
    video: 'Videos of candles',
  },
  {
    name: 'fog',
    words: /\b(fog\w*|mist\w*|haunted)\b/,
    image: 'Quality images of fog',
    video: 'Videos of fog',
  },
  {
    name: 'night sky',
    words: /\b(nights?|midnight|stars?|sleep\w*|moon\w*|dark|dreams?|lullaby)\b/,
    sounds: ['crickets', 'heartbeat'],
    image: 'Star trails',
    video: 'Time-lapse videos of clouds',
  },
  {
    name: 'sunset',
    words: /\b(sunsets?|dusk|dawn|sunrise|evening|summer)\b/,
    image: 'Quality images of sunsets',
    video: 'Videos of sunsets',
  },
  {
    name: 'clouds',
    words: /\b(clouds?|sky|wind\w*|breeze|weather|air)\b/,
    sounds: ['wind', 'cabin', 'fan'],
    image: 'Quality images of clouds',
    video: 'Time-lapse videos of clouds',
  },
];
/** For noise and music, whose names say nothing that can be seen. */
const ANY_SCENE = 'clouds, sunset, night sky';

/** Each part is a request to somebody else's server, given for free. */
const MAX_PARTS = 4;
const SMALL_WORDS = new Set(
  'a an and are as at by for from in into is it of off on one or over the to under untitled up with my your no not after before noise pink white brown green grey gray blue violet hz binaural beat beats scene'.split(
    ' ',
  ),
);

const plain = (text: string) => text.toLowerCase().normalize('NFC');
const wordsIn = (text: string) =>
  (plain(text).match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length > 1 && !SMALL_WORDS.has(word));

/** What to look for, from the scene's words and then its sounds. Commas part one subject from the next. */
export function pictureSearch(scene: Scene): string {
  const sounds = scene.layers.flatMap((layer) =>
    layer.kind === 'texture' && !layer.mute ? [layer.sound] : [],
  );
  const named = (text: string) => SUBJECTS.filter(({ words }) => words.test(plain(text)));
  const found = new Set([
    ...named(scene.title),
    ...named(scene.description),
    ...sounds.flatMap((sound) => SUBJECTS.find((subject) => subject.sounds?.includes(sound)) ?? []),
  ]);
  if (found.size === 0) return ANY_SCENE;
  return [...found]
    .map(({ name }) => name)
    .slice(0, MAX_PARTS)
    .join(', ');
}

const partsOf = (search: string) =>
  [...new Set(search.split(',').map((part) => part.trim()))]
    .filter((part) => wordsIn(part).length > 0)
    .slice(0, MAX_PARTS);

/** The pictures chosen by hand for a search, without asking anyone. */
export function chosenPictures(kind: PictureKind, search: string): FoundPicture[] {
  return takingTurns(partsOf(search).map((part) => picksFor(kind, plain(part))));
}

/** Takes one from each list at a time, so that the first few already differ. */
function takingTurns(lists: FoundPicture[][]): FoundPicture[] {
  const found = new Map<string, FoundPicture>();
  for (let place = 0; lists.some((list) => place < list.length); place++)
    for (const list of lists) {
      const picture = list[place];
      if (picture && !found.has(picture.source)) found.set(picture.source, picture);
    }
  return [...found.values()];
}

type Ask = typeof fetch;
interface Asked {
  signal: AbortSignal;
  ask: Ask;
}

const WAIT_MS = 15_000;
const BUSY_MS = 1500;

/** Pictures under open licences for each part of a search: those chosen by hand, then what the libraries have. */
export async function findPictures(
  kind: PictureKind,
  search: string,
  { signal, ask = fetch }: { signal?: AbortSignal; ask?: Ask } = {},
): Promise<FoundPicture[]> {
  const parts = partsOf(search);
  if (parts.length === 0) throw new PictureError('Say what to look for, for example "rain, forest".');
  const timeout = AbortSignal.timeout(WAIT_MS);
  const asked = { ask, signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
  const results = await Promise.allSettled(parts.map((part) => findPart(kind, part, asked)));
  signal?.throwIfAborted();
  const lists = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
  const chosen = chosenPictures(kind, search);
  if (lists.length === 0 && chosen.length === 0)
    throw new PictureError('The picture libraries did not answer. Try again in a minute.');
  return takingTurns([[...chosen, ...takingTurns(lists)]]);
}

async function findPart(kind: PictureKind, part: string, asked: Asked): Promise<FoundPicture[]> {
  const exact = SUBJECTS.find(({ name }) => name === plain(part));
  if (exact?.[kind]) return inCategory(kind, exact, asked);
  const found = await searchCommons(kind, part, asked).catch((error: unknown) => {
    asked.signal.throwIfAborted();
    return error as Error;
  });
  if (Array.isArray(found) && found.length > 0) return found;
  if (kind === 'image') {
    const more = await searchOpenverse(part, asked).catch(() => []);
    if (more.length > 0) return more;
  }
  const near = SUBJECTS.find((subject) => subject[kind] && subject.words.test(plain(part)));
  if (near) return inCategory(kind, near, asked);
  if (found instanceof Error) throw found;
  return [];
}

const Address = z.url({ protocol: /^https$/ }).max(2000);

const CommonsPage = z.object({
  title: z.string(),
  index: z.number().default(0),
  videoinfo: z.tuple(
    [
      z.object({
        mime: z.string(),
        width: z.number(),
        height: z.number(),
        duration: z.number().optional(),
        thumburl: Address,
        descriptionurl: Address,
        extmetadata: z.record(z.string(), z.object({ value: z.coerce.string() })),
        derivatives: z
          .array(z.object({ src: Address, type: z.string(), width: z.number(), height: z.number() }))
          .default([]),
      }),
    ],
    z.unknown(),
  ),
});
const CommonsAnswer = z.object({
  error: z.object({ code: z.string() }).optional(),
  query: z.object({ pages: z.array(z.unknown()) }).optional(),
});

async function inCategory(kind: PictureKind, subject: Subject, asked: Asked): Promise<FoundPicture[]> {
  const found = await askCommons(
    kind,
    {
      generator: 'categorymembers',
      gcmtitle: `Category:${subject[kind]}`,
      gcmtype: 'file',
      gcmsort: 'timestamp',
      gcmdir: 'desc',
      gcmlimit: '50',
    },
    asked,
  );
  // Categories also hold what only touches on the subject. A name that says it is the better guess.
  const says = ({ description }: FoundPicture) => Number(subject.words.test(plain(description)));
  return found.sort((a, b) => says(b) - says(a));
}

async function searchCommons(kind: PictureKind, part: string, asked: Asked): Promise<FoundPicture[]> {
  const words = wordsIn(part).map((word) => `intitle:${word}`);
  const query = {
    generator: 'search',
    gsrnamespace: '6',
    gsrlimit: '30',
    gsrsearch: [...words, `filetype:${kind === 'image' ? 'bitmap' : 'video'}`].join(' '),
  };
  try {
    return await askCommons(kind, query, asked);
  } catch {
    // Its search is often too busy for a moment.
    await new Promise((resolve) => setTimeout(resolve, BUSY_MS));
    asked.signal.throwIfAborted();
    return askCommons(kind, query, asked);
  }
}

async function askCommons(
  kind: PictureKind,
  query: Record<string, string>,
  { ask, signal }: Asked,
): Promise<FoundPicture[]> {
  const address = new URL('https://commons.wikimedia.org/w/api.php');
  address.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    // Lets browsers on any site read the answer.
    origin: '*',
    ...query,
    prop: 'videoinfo',
    viprop: `url|mime|size|extmetadata${kind === 'video' ? '|derivatives' : ''}`,
    viurlwidth: kind === 'image' ? '1920' : '500',
    viextmetadatafilter: 'Artist|LicenseShortName',
  }).toString();
  const response = await ask(address, { signal });
  if (!response.ok) throw new Error(`Wikimedia Commons answered ${response.status}`);
  const answer = CommonsAnswer.parse(await response.json());
  if (answer.error) throw new Error(`Wikimedia Commons answered ${answer.error.code}`);
  const pages = (answer.query?.pages ?? [])
    .flatMap((page) => CommonsPage.safeParse(page).data ?? [])
    .sort((a, b) => a.index - b.index);
  return notAllByOne(pages.flatMap((page) => fromCommons(kind, page) ?? []));
}

function fromCommons(kind: PictureKind, page: z.infer<typeof CommonsPage>): FoundPicture | undefined {
  const [file] = page.videoinfo;
  const license = file.extmetadata.LicenseShortName?.value;
  if (!license || !fillsScreen(file)) return;
  const thumbnail = withoutTracking(file.thumburl);
  const shared = {
    description: page.title
      .replace(/^File:|\.\w+$/g, '')
      .replaceAll('_', ' ')
      .slice(0, 300),
    credit: creditFor(textOf(file.extmetadata.Artist?.value ?? ''), license),
    page: file.descriptionurl,
  };
  if (kind === 'image') {
    // Narrower ones come at full size, in formats and sizes that are not made for looking at on a page.
    if (!/^image\/(jpeg|png|webp)$/.test(file.mime) || file.width <= 1920) return;
    const preview = thumbnail.replace(/\/1920px-/, '/500px-');
    return { kind, source: thumbnail, preview, ...shared };
  }
  // Shorter ones jerk when they loop, and longer ones are films and lectures.
  if (!file.duration || file.duration < 5 || file.duration > 300) return;
  const [best] = file.derivatives
    .filter(({ type, height }) => type.startsWith('video/webm') && height >= 360 && height <= 1080)
    .sort((a, b) => b.height - a.height);
  return best && { kind, source: withoutTracking(best.src), preview: thumbnail, ...shared };
}

const OpenverseAnswer = z.object({ results: z.array(z.unknown()) });
const OpenverseImage = z.object({
  title: z.string().nullish(),
  url: Address,
  thumbnail: Address,
  foreign_landing_url: Address,
  creator: z.string().nullish(),
  license: z.string(),
  license_version: z.string().nullish(),
  width: z.number(),
  height: z.number(),
});

/** Allows few searches a day without an account, so it is only asked for what Commons does not find. */
async function searchOpenverse(part: string, { ask, signal }: Asked): Promise<FoundPicture[]> {
  const address = new URL('https://api.openverse.org/v1/images/');
  address.search = new URLSearchParams({
    q: wordsIn(part).join(' '),
    page_size: '20',
    category: 'photograph',
    aspect_ratio: 'wide',
    license_type: 'commercial',
    mature: 'false',
  }).toString();
  const response = await ask(address, { signal });
  if (!response.ok) throw new Error(`Openverse answered ${response.status}`);
  const { results } = OpenverseAnswer.parse(await response.json());
  return notAllByOne(
    results.flatMap((result) => {
      const image = OpenverseImage.safeParse(result).data;
      if (!image || !fillsScreen(image)) return [];
      const { license, license_version: version } = image;
      const name =
        license === 'pdm'
          ? 'Public domain'
          : `${license === 'cc0' ? 'CC0' : `CC ${license.toUpperCase()}`} ${version ?? ''}`.trim();
      return {
        kind: 'image' as const,
        source: image.url,
        preview: image.thumbnail,
        description: (image.title ?? '').slice(0, 300),
        credit: creditFor(image.creator ?? '', name),
        page: image.foreign_landing_url,
      };
    }),
  );
}

const fillsScreen = ({ width, height }: { width: number; height: number }) =>
  width >= 640 && width / height >= 1.2 && width / height <= 2.6;

/** People add their files by the dozen, and one afternoon's photos look alike. */
function notAllByOne(pictures: FoundPicture[]): FoundPicture[] {
  const counts = new Map<string, number>();
  return pictures.filter(({ credit }) => {
    const count = (counts.get(credit) ?? 0) + 1;
    counts.set(credit, count);
    return count <= 2;
  });
}

const creditFor = (creator: string, license: string) =>
  `${(creator || 'Unknown author').slice(0, 200)}, ${license.slice(0, 80)}`;

function withoutTracking(address: string): string {
  const clean = new URL(address);
  clean.search = '';
  return clean.href;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
/** Commons gives names as HTML. The result is only ever shown as text. */
const textOf = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d{1,6});/g, (_, code: string) => String.fromCodePoint(Math.min(Number(code), 0x10ffff)))
    .replace(/&(amp|lt|gt|quot|nbsp);/g, (_, name: string) => ENTITIES[name]!)
    .replace(/\s+/g, ' ')
    .trim();
