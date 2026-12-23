import './quiet.ts';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { parentPort, workerData } from 'node:worker_threads';
import type { DecodedAudio } from '@tonestrata/core/importers/audio';
import { ImportError } from '@tonestrata/core/importers/types';
import type { JobName, Jobs } from './renderer.ts';

export interface WorkerSettings {
  ffmpeg: string;
}
export type Reply = { ok: true; output: unknown } | { ok: false; message: string; expected: boolean };

const { exportScene, ExportError } = await import('@tonestrata/core/exporters/index');
const { importFile, importText } = await import('@tonestrata/core/importers/index');
const { levelScene } = await import('@tonestrata/core/render');

const { ffmpeg } = workerData as WorkerSettings;

const run: {
  [Name in JobName]: (input: Jobs[Name]['input']) => Promise<Jobs[Name]['output']> | Jobs[Name]['output'];
} = {
  export: ({ scene, format, ...options }) => exportScene(scene, format, options),
  level: ({ scene }) => levelScene(scene),
  importText: ({ text }) => importText(text),
  importFile: ({ name, bytes }) => importFile(name, bytes, decodeRecording),
};

const DECODED_RATE = 44_100;
/** Matching listens to one minute from the middle, so ten are plenty. */
const DECODED_SECONDS = 600;

async function decodeRecording(bytes: Uint8Array): Promise<DecodedAudio> {
  // A file rather than a pipe: some formats keep their index at the end.
  const folder = await mkdtemp(join(tmpdir(), 'tonestrata-'));
  try {
    const input = join(folder, 'recording');
    await writeFile(input, bytes);
    const { stdout } = await promisify(execFile)(
      ffmpeg,
      [
        ...['-v', 'error', '-protocol_whitelist', 'file,pipe', '-i', input, '-vn'],
        ...['-t', String(DECODED_SECONDS), '-ac', '1', '-ar', String(DECODED_RATE), '-f', 'f32le', '-'],
      ],
      { encoding: 'buffer', maxBuffer: DECODED_SECONDS * DECODED_RATE * 4 + 65_536 },
    );
    return { samples: new Float32Array(Uint8Array.from(stdout).buffer), sampleRate: DECODED_RATE };
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT')
      throw new ImportError('Reading this kind of file needs ffmpeg, which is not installed.', { cause });
    throw cause;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

parentPort!.on('message', async ({ name, input }: { name: JobName; input: never }) => {
  let reply: Reply;
  try {
    reply = { ok: true, output: await (run[name] as (input: never) => unknown)(input) };
  } catch (error) {
    const expected = error instanceof ExportError || error instanceof ImportError;
    reply = { ok: false, message: error instanceof Error ? error.message : String(error), expected };
  }
  parentPort!.postMessage(reply);
});
