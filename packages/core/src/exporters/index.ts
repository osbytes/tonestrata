import { strToU8 } from 'fflate';
import { ownSeconds, planLoop, secondsPerBar } from '../loop.ts';
import { type Rendered, renderLoop, renderScene } from '../render.ts';
import { layerLabel, type Scene } from '../scene.ts';
import { compactScene, encodeScene } from '../share.ts';
import { type Stem, toDawProject, toStemsZip } from './dawproject.ts';
import { canLoop, FORMAT_INFO, type Format } from './formats.ts';
import { toMidi } from './midi.ts';
import { encodeMp3 } from './mp3.ts';
import { fileName } from './names.ts';
import { toStrudel } from './strudel.ts';
import { encodeWav } from './wav.ts';

export { type LoopPlan, ownSeconds, planLoop } from '../loop.ts';
export { linksFor, SNIPPETS, snippetFor } from './embeds.ts';
export { canLoop, FORMAT_INFO, FORMATS, type Format, type FormatInfo } from './formats.ts';

export interface ExportOptions {
  seconds?: number;
  sampleRate?: number;
  kbps?: number;
  /** Fit the length to where the music repeats and join the end to the start. On unless set to false. */
  loop?: boolean;
  onProgress?: (done: number) => void | Promise<void>;
}

export interface ExportedFile {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

export class ExportError extends Error {}

const DEFAULT_SECONDS = 120;
const LONGEST_OWN_SECONDS = 600;

/** The one export path used by the studio, the command line, the server and the MCP tools. */
export async function exportScene(
  scene: Scene,
  format: Format,
  options: ExportOptions = {},
): Promise<ExportedFile> {
  const { extension, mime } = FORMAT_INFO[format];
  if (scene.layers.length === 0) throw new ExportError('Add a sound first: this scene is empty.');
  const loop = options.loop !== false && canLoop(format);
  const suffix = `${format === 'stems' ? '-stems' : ''}${loop ? '-loop' : ''}`;
  const name = `${fileName(scene.title)}${suffix}.${extension}`;
  return { name, mime, bytes: await render(scene, format, { ...options, loop }) };
}

async function render(scene: Scene, format: Format, options: ExportOptions): Promise<Uint8Array> {
  const { sampleRate = 48_000, onProgress, loop = false } = options;
  // Tape speed changes pitch and tempo in the audio only, so notes are written at normal speed.
  const timed =
    format === 'dawproject' || format === 'midi'
      ? { ...scene, master: { ...scene.master, speed: 1 } }
      : scene;
  const wanted = options.seconds ?? Math.min(LONGEST_OWN_SECONDS, ownSeconds(timed) ?? DEFAULT_SECONDS);
  const plan = loop ? planLoop(timed, wanted) : undefined;
  const seconds = plan?.seconds ?? wanted;
  const bars = plan?.bars ?? Math.max(1, Math.round(seconds / secondsPerBar(timed)));
  const audio = () =>
    loop
      ? renderLoop(scene, { seconds, sampleRate, onProgress })
      : renderScene(fitted(scene, seconds), { seconds, sampleRate, onProgress });
  const tags = { title: scene.title, payload: encodeScene(scene) };
  switch (format) {
    case 'json':
      return strToU8(`${JSON.stringify({ format: 'tonestrata', ...compactScene(scene) }, null, 2)}\n`);
    case 'strudel':
      return strToU8(toStrudel(scene));
    case 'midi': {
      const file = toMidi(scene, Math.min(bars, 256));
      if (!file) throw new ExportError('This scene has no notes. MIDI needs a pattern or drone layer.');
      return file;
    }
    case 'mp3':
      return encodeMp3(await audio(), tags, { kbps: options.kbps, loop });
    case 'wav':
      return encodeWav(await audio(), tags, { loop });
    case 'stems':
      return toStemsZip(await renderStems(scene, { seconds, sampleRate, onProgress, loop }));
    case 'dawproject':
      return toDawProject(
        timed,
        await renderStems(timed, { seconds: bars * secondsPerBar(timed), sampleRate, onProgress, loop }),
        bars,
      );
  }
}

/** A file ends where it is told to, with a short fade, whatever the scene's sleep timer says. */
function fitted(scene: Scene, seconds: number): Scene {
  const fade = Math.min(4, seconds / 6);
  return {
    ...scene,
    session: {
      ...scene.session,
      minutes: seconds / 60,
      fadeIn: Math.min(scene.session.fadeIn, fade),
      fadeOut: fade,
    },
  };
}

async function renderStems(
  scene: Scene,
  {
    loop,
    onProgress,
    ...options
  }: { seconds: number; sampleRate: number } & Pick<ExportOptions, 'loop' | 'onProgress'>,
): Promise<Stem[]> {
  const heard = scene.layers.map((layer, index) => ({ layer, index })).filter(({ layer }) => !layer.mute);
  const stems: Stem[] = [];
  for (const [position, { layer, index }] of heard.entries()) {
    const settings = {
      ...options,
      onlyLayer: index,
      onProgress: (done: number) => onProgress?.((position + done) / heard.length),
    };
    const audio: Rendered = loop
      ? await renderLoop(scene, settings)
      : await renderScene(scene, { ...settings, ignoreSession: true });
    stems.push({ name: layerLabel(layer), layer: index, audio });
  }
  return stems;
}
