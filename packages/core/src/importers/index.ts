import { findPreset } from '../presets.ts';
import { Scene } from '../scene.ts';
import { decodeScene, ShareError } from '../share.ts';
import { PatternError } from '../strudel/interpret.ts';
import { type AudioDecoder, decodeWav, matchNoise, sceneInAudio } from './audio.ts';
import { importMidi } from './midi.ts';
import { importMyNoise } from './mynoise.ts';
import { codeFromStrudelUrl, importStrudel } from './strudel.ts';
import { ImportError, type Imported } from './types.ts';

export { ImportError, type Imported } from './types.ts';

const MAX_TEXT = 200_000;

/** Reads anything a person might paste: a Tonestrata link, a scene, Strudel code, or a strudel.cc or myNoise link. */
export function importText(input: string): Imported {
  const text = input.trim();
  if (!text) throw new ImportError('There is nothing to import.');
  if (text.length > MAX_TEXT) throw new ImportError('This text is too long to be a scene.');
  try {
    const url = asUrl(text);
    if (url) return fromUrl(url);
    if (text.startsWith('{')) return fromJson(text);
    if (/^1[A-Za-z0-9_-]{8,}$/.test(text)) return { scene: decodeScene(text), notes: [] };
    return importStrudel(text);
  } catch (error) {
    if (error instanceof ShareError) throw new ImportError(error.message, { cause: error });
    if (error instanceof PatternError)
      throw new ImportError(`This is not Strudel code that can run here. ${error.message}`, { cause: error });
    throw error;
  }
}

/** Reads a dropped or uploaded file: MIDI, scene JSON, Strudel code, or audio. */
export async function importFile(name: string, bytes: Uint8Array, decode?: AudioDecoder): Promise<Imported> {
  const start = String.fromCharCode(...bytes.subarray(0, 12));
  if (start.startsWith('MThd')) return importMidi(bytes, name);
  if (/\.(json|js|mjs|strudel|txt)$/i.test(name) || /^\s*[{/$]/.test(start))
    return importText(new TextDecoder().decode(bytes));
  const scene = sceneInAudio(bytes);
  if (scene) return { scene, notes: ['Restored from the scene saved in this file.'] };
  const audio =
    decodeWav(bytes) ??
    (decode &&
      (await decode(bytes).catch((error) => {
        if (error instanceof ImportError) throw error;
        return undefined;
      })));
  if (!audio)
    throw new ImportError(
      `${name || 'This file'} is not a MIDI, scene, Strudel or audio file that can be read here.`,
    );
  return matchNoise(audio, name);
}

function asUrl(text: string): URL | undefined {
  if (/\s/.test(text) || !/^(https?:\/\/|[\w-]+(\.[\w-]+)+\/|localhost[:/])/i.test(text)) return undefined;
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return undefined;
  }
}

function fromUrl(url: URL): Imported {
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'strudel.cc' || host === 'strudel.tidalcycles.org')
    return importStrudel(codeFromStrudelUrl(url));
  if (host === 'mynoise.net') return importMyNoise(url);
  const inHash = /[#&]s=([A-Za-z0-9_-]+)/.exec(url.hash)?.[1];
  const inPath = /\/(?:s|audio|video|cover)\/([A-Za-z0-9_-]+)(?:\.\w+)?$/.exec(url.pathname)?.[1];
  const payload = inHash ?? inPath;
  if (payload) return { scene: decodeScene(payload), notes: [] };
  const preset = findPreset(
    /\/p\/([a-z0-9-]+)$/.exec(url.pathname)?.[1] ?? /[#&]p=([a-z0-9-]+)/.exec(url.hash)?.[1] ?? '',
  );
  if (preset) return { scene: preset.scene, notes: [] };
  throw new ImportError(
    'This link does not hold a scene. Links from Tonestrata, strudel.cc and myNoise can be read.',
  );
}

function fromJson(text: string): Imported {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (cause) {
    throw new ImportError('This JSON has a syntax error.', { cause });
  }
  const parsed = Scene.safeParse(data);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    throw new ImportError(
      `This JSON is not a valid scene. ${issue ? `${issue.path.join('.') || 'scene'}: ${issue.message}` : ''}`.trim(),
    );
  }
  return { scene: parsed.data, notes: [] };
}
