import { midiToFrequency, noteToMidi } from '../music.ts';
import type { BeatLayer, DroneLayer } from '../scene.ts';
import { BLOCK, expLerp, lerp, Random, Saw, Sweep, TAU, Wander } from './primitives.ts';

interface DroneVoice {
  frequency: number;
  saws: Saw[];
  phases: Float64Array;
  wanders: Wander[];
  left: Sweep;
  right: Sweep;
  formantLeft: Sweep;
  formantRight: Sweep;
  level: number;
}

const DETUNE = [-0.11, 0.09, -0.04, 0.05];
const GLASS_PARTIALS = [1, 2, 3, 4.98, 7.02];
const ORGAN_PARTIALS = [0.5, 1, 1.5, 2, 3, 4];

/** Sustained chords that slowly change colour. */
export class DroneSource {
  private voices: DroneVoice[] = [];
  private random: Random;
  private notes = '';

  constructor(
    private sampleRate: number,
    seed: number,
    private layer: DroneLayer,
  ) {
    this.random = new Random(seed);
    this.update(layer);
  }

  update(layer: DroneLayer): void {
    this.layer = layer;
    const notes = layer.notes.join();
    if (notes === this.notes) return;
    this.notes = notes;
    this.voices = layer.notes.map((note) => {
      const frequency = midiToFrequency(noteToMidi(note) ?? 38);
      const existing = this.voices.find((voice) => voice.frequency === frequency);
      return (
        existing ?? {
          frequency,
          saws: DETUNE.map(() => new Saw(this.random.next())),
          phases: Float64Array.from({ length: 6 }, () => this.random.next()),
          wanders: Array.from({ length: 6 }, () => new Wander(this.random)),
          left: new Sweep(this.sampleRate),
          right: new Sweep(this.sampleRate),
          formantLeft: new Sweep(this.sampleRate),
          formantRight: new Sweep(this.sampleRate),
          level: 0,
        }
      );
    });
  }

  render(left: Float32Array, right: Float32Array): void {
    const { timbre, motion } = this.layer;
    const seconds = BLOCK / this.sampleRate;
    const scale = 0.5 / Math.sqrt(this.voices.length);
    for (const voice of this.voices) {
      const fade = (1 - voice.level) / BLOCK / 300;
      const slow = voice.wanders[0]!.step(seconds, lerp(14, 3, motion));
      const pan = (voice.wanders[1]!.step(seconds, 9) - 0.5) * motion;
      if (timbre === 'warm' || timbre === 'strings' || timbre === 'choir') {
        this.renderSaws(voice, left, right, slow, pan, scale, fade);
      } else {
        this.renderPartials(voice, left, right, pan, scale, fade, seconds);
      }
    }
  }

  private renderSaws(
    voice: DroneVoice,
    left: Float32Array,
    right: Float32Array,
    slow: number,
    pan: number,
    scale: number,
    fade: number,
  ): void {
    const { timbre, tone, motion } = this.layer;
    const cutoff = expLerp(180, 4200, tone) * 2 ** ((slow - 0.5) * motion * 2);
    const bright = timbre === 'strings' ? 1.8 : 1;
    voice.left.tune(cutoff * bright, 0.75);
    voice.right.tune(cutoff * bright * 1.05, 0.75);
    const vowel = voice.wanders[2]!.step(BLOCK / this.sampleRate, 6);
    voice.formantLeft.tune(lerp(430, 800, vowel), 5);
    voice.formantRight.tune(lerp(900, 1250, vowel), 7);
    const vibrato = timbre === 'warm' ? 0 : 0.0025 * Math.sin(voice.phases[0]! * TAU);
    voice.phases[0] = (voice.phases[0]! + 5.1 * (BLOCK / this.sampleRate)) % 1;
    const base = (voice.frequency * (1 + vibrato)) / this.sampleRate;
    for (let i = 0; i < BLOCK; i++) {
      voice.level += fade;
      const first = voice.saws[0]!.next(base * (1 + DETUNE[0]! * 0.03));
      const second = voice.saws[1]!.next(base * (1 + DETUNE[1]! * 0.03));
      const third = voice.saws[2]!.next(base * (1 + DETUNE[2]! * 0.03));
      const fourth = voice.saws[3]!.next(base * (1 + DETUNE[3]! * 0.03));
      let outLeft = first + third * 0.6 + second * 0.25;
      let outRight = second + fourth * 0.6 + first * 0.25;
      if (timbre === 'choir') {
        voice.formantLeft.process((outLeft + outRight) * 0.5);
        voice.formantRight.process((outLeft + outRight) * 0.5);
        const sung = voice.formantLeft.band * 1.3 + voice.formantRight.band * 0.8;
        outLeft = sung + outLeft * 0.12;
        outRight = sung + outRight * 0.12;
      }
      voice.left.process(outLeft);
      voice.right.process(outRight);
      left[i]! += voice.left.low * scale * voice.level * (1 - pan);
      right[i]! += voice.right.low * scale * voice.level * (1 + pan);
    }
  }

  private renderPartials(
    voice: DroneVoice,
    left: Float32Array,
    right: Float32Array,
    pan: number,
    scale: number,
    fade: number,
    seconds: number,
  ): void {
    const { timbre, tone, motion } = this.layer;
    const ratios = timbre === 'glass' ? GLASS_PARTIALS : timbre === 'organ' ? ORGAN_PARTIALS : [1, 2];
    const start = voice.level;
    ratios.forEach((ratio, index) => {
      const increment = (voice.frequency * ratio) / this.sampleRate;
      if (increment > 0.45) return;
      const shimmer = voice.wanders[index]!.step(seconds, lerp(9, 1.8, motion));
      const rolloff = timbre === 'sub' ? 0.12 * tone : lerp(0.3, 0.85, tone);
      const amount = rolloff ** index * lerp(1, shimmer * 1.6, index === 0 ? motion * 0.3 : motion);
      const spread = index % 2 ? 0.35 : -0.35;
      const side = timbre === 'sub' ? 0 : spread + pan;
      let phase = voice.phases[index]!;
      for (let i = 0; i < BLOCK; i++) {
        phase += increment;
        if (phase >= 1) phase -= 1;
        const value = Math.sin(phase * TAU) * amount * scale * (start + fade * i);
        left[i]! += value * (1 - side);
        right[i]! += value * (1 + side);
      }
      voice.phases[index] = phase;
    });
    voice.level += fade * BLOCK;
  }
}

/** Two tones a few hertz apart, heard as a slow beat. */
export class BeatSource {
  private left = 0;
  private right = 0;
  private pulse = 0;

  constructor(
    private sampleRate: number,
    private layer: BeatLayer,
  ) {}

  update(layer: BeatLayer): void {
    this.layer = layer;
  }

  /** `speed` is the tape speed: it is divided out so the stated frequencies stay true. */
  render(left: Float32Array, right: Float32Array, speed: number): void {
    const { mode, carrier, rate } = this.layer;
    const base = carrier / speed / this.sampleRate;
    const beat = rate / speed / this.sampleRate;
    for (let i = 0; i < BLOCK; i++) {
      this.left = (this.left + base) % 1;
      this.right = (this.right + base + beat) % 1;
      this.pulse = (this.pulse + beat) % 1;
      const low = Math.sin(this.left * TAU) * 0.35;
      const high = Math.sin(this.right * TAU) * 0.35;
      if (mode === 'binaural') {
        left[i]! += low;
        right[i]! += high;
      } else {
        const gate = 0.5 + 0.5 * Math.tanh(4 * Math.sin(this.pulse * TAU));
        const value = mode === 'monaural' ? (low + high) * 0.7 : low * gate * 1.3;
        left[i]! += value;
        right[i]! += value;
      }
    }
  }
}
