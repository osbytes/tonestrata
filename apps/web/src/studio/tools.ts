import type { ExportedFile, Format } from '@tonestrata/core/exporters/index';
import type { DecodedAudio } from '@tonestrata/core/importers/audio';
import type { Imported } from '@tonestrata/core/importers/index';
import type { LoopPlan } from '@tonestrata/core/loop';
import type { Scene } from '@tonestrata/core/scene';
import type { Job, JobReply } from './tools.worker.ts';

export interface JobOptions {
  signal?: AbortSignal;
  onProgress?: (done: number) => void;
}

/** Runs slow work off the page, in its own thread so that cancelling is immediate. */
function runJob<T>(job: Job, { signal, onProgress }: JobOptions = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./tools.worker.ts', import.meta.url), { type: 'module' });
    const finish = (settle: () => void) => {
      worker.terminate();
      signal?.removeEventListener('abort', cancel);
      settle();
    };
    const cancel = () => finish(() => reject(new DOMException('Cancelled', 'AbortError')));
    if (signal?.aborted) return cancel();
    signal?.addEventListener('abort', cancel);
    worker.onmessage = ({ data }: MessageEvent<JobReply>) => {
      if (data.type === 'progress') onProgress?.(data.done);
      else if (data.type === 'done') finish(() => resolve(data.result as T));
      else finish(() => reject(new Error(data.message)));
    };
    worker.onerror = (event) =>
      finish(() => reject(new Error(event.message || 'The worker could not start.')));
    worker.postMessage(job);
  });
}

export const exportInWorker = (
  scene: Scene,
  format: Format,
  { seconds, loop }: { seconds: number; loop: boolean },
  options?: JobOptions,
) => runJob<ExportedFile>({ kind: 'export', scene, format, seconds, loop }, options);

export const planLoopInWorker = (scene: Scene, seconds: number, signal: AbortSignal) =>
  runJob<LoopPlan>({ kind: 'plan', scene, seconds }, { signal });

/** Sets a generated scene's overall loudness. Falls back to the scene as it was. */
export const levelInWorker = (scene: Scene, options?: JobOptions) =>
  runJob<Scene>({ kind: 'level', scene }, options).catch((error: unknown) => {
    if (options?.signal?.aborted) throw error;
    return scene;
  });

const MAX_FILE_BYTES = 200 * 1024 * 1024;

export async function importInWorker(file: File): Promise<Imported> {
  if (file.size > MAX_FILE_BYTES) throw new Error('This file is over 200 MB. Try a shorter recording.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isAudio =
    file.type.startsWith('audio/') ||
    file.type.startsWith('video/') ||
    /\.(mp3|m4a|aac|ogg|opus|flac|webm|mp4)$/i.test(file.name);
  const audio = isAudio && !/midi/.test(file.type) ? await decode(bytes) : undefined;
  return runJob<Imported>({ kind: 'import', name: file.name, bytes, audio });
}

/** Workers cannot decode MP3 or AAC, so the page does it. */
async function decode(bytes: Uint8Array): Promise<DecodedAudio | undefined> {
  try {
    const buffer = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(bytes.slice().buffer);
    return { samples: buffer.getChannelData(0), sampleRate: buffer.sampleRate };
  } catch {
    return undefined;
  }
}

export function download(name: string, bytes: Uint8Array | string, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
