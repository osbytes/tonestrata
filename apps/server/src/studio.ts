import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { type Composition, compose } from '@tonestrata/core/compose/compose';
import { strataSvg } from '@tonestrata/core/cover';
import { escapeHtml, standaloneHtml } from '@tonestrata/core/exporters/embeds';
import { FORMATS } from '@tonestrata/core/exporters/formats';
import type { ExportedFile } from '@tonestrata/core/exporters/index';
import { fileName } from '@tonestrata/core/exporters/names';
import type { Imported } from '@tonestrata/core/importers/types';
import { composeWithModel, type ModelComposition } from '@tonestrata/core/llm';
import { findPreset } from '@tonestrata/core/presets';
import type { Scene } from '@tonestrata/core/scene';
import { decodeScene, encodeScene, MAX_PAYLOAD_CHARS, ShareError } from '@tonestrata/core/share';
import { FileCache } from './cache.ts';
import type { Config } from './config.ts';
import { RenderPool, RequestError } from './pool.ts';

/** Bump when the engine changes how scenes sound, so old renders are not served. */
export const RENDER_VERSION = 3;
export const PREVIEW_SECONDS = 120;
const VIDEO_SECONDS = 60;
/** What a visitor may ask of a server, and what people may ask of their own computer. */
export const LONGEST_EXPORT = 600;
export const LONGEST_LOCAL_EXPORT = 3600;
export const LOCAL_TIME_LIMIT_MS = 60 * 60_000;

/** Everything a scene can be saved as. The web page is made here because it holds the built player. */
export const EXPORTS = [...FORMATS, 'html'] as const;
export type Export = (typeof EXPORTS)[number];
const PLAYER = fileURLToPath(new URL('../../web/dist/embed/tonestrata-player.js', import.meta.url));
const COVER = { width: 1200, height: 630 };

const font = (weight: number) =>
  fileURLToPath(new URL(`../assets/SchibstedGrotesk-${weight}.ttf`, import.meta.url));

/** Everything the server, bots, MCP tools and command line can do with a scene, in one place. */
export class Studio {
  readonly config: Config;
  private readonly pool: RenderPool;
  private readonly cache: FileCache;
  private videoWorks: Promise<boolean> | undefined;

  constructor(config: Config, pool = new RenderPool()) {
    this.config = config;
    this.pool = pool;
    this.cache = new FileCache(config.cacheDir, config.cacheBytes);
  }

  close(): Promise<void> {
    return this.pool.close();
  }

  /** Uses the model when one is set up and wanted, and the built-in composer otherwise. */
  async compose(
    text: string,
    options: { current?: Scene; earlier?: string[]; model?: boolean; signal?: AbortSignal } = {},
  ): Promise<ModelComposition & { ignored: string[] }> {
    const { current, earlier, signal } = options;
    const result =
      options.model && this.config.model
        ? { ignored: [], ...(await composeWithModel(text, this.config.model, { current, earlier, signal })) }
        : compose(text, current);
    if (result.mode === 'edit' || result.scene.layers.length === 0) return result;
    return { ...result, scene: await this.pool.run('level', { scene: result.scene }) };
  }

  /** `origin` is where a web page links back to. */
  async export(
    scene: Scene,
    format: Export,
    { seconds, loop = true, origin = '' }: { seconds?: number; loop?: boolean; origin?: string } = {},
  ): Promise<ExportedFile> {
    if (format === 'html') {
      const player = await readFile(PLAYER, 'utf8').catch(() => {
        throw new RequestError('The player is not built yet. Run pnpm build first.');
      });
      const page = standaloneHtml(scene, player, origin);
      return { name: `${fileName(scene.title)}.html`, mime: 'text/html', bytes: Buffer.from(page) };
    }
    return this.pool.run('export', { scene, format, seconds, loop, sampleRate: 48_000 });
  }

  async importText(text: string): Promise<Imported> {
    return fitsInLink(await this.pool.run('importText', { text }));
  }

  async importFile(name: string, bytes: Uint8Array): Promise<Imported> {
    return fitsInLink(await this.pool.run('importFile', { name, bytes, ffmpeg: this.config.ffmpeg }));
  }

  /** A short MP3 for chat apps and audio tags. */
  mp3(scene: Scene, seconds = PREVIEW_SECONDS, loop = false): Promise<Uint8Array> {
    return this.cache.get(['mp3', RENDER_VERSION, encodeScene(scene), seconds, Number(loop)], async () => {
      const file = await this.pool.run('export', {
        scene,
        format: 'mp3',
        seconds,
        // A clip in a chat plays once, so unless asked it ends with a fade.
        loop,
        sampleRate: 44_100,
        kbps: 128,
      });
      return file.bytes;
    });
  }

  cover(scene: Scene): Promise<Uint8Array> {
    return this.cache.get(['cover', RENDER_VERSION, encodeScene(scene)], async () => {
      const image = new Resvg(coverSvg(scene), {
        font: {
          fontFiles: [font(500), font(700)],
          loadSystemFonts: true,
          defaultFontFamily: 'Schibsted Grotesk',
        },
      });
      return image.render().asPng();
    });
  }

  /** Whether ffmpeg is installed: chat apps only play video in a link preview. */
  canMakeVideo(): Promise<boolean> {
    this.videoWorks ??= runProgram(this.config.ffmpeg, ['-version']).then(
      () => true,
      () => false,
    );
    return this.videoWorks;
  }

  /** The cover as a still picture with the sound under it. */
  async video(scene: Scene): Promise<Uint8Array> {
    if (!(await this.canMakeVideo()))
      throw new RequestError('This server has no ffmpeg, so it cannot make videos.');
    return this.cache.get(['video', RENDER_VERSION, encodeScene(scene)], async () => {
      // From WAV: quicker than MP3, and Discord gives up on a link that takes over ten seconds.
      const [cover, sound] = await Promise.all([
        this.cover(scene),
        this.export(scene, 'wav', { seconds: VIDEO_SECONDS, loop: false }),
      ]);
      const folder = await mkdtemp(join(tmpdir(), 'tonestrata-'));
      const [image, audio, output] = ['cover.png', 'sound.wav', `${randomUUID()}.mp4`].map((name) =>
        join(folder, name),
      ) as [string, string, string];
      try {
        await Promise.all([writeFile(image, cover), writeFile(audio, sound.bytes)]);
        await runProgram(this.config.ffmpeg, [
          '-v',
          'error',
          '-loop',
          '1',
          '-framerate',
          '2',
          '-i',
          image,
          '-i',
          audio,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-tune',
          'stillimage',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '160k',
          '-t',
          String(VIDEO_SECONDS),
          '-movflags',
          '+faststart',
          output,
        ]);
        return await readFile(output);
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    });
  }
}

/** For tools that hand over a link unseen, where a scene unrelated to the words would only confuse. */
export function requireUnderstood({
  scene,
  understood,
  ignored,
}: Pick<Composition, 'scene' | 'understood' | 'ignored'>): void {
  if (scene.layers.length === 0 || (understood.length === 0 && ignored.length > 0))
    throw new RequestError(
      'Nothing in that description is a sound Tonestrata knows. Name a sound, mood or genre.',
    );
}

function fitsInLink(imported: Imported): Imported {
  if (encodeScene(imported.scene).length > MAX_PAYLOAD_CHARS)
    throw new RequestError('This holds too much for a link. Import fewer tracks or bars.');
  return imported;
}

/** A scene from what people paste: a preset name, a link of any kind, or a bare payload. */
export function readScene(reference: string): Scene {
  const text = reference.trim();
  const preset = findPreset(text);
  if (preset) return preset.scene;
  const payload = /[#&?]s=([\w-]+)/.exec(text)?.[1] ?? /\/s\/([\w-]+)/.exec(text)?.[1];
  const id = /[#&?]p=([\w-]+)/.exec(text)?.[1] ?? /\/p\/([\w-]+)/.exec(text)?.[1];
  if (id) {
    const linked = findPreset(id);
    if (!linked) throw new ShareError(`There is no preset called “${id}”.`);
    return linked.scene;
  }
  if (!payload && !/^1[\w-]{8,}$/.test(text))
    throw new ShareError(`“${cut(text, 60)}” is not a preset or a Tonestrata link.`);
  return decodeScene(payload ?? text);
}

function runProgram(program: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 60_000 });
    let errors = '';
    child.stderr.on('data', (chunk) => {
      errors = (errors + chunk).slice(-2000);
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${program} stopped with code ${code}: ${errors}`)),
    );
  });
}

export function coverSvg(scene: Scene): string {
  const { width, height } = COVER;
  const band = 190;
  const lines = wrapTitle(scene.title);
  const size = lines.length > 1 ? 60 : 84;
  const text = lines
    .map(
      (line, index) =>
        `<text x="56" y="${lines.length > 1 ? 82 + index * 68 : 122}" font-size="${size}" font-weight="700">${escapeHtml(line)}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="Schibsted Grotesk" fill="#16211e"><rect width="${width}" height="${height}" fill="#e9ede8"/>${text}<g transform="translate(0 ${band})">${strataSvg(scene, width, height - band)}</g></svg>`;
}

const LINE_CHARS = 32;

function wrapTitle(title: string): string[] {
  if (title.length <= 24) return [title];
  const lines = [''];
  for (const word of title.split(/\s+/)) {
    const line = lines.at(-1)!;
    if (line && line.length + word.length + 1 > LINE_CHARS) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  if (lines.length <= 2) return lines.map((line) => cut(line, LINE_CHARS + 4));
  return [lines[0]!, cut(`${lines[1]} ${lines[2]}`, LINE_CHARS)];
}

export function cut(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, length - 1).trimEnd()}…`;
}
