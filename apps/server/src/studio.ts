import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { type Composition, compose } from '@tonestrata/core/compose/compose';
import { standaloneHtml } from '@tonestrata/core/exporters/embeds';
import { FORMATS } from '@tonestrata/core/exporters/formats';
import type { ExportedFile } from '@tonestrata/core/exporters/index';
import { fileName } from '@tonestrata/core/exporters/names';
import type { Imported } from '@tonestrata/core/importers/types';
import type { ModelComposition } from '@tonestrata/core/llm';
import { findPreset } from '@tonestrata/core/presets';
import type { Scene } from '@tonestrata/core/scene';
import { decodeScene, encodeScene, MAX_PAYLOAD_CHARS, ShareError } from '@tonestrata/core/share';
import type { RenderCache } from './cache/render-cache.ts';
import { drawCover } from './cover.ts';
import { RequestError } from './errors.ts';
import type { SceneModel } from './model.ts';
import type { PictureFinder } from './pictures/picture-finder.ts';
import type { Renderer } from './renderer.ts';
import { cut } from './text.ts';
import type { VideoMaker } from './video/video-maker.ts';

/** Bump when the engine changes how scenes sound, so old renders are not served. */
export const RENDER_VERSION = 4;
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

/** Everything the server, bots, MCP tools and command line can do with a scene, in one place. */
export class Studio {
  /** The model that descriptions can go to, if one is set up. */
  readonly model: SceneModel | undefined;
  /** Can be replaced, so that tests of the whole server ask nobody outside. */
  pictures: PictureFinder;
  private readonly renderer: Renderer;
  private readonly cache: RenderCache;
  private readonly videoMaker: VideoMaker;

  constructor(parts: {
    renderer: Renderer;
    cache: RenderCache;
    videoMaker: VideoMaker;
    pictures: PictureFinder;
    model?: SceneModel | undefined;
  }) {
    this.renderer = parts.renderer;
    this.cache = parts.cache;
    this.videoMaker = parts.videoMaker;
    this.pictures = parts.pictures;
    this.model = parts.model;
  }

  close(): Promise<void> {
    return this.renderer.close();
  }

  /** Uses the model when one is set up and wanted, and the built-in composer otherwise. */
  async compose(
    text: string,
    options: { current?: Scene; earlier?: string[]; model?: boolean; signal?: AbortSignal } = {},
  ): Promise<ModelComposition & { ignored: string[] }> {
    const { current, earlier, signal } = options;
    const result =
      options.model && this.model
        ? { ignored: [], ...(await this.model.compose(text, { current, earlier, signal })) }
        : compose(text, current);
    if (result.mode === 'edit' || result.scene.layers.length === 0) return result;
    return { ...result, scene: await this.renderer.run('level', { scene: result.scene }) };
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
    return this.renderer.run('export', { scene, format, seconds, loop, sampleRate: 48_000 });
  }

  async importText(text: string): Promise<Imported> {
    return fitsInLink(await this.renderer.run('importText', { text }));
  }

  async importFile(name: string, bytes: Uint8Array): Promise<Imported> {
    return fitsInLink(await this.renderer.run('importFile', { name, bytes }));
  }

  /** A short MP3 for chat apps and audio tags. */
  mp3(scene: Scene, seconds = PREVIEW_SECONDS, loop = false): Promise<Uint8Array> {
    return this.cache.get('mp3', [RENDER_VERSION, encodeScene(scene), seconds, Number(loop)], async () => {
      const file = await this.renderer.run('export', {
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
    return this.cache.get('cover', [RENDER_VERSION, encodeScene(scene)], async () => drawCover(scene));
  }

  /** Chat apps only play video in a link preview, and making one needs ffmpeg. */
  canMakeVideo(): Promise<boolean> {
    return this.videoMaker.available();
  }

  /** The cover as a still picture with the sound under it. */
  async video(scene: Scene): Promise<Uint8Array> {
    if (!(await this.canMakeVideo()))
      throw new RequestError('This server has no ffmpeg, so it cannot make videos.');
    return this.cache.get('video', [RENDER_VERSION, encodeScene(scene)], async () => {
      // From WAV: quicker than MP3, and Discord gives up on a link that takes over ten seconds.
      const [cover, sound] = await Promise.all([
        this.cover(scene),
        this.export(scene, 'wav', { seconds: VIDEO_SECONDS, loop: false }),
      ]);
      return this.videoMaker.still(cover, sound.bytes, VIDEO_SECONDS);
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
