import { layerLabel, type Scene } from './scene.ts';
import { formBars } from './sections.ts';
import { PHRASE_BARS } from './strudel/evolve.ts';
import { interpret, type StrudelPattern } from './strudel/interpret.ts';

export interface LoopPlan {
  /** Exact length of the file, after tape speed. */
  seconds: number;
  /** Length in bars, when the scene has patterns or sections. */
  bars?: number;
  /** Bars before everything that repeats is back where it began. */
  period?: number;
  /** Whether all sections fit. Missing when the scene has none. */
  sections?: 'whole' | 'cut';
  /** Sounds that vary at random: the loop holds one performance of them. A longer loop holds more. */
  varied: string[];
  /** Sounds whose pattern is too long for this loop, so it starts again before it is done. */
  cut: string[];
}

/** Bars looked at. A repeat has to be seen at least twice over to count. */
const HORIZON = 256;
/** One draw of random numbers can hide a note, so several are looked at together. */
const DRAWS = 5;
const MAX_NOTES = 30_000;
/** Worth going past the length asked for, so a progression can finish. */
const STRETCH = 2;
const ALWAYS_ALLOWED_SECONDS = 64;

export const secondsPerBar = (scene: Scene) => 240 / scene.bpm / scene.master.speed;

/** The length a scene has of its own: once through its sections. Undefined when any length will do. */
export function ownSeconds(scene: Scene): number | undefined {
  const bars = formBars(scene);
  return bars > 0 ? bars * secondsPerBar(scene) : undefined;
}

/** The nearest length to `target` at which a scene can start again without anyone noticing. */
export function planLoop(scene: Scene, target: number): LoopPlan {
  const heard = scene.layers.filter((layer) => !layer.mute);
  const evolves = (layer: (typeof heard)[number]) => layer.kind !== 'beat' && scene.evolve * layer.evolve > 0;
  const varied = new Set(heard.filter(evolves).map(layerLabel));
  const patterns = heard.flatMap((layer) => (layer.kind === 'pattern' ? [layer] : []));
  const form = formBars(scene);
  if (patterns.length === 0 && form === 0) return { seconds: target, varied: [...varied], cut: [] };

  const bar = secondsPerBar(scene);
  const longest = Math.max(target * STRETCH, ALWAYS_ALLOWED_SECONDS);
  let period: number | undefined;
  const fit = (bars: number): boolean => {
    const together = leastCommonMultiple(period ?? 1, bars);
    // A hair of slack, as asking for exactly one time through can round to a little less.
    if (together * bar > longest + 0.01) return false;
    period = together;
    return true;
  };
  const wholeForm = form > 0 && fit(form);
  if (patterns.some(evolves)) fit(PHRASE_BARS);
  const cut: string[] = [];
  const measured = patterns
    .map((layer) => ({ name: layerLabel(layer), ...findPeriod(layer.code) }))
    .sort((a, b) => (a.bars ?? 0) - (b.bars ?? 0));
  for (const { name, bars, random } of measured) {
    if (random) varied.add(name);
    if (bars !== undefined && !fit(bars)) cut.push(name);
  }
  // With nothing to wait for, four bars is a phrase.
  const unit = period ?? PHRASE_BARS;
  const bars = Math.max(1, Math.round(target / (unit * bar))) * unit;
  return {
    seconds: bars * bar,
    bars,
    period,
    ...(form > 0 && { sections: wholeForm ? 'whole' : 'cut' }),
    varied: [...varied],
    cut,
  };
}

export interface Period {
  /** Bars until the pattern repeats. Undefined when no repeat was found. */
  bars: number | undefined;
  /** Some of it is left to chance. `bars` is then how long its fixed part takes to repeat. */
  random: boolean;
}

/** Bars until a pattern repeats, found by comparing what it plays rather than by reading its code. */
export function findPeriod(code: string): Period {
  try {
    const { pattern } = interpret(code);
    const plain = repeatOf(pattern, false);
    if (plain !== undefined) return { bars: plain, random: false };
    const held = repeatOf(pattern, true);
    // Some long patterns only seem to differ through rounding, but most that get here are random.
    return { bars: held, random: true };
  } catch {
    // A pattern with a mistake plays nothing, so there is nothing to wait for.
    return { bars: 1, random: false };
  }
}

/** With `holdRandom`, every bar gets the same few draws of random numbers, which leaves only the changes that were written. */
function repeatOf(pattern: StrudelPattern, holdRandom: boolean): number | undefined {
  const bars: string[] = [];
  let notes = 0;
  const horizon = holdRandom ? HORIZON / 2 : HORIZON;
  const draws = holdRandom ? DRAWS : 1;
  for (let bar = 0; bar < horizon && notes < MAX_NOTES; bar++) {
    const played = Array.from({ length: draws }, (_, draw) =>
      pattern.queryArc(bar, bar + 1, holdRandom ? { randSeed: draw * 1000 - bar } : undefined),
    )
      .flat()
      .filter((hap) => hap.hasOnset() && hap.whole);
    notes += played.length;
    bars.push(
      played
        .map(({ whole, value }) => {
          const start = whole!.begin.valueOf();
          return `${round(start - bar)} ${round(whole!.end.valueOf() - start)} ${describe(value)}`;
        })
        .sort()
        .join('|'),
    );
  }
  for (let period = 1; period * 2 <= bars.length; period++) {
    if (bars.every((bar, index) => index < period || bar === bars[index - period])) return period;
  }
  return undefined;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

function describe(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) => {
    if (typeof item === 'number') return round(item);
    if (item && typeof item === 'object' && !Array.isArray(item))
      return Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)));
    return item;
  });
}

function leastCommonMultiple(a: number, b: number): number {
  let [x, y] = [a, b];
  while (y) [x, y] = [y, x % y];
  return (a * b) / x;
}
