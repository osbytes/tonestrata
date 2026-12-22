/**
 * Renders every preset and checks it by measurement: it makes sound, does not clip, has no broken pattern,
 * sits near the loudness of the others, and fits in a chat link. `--write` sets the levels first.
 */
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { loudness, peak } from '../packages/core/src/analysis.ts';
import { PRESETS } from '../packages/core/src/presets.ts';
import { levelScene, renderScene, TARGET_LUFS } from '../packages/core/src/render.ts';
import { decodeScene, encodeScene } from '../packages/core/src/share.ts';
import { PatternPlayer } from '../packages/core/src/strudel/player.ts';

const WRITE = process.argv.includes('--write');
const SECONDS = 24;
const SAMPLE_RATE = 44_100;
const QUIETEST = TARGET_LUFS - 4;
const LOUDEST = TARGET_LUFS + 4;
const MAX_LINK = 1900;

/** Worker threads do not inherit tsx, so each one registers it before loading this file. */
const START_WORKER = `import('tsx/esm/api').then(({ register }) => { register(); return import(${JSON.stringify(import.meta.url)}); })`;

interface Report {
  level: number;
  id: string;
  lufs: number;
  peak: number;
  linkLength: number;
  speed: number;
  problems: string[];
}

async function vet(id: string): Promise<Report> {
  const preset = PRESETS.find((candidate) => candidate.id === id)!;
  // Always from the same level: measuring from the last result would creep, as the limiter hides some peaks.
  const { master } = preset.scene;
  const unlevelled = { ...preset.scene, master: { ...master, level: 0.8 } };
  const scene = WRITE ? await levelScene(unlevelled, SECONDS) : preset.scene;
  const problems: string[] = [];
  const player = new PatternPlayer();
  player.setScene(scene);
  player.advance(SECONDS);
  for (const { message } of [...player.getProblems(), ...player.getWarnings()]) problems.push(message);

  const started = performance.now();
  const { left, right } = await renderScene(scene, {
    seconds: SECONDS,
    sampleRate: SAMPLE_RATE,
    ignoreSession: true,
  });
  const speed = SECONDS / ((performance.now() - started) / 1000);
  const lufs = loudness(left, right, SAMPLE_RATE);
  const top = Math.max(peak(left), peak(right));
  let sum = 0;
  let longestSilence = 0;
  let silence = 0;
  for (let index = 0; index < left.length; index++) {
    const value = left[index]!;
    if (!Number.isFinite(value)) {
      problems.push('not a number');
      break;
    }
    sum += value;
    silence = Math.abs(value) < 1e-5 ? silence + 1 : 0;
    longestSilence = Math.max(longestSilence, silence);
  }
  if (!(lufs > QUIETEST && lufs < LOUDEST)) problems.push(`loudness ${lufs.toFixed(1)} LUFS`);
  if (top > 0.95) problems.push(`peak ${top.toFixed(2)}`);
  if (Math.abs(sum / left.length) > 0.01) problems.push('DC offset');
  if (longestSilence > SAMPLE_RATE * 4)
    problems.push(`${(longestSilence / SAMPLE_RATE).toFixed(1)} s of silence`);
  const payload = encodeScene(scene);
  if (payload.length > MAX_LINK) problems.push(`link is ${payload.length} characters`);
  if (JSON.stringify(decodeScene(payload)) !== JSON.stringify(scene))
    problems.push('does not survive sharing');
  return { id, level: scene.master.level, lufs, peak: top, linkLength: payload.length, speed, problems };
}

if (isMainThread) {
  const queue = PRESETS.map((preset) => preset.id);
  if (new Set(queue).size !== queue.length) throw new Error('Two presets share an id');
  const reports: Report[] = [];
  const count = Math.min(6, Math.max(1, availableParallelism() - 2));
  const lanes = Array.from({ length: count }, (_, lane) =>
    queue.filter((_id, index) => index % count === lane),
  );
  await Promise.all(
    lanes.map(
      (ids) =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(START_WORKER, {
            eval: true,
            workerData: ids,
            argv: process.argv.slice(2),
          });
          worker.on('message', (report: Report) => reports.push(report));
          worker.on('error', reject);
          worker.on('exit', () => resolve());
        }),
    ),
  );
  if (WRITE) {
    const levels = Object.fromEntries(
      reports.map(({ id, level }) => [id, level] as const).sort(([a], [b]) => (a < b ? -1 : 1)),
    );
    writeFileSync(
      new URL('../packages/core/src/preset-levels.generated.ts', import.meta.url),
      `/** Written by \`pnpm vet --write\`. Master level that brings each preset to the same loudness. */\nexport const PRESET_LEVELS: Record<string, number> = ${JSON.stringify(levels, null, 2)};\n`,
    );
  }
  const failed = reports.filter((report) => report.problems.length > 0);
  if (process.argv.includes('--all')) {
    for (const { id, lufs, peak: top, linkLength, speed } of reports.sort((a, b) => a.lufs - b.lufs)) {
      console.log(
        `${id.padEnd(20)} ${lufs.toFixed(1)} LUFS  peak ${top.toFixed(2)}  link ${linkLength}  ${speed.toFixed(0)}× real time`,
      );
    }
  }
  for (const { id, problems } of failed) console.error(`FAIL ${id}: ${problems.join('; ')}`);
  console.log(`${reports.length - failed.length} of ${PRESETS.length} presets pass`);
  if (failed.length > 0 || reports.length !== PRESETS.length) process.exitCode = 1;
} else {
  for (const id of workerData as string[]) parentPort!.postMessage(await vet(id));
}
