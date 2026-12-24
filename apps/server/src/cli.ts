#!/usr/bin/env node
import { changeInWords, changesBetween } from '@tonestrata/core/compose/changes';
import './quiet.ts';
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { Command, InvalidArgumentError, Option } from 'commander';
import about from '../package.json' with { type: 'json' };

const { readConfig } = await import('./config.ts');
const { createLog } = await import('./observe/log.ts');
const { createMeters } = await import('./observe/meters.ts');
const { createBots, createStudio } = await import('./services.ts');
const { Background } = await import('./background.ts');
const { EXPORTS, LOCAL_TIME_LIMIT_MS, LONGEST_LOCAL_EXPORT, readScene, requireUnderstood } = await import(
  './studio.ts'
);
const { linksFor, SNIPPETS, snippetFor } = await import('@tonestrata/core/exporters/index');
const { pictureSearch } = await import('@tonestrata/core/find-pictures');
const { withoutPicture, withPicture } = await import('@tonestrata/core/picture');
const { PICTURE_KINDS, TEXTURE_GROUPS } = await import('@tonestrata/core/scene');
const { soundsInWords } = await import('@tonestrata/core/variants');
const { CATEGORIES, PRESETS } = await import('@tonestrata/core/presets');
const { searchPresets } = await import('@tonestrata/core/search');
type Scene = import('@tonestrata/core/scene').Scene;
type Export = import('./studio.ts').Export;
type Config = import('./config.ts').Config;

let config: Config;
try {
  config = readConfig();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
const origin = config.origin || `http://localhost:${config.port}`;
// Standard output is for the answer, which other programs read.
const log = createLog(config.logLevel ?? 'warn', 'stderr');
const meters = createMeters();
const studio = createStudio(config, log, meters, { timeLimit: LOCAL_TIME_LIMIT_MS });

async function register(name: string, missing: string): Promise<void> {
  const tools = { studio, background: new Background(log), log, meters, origin: config.origin };
  const bot = createBots(config, tools).find((candidate) => candidate.name === name);
  if (!bot) throw new Error(missing);
  console.log(await bot.register());
}

const seconds = (value: string) => {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > LONGEST_LOCAL_EXPORT)
    throw new InvalidArgumentError(`Give whole seconds from 1 to ${LONGEST_LOCAL_EXPORT}.`);
  return number;
};

const LOOKS_LIKE_A_FILE = /^[^()\n]*\.(midi?|wav|mp3|m4a|ogg|flac|aac|json|js|mjs|strudel|txt)$/i;

const formatOption = () => new Option('-f, --format <format>', 'file format').choices(EXPORTS).default('mp3');
const program = new Command('tonestrata')
  .description('Make soundscapes, noise and backing tracks.')
  .version(about.version);

function categoryNamed(name: string): string {
  const found = CATEGORIES.find((category) => category.toLowerCase() === name.toLowerCase());
  if (!found) throw new InvalidArgumentError(`Choose from: ${CATEGORIES.join(', ')}.`);
  return found;
}

async function save(
  scene: Scene,
  format: Export,
  length: number | undefined,
  output: string | undefined,
  force: boolean,
  loop: boolean,
): Promise<void> {
  const file = await studio.export(scene, format, { seconds: length, loop, origin });
  if (output === '-') {
    process.stdout.write(file.bytes);
    return;
  }
  const target = output ?? file.name;
  await writeFile(target, file.bytes, { flag: force ? 'w' : 'wx' });
  console.log(`Saved ${target}`);
}

program
  .command('compose <description...>')
  .description('make a scene from words, and print its link')
  .option('--from <scene>', 'change this scene, such as "rename the melody to Bells": a link or preset id')
  .option('--model', 'use the model set in TONESTRATA_MODEL_PROVIDER')
  .option('--save', 'also save it as a file')
  .addOption(formatOption())
  .option('-s, --seconds <n>', 'length (default: once through the sections, or 120)', seconds)
  .option('--no-loop', 'end with a fade at the exact length, instead of repeating without a seam')
  .option('-o, --output <path>', 'file to write, or - for standard output')
  .option('--force', 'replace an existing file', false)
  .action(async (words: string[], options) => {
    if (options.model && !config.model)
      throw new Error('No model is set up. Set TONESTRATA_MODEL_PROVIDER first.');
    const current = options.from ? readScene(options.from) : undefined;
    const result = await studio.compose(words.join(' '), {
      current,
      model: options.model,
    });
    requireUnderstood(result);
    if (current && result.mode === 'edit')
      for (const change of changesBetween(current, result.scene)) console.error(changeInWords(change));
    for (const note of result.notes) console.error(note);
    if (result.ignored.length > 0) console.error(`Not understood: ${result.ignored.join(', ')}`);
    if (options.output !== '-') console.log(linksFor(result.scene, origin).studio);
    if (options.save || options.output)
      await save(result.scene, options.format, options.seconds, options.output, options.force, options.loop);
  });

program
  .command('render <scene>')
  .description('save a link or preset as a file')
  .addOption(formatOption())
  .option('-s, --seconds <n>', 'length (default: once through the sections, or 120)', seconds)
  .option('--no-loop', 'end with a fade at the exact length, instead of repeating without a seam')
  .option('-o, --output <path>', 'file to write, or - for standard output')
  .option('--force', 'replace an existing file', false)
  .action((scene: string, options) =>
    save(readScene(scene), options.format, options.seconds, options.output, options.force, options.loop),
  );

program
  .command('import <file-or-text>')
  .description('turn a MIDI, WAV, MP3, JSON or Strudel file, or a pasted link, into a scene link')
  .action(async (input: string) => {
    const bytes = await readFile(input).catch((error: NodeJS.ErrnoException) => {
      // Not a file, so perhaps pasted text, unless it is plainly the name of one.
      if (error.code !== 'ENOENT' || LOOKS_LIKE_A_FILE.test(input))
        throw new Error(error.code === 'ENOENT' ? `There is no file called ${input}.` : error.message);
      return undefined;
    });
    const { scene, notes } = bytes
      ? await studio.importFile(basename(input), bytes)
      : await studio.importText(input);
    for (const note of notes) console.error(note);
    console.log(linksFor(scene, origin).studio);
  });

program
  .command('picture <scene> [address]')
  .description(
    'give a scene an image or video from the web to show instead of its layers, and print its link',
  )
  .addOption(
    new Option('-k, --kind <kind>', 'what it is (default: told from the address)').choices(PICTURE_KINDS),
  )
  .option('-d, --description <text>', 'what it shows, for people who cannot see it')
  .option('--credit <text>', 'who made it and its licence')
  .option('--page <address>', 'the page it was found on')
  .option('--remove', 'take the picture out')
  .action((reference: string, address: string | undefined, options) => {
    if (Boolean(address) === Boolean(options.remove))
      throw new Error('Give either the address of a picture or --remove.');
    const scene = readScene(reference);
    const changed = address ? withPicture(scene, address, options) : withoutPicture(scene);
    console.log(linksFor(changed, origin).studio);
  });

program
  .command('pictures <scene> [search]')
  .description('find openly licensed pictures that suit a scene, and print a link to it with each')
  .addOption(new Option('-k, --kind <kind>', 'what to find').choices(PICTURE_KINDS).default('image'))
  .action(async (reference: string, search: string | undefined, { kind }) => {
    const scene = readScene(reference);
    const wanted = search ?? pictureSearch(scene);
    // Standard output is only for what was found.
    console.error(`Searching for: ${wanted}`);
    const found = (await studio.pictures.find(kind, wanted)).slice(0, 12);
    if (found.length === 0) throw new Error('Nothing found. Try other words.');
    for (const picture of found)
      console.log(
        `${picture.description} (${picture.credit})\n${linksFor(withPicture(scene, picture.source, picture), origin).studio}\n`,
      );
  });

program
  .command('embed <scene>')
  .description('print the code that puts a scene on a page, or the link that chat apps show as a card')
  .addOption(
    new Option('-t, --type <type>', 'kind of embed').choices(['chat', ...SNIPPETS]).default('iframe'),
  )
  .action((reference: string, options) => {
    const scene = readScene(reference);
    if (options.type !== 'chat') return console.log(snippetFor(options.type, scene, origin));
    const { chat, chatTooLong } = linksFor(scene, origin);
    if (chatTooLong) console.error('Discord and Telegram cut links this long short. Send the MP3 instead.');
    console.log(chat);
  });

program
  .command('presets [search]')
  .description('list ready-made scenes')
  .addOption(new Option('-c, --category <name>', 'only this category').argParser(categoryNamed))
  .action((search: string | undefined, options) => {
    const found = (search ? searchPresets(search) : PRESETS).filter(
      ({ category }) => !options.category || category === options.category,
    );
    if (found.length === 0) throw new Error('No preset matches.');
    for (const { id, category, scene } of found)
      console.log(`${id.padEnd(26)} ${category.padEnd(15)} ${scene.description}`);
  });

program
  .command('sounds')
  .description('list the sounds and the kinds each comes in, all of which compose understands')
  .action(() => {
    for (const [group, sounds] of Object.entries(TEXTURE_GROUPS))
      console.log([group, ...soundsInWords(sounds).map((line) => `  ${line}`)].join('\n'));
  });

program
  .command('mcp')
  .description('serve the MCP tools over standard input and output')
  .action(async () => {
    const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
    const { createMcpServer } = await import('./mcp.ts');
    await createMcpServer(studio, origin, { local: true }).connect(new StdioServerTransport());
  });

program
  .command('discord-register')
  .description('add the /tonestrata command to your Discord app (reads DISCORD_APP_ID and DISCORD_BOT_TOKEN)')
  .action(() => register('discord', 'Set DISCORD_APP_ID and DISCORD_BOT_TOKEN first.'));

program
  .command('telegram-register')
  .description('point your Telegram bot at PUBLIC_ORIGIN')
  .action(() =>
    register('telegram', 'Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and an https PUBLIC_ORIGIN first.'),
  );

try {
  await program.parseAsync();
} catch (error) {
  const exists = (error as NodeJS.ErrnoException).code === 'EEXIST';
  console.error(
    exists
      ? `${(error as NodeJS.ErrnoException).path} already exists. Add --force to replace it.`
      : (error as Error).message,
  );
  process.exitCode = 1;
}
