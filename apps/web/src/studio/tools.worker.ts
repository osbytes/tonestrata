import { ExportError, exportScene, type Format } from '@tonestrata/core/exporters/index';
import { type DecodedAudio, matchNoise, sceneInAudio } from '@tonestrata/core/importers/audio';
import { ImportError, importFile } from '@tonestrata/core/importers/index';
import { planLoop } from '@tonestrata/core/loop';
import { levelScene } from '@tonestrata/core/render';
import type { Scene } from '@tonestrata/core/scene';

export type Job =
  | { kind: 'export'; scene: Scene; format: Format; seconds: number; loop: boolean }
  | { kind: 'plan'; scene: Scene; seconds: number }
  | { kind: 'level'; scene: Scene }
  | { kind: 'import'; name: string; bytes: Uint8Array; audio?: DecodedAudio };

export type JobReply =
  | { type: 'progress'; done: number }
  | { type: 'done'; result: unknown }
  | { type: 'failed'; message: string };

const reply = (message: JobReply, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

async function run(job: Job): Promise<unknown> {
  switch (job.kind) {
    case 'export':
      return exportScene(job.scene, job.format, {
        seconds: job.seconds,
        loop: job.loop,
        onProgress: (done) => reply({ type: 'progress', done }),
      });
    case 'plan':
      return planLoop(job.scene, job.seconds);
    case 'level':
      return levelScene(job.scene);
    case 'import':
      if (job.audio && !sceneInAudio(job.bytes)) return matchNoise(job.audio, job.name);
      return importFile(job.name, job.bytes);
  }
}

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    reply({ type: 'done', result: await run(data) });
  } catch (error) {
    const known = error instanceof ExportError || error instanceof ImportError;
    reply({
      type: 'failed',
      message: known
        ? error.message
        : `Something went wrong. ${error instanceof Error ? error.message : ''}`.trim(),
    });
  }
};
