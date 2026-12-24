import type { Scene, TextureLayer } from '../../scene.ts';
import type { VariantOf } from '../../variants.ts';
import { BLOCK, Bursts, expLerp, lerp, Pings, Saw, Sweep, TAU, Wander } from '../primitives.ts';
import { TextureModel } from '../texture-model.ts';
import { Bed } from './bed.ts';

type Range = readonly [low: number, high: number];

interface Machine {
  /** The air it moves: brightness from dark to bright tone, and how loud. */
  air: Range;
  airLevel: number;
  airQ: number;
  /** Turns a second of what chops the air, from slow to fast, and how deeply. */
  blades: Range;
  chop: number;
  /** The whine, in Hz, and the highest part of it that gets out. */
  motor: Range;
  motorCutoff: Range;
  motorLevel: number;
  /** Mains hum and its harmonics. */
  hum: readonly number[];
  low: number;
  /** Seconds for the tune of it to move back and forth, as someone works with it. */
  sway?: number;
  /** A loose panel. */
  rattle?: number;
  gurgle?: Range;
  tick?: number;
}

const MACHINES: Record<VariantOf<'fan'>, Machine> = {
  ceiling: {
    air: [240, 1300],
    airLevel: 0.75,
    airQ: 0.6,
    blades: [2.2, 7],
    chop: 0.75,
    motor: [60, 60],
    motorCutoff: [90, 160],
    motorLevel: 0.03,
    hum: [0.03, 0.02],
    low: 0.2,
    tick: 0.05,
  },
  'air conditioner': {
    air: [600, 3000],
    airLevel: 0.45,
    airQ: 0.6,
    blades: [14, 24],
    chop: 0.1,
    motor: [50, 50],
    motorCutoff: [180, 420],
    motorLevel: 0.14,
    hum: [0.09, 0.07, 0.035, 0.022, 0.012],
    low: 0.5,
    rattle: 0.09,
  },
  'hair dryer': {
    air: [2000, 7500],
    airLevel: 0.75,
    airQ: 0.7,
    blades: [60, 90],
    chop: 0.05,
    motor: [390, 560],
    motorCutoff: [900, 2400],
    motorLevel: 0.1,
    hum: [0.02, 0.012],
    low: 0.1,
    sway: 3.2,
  },
  vacuum: {
    air: [900, 4200],
    airLevel: 0.7,
    airQ: 0.7,
    blades: [30, 50],
    chop: 0.12,
    motor: [205, 290],
    motorCutoff: [500, 1900],
    motorLevel: 0.26,
    hum: [0.05, 0.04, 0.02],
    low: 0.5,
    sway: 1.7,
  },
  fridge: {
    air: [220, 700],
    airLevel: 0.12,
    airQ: 0.7,
    blades: [8, 13],
    chop: 0.15,
    motor: [50, 50],
    motorCutoff: [120, 320],
    motorLevel: 0.09,
    hum: [0.12, 0.16, 0.05, 0.04, 0.015],
    low: 0.3,
    gurgle: [0.1, 1.3],
  },
};

export class Machines extends TextureModel {
  private machine = MACHINES[this.layer.variant as VariantOf<'fan'>];
  private air = new Bed(this.sampleRate, this.random, 'pink', 'low', this.machine.air[0] / 4);
  private low = new Bed(this.sampleRate, this.random, 'brown');
  private near = new Float32Array(BLOCK);
  private far = new Float32Array(BLOCK);
  private motor = new Saw();
  private motorFilter = new Sweep(this.sampleRate);
  private mains = 0;
  private blade = 0;
  private sway = new Wander(this.random);
  private bits = new Bursts(this.sampleRate, 16, this.random);
  private bubbles = new Pings(this.sampleRate, 32);
  private shake = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { machine, near, far } = this;
    const sway = machine.sway ? (this.sway.step(this.seconds, machine.sway) - 0.5) * motion : 0;
    near.fill(0);
    far.fill(0);
    const air = expLerp(...machine.air, tone) * 2 ** (sway * 1.2);
    this.air.render(near, far, air, machine.airQ, machine.airLevel * (1 + sway * 0.6));
    this.low.render(left, right, 160, 0.7, machine.low);
    const pitch = (lerp(...machine.motor, density) * 2 ** (sway * 0.16)) / this.sampleRate;
    this.motorFilter.tune(expLerp(...machine.motorCutoff, tone), 0.8);
    const turning = lerp(...machine.blades, density) / this.sampleRate;
    const depth = machine.chop * lerp(0.35, 1.3, motion);
    for (let i = 0; i < BLOCK; i++) {
      this.blade = (this.blade + turning) % 1;
      this.mains = (this.mains + 50 / this.sampleRate) % 1;
      let hum = 0;
      for (let n = 0; n < machine.hum.length; n++)
        hum += Math.sin(this.mains * (n + 1) * TAU) * machine.hum[n]!;
      this.motorFilter.process(this.motor.next(pitch) * machine.motorLevel);
      const shared = hum + this.motorFilter.low;
      const chop = 1 - Math.min(0.95, depth) * (0.5 + 0.5 * Math.sin(this.blade * TAU));
      left[i]! += near[i]! * chop + shared;
      right[i]! += far[i]! * chop + shared;
    }
    this.shake += this.seconds;
    this.extras();
    this.bits.render(left, right);
    this.bubbles.render(left, right);
  }

  /** What is loose, or running through its pipes. */
  private extras(): void {
    const { density, tone, motion } = this.layer;
    const { machine, random } = this;
    if (machine.rattle && this.shake >= 0.04) {
      this.shake = 0;
      const level = machine.rattle * motion * random.next() ** 2;
      this.bits.strike(expLerp(900, 2300, tone), 2, level * 2, 0.02, 0.2);
    }
    if (machine.tick && this.shake >= 3 / lerp(...machine.blades, density)) {
      this.shake = 0;
      this.bits.strike(1500 * expLerp(0.8, 1.3, tone), 2, machine.tick * motion * 4, 0.01, 0.1);
    }
    if (!machine.gurgle) return;
    for (let n = this.arrivals(expLerp(...machine.gurgle, density)); n > 0; n--) {
      const pan = random.bipolar() * 0.3;
      let time = this.jitter();
      for (let bubble = 2 + Math.floor(random.next() * 5); bubble > 0; bubble--) {
        const pitch = 330 * random.between(0.7, 1.4) * expLerp(0.75, 1.35, tone);
        this.bubbles.strike(pitch, 0.05, 0.08, pan, 5, 0.004, time);
        time += random.between(0.04, 0.12);
      }
    }
  }
}

/** Machines that wash and dry, other than the one that spins. */
export class Drums extends TextureModel {
  private dishes = (this.layer.variant as VariantOf<'washing machine'>) === 'dishwasher';
  private air = new Bed(this.sampleRate, this.random, 'pink');
  private low = new Bed(this.sampleRate, this.random, 'brown');
  private spray = new Bed(this.sampleRate, this.random, 'pink', 'band');
  private bits = new Bursts(this.sampleRate, 32, this.random);
  private thuds = new Pings(this.sampleRate, 32);
  private turn = 0;
  private mains = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const speed = this.dishes ? lerp(0.35, 0.9, density) : lerp(0.75, 1.2, density);
    this.turn = (this.turn + speed * this.seconds) % 1;
    if (this.dishes) this.rinse(left, right, tone, motion);
    else this.tumble(left, right, tone, motion, density);
    const level = this.dishes ? 0.035 : 0.05;
    for (let i = 0; i < BLOCK; i++) {
      this.mains = (this.mains + 50 / this.sampleRate) % 1;
      const hum = (Math.sin(this.mains * TAU) + Math.sin(this.mains * 2 * TAU) * 0.7) * level;
      left[i]! += hum;
      right[i]! += hum;
    }
    this.bits.render(left, right);
    this.thuds.render(left, right);
  }

  /** Clothes carried up and dropped, with a zip or a button now and then. */
  private tumble(
    left: Float32Array,
    right: Float32Array,
    tone: number,
    motion: number,
    density: number,
  ): void {
    const { random } = this;
    this.low.render(left, right, 150, 0.8, 0.8);
    const turning = 1 + 0.25 * Math.sin(this.turn * TAU);
    this.air.render(left, right, expLerp(420, 2200, tone), 0.6, 0.3 * turning);
    for (let n = this.arrivals(lerp(1.6, 3.6, density)); n > 0; n--) {
      const weight = random.between(0.35, 1);
      this.thuds.strike(random.between(66, 96), weight * 0.4, 0.13, 0, 0.3, 0.006, this.jitter());
      this.bits.strike(
        expLerp(260, 800, tone),
        0.8,
        weight * 0.35,
        0.07,
        random.bipolar() * 0.3,
        this.jitter(),
      );
    }
    for (let n = this.arrivals(motion * 2.4); n > 0; n--) {
      const pan = random.bipolar() * 0.4;
      const pitch = random.between(1900, 3300) * expLerp(0.8, 1.2, tone);
      const time = this.jitter();
      this.thuds.strike(pitch, 0.05, 0.05, pan, 1, 0.0004, time);
      this.bits.strike(pitch * 1.5, 1.6, 0.14, 0.006, pan, time);
    }
  }

  /** Two arms of jets going round, heard as they sweep across the door. */
  private rinse(left: Float32Array, right: Float32Array, tone: number, motion: number): void {
    const { random } = this;
    this.low.render(left, right, 190, 0.8, 0.6);
    const sweep = 0.5 + 0.5 * Math.sin(this.turn * 2 * TAU);
    const level = lerp(0.4, 0.14 + sweep * 0.62, 0.4 + motion * 0.6);
    this.spray.render(left, right, expLerp(700, 2600, tone) * (0.75 + sweep * 0.5), 0.7, level);
    this.air.render(left, right, expLerp(300, 900, tone), 0.7, 0.2);
    for (let n = this.arrivals(3 + sweep * 26); n > 0; n--)
      this.bits.strike(random.between(900, 3600), 1.4, 0.12, 0.012, random.bipolar() * 0.5, this.jitter());
    for (let n = this.arrivals(0.14 * motion); n > 0; n--)
      this.thuds.strike(
        random.between(1500, 2600),
        0.03,
        0.22,
        random.bipolar() * 0.4,
        1,
        0.0005,
        this.jitter(),
      );
  }
}

/** Other old ways to store and send sound. */
export class OldSound extends TextureModel {
  private kind = this.layer.variant as VariantOf<'vinyl'>;
  private hiss = new Bed(this.sampleRate, this.random, 'pink', this.kind === 'tape' ? 'high' : 'band');
  private low = new Bed(this.sampleRate, this.random, 'brown');
  private pops = new Bursts(this.sampleRate, 48, this.random);
  private fade = new Wander(this.random);
  private tuning = new Wander(this.random);
  private strength = new Wander(this.random);
  private whistle = 0;
  private whistleLevel = 0;
  private turn = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const fade = this.fade.step(this.seconds, this.kind === 'radio' ? 1.6 : 5);
    if (this.kind === 'tape') {
      this.hiss.render(
        left,
        right,
        expLerp(1300, 3600, tone),
        0.6,
        lerp(0.35, 0.8, density) * lerp(1, 0.75 + fade * 0.5, motion),
      );
      this.low.render(left, right, 90, 0.7, 0.08);
    } else if (this.kind === 'shellac') {
      this.scratch(left, right, density, tone, motion);
    } else {
      const level = lerp(1, 0.25 + fade * 1.3, 0.2 + motion * 0.7);
      this.hiss.render(
        left,
        right,
        expLerp(900, 2900, tone) * lerp(1, 0.8 + fade * 0.4, motion),
        0.6,
        0.9 * level,
      );
      for (let n = this.arrivals(expLerp(2, 60, density) * (1.4 - fade)); n > 0; n--)
        this.pop(expLerp(900, 3800, this.random.next()) * expLerp(0.75, 1.3, tone), 0.5);
      this.heterodyne(left, right, motion);
    }
    this.pops.render(left, right);
  }

  private pop(pitch: number, level: number): void {
    const size = this.random.next() ** 4;
    this.pops.strike(
      pitch,
      1,
      level * (0.12 + size),
      0.002 + size * 0.008,
      this.random.bipolar() * 0.3,
      this.jitter(),
    );
  }

  /** Seventy-eight turns a minute, with the same scratch coming round on every one. */
  private scratch(
    left: Float32Array,
    right: Float32Array,
    density: number,
    tone: number,
    motion: number,
  ): void {
    const before = this.turn;
    this.turn = (this.turn + this.seconds * 1.3) % 1;
    const swish = 1 + motion * 0.6 * Math.sin(this.turn * TAU);
    this.hiss.render(left, right, expLerp(1200, 3400, tone), 0.5, 0.55 * swish);
    this.low.render(left, right, 80, 0.7, 0.2);
    for (let n = this.arrivals(expLerp(14, 150, density) * swish); n > 0; n--)
      this.pop(expLerp(700, 4200, this.random.next()) * expLerp(0.75, 1.3, tone), 1);
    for (const place of [0.31, 0.36, 0.72])
      if (before < place && this.turn >= place)
        this.pops.strike(1300 * expLerp(0.8, 1.3, tone), 0.8, place === 0.31 ? 1.1 : 0.6, 0.012, 0);
  }

  /** The whistle between two stations. */
  private heterodyne(left: Float32Array, right: Float32Array, motion: number): void {
    const pitch = expLerp(240, 2600, this.tuning.step(this.seconds, 3.5));
    const target = Math.max(0, this.strength.step(this.seconds, 2.6) - 0.62) * motion * 0.3;
    const step = (target - this.whistleLevel) / BLOCK / 4;
    for (let i = 0; i < BLOCK; i++) {
      this.whistleLevel += step;
      this.whistle = (this.whistle + pitch / this.sampleRate) % 1;
      const value = Math.sin(this.whistle * TAU) * this.whistleLevel;
      left[i]! += value;
      right[i]! += value;
    }
  }
}

export class Clocks extends TextureModel {
  private kind = this.layer.variant as VariantOf<'clock'>;
  private clicks = new Bursts(this.sampleRate, 12, this.random);
  private body = new Pings(this.sampleRate, 32);
  private wait = 0;
  private beat = 0;

  render(left: Float32Array, right: Float32Array): void {
    this.wait -= this.seconds;
    if (this.wait <= 0) this.wait += this.tick(this.beat++);
    this.clicks.render(left, right);
    this.body.render(left, right);
  }

  /** Sounds one tick and returns the seconds until the next. */
  private tick(beat: number): number {
    const { density, tone, motion } = this.layer;
    const { random } = this;
    const scale = expLerp(0.72, 1.4, tone);
    const second = beat % 2 === 1;
    const pan = (second ? 1 : -1) * motion * 0.35;
    if (this.kind === 'grandfather') {
      const drop = second ? 0.84 : 1;
      this.clicks.strike(1500 * scale * drop, 1.2, 0.7, 0.014, pan);
      for (const [pitch, level, ring] of [
        [196, 0.34, 0.16],
        [418, 0.4, 0.12],
        [790, 0.2, 0.08],
        [1530, 0.1, 0.05],
      ] as const)
        this.body.strike(pitch * scale * drop, level, ring, pan, 1, 0.0008);
      this.clicks.strike(900 * scale * drop, 1.2, 0.25, 0.012, pan, 0.045);
      return density < 0.35 ? 2 : density < 0.75 ? 1 : 0.5;
    }
    if (this.kind === 'pocket watch') {
      const drop = second ? 0.9 : 1;
      const level = random.between(0.85, 1);
      this.clicks.strike(6400 * scale * drop, 2.2, 0.8 * level, 0.005, pan);
      this.clicks.strike(4700 * scale * drop, 2.2, 0.5 * level, 0.004, pan, 0.011);
      this.body.strike(3150 * scale * drop, 0.1 * level, 0.02, pan, 1, 0.0003);
      return density < 0.35 ? 0.25 : density < 0.75 ? 0.2 : 1 / 6;
    }
    // In time with the music, so it can be played to.
    const often = density < 0.35 ? 2 : density < 0.75 ? 1 : 0.5;
    const accent = motion >= 0.25 && (beat * often) % 4 === 0;
    const pitch = (accent ? 1480 : 1040) * scale;
    this.clicks.strike(pitch * 2.2, 1.4, accent ? 0.6 : 0.4, 0.008, 0);
    this.body.strike(pitch, accent ? 0.5 : 0.36, 0.055, 0, 1, 0.0004);
    this.body.strike(pitch * 2.63, 0.14, 0.03, 0, 1, 0.0004);
    return (60 / this.scene.bpm) * often;
  }
}

export class Hearts extends TextureModel {
  private ultrasound = (this.layer.variant as VariantOf<'heartbeat'>) === 'ultrasound';
  private flow = new Bed(this.sampleRate, this.random, 'pink', this.ultrasound ? 'band' : 'low');
  private low = new Bed(this.sampleRate, this.random, 'brown');
  private thumps = new Pings(this.sampleRate, 16);
  private murmur = new Bursts(this.sampleRate, 8, this.random);
  private beat = 0;
  private period = 1;
  private breath = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const before = this.beat;
    this.beat += this.seconds / this.period;
    const starts = this.beat >= 1 || before === 0;
    if (starts) {
      this.beat %= 1;
      const rate = this.ultrasound ? lerp(115, 165, density) : lerp(50, 105, density);
      this.period = (60 / rate) * (1 + motion * 0.08 * this.random.bipolar());
    }
    if (this.ultrasound) {
      // Blood moving one way, then the valve closing: "wow-wow, wow-wow".
      const push = Math.max(0, Math.sin(this.beat * 2.1 * Math.PI)) ** 1.5;
      const back =
        this.beat > 0.5 ? Math.max(0, Math.sin((this.beat - 0.52) * 2.5 * Math.PI)) ** 2 * 0.55 : 0;
      const level = 0.05 + push + back;
      this.flow.render(left, right, expLerp(260, 760, tone) * (0.6 + level * 0.9), 1.6, level * 1.1);
      this.low.render(left, right, 130, 0.8, 0.3 + push * 1.2);
      return;
    }
    if (starts) {
      const pitch = lerp(52, 84, tone);
      for (const [time, level, scale] of [
        [0, 1, 1],
        [this.period * 0.32, 0.72, 1.35],
      ] as const) {
        this.thumps.strike(pitch * scale, 0.7 * level, 0.14, 0, 0.3, 0.006, time);
        this.murmur.strike(expLerp(150, 420, tone) * scale, 0.9, 1.1 * level, 0.09, 0, time);
      }
    }
    this.breath = (this.breath + this.seconds / 4.2) % 1;
    const breath = Math.sin(this.breath * TAU) ** 2;
    this.flow.render(left, right, expLerp(300, 900, tone), 0.7, 0.03 + breath * 0.13 * (0.4 + motion));
    this.thumps.render(left, right);
    this.murmur.render(left, right);
  }
}

/** A struck shape: how high each part of its sound is, how loud, how long, and how slowly it comes in. */
type Partials = readonly (readonly [ratio: number, amount: number, decay: number, attack: number])[];

const CRYSTAL: Partials = [
  [1, 1, 15, 1.1],
  [2.01, 0.16, 9, 0.8],
  [2.83, 0.05, 6, 0.4],
];
const GONG: Partials = [
  [1, 0.9, 16, 0.02],
  [1.48, 0.6, 14, 0.03],
  [1.79, 0.55, 13, 0.08],
  [2.27, 0.5, 11, 0.2],
  [2.71, 0.45, 9, 0.35],
  [3.36, 0.42, 8, 0.5],
  [4.13, 0.36, 7, 0.6],
  [5.02, 0.3, 6, 0.7],
  [6.21, 0.22, 5, 0.8],
  [7.64, 0.16, 4, 0.8],
];
const TINGSHA: Partials = [
  [1, 1, 8, 0.0006],
  [2.62, 0.34, 4, 0.0005],
  [4.9, 0.12, 2, 0.0004],
];

export class Struck extends TextureModel {
  private kind = this.layer.variant as VariantOf<'bowls'>;
  private partials = new Pings(this.sampleRate, 72);
  private mallet = new Bursts(this.sampleRate, 4, this.random);
  private wait = 0.3;

  render(left: Float32Array, right: Float32Array): void {
    const { density } = this.layer;
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      const slowest = this.kind === 'gong' ? 26 : 17;
      this.wait =
        this.random.between(0.7, 1.4) * expLerp(slowest, this.kind === 'tingsha' ? 3 : 4.5, density);
      this.strike();
    }
    this.partials.render(left, right);
    this.mallet.render(left, right);
  }

  private strike(): void {
    const { tone, motion } = this.layer;
    const level = this.random.between(0.65, 1);
    if (this.kind === 'crystal')
      this.ring(CRYSTAL, this.scaleNote(3, 2), level * 0.34, tone, lerp(0.2, 1.1, motion));
    else if (this.kind === 'gong') {
      this.ring(GONG, this.scaleNote(1, 1) * 1.5, level * 0.17, tone, lerp(0.2, 1.4, motion));
      this.mallet.strike(210, 0.8, 0.5 * level, 0.09, 0);
    } else this.ring(TINGSHA, this.scaleNote(6, 1) * 1.4, level * 0.2, tone, lerp(3, 9, motion));
  }

  private ring(partials: Partials, pitch: number, level: number, tone: number, beating: number): void {
    partials.forEach(([ratio, amount, decay, attack], index) => {
      const loud = level * amount * lerp(0.6, 1.25, tone) ** index;
      this.partials.strike(pitch * ratio, loud, decay, -0.5, 1, attack);
      this.partials.strike(pitch * ratio + beating * (1 + index * 0.3), loud, decay, 0.5, 1, attack);
    });
  }
}

interface Hanging {
  octave: number;
  pieces: number;
  rate: Range;
  partials: Partials;
}

const HANGING: Record<Exclude<VariantOf<'chimes'>, 'sleigh bells'>, Hanging> = {
  bamboo: {
    octave: 4,
    pieces: 6,
    rate: [1.2, 12],
    partials: [
      [1, 1, 0.16, 0.0008],
      [2.78, 0.4, 0.07, 0.0006],
      [0.52, 0.35, 0.1, 0.002],
    ],
  },
  glass: {
    octave: 6,
    pieces: 9,
    rate: [0.8, 15],
    partials: [
      [1, 0.8, 1, 0.0004],
      [2.32, 0.35, 0.5, 0.0004],
      [4.25, 0.16, 0.25, 0.0003],
    ],
  },
};

export class Chiming extends TextureModel {
  private kind = this.layer.variant as VariantOf<'chimes'>;
  private rings = new Pings(this.sampleRate, 140);
  private gust = new Wander(this.random);
  private tuning: number[] = [];
  private wait = 0.1;
  private shake = 0;

  render(left: Float32Array, right: Float32Array): void {
    if (this.kind === 'sleigh bells') this.trot();
    else this.sway(HANGING[this.kind]);
    this.rings.render(left, right);
  }

  private sway({ octave, pieces, rate, partials }: Hanging): void {
    const { density, tone, motion } = this.layer;
    const { random } = this;
    while (this.tuning.length < pieces) this.tuning.push(this.scaleNote(octave, 2));
    const gust = this.gust.step(this.seconds, 2.6) ** (1 + motion * 3) * (1 + motion);
    for (let n = this.arrivals(expLerp(...rate, density) * gust); n > 0; n--) {
      const piece = Math.floor(random.next() * pieces);
      const level = random.between(0.05, 0.2);
      const pan = (piece / (pieces - 1)) * 1.6 - 0.8;
      const time = this.jitter();
      partials.forEach(([ratio, amount, decay, attack], index) => {
        const loud = level * amount * (index === 0 ? 1 : lerp(0.5, 1.4, tone));
        this.rings.strike(this.tuning[piece]! * ratio, loud, decay, pan, 1, attack, time);
      });
    }
  }

  /** A strap of small bells shaken on each half beat of the music. */
  private trot(): void {
    this.wait -= this.seconds;
    if (this.wait > 0) return;
    const { density, tone, motion } = this.layer;
    const { random } = this;
    this.wait += 30 / this.scene.bpm;
    const strong = this.shake++ % 2 === 0;
    const loud = strong ? 1 : lerp(1, 0.4, motion);
    for (let n = Math.round(lerp(7, 18, density)); n > 0; n--) {
      const pitch = expLerp(3600, 8200, random.next()) * expLerp(0.75, 1.25, tone);
      const time = random.next() ** 2 * 0.07;
      this.rings.strike(
        pitch,
        0.05 * loud * random.between(0.4, 1),
        0.2,
        random.bipolar() * 0.6,
        1,
        0.0006,
        time,
      );
    }
  }

  override update(layer: TextureLayer, scene: Scene): void {
    if (scene.root !== this.scene.root || scene.scale !== this.scene.scale) this.tuning = [];
    super.update(layer, scene);
  }
}

const TEMPLE: Partials = [
  [0.5, 0.35, 16, 0.02],
  [1, 1, 20, 0.01],
  [1.83, 0.4, 9, 0.004],
  [2.61, 0.34, 6, 0.003],
  [3.9, 0.2, 3.4, 0.002],
  [5.3, 0.12, 2, 0.002],
];
const CARILLON: Partials = [
  [0.5, 0.35, 3.4, 0.002],
  [1, 0.9, 2.6, 0.001],
  [1.19, 0.4, 2, 0.001],
  [2, 0.8, 1.7, 0.0008],
  [3.01, 0.22, 0.8, 0.0006],
];
const HANDBELL: Partials = [
  [1, 1, 2.4, 0.002],
  [3, 0.34, 1.3, 0.001],
  [5.4, 0.06, 0.5, 0.0008],
];

export class Belfry extends TextureModel {
  private kind = this.layer.variant as VariantOf<'church bells'>;
  private partials = new Pings(this.sampleRate, 140);
  private beam = new Bursts(this.sampleRate, 4, this.random);
  private bells: number[] = [];
  private position = 3;
  private left = 0;
  private wait = 0.2;

  render(left: Float32Array, right: Float32Array): void {
    this.wait -= this.seconds;
    if (this.wait <= 0) this.wait += this.kind === 'temple' ? this.toll() : this.play();
    this.partials.render(left, right);
    this.beam.render(left, right);
  }

  private ring(partials: Partials, pitch: number, level: number, pan: number, beating = 0): void {
    const { tone } = this.layer;
    partials.forEach(([ratio, amount, decay, attack], index) => {
      const loud = level * amount * (index < 2 ? 1 : lerp(0.4, 1.3, tone));
      this.partials.strike(pitch * ratio, loud, decay, pan, 1, attack);
      if (beating > 0) this.partials.strike(pitch * ratio + beating, loud * 0.7, decay, -pan, 1, attack);
    });
  }

  /** A log swung against a bell as tall as a person. */
  private toll(): number {
    const { density, motion } = this.layer;
    const { random } = this;
    const level = random.between(0.85, 1);
    const pitch = this.scaleNote(2, 1);
    this.ring(TEMPLE, this.bells[0] ?? pitch, level * 0.2, 0.25, lerp(0.4, 1.8, motion));
    this.bells[0] ??= pitch;
    this.beam.strike(170, 0.8, 0.6 * level, 0.06, 0);
    return expLerp(24, 5, density) * random.between(0.9, 1.1);
  }

  /** A tune that wanders to a bell nearby, in phrases. */
  private play(): number {
    const { density, motion } = this.layer;
    const { random } = this;
    const handbells = this.kind === 'handbells';
    if (this.bells.length === 0) {
      const notes = new Set<number>();
      for (let tries = 0; notes.size < 9 && tries < 200; tries++)
        notes.add(this.scaleNote(handbells ? 5 : 4, 2));
      this.bells = [...notes].sort((a, b) => a - b);
    }
    if (this.left <= 0) this.left = 6 + Math.floor(random.next() * 8);
    const last = this.bells.length - 1;
    const step = random.pick(motion > 0.6 ? [-3, -2, -1, 1, 2, 3] : [-1, -1, 1, 1, 2, -2]);
    this.position = Math.abs(this.position + step);
    if (this.position > last) this.position = last * 2 - this.position;
    const level = random.between(0.75, 1) * (handbells ? 0.2 : 0.14);
    const pan = (this.position / last) * 1.2 - 0.6;
    this.ring(handbells ? HANDBELL : CARILLON, this.bells[this.position]!, level, pan);
    const beat = expLerp(0.95, 0.17, density);
    this.left--;
    if (this.left <= 0) return beat * 4;
    return beat * random.pick([1, 1, 1, 2]);
  }

  override update(layer: TextureLayer, scene: Scene): void {
    if (scene.root !== this.scene.root || scene.scale !== this.scene.scale) this.bells = [];
    super.update(layer, scene);
  }
}
