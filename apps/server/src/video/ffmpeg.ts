import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VideoMaker } from './video-maker.ts';

const TIME_LIMIT_MS = 60_000;

export class Ffmpeg implements VideoMaker {
  private readonly program: string;
  private found: Promise<boolean> | undefined;

  constructor(program: string) {
    this.program = program;
  }

  available(): Promise<boolean> {
    this.found ??= run(this.program, ['-version']).then(
      () => true,
      () => false,
    );
    return this.found;
  }

  async still(picture: Uint8Array, sound: Uint8Array, seconds: number): Promise<Uint8Array> {
    const folder = await mkdtemp(join(tmpdir(), 'tonestrata-'));
    const image = join(folder, 'picture.png');
    const audio = join(folder, 'sound.wav');
    const output = join(folder, 'video.mp4');
    try {
      await Promise.all([writeFile(image, picture), writeFile(audio, sound)]);
      await run(this.program, [
        ...['-v', 'error', '-loop', '1', '-framerate', '2', '-i', image, '-i', audio],
        ...['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-pix_fmt', 'yuv420p'],
        ...['-c:a', 'aac', '-b:a', '160k', '-t', String(seconds), '-movflags', '+faststart', output],
      ]);
      return await readFile(output);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
}

function run(program: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: TIME_LIMIT_MS });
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
