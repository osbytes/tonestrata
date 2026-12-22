import { Biquad, BLOCK, clamp, OnePole } from './primitives.ts';

/** Feedback delay network with eight lines and a Householder mix. */
export class Reverb {
  private lines: Float32Array[];
  private positions = new Int32Array(8);
  private damping: OnePole[];
  private feedback = 0.8;
  private preDelay: Float32Array;
  private prePosition = 0;
  private taps = new Float64Array(8);

  constructor(sampleRate: number) {
    const milliseconds = [31.7, 37.1, 41.3, 47.9, 53.3, 61.1, 67.9, 73.7];
    this.lines = milliseconds.map((ms) => new Float32Array(Math.round((ms / 1000) * sampleRate)));
    this.damping = milliseconds.map(() => new OnePole(sampleRate, 5000));
    this.preDelay = new Float32Array(Math.round(0.018 * sampleRate));
    this.setSize(0.5);
  }

  setSize(size: number): void {
    const seconds = 0.5 * 16 ** size;
    this.feedback = 0.001 ** (0.052 / seconds);
    for (const filter of this.damping) filter.tune(6500 - size * 3000);
  }

  process(input: Float32Array, left: Float32Array, right: Float32Array): void {
    const { lines, positions, damping, taps, preDelay } = this;
    for (let i = 0; i < BLOCK; i++) {
      const delayed = preDelay[this.prePosition]!;
      preDelay[this.prePosition] = input[i]!;
      this.prePosition = (this.prePosition + 1) % preDelay.length;
      let sum = 0;
      for (let line = 0; line < 8; line++) {
        const value = damping[line]!.low(lines[line]![positions[line]!]!);
        taps[line] = value;
        sum += value;
      }
      const shared = sum * 0.25;
      for (let line = 0; line < 8; line++) {
        const buffer = lines[line]!;
        // The tiny offset keeps decaying tails out of slow denormal arithmetic.
        buffer[positions[line]!] = delayed * 0.35 + (taps[line]! - shared) * this.feedback + 1e-18;
        positions[line] = (positions[line]! + 1) % buffer.length;
      }
      left[i]! += taps[0]! - taps[2]! + taps[4]! - taps[6]!;
      right[i]! += taps[1]! - taps[3]! + taps[5]! - taps[7]!;
    }
  }
}

/** Ping-pong delay shared by all pattern layers. */
export class Echo {
  private left: Float32Array;
  private right: Float32Array;
  private position = 0;
  private time: number;
  private targetTime: number;
  private feedback = 0.4;
  private damp: OnePole;

  constructor(private sampleRate: number) {
    this.left = new Float32Array(sampleRate * 2);
    this.right = new Float32Array(sampleRate * 2);
    this.time = 0.3 * sampleRate;
    this.targetTime = this.time;
    this.damp = new OnePole(sampleRate, 3500);
  }

  set(seconds: number | undefined, feedback: number | undefined): void {
    if (seconds !== undefined) this.targetTime = clamp(seconds, 0.01, 1.9) * this.sampleRate;
    if (feedback !== undefined) this.feedback = clamp(feedback, 0, 0.85);
  }

  process(input: Float32Array, left: Float32Array, right: Float32Array): void {
    const size = this.left.length;
    for (let i = 0; i < BLOCK; i++) {
      this.time += (this.targetTime - this.time) * 0.0005;
      const read = (this.position - this.time + size) % size;
      const index = Math.floor(read);
      const fraction = read - index;
      const next = (index + 1) % size;
      const outLeft = this.left[index]! + (this.left[next]! - this.left[index]!) * fraction;
      const outRight = this.right[index]! + (this.right[next]! - this.right[index]!) * fraction;
      this.left[this.position] = this.damp.low(input[i]! + outRight * this.feedback) + 1e-18;
      this.right[this.position] = outLeft * this.feedback + 1e-18;
      this.position = (this.position + 1) % size;
      left[i]! += outLeft;
      right[i]! += outRight + outLeft * this.feedback * 0.2;
    }
  }
}

/** Ten peaking bands per channel. Bands at 0 dB cost nothing. */
export class Equalizer {
  private filters: { left: Biquad; right: Biquad; gain: number }[];

  constructor(
    private sampleRate: number,
    private frequencies: readonly number[],
  ) {
    this.filters = frequencies.map(() => ({
      left: new Biquad(sampleRate),
      right: new Biquad(sampleRate),
      gain: 0,
    }));
  }

  set(gains: readonly number[]): void {
    this.filters.forEach((band, index) => {
      const gain = gains[index] ?? 0;
      if (gain === band.gain) return;
      band.gain = gain;
      const frequency = Math.min(this.frequencies[index]!, this.sampleRate * 0.45);
      band.left.set('peaking', frequency, 1.2, gain);
      band.right.set('peaking', frequency, 1.2, gain);
    });
  }

  process(left: Float32Array, right: Float32Array): void {
    for (const band of this.filters) {
      if (band.gain === 0) continue;
      for (let i = 0; i < BLOCK; i++) {
        left[i] = band.left.process(left[i]!);
        right[i] = band.right.process(right[i]!);
      }
    }
  }
}

/** Look-ahead peak limiter, stereo linked. Output never passes the ceiling. */
export class Limiter {
  private static readonly CEILING = 0.89;
  private left: Float32Array;
  private right: Float32Array;
  private peaks: Float32Array;
  private position = 0;
  private gain = 1;
  private release: number;
  private attack: number;

  constructor(sampleRate: number) {
    const size = Math.round(sampleRate * 0.004);
    this.left = new Float32Array(size);
    this.right = new Float32Array(size);
    this.peaks = new Float32Array(size);
    this.release = 1 - Math.exp(-1 / (0.25 * sampleRate));
    this.attack = 1 - Math.exp(-5 / size);
  }

  process(left: Float32Array, right: Float32Array): void {
    const size = this.left.length;
    for (let i = 0; i < BLOCK; i++) {
      const peak = Math.max(Math.abs(left[i]!), Math.abs(right[i]!));
      const outLeft = this.left[this.position]!;
      const outRight = this.right[this.position]!;
      this.left[this.position] = left[i]!;
      this.right[this.position] = right[i]!;
      this.peaks[this.position] = peak;
      this.position = (this.position + 1) % size;
      let highest = 0;
      if (this.gain < 1 || peak > Limiter.CEILING) {
        for (let k = 0; k < size; k++) if (this.peaks[k]! > highest) highest = this.peaks[k]!;
      }
      const target = highest > Limiter.CEILING ? Limiter.CEILING / highest : 1;
      this.gain += (target - this.gain) * (target < this.gain ? this.attack : this.release);
      if (this.gain > 0.9999 && target === 1) this.gain = 1;
      left[i] = clamp(outLeft * this.gain, -Limiter.CEILING, Limiter.CEILING);
      right[i] = clamp(outRight * this.gain, -Limiter.CEILING, Limiter.CEILING);
    }
  }
}
