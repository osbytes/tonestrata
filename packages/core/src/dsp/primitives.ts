/** Building blocks. Everything here is allocation-free once constructed: it runs on the audio thread. */

export const BLOCK = 128;
export const TAU = Math.PI * 2;

/** Small seeded generator (mulberry32): the same scene always sounds the same. */
export class Random {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  }
  /** White noise sample. */
  bipolar(): number {
    return this.next() * 2 - 1;
  }
  between(low: number, high: number): number {
    return low + (high - low) * this.next();
  }
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)]!;
  }
  /** Waiting time until the next event of a Poisson process. */
  wait(averageSeconds: number): number {
    return -Math.log(1 - this.next()) * averageSeconds;
  }
}

// Called for every sample: plain comparisons are quicker than Math.min and Math.max here.
export function clamp(value: number, low: number, high: number): number {
  // biome-ignore lint/complexity/useMathMinMax: see above
  return value < low ? low : value > high ? high : value;
}

export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** Exponential interpolation, for frequencies. */
export function expLerp(from: number, to: number, amount: number): number {
  return from * (to / from) ** amount;
}

export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

export class Pink {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  constructor(private random: Random) {}
  /** Paul Kellet's economy filter. */
  next(): number {
    const white = this.random.bipolar();
    this.b0 = 0.99765 * this.b0 + white * 0.099046;
    this.b1 = 0.963 * this.b1 + white * 0.2965164;
    this.b2 = 0.57 * this.b2 + white * 1.0526913;
    return (this.b0 + this.b1 + this.b2 + white * 0.1848) * 0.25;
  }
}

export class Brown {
  private value = 0;
  constructor(private random: Random) {}
  next(): number {
    this.value = (this.value + 0.02 * this.random.bipolar()) / 1.02;
    return this.value * 3.5;
  }
}

export type FilterShape = 'lowpass' | 'highpass' | 'bandpass' | 'peaking' | 'lowshelf' | 'highshelf';

/** RBJ biquad, transposed direct form II. */
export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  constructor(private sampleRate: number) {}

  set(shape: FilterShape, frequency: number, q = Math.SQRT1_2, gainDb = 0): this {
    const omega = (TAU * clamp(frequency, 5, this.sampleRate * 0.49)) / this.sampleRate;
    const cos = Math.cos(omega);
    const sin = Math.sin(omega);
    const alpha = sin / (2 * q);
    const amp = 10 ** (gainDb / 40);
    let b0 = 1;
    let b1 = 0;
    let b2 = 0;
    let a0 = 1 + alpha;
    let a1 = -2 * cos;
    let a2 = 1 - alpha;
    switch (shape) {
      case 'lowpass':
        b1 = 1 - cos;
        b0 = b1 / 2;
        b2 = b0;
        break;
      case 'highpass':
        b0 = (1 + cos) / 2;
        b1 = -(1 + cos);
        b2 = b0;
        break;
      case 'bandpass':
        b0 = alpha;
        b2 = -alpha;
        break;
      case 'peaking':
        b0 = 1 + alpha * amp;
        b1 = -2 * cos;
        b2 = 1 - alpha * amp;
        a0 = 1 + alpha / amp;
        a2 = 1 - alpha / amp;
        break;
      case 'lowshelf':
      case 'highshelf': {
        const sign = shape === 'lowshelf' ? 1 : -1;
        const slope = 2 * Math.sqrt(amp) * alpha;
        b0 = amp * (amp + 1 - sign * (amp - 1) * cos + slope);
        b1 = sign * 2 * amp * (amp - 1 - sign * (amp + 1) * cos);
        b2 = amp * (amp + 1 - sign * (amp - 1) * cos - slope);
        a0 = amp + 1 + sign * (amp - 1) * cos + slope;
        a1 = -sign * 2 * (amp - 1 + sign * (amp + 1) * cos);
        a2 = amp + 1 + sign * (amp - 1) * cos - slope;
        break;
      }
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
    return this;
  }

  process(input: number): number {
    const output = this.b0 * input + this.z1;
    this.z1 = this.b1 * input - this.a1 * output + this.z2;
    this.z2 = this.b2 * input - this.a2 * output;
    return output;
  }

  reset(): void {
    this.z1 = 0;
    this.z2 = 0;
  }
}

/** Trapezoidal state-variable filter: stays stable while its cutoff sweeps every sample. */
export class Sweep {
  private ic1 = 0;
  private ic2 = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;
  low = 0;
  band = 0;
  high = 0;

  constructor(private sampleRate: number) {}

  tune(frequency: number, q: number): void {
    const g = Math.tan((Math.PI * clamp(frequency, 10, this.sampleRate * 0.45)) / this.sampleRate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  process(input: number): void {
    const v3 = input - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.low = v2;
    this.band = v1 * this.k;
    this.high = input - this.k * v1 - v2;
  }

  reset(): void {
    this.ic1 = 0;
    this.ic2 = 0;
  }
}

export class OnePole {
  private value = 0;
  private coefficient = 1;
  constructor(
    private sampleRate: number,
    frequency: number,
  ) {
    this.tune(frequency);
  }
  tune(frequency: number): void {
    this.coefficient = 1 - Math.exp((-TAU * frequency) / this.sampleRate);
  }
  low(input: number): number {
    this.value += this.coefficient * (input - this.value);
    return this.value;
  }
  high(input: number): number {
    return input - this.low(input);
  }
}

/** Slow random movement between 0 and 1: smooth, never repeating, advanced once per block. */
export class Wander {
  private from: number;
  private to: number;
  private phase: number;
  constructor(private random: Random) {
    this.from = random.next();
    this.to = random.next();
    this.phase = random.next();
  }
  /** `period` is the average number of seconds between turning points. */
  step(seconds: number, period: number): number {
    this.phase += seconds / period;
    while (this.phase >= 1) {
      this.phase -= 1;
      this.from = this.to;
      this.to = this.random.next();
    }
    const eased = this.phase * this.phase * (3 - 2 * this.phase);
    return this.from + (this.to - this.from) * eased;
  }
}

/** Band-limited sawtooth. */
export class Saw {
  private phase: number;
  constructor(phase = 0) {
    this.phase = phase;
  }
  next(increment: number): number {
    this.phase += increment;
    if (this.phase >= 1) this.phase -= Math.floor(this.phase);
    return 2 * this.phase - 1 - polyBlep(this.phase, increment);
  }
}

export function polyBlep(phase: number, increment: number): number {
  if (phase < increment) {
    const t = phase / increment;
    return t + t - t * t - 1;
  }
  if (phase > 1 - increment) {
    const t = (phase - 1) / increment;
    return t * t + t + t + 1;
  }
  return 0;
}

interface Ping {
  active: boolean;
  delay: number;
  phase: number;
  increment: number;
  glide: number;
  level: number;
  decay: number;
  attack: number;
  attackStep: number;
  left: number;
  right: number;
}

/** A pool of decaying sines: drops, bubbles, bells, ticks. */
export class Pings {
  private pool: Ping[];
  private cursor = 0;
  constructor(
    private sampleRate: number,
    size: number,
  ) {
    this.pool = Array.from({ length: size }, () => ({
      active: false,
      delay: 0,
      phase: 0,
      increment: 0,
      glide: 1,
      level: 0,
      decay: 0,
      attack: 1,
      attackStep: 1,
      left: 0,
      right: 0,
    }));
  }

  /** `glide` is how many times the pitch multiplies per second; `decay` is the time to fall by 60 dB. */
  strike(
    frequency: number,
    level: number,
    decay: number,
    pan: number,
    glide = 1,
    attack = 0.0005,
    delay = 0,
  ) {
    if (frequency > this.sampleRate * 0.45) return;
    const ping = this.pool[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.pool.length;
    ping.active = true;
    ping.delay = Math.floor(delay * this.sampleRate);
    ping.phase = 0;
    ping.increment = frequency / this.sampleRate;
    ping.glide = glide === 1 ? 1 : glide ** (1 / this.sampleRate);
    ping.level = level;
    ping.decay = 0.001 ** (1 / (decay * this.sampleRate));
    ping.attack = 0;
    ping.attackStep = 1 / Math.max(1, attack * this.sampleRate);
    ping.left = Math.cos(((pan + 1) * Math.PI) / 4);
    ping.right = Math.sin(((pan + 1) * Math.PI) / 4);
  }

  render(left: Float32Array, right: Float32Array): void {
    for (const ping of this.pool) {
      if (!ping.active) continue;
      if (ping.delay >= BLOCK) {
        ping.delay -= BLOCK;
        continue;
      }
      const start = ping.delay;
      ping.delay = 0;
      for (let i = start; i < BLOCK; i++) {
        if (ping.attack < 1) ping.attack = Math.min(1, ping.attack + ping.attackStep);
        const value = Math.sin(ping.phase * TAU) * ping.level * ping.attack;
        left[i]! += value * ping.left;
        right[i]! += value * ping.right;
        ping.phase += ping.increment;
        if (ping.phase >= 1) ping.phase -= 1;
        ping.increment *= ping.glide;
        ping.level *= ping.decay;
      }
      if (ping.level < 1e-5) ping.active = false;
    }
  }
}

interface Burst {
  active: boolean;
  delay: number;
  level: number;
  decay: number;
  filter: Sweep;
  left: number;
  right: number;
}

/** A pool of decaying, band-passed noise bursts: crackles, clacks, ticks. */
export class Bursts {
  private pool: Burst[];
  private cursor = 0;
  constructor(
    private sampleRate: number,
    size: number,
    private random: Random,
  ) {
    this.pool = Array.from({ length: size }, () => ({
      active: false,
      delay: 0,
      level: 0,
      decay: 0,
      filter: new Sweep(sampleRate),
      left: 0,
      right: 0,
    }));
  }

  strike(frequency: number, q: number, level: number, decay: number, pan: number, delay = 0): void {
    const burst = this.pool[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.pool.length;
    burst.active = true;
    burst.delay = Math.floor(delay * this.sampleRate);
    burst.level = level;
    burst.decay = 0.001 ** (1 / (decay * this.sampleRate));
    burst.filter.reset();
    burst.filter.tune(frequency, q);
    burst.left = Math.cos(((pan + 1) * Math.PI) / 4);
    burst.right = Math.sin(((pan + 1) * Math.PI) / 4);
  }

  render(left: Float32Array, right: Float32Array): void {
    for (const burst of this.pool) {
      if (!burst.active) continue;
      if (burst.delay >= BLOCK) {
        burst.delay -= BLOCK;
        continue;
      }
      const start = burst.delay;
      burst.delay = 0;
      for (let i = start; i < BLOCK; i++) {
        burst.filter.process(this.random.bipolar() * burst.level);
        left[i]! += burst.filter.band * burst.left;
        right[i]! += burst.filter.band * burst.right;
        burst.level *= burst.decay;
      }
      if (burst.level < 1e-5) burst.active = false;
    }
  }
}
