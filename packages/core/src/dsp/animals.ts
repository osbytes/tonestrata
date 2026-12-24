import {
  BLOCK,
  Brown,
  clamp,
  expLerp,
  lerp,
  OnePole,
  Pings,
  type Random,
  Sweep,
  TAU,
  Wander,
} from './primitives.ts';
import { TextureModel } from './texture-model.ts';

/** How a call bends: time from 0 to 1, and pitch as a multiple of the call's own. */
export type Contour = readonly (readonly [time: number, pitch: number])[];

interface Call {
  pitch: number;
  length: number;
  level: number;
  pan: number;
  contour: Contour;
  /** Strength of each harmonic, from the lowest. */
  partials: readonly number[];
  /** Air in the voice, from 0 to 1. */
  breath?: number;
  vibrato?: number;
  /** Hoarseness: how deeply the voice flutters. */
  rough?: number;
  /** Shares of the length spent getting louder and quieter. */
  attack?: number;
  release?: number;
  delay?: number;
}

const VIBRATO_HZ = 6.5;
const ROUGH_HZ = 58;

function pitchAt(contour: Contour, time: number): number {
  let [before, from] = contour[0]!;
  for (const [after, to] of contour) {
    if (time <= after) {
      if (after === before) return to;
      const part = (time - before) / (after - before);
      return from + (to - from) * part * part * (3 - 2 * part);
    }
    before = after;
    from = to;
  }
  return from;
}

/** A pool of animal voices: a throat's harmonics gliding along a contour, with some breath. */
export class Calls {
  private pool: {
    call: Call | undefined;
    wait: number;
    age: number;
    phase: number;
    filter: Sweep;
  }[];
  private cursor = 0;

  constructor(
    private sampleRate: number,
    size: number,
    private random: Random,
  ) {
    this.pool = Array.from({ length: size }, () => ({
      call: undefined,
      wait: 0,
      age: 0,
      phase: 0,
      filter: new Sweep(sampleRate),
    }));
  }

  start(call: Call): void {
    const voice = this.pool[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.pool.length;
    voice.call = call;
    voice.wait = call.delay ?? 0;
    voice.age = 0;
    voice.phase = 0;
    voice.filter.reset();
  }

  render(left: Float32Array, right: Float32Array): void {
    const seconds = BLOCK / this.sampleRate;
    for (const voice of this.pool) {
      const { call } = voice;
      if (!call) continue;
      if (voice.wait > 0) {
        voice.wait -= seconds;
        continue;
      }
      const { attack = 0.15, release = 0.35, vibrato = 0, breath = 0, rough = 0, partials } = call;
      const start = voice.age;
      const end = start + seconds;
      const pitch = (age: number) =>
        call.pitch *
        pitchAt(call.contour, age / call.length) *
        (1 + vibrato * Math.sin(age * VIBRATO_HZ * TAU));
      const loudness = (age: number) => {
        const time = clamp(age / call.length, 0, 1);
        const shape = Math.min(1, time / attack, (1 - time) / release);
        return shape * shape * (3 - 2 * shape) * call.level;
      };
      const [firstPitch, lastPitch] = [pitch(start), pitch(end)];
      const [firstLevel, lastLevel] = [loudness(start), loudness(end)];
      const gainLeft = Math.cos(((call.pan + 1) * Math.PI) / 4);
      const gainRight = Math.sin(((call.pan + 1) * Math.PI) / 4);
      voice.filter.tune(firstPitch * 1.4, 1.5);
      for (let i = 0; i < BLOCK; i++) {
        const part = i / BLOCK;
        const frequency = firstPitch + (lastPitch - firstPitch) * part;
        voice.phase = (voice.phase + frequency / this.sampleRate) % 1;
        let value = 0;
        for (let partial = 0; partial < partials.length; partial++) {
          if (frequency * (partial + 1) > this.sampleRate * 0.45) break;
          value += Math.sin(voice.phase * (partial + 1) * TAU) * partials[partial]!;
        }
        if (rough > 0) value *= 1 - rough * (0.5 + 0.5 * Math.sin((start + part * seconds) * ROUGH_HZ * TAU));
        if (breath > 0) {
          voice.filter.process(this.random.bipolar());
          value += voice.filter.band * breath;
        }
        value *= firstLevel + (lastLevel - firstLevel) * part;
        left[i]! += value * gainLeft;
        right[i]! += value * gainRight;
      }
      voice.age = end;
      if (end >= call.length) voice.call = undefined;
    }
  }
}

const HOOT: Contour = [
  [0, 0.9],
  [0.2, 1],
  [0.8, 1],
  [1, 0.92],
];
const KEWICK: Contour = [
  [0, 0.75],
  [0.35, 0.95],
  [0.6, 1.45],
  [1, 1.2],
];
const TYU: Contour = [
  [0, 0.94],
  [0.25, 1.03],
  [1, 0.93],
];
const OWL_PARTIALS = [1, 0.1, 0.05];
/** Which owls call, by the kinds in `hoot`. */
const OWLS: Partial<Record<string, readonly number[]>> = {
  tawny: [0, 1],
  'great horned': [2, 2],
  scops: [3, 3],
};

/** A tawny owl, one that answers it with "ke-wick", and a great horned owl further off. */
export class Owls extends TextureModel {
  private calls = new Calls(this.sampleRate, 24, this.random);
  private owls = (OWLS[this.layer.variant] ?? [0, 1, 2]).map((kind, index) => ({
    kind,
    wait: 0.3 + index * this.random.between(3.5, 5),
    pan: [-0.45, 0.6, 0.1][index]!,
    pitch: this.random.between(0.94, 1.06),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const awake = density < 0.2 ? 1 : density < 0.45 ? 2 : 3;
    for (const owl of this.owls.slice(0, awake)) {
      owl.wait -= this.seconds;
      if (owl.wait > 0) continue;
      const length = this.hoot(owl, owl.pitch * expLerp(0.75, 1.33, tone));
      owl.wait = length + 1.5 + this.random.wait(expLerp(20, 3.5, density));
      if (this.random.next() < motion * 0.6) owl.pan = this.random.bipolar() * 0.9;
    }
    this.calls.render(left, right);
  }

  /** Schedules one phrase and returns how long it lasts. */
  private hoot(owl: { kind: number; pan: number }, scale: number): number {
    let time = 0;
    const note = (
      pitch: number,
      length: number,
      level: number,
      gap: number,
      vibrato = 0,
      contour: Contour = HOOT,
    ) => {
      this.calls.start({
        pitch: pitch * scale,
        length,
        level,
        pan: owl.pan,
        contour,
        partials: OWL_PARTIALS,
        breath: 0.25,
        vibrato,
        attack: 0.2,
        release: 0.45,
        delay: time,
      });
      time += length + gap;
    };
    if (owl.kind === 0) {
      note(760, 0.85, 0.42, this.random.between(1.2, 2.2));
      note(700, 0.16, 0.25, 0.22);
      note(770, 1.5, 0.45, 0, 0.018);
    } else if (owl.kind === 1) {
      const count = 1 + Math.floor(this.random.next() * 3);
      for (let n = 0; n < count; n++) note(1150, 0.3, 0.2, 0.55, 0, KEWICK);
    } else if (owl.kind === 3) {
      // One short whistle, again and again, as regular as a sonar.
      const count = 4 + Math.floor(this.random.next() * 6);
      for (let n = 0; n < count; n++) note(1290, 0.24, 0.34, 2.3, 0, TYU);
    } else {
      note(340, 0.24, 0.3, 0.1);
      note(345, 0.14, 0.24, 0.12);
      note(355, 0.42, 0.42, 0.32);
      note(340, 0.4, 0.36, 0.3);
      note(335, 0.44, 0.34, 0);
    }
    return time;
  }
}

/** Which frogs call, by the kinds in `croak`. */
const FROGS: Partial<Record<string, number>> = { peepers: 2, 'tree frogs': 1, bullfrogs: 3 };

/** A pond at night: a few deep croakers, "ribbit" tree frogs and peepers, which fall quiet together. */
export class Frogs extends TextureModel {
  private pulses = new Pings(this.sampleRate, 160);
  private chorus = new Wander(this.random);
  private frogs = Array.from({ length: 9 }, (_, index) => ({
    kind: FROGS[this.layer.variant] ?? index % 3,
    wait: 0.2 + index * this.random.between(0.2, 0.5),
    pan: this.random.bipolar() * 0.9,
    size: this.random.between(0.86, 1.16),
    distance: this.random.between(0.35, 1),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const calling = lerp(1, 0.2 + this.chorus.step(this.seconds, 6) * 1.5, motion);
    const count = 3 + Math.round(density * 6);
    for (let index = 0; index < count; index++) {
      const frog = this.frogs[index]!;
      frog.wait -= this.seconds * calling;
      if (frog.wait > 0) continue;
      frog.wait =
        this.croak(frog, expLerp(0.65, 1.5, tone)) + this.random.between(0.6, 1.4) * expLerp(4, 0.7, density);
    }
    this.pulses.render(left, right);
  }

  private croak(
    frog: { kind: number; pan: number; size: number; distance: number },
    brightness: number,
  ): number {
    const scale = brightness * frog.size;
    const level = frog.distance * 0.3;
    /** One croak is a train of clicks from the vocal cords, each ringing in the throat. */
    const train = (at: number, throat: number, rate: number, length: number, rise: number, loud: number) => {
      const count = Math.round(length * rate);
      for (let n = 0; n < count; n++) {
        const part = n / count;
        const swell = Math.sin((part * 0.85 + 0.1) * Math.PI) * level * loud;
        const time = at + n / rate + this.random.next() * 0.0015;
        const pitch = throat * scale * (1 + rise * part);
        this.pulses.strike(pitch, swell, 0.035, frog.pan, 1, 0.0008, time);
        this.pulses.strike(pitch * 2.3, swell * 0.35, 0.02, frog.pan, 1, 0.0005, time);
      }
      return length;
    };
    if (frog.kind === 3) return train(0, 205, 52, 0.75, -0.12, 1.2) + this.random.between(0.4, 1.6);
    if (frog.kind === 0) return train(0, 430, 34, 0.55, 0.15, 1);
    if (frog.kind === 1) {
      train(0, 950, 62, 0.13, 0.1, 0.8);
      return 0.19 + train(0.19, 1250, 62, 0.17, 0.35, 0.9);
    }
    this.pulses.strike(
      2650 * frog.size * lerp(0.9, 1.1, brightness - 0.5),
      level * 0.4,
      0.3,
      frog.pan,
      1.8,
      0.05,
    );
    return 0.2;
  }
}

const KYOW: Contour = [
  [0, 0.72],
  [0.22, 1.16],
  [0.5, 1.08],
  [1, 0.68],
];
const GULL_PARTIALS = [0.5, 1, 0.8, 0.5, 0.3, 0.16, 0.08];

const KEEARR: Contour = [
  [0, 1],
  [0.2, 1.35],
  [0.4, 1.2],
  [1, 0.8],
];
interface Seabirds {
  count: number;
  scale: number;
  rough: number;
  contour: Contour;
  /** How much shorter each cry is. */
  haste: number;
  /** Average seconds of quiet, from sparse to busy. */
  gap: readonly [number, number];
}
const HARBOUR: Seabirds = { count: 5, scale: 1, rough: 0.35, contour: KYOW, haste: 1, gap: [14, 2.2] };
const SEABIRDS: Partial<Record<string, Seabirds>> = {
  colony: { ...HARBOUR, count: 11, gap: [4, 0.5] },
  terns: { count: 6, scale: 2.5, rough: 0.75, contour: KEEARR, haste: 0.55, gap: [8, 1.1] },
};

export class Gulls extends TextureModel {
  private kind = SEABIRDS[this.layer.variant] ?? HARBOUR;
  private calls = new Calls(this.sampleRate, this.kind.count * 4, this.random);
  private flock = Array.from({ length: this.kind.count }, (_, index) => ({
    wait: 0.2 + index * this.random.between(1, 2.4),
    pan: this.random.bipolar() * 0.8,
    pitch: this.random.between(620, 860),
    distance: this.random.between(0.3, 1),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { kind } = this;
    const count = 2 + Math.round(density * (kind.count - 2));
    for (const gull of this.flock.slice(0, count)) {
      gull.wait -= this.seconds;
      if (gull.wait > 0) continue;
      let time = 0;
      const cry = (length: number, scale: number, gap: number) => {
        this.calls.start({
          pitch: gull.pitch * kind.scale * scale * expLerp(0.78, 1.28, tone),
          length: length * kind.haste,
          level: 0.17 * gull.distance,
          pan: clamp(gull.pan, -1, 1),
          contour: kind.contour,
          partials: GULL_PARTIALS,
          breath: 0.35,
          rough: kind.rough,
          attack: 0.12,
          release: 0.4,
          delay: time,
        });
        time += length * kind.haste + gap;
        // They call on the wing.
        gull.pan += this.random.bipolar() * 0.25 * motion;
      };
      const long = 1 + Math.floor(this.random.next() * 2);
      for (let n = 0; n < long; n++) cry(this.random.between(0.4, 0.6), 1, 0.16);
      if (this.random.next() < 0.55) {
        const laughs = 3 + Math.floor(this.random.next() * 5);
        for (let n = 0; n < laughs; n++) cry(0.19, 1.08 - n * 0.025, 0.07);
      }
      gull.wait = time + 0.4 + this.random.wait(expLerp(...kind.gap, density));
      gull.pan = clamp(gull.pan + this.random.bipolar() * motion, -0.95, 0.95);
      gull.distance = this.random.between(0.3, 1);
    }
    this.calls.render(left, right);
  }
}

/** Trees of buzzing insects, each swelling and dying away in its own time. */
export class Cicadas extends TextureModel {
  private trees = Array.from({ length: 5 }, (_, index) => ({
    phase: index / 5 + this.random.next() * 0.1,
    length: this.random.between(8, 15),
    pitch: this.random.between(4200, 6800),
    rattle: this.random.between(95, 190),
    beat: this.random.next(),
    pan: -0.8 + index * 0.4,
    level: 0,
    filter: new Sweep(this.sampleRate),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const count = 2 + Math.round(density * 3);
    for (let index = 0; index < this.trees.length; index++) {
      const tree = this.trees[index]!;
      tree.phase += this.seconds / tree.length;
      if (tree.phase >= 1) {
        tree.phase -= 1;
        tree.length = this.random.between(8, 15);
      }
      const swell = Math.sin(tree.phase * Math.PI) ** 1.6;
      const target = index < count ? lerp(0.6, swell, 0.25 + motion * 0.7) : 0;
      const step = (target - tree.level) / BLOCK / 20;
      if (target === 0 && tree.level < 1e-4) continue;
      tree.filter.tune(tree.pitch * expLerp(0.7, 1.4, tone) * (1 + swell * 0.05), 5);
      const gainLeft = Math.cos(((tree.pan + 1) * Math.PI) / 4) * 1.3;
      const gainRight = Math.sin(((tree.pan + 1) * Math.PI) / 4) * 1.3;
      const rattle = (tree.rattle * (0.9 + swell * 0.15)) / this.sampleRate;
      for (let i = 0; i < BLOCK; i++) {
        tree.level += step;
        tree.beat = (tree.beat + rattle) % 1;
        // Each click of the ribs dies away before the next.
        tree.filter.process(this.random.bipolar() * (1 - tree.beat) ** 2);
        const value = tree.filter.band * tree.level;
        left[i]! += value * gainLeft;
        right[i]! += value * gainRight;
      }
    }
  }
}

const HOWLS: readonly Contour[] = [
  [
    [0, 0.55],
    [0.12, 0.96],
    [0.3, 1],
    [0.7, 0.98],
    [0.88, 0.84],
    [1, 0.6],
  ],
  [
    [0, 0.6],
    [0.14, 1.14],
    [0.24, 1],
    [0.62, 1.03],
    [1, 0.7],
  ],
  [
    [0, 0.7],
    [0.2, 0.9],
    [0.45, 1.1],
    [0.8, 1.08],
    [1, 0.75],
  ],
];
const WOLF_PARTIALS = [1, 0.42, 0.24, 0.1, 0.05];

/** One wolf starts, and the pack joins in. */
export class Wolves extends TextureModel {
  private calls = new Calls(this.sampleRate, 8, this.random);
  private wait = 0.4;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      const pack = 1 + Math.round(density * 4 * this.random.between(0.6, 1));
      let time = 0;
      let last = 0;
      for (let n = 0; n < pack; n++) {
        const length = this.random.between(2.8, 5.5);
        this.calls.start({
          pitch: this.random.between(360, 600) * expLerp(0.75, 1.33, tone),
          length,
          level: (n === 0 ? 0.32 : this.random.between(0.1, 0.24)) * 0.9,
          pan: this.random.bipolar() * (n === 0 ? 0.3 : 0.9),
          contour: this.random.pick(HOWLS),
          partials: WOLF_PARTIALS,
          breath: 0.12,
          vibrato: 0.004 + motion * 0.012,
          attack: 0.18,
          release: 0.4,
          delay: time,
        });
        last = Math.max(last, time + length);
        time += this.random.between(0.7, 2.6);
      }
      this.wait = last + 1 + this.random.wait(expLerp(26, 4, density));
    }
    this.calls.render(left, right);
  }
}

const SONGS: readonly Contour[] = [
  [
    [0, 0.6],
    [0.5, 1.15],
    [1, 0.9],
  ],
  [
    [0, 1.2],
    [0.6, 0.62],
    [1, 0.55],
  ],
  [
    [0, 0.8],
    [0.3, 1.5],
    [0.5, 0.95],
    [1, 1.1],
  ],
  [
    [0, 0.9],
    [0.7, 1.2],
    [1, 2.1],
  ],
];
const WHALE_PARTIALS = [1, 0.5, 0.3, 0.16, 0.08];

export class Whales extends TextureModel {
  private calls = new Calls(this.sampleRate, 10, this.random);
  private water = [new Brown(this.random), new Brown(this.random)] as const;
  private depth = [new OnePole(this.sampleRate, 170), new OnePole(this.sampleRate, 180)] as const;
  private singers = [0, 1].map((index) => ({
    wait: 0.3 + index * 4,
    pan: index ? 0.55 : -0.35,
    pitch: index ? 300 : 210,
    level: index ? 0.16 : 0.28,
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    for (let i = 0; i < BLOCK; i++) {
      left[i]! += this.depth[0].low(this.water[0].next()) * 0.14;
      right[i]! += this.depth[1].low(this.water[1].next()) * 0.14;
    }
    for (const singer of this.singers) {
      singer.wait -= this.seconds;
      if (singer.wait > 0) continue;
      const length = this.random.between(1.4, 4.2);
      const call = {
        pitch: singer.pitch * expLerp(0.7, 1.45, tone) * expLerp(0.75, 1.9, this.random.next()),
        length,
        contour: this.random.pick(SONGS),
        partials: WHALE_PARTIALS,
        breath: 0.08,
        vibrato: motion * 0.02,
        rough: this.random.next() < 0.3 ? 0.4 : 0,
        attack: 0.25,
        release: 0.5,
      };
      this.calls.start({ ...call, level: singer.level, pan: singer.pan });
      // Sound carries for miles under water, and comes back from the sea floor.
      this.calls.start({ ...call, level: singer.level * 0.35, pan: -singer.pan, delay: 0.7 });
      singer.wait = length + 0.3 + this.random.wait(expLerp(9, 0.9, density));
    }
    this.calls.render(left, right);
  }
}
