import { loudness, peak } from './analysis.ts';
import { Engine } from './dsp/engine.ts';
import type { Scene } from './scene.ts';
import { withoutSections } from './sections.ts';
import { type LayerProblem, PatternPlayer } from './strudel/player.ts';

export interface RenderOptions {
  seconds: number;
  sampleRate?: number;
  /** Render one layer alone, for stems. */
  onlyLayer?: number;
  /** Skip the scene's own fades and sleep timer. */
  ignoreSession?: boolean;
  /** Called between chunks, with progress from 0 to 1. Awaited, so a page can stay responsive. */
  onProgress?: (done: number) => void | Promise<void>;
}

export interface Rendered {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  problems: LayerProblem[];
}

const CHUNK_SECONDS = 0.25;
const DEFAULT_RATE = 48_000;
const withoutSession = (scene: Scene): Scene => ({
  ...scene,
  session: { minutes: 0, fadeIn: 0, fadeOut: 0, bell: '' },
});

/** Renders a scene faster than real time. The same engine plays live, so exports match what was heard. */
export async function renderScene(scene: Scene, options: RenderOptions): Promise<Rendered> {
  const sampleRate = options.sampleRate ?? DEFAULT_RATE;
  const source = options.ignoreSession ? withoutSession(scene) : scene;
  const engine = new Engine(sampleRate, source);
  if (options.onlyLayer !== undefined) engine.setListener({ solo: [options.onlyLayer] });
  const player = new PatternPlayer();
  player.setScene(source);

  const total = Math.round(options.seconds * sampleRate);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const chunk = Math.round(CHUNK_SECONDS * sampleRate);
  let lastYield = 0;
  for (let start = 0; start < total; start += chunk) {
    const end = Math.min(total, start + chunk);
    engine.schedule(player.advance(engine.getTime() + (CHUNK_SECONDS + 0.1) * source.master.speed));
    engine.process(left.subarray(start, end), right.subarray(start, end));
    if (options.onProgress && end - lastYield >= sampleRate * 2) {
      lastYield = end;
      await options.onProgress(end / total);
    }
  }
  return { left, right, sampleRate, problems: player.getProblems() };
}

const LOOP_WARMUP_SECONDS = 6;
const LOOP_FADE_SECONDS = 3;
const LONGEST_TAIL_SECONDS = 20;
const SILENT = 1e-4;

/**
 * Renders a scene so that its end runs into its start. `seconds` should come from `planLoop`.
 *
 * Patterns and everything else are rendered apart, because they need opposite treatment. Patterns play from their
 * first bar to their last, and whatever still rings after that is added to the start, as it would sound on the
 * second time round. Noise, textures and drones have no beginning, so their end is blended into their start.
 */
export async function renderLoop(
  scene: Scene,
  options: Omit<RenderOptions, 'ignoreSession'>,
): Promise<Rendered> {
  const sampleRate = options.sampleRate ?? DEFAULT_RATE;
  const source = withoutSession(scene);
  const frames = Math.round(options.seconds * sampleRate);
  const heard = source.layers.flatMap((layer, index) =>
    layer.mute || (options.onlyLayer !== undefined && options.onlyLayer !== index) ? [] : [index],
  );
  const isPattern = (index: number) => source.layers[index]!.kind === 'pattern';
  const patterns = heard.filter(isPattern);
  const others = heard.filter((index) => !isPattern(index));
  const passes = Number(patterns.length > 0) + Number(others.length > 0);
  const result: Rendered = {
    left: new Float32Array(frames),
    right: new Float32Array(frames),
    sampleRate,
    problems: [],
  };
  let finished = 0;
  const onProgress = async (done: number) => options.onProgress?.((finished + Math.min(1, done)) / passes);
  const job = { source, frames, seconds: options.seconds, result, onProgress };
  if (patterns.length > 0) {
    await loopPatterns(job, patterns);
    finished++;
  }
  if (others.length > 0) await loopTextures(job, others);

  // Each part was limited on its own, so together they can pass full scale.
  const loudest = peak(result.left, result.right);
  if (loudest > 0.98) {
    for (const samples of [result.left, result.right])
      for (let i = 0; i < frames; i++) samples[i]! *= 0.98 / loudest;
  }
  return result;
}

interface LoopJob {
  source: Scene;
  frames: number;
  seconds: number;
  result: Rendered;
  onProgress: (done: number) => Promise<void>;
}

async function loopPatterns(job: LoopJob, layers: number[]): Promise<void> {
  const { source, frames, seconds, result, onProgress } = job;
  const { sampleRate } = result;
  const { speed } = source.master;
  const engine = new Engine(sampleRate, source);
  engine.setListener({ solo: layers });
  engine.setLoop(seconds * speed);
  const player = new PatternPlayer();
  player.setLoop(Math.max(1, Math.round((seconds * speed * source.bpm) / 240)));
  player.setScene(source);
  // The first note of the next time round belongs to the next time round.
  const lastNote = seconds * speed - 1e-4;

  const chunk = Math.round(CHUNK_SECONDS * sampleRate);
  const left = new Float32Array(chunk);
  const right = new Float32Array(chunk);
  const longest = frames + LONGEST_TAIL_SECONDS * sampleRate;
  for (let start = 0, count = 0; start < longest; start += chunk, count++) {
    if (engine.getTime() < lastNote) {
      const notes = player.advance(engine.getTime() + (CHUNK_SECONDS + 0.1) * speed);
      engine.schedule(notes.filter((note) => note.time < lastNote));
    }
    engine.process(left, right);
    // Past the end this wraps round to the start, more than once if the loop is shorter than its echo.
    for (let i = 0; i < chunk; i++) {
      const position = (start + i) % frames;
      result.left[position]! += left[i]!;
      result.right[position]! += right[i]!;
    }
    if (start > frames && peak(left, right) < SILENT) break;
    if (count % 8 === 7) await onProgress(start / frames);
  }
  result.problems.push(...player.getProblems());
}

async function loopTextures(job: LoopJob, layers: number[]): Promise<void> {
  const { source, frames, seconds, result, onProgress } = job;
  const { sampleRate } = result;
  const engine = new Engine(sampleRate, source);
  engine.setListener({ solo: layers });
  const { speed } = source.master;
  engine.setLoop(seconds * speed, LOOP_WARMUP_SECONDS * speed);
  const skip = LOOP_WARMUP_SECONDS * sampleRate;
  engine.process(new Float32Array(skip), new Float32Array(skip));

  const fade = Math.min(LOOP_FADE_SECONDS * sampleRate, Math.floor(frames / 2));
  const total = frames + fade;
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const chunk = sampleRate * 2;
  for (let start = 0; start < total; start += chunk) {
    const end = Math.min(total, start + chunk);
    engine.process(left.subarray(start, end), right.subarray(start, end));
    await onProgress(end / total);
  }
  for (const [samples, target] of [
    [left, result.left],
    [right, result.right],
  ] as const) {
    blendEnds(samples, frames, fade);
    for (let i = 0; i < frames; i++) target[i]! += samples[i]!;
  }
}

/**
 * Blends what follows `frames` into the start, at a steady level. Two stretches of noise add up in power, but two
 * stretches of the same drone add up in amplitude, so the gain depends on how alike they are.
 */
function blendEnds(samples: Float32Array, frames: number, fade: number): void {
  let product = 0;
  let first = 0;
  let second = 0;
  for (let i = 0; i < fade; i++) {
    const [a, b] = [samples[i]!, samples[frames + i]!];
    product += a * b;
    first += a * a;
    second += b * b;
  }
  const alike = first && second ? product / Math.sqrt(first * second) : 0;
  for (let i = 0; i < fade; i++) {
    const angle = ((i / fade) * Math.PI) / 2;
    const [rise, fall] = [Math.sin(angle), Math.cos(angle)];
    const level = Math.sqrt(Math.max(0.3, 1 + 2 * rise * fall * alike));
    samples[i] = (samples[i]! * rise + samples[frames + i]! * fall) / level;
  }
}

/** Loudness that generated scenes and presets are set to, so moving between them never startles. */
export const TARGET_LUFS = -23;

/** Sets the master level by measuring a short render. For generated scenes, never while a person is mixing. */
export async function levelScene(scene: Scene, seconds = 10): Promise<Scene> {
  if (scene.layers.length === 0) return scene;
  // With everyone playing, as a quiet intro would set the rest too loud.
  const full = withoutSections(scene);
  const { left, right, sampleRate } = await renderScene(full, { seconds, ignoreSession: true });
  const measured = loudness(left, right, sampleRate);
  if (!Number.isFinite(measured)) return scene;
  // Sparse sounds measure as quiet, so their loudest moment is limited too.
  const gain = Math.min(10 ** ((TARGET_LUFS - measured) / 20), 0.7 / Math.max(peak(left, right), 1e-4));
  const level = Math.min(1, Math.max(0.2, scene.master.level * Math.sqrt(gain)));
  return { ...scene, master: { ...scene.master, level: Math.round(level * 100) / 100 } };
}
