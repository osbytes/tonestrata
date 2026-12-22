import { midiToFrequency, noteToMidi } from '../music.ts';
import type { Layer, Scene } from '../scene.ts';
import { playsAt } from '../sections.ts';
import { evolveName, evolvePattern, evolveSeed, sittingOut } from './evolve.ts';
import { interpret, PatternError, type StrudelPattern } from './interpret.ts';

/** One sounding note, with everything the synthesiser needs. Times are scene seconds. */
export interface NoteEvent {
  layer: number;
  time: number;
  duration: number;
  sound: string;
  midi: number | undefined;
  frequency: number;
  gain: number;
  pan: number;
  controls: NoteControls;
}

export type NoteControls = Partial<
  Record<
    | 'attack'
    | 'decay'
    | 'sustain'
    | 'release'
    | 'cutoff'
    | 'resonance'
    | 'lpenv'
    | 'lpattack'
    | 'lpdecay'
    | 'hcutoff'
    | 'room'
    | 'delay'
    | 'delaytime'
    | 'delayfeedback'
    | 'distort'
    | 'shape'
    | 'crush'
    | 'vib'
    | 'vibmod'
    | 'fmi'
    | 'fmh',
    number
  >
>;

const CONTROL_KEYS = [
  'attack',
  'decay',
  'sustain',
  'release',
  'cutoff',
  'resonance',
  'lpenv',
  'lpattack',
  'lpdecay',
  'hcutoff',
  'room',
  'delay',
  'delaytime',
  'delayfeedback',
  'distort',
  'shape',
  'crush',
  'vib',
  'vibmod',
  'fmi',
  'fmh',
] as const satisfies readonly (keyof NoteControls)[];

const DEFAULT_MIDI = 48;
const MAX_EVENTS_PER_CYCLE = 1500;

export interface LayerProblem {
  layer: number;
  message: string;
  position?: number;
}

interface Track {
  layer: number;
  code: string;
  /** As written. */
  written: StrudelPattern;
  /** As played, after variation. Undefined once it has failed. */
  pattern: StrudelPattern | undefined;
}

/** Turns a scene's pattern layers into timed notes. Four beats make one Strudel cycle. */
export class PatternPlayer {
  private tracks: Track[] = [];
  private problems: LayerProblem[] = [];
  private warnings: LayerProblem[] = [];
  private cyclesPerSecond = 0.5;
  /** The cycle position at `anchorTime`; tempo changes move the anchor so nothing jumps. */
  private anchorCycle = 0;
  private anchorTime = 0;
  private position = 0;
  private scene: Scene | undefined;
  private loopBars: number | undefined;

  setScene(scene: Scene): void {
    const cyclesPerSecond = scene.bpm / 60 / 4;
    if (cyclesPerSecond !== this.cyclesPerSecond) {
      this.anchorCycle = this.cycleAt(this.position);
      this.anchorTime = this.position;
      this.cyclesPerSecond = cyclesPerSecond;
    }
    const previous = new Map(this.tracks.map((track) => [track.code, track]));
    this.tracks = [];
    this.problems = [];
    this.warnings = [];
    this.scene = scene;
    scene.layers.forEach((layer, index) => {
      if (layer.kind !== 'pattern') return;
      try {
        const known = previous.get(layer.code);
        if (known?.pattern) {
          this.tracks.push({ ...known, layer: index, pattern: this.vary(known.written, index) });
          return;
        }
        const { pattern, warnings } = interpret(layer.code);
        for (const message of warnings) this.warnings.push({ layer: index, message });
        this.tracks.push({
          layer: index,
          code: layer.code,
          written: pattern,
          pattern: this.vary(pattern, index),
        });
      } catch (error) {
        this.problems.push(toProblem(index, error));
      }
    });
  }

  /** For a loop of this many bars: variation comes round again with it. Call before `setScene`. */
  setLoop(bars: number): void {
    this.loopBars = bars;
  }

  private vary(written: StrudelPattern, index: number): StrudelPattern {
    const { scene, loopBars } = this;
    const amount = scene ? scene.evolve * scene.layers[index]!.evolve : 0;
    if (!scene || amount === 0) return written;
    return evolvePattern(written, {
      amount,
      seed: evolveSeed(scene, evolveName(scene, index)),
      loopBars,
      sitsOut: (bar) => sittingOut(scene, bar) === index,
    });
  }

  getProblems(): LayerProblem[] {
    return this.problems;
  }

  getWarnings(): LayerProblem[] {
    return this.warnings;
  }

  /** Begins at the start of `bar`, at `time`. */
  reset(time = 0, bar = 0): void {
    this.anchorCycle = bar;
    this.anchorTime = time;
    this.position = time;
  }

  /** Notes that start between the last call and `until`. */
  advance(until: number): NoteEvent[] {
    if (until <= this.position) return [];
    const begin = this.cycleAt(this.position);
    const end = this.cycleAt(until);
    this.position = until;
    const events: NoteEvent[] = [];
    const controls = this.scene?.take ? { randSeed: this.scene.take } : undefined;
    for (const track of this.tracks) {
      if (!track.pattern) continue;
      try {
        const haps = track.pattern.queryArc(begin, end, controls);
        const layer: Layer | undefined = this.scene?.layers[track.layer];
        if (haps.length > MAX_EVENTS_PER_CYCLE * Math.max(1, end - begin)) {
          throw new PatternError('This pattern plays too many notes at once.');
        }
        for (const hap of haps) {
          if (!hap.hasOnset() || !hap.whole) continue;
          const start = hap.whole.begin.valueOf();
          if (this.scene && layer && !playsAt(this.scene, layer, start + 1e-6)) continue;
          const duration = (hap.whole.end.valueOf() - start) / this.cyclesPerSecond;
          const time = this.anchorTime + (start - this.anchorCycle) / this.cyclesPerSecond;
          const event = toNoteEvent(track.layer, time, duration, hap.value);
          if (event) events.push(event);
        }
      } catch (error) {
        track.pattern = undefined;
        this.problems.push(toProblem(track.layer, error));
      }
    }
    return events.sort((a, b) => a.time - b.time);
  }

  private cycleAt(time: number): number {
    return this.anchorCycle + (time - this.anchorTime) * this.cyclesPerSecond;
  }
}

function toProblem(layer: number, error: unknown): LayerProblem {
  return {
    layer,
    message: error instanceof Error ? error.message : 'This pattern failed.',
    position: error instanceof PatternError ? error.position : undefined,
  };
}

function finite(value: unknown): number | undefined {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
}

export function toNoteEvent(
  layer: number,
  time: number,
  duration: number,
  value: unknown,
): NoteEvent | undefined {
  const fields: Record<string, unknown> =
    typeof value === 'object' && value !== null ? { ...value } : { note: value };
  let midi = finite(fields.note) ?? (typeof fields.note === 'string' ? noteToMidi(fields.note) : undefined);
  if (midi === undefined && fields.note !== undefined) return undefined;
  if (midi === undefined && fields.s === undefined) midi = finite(fields.n);
  if (midi !== undefined) midi += (finite(fields.octave) ?? 0) * 12;
  const sound = typeof fields.s === 'string' ? fields.s.split(':')[0]! : 'triangle';
  const frequency = finite(fields.freq) ?? midiToFrequency(midi ?? DEFAULT_MIDI);
  const legato = finite(fields.clip) ?? finite(fields.legato) ?? 1;
  const controls: NoteControls = {};
  for (const key of CONTROL_KEYS) {
    const number = finite(fields[key]);
    if (number !== undefined) controls[key] = number;
  }
  return {
    layer,
    time,
    duration: Math.max(0.01, duration * legato),
    sound,
    midi: midi ?? (fields.freq === undefined ? undefined : 69 + 12 * Math.log2(frequency / 440)),
    frequency: Math.min(16_000, Math.max(10, frequency)),
    gain: Math.min(
      2,
      Math.max(
        0,
        (finite(fields.gain) ?? 0.8) * (finite(fields.velocity) ?? 1) * (finite(fields.postgain) ?? 1),
      ),
    ),
    pan: Math.min(1, Math.max(0, finite(fields.pan) ?? 0.5)) * 2 - 1,
    controls,
  };
}
