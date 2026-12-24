import type { VariantOf } from '../../variants.ts';
import { Calls, type Contour } from '../animals.ts';
import { BLOCK, Bursts, clamp, expLerp, lerp, Pings, Sweep, TAU, Wander } from '../primitives.ts';
import { TextureModel } from '../texture-model.ts';
import { Bed } from './bed.ts';

const FLAT: Contour = [
  [0, 0.97],
  [0.2, 1],
  [1, 0.99],
];
const UP: Contour = [
  [0, 0.85],
  [1, 1.12],
];
const DOWN: Contour = [
  [0, 1.12],
  [1, 0.86],
];
const ARCH: Contour = [
  [0, 0.88],
  [0.45, 1.12],
  [1, 0.92],
];
const COO: Contour = [
  [0, 0.9],
  [0.3, 1.02],
  [1, 0.94],
];

const FLUTE = [1, 0.12, 0.04];
const HOLLOW = [1, 0.22, 0.05];

/** One kind of bird, with a couple of others of its kind further off. */
export class OneBird extends TextureModel {
  private calls = new Calls(this.sampleRate, 64, this.random);
  private pings = new Pings(this.sampleRate, 72);
  private taps = new Bursts(this.sampleRate, 32, this.random);
  private kind = this.layer.variant as VariantOf<'birds'>;
  private birds = Array.from({ length: this.kind === 'sparrows' ? 9 : 3 }, (_, index) => ({
    wait: 0.2 + index * this.random.between(1.2, 3),
    pan: index === 0 ? this.random.bipolar() * 0.4 : this.random.bipolar() * 0.95,
    pitch: this.random.between(0.93, 1.08),
    level: index === 0 ? 1 : this.random.between(0.25, 0.65),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { random } = this;
    const count = Math.max(1, Math.round(this.birds.length * lerp(0.3, 1, density)));
    const gap = this.kind === 'sparrows' ? expLerp(5, 0.5, density) : expLerp(13, 1.8, density);
    for (const bird of this.birds.slice(0, count)) {
      bird.wait -= this.seconds;
      if (bird.wait > 0) continue;
      bird.wait = this.sing(bird, bird.pitch * expLerp(0.8, 1.25, tone)) + 0.4 + random.wait(gap);
      if (random.next() < motion * 0.4) bird.pan = random.bipolar() * 0.95;
    }
    this.calls.render(left, right);
    this.pings.render(left, right);
    this.taps.render(left, right);
  }

  /** Schedules one phrase and returns how long it lasts. */
  private sing(bird: { pan: number; level: number }, scale: number): number {
    const { random } = this;
    let time = 0;
    const note = (
      pitch: number,
      length: number,
      gap: number,
      contour: Contour,
      rest: {
        partials?: readonly number[];
        breath?: number;
        level?: number;
        vibrato?: number;
        rough?: number;
      } = {},
    ) => {
      const { partials = FLUTE, breath = 0.04, level = 0.3, vibrato, rough } = rest;
      this.calls.start({
        pitch: pitch * scale,
        length,
        level: level * bird.level,
        pan: bird.pan,
        contour,
        partials,
        breath,
        vibrato,
        rough,
        attack: 0.2,
        release: 0.4,
        delay: time,
      });
      time += length + gap;
    };
    switch (this.kind) {
      case 'blackbird': {
        // Slow, mellow whistles, and a hurried squeak at the end as if embarrassed.
        const count = 3 + Math.floor(random.next() * 4);
        for (let n = 0; n < count; n++)
          note(
            random.pick([1650, 1850, 2080, 2200, 2470, 2780]),
            random.between(0.12, 0.36),
            random.between(0.02, 0.09),
            random.pick([FLAT, UP, DOWN, ARCH]),
            { vibrato: random.next() < 0.3 ? 0.02 : 0 },
          );
        for (let n = 0; n < 5; n++)
          note(random.between(4200, 6400), 0.05, 0.015, random.pick([UP, DOWN]), { level: 0.08 });
        return time;
      }
      case 'doves': {
        const times = 2 + Math.floor(random.next() * 3);
        for (let n = 0; n < times; n++) {
          const coo = { partials: HOLLOW, breath: 0.22 };
          note(455, 0.32, 0.08, COO, { ...coo, level: 0.26 });
          note(505, 0.62, 0.1, COO, { ...coo, level: 0.36 });
          note(470, 0.46, 0.22, COO, { ...coo, level: 0.3 });
          note(455, 0.24, 0.12, COO, { ...coo, level: 0.24 });
          note(450, 0.3, 0.42, COO, { ...coo, level: 0.24 });
        }
        return time;
      }
      case 'cuckoo': {
        const times = 3 + Math.floor(random.next() * 7);
        for (let n = 0; n < times; n++) {
          note(668, 0.17, 0.12, DOWN, { partials: HOLLOW, breath: 0.12, level: 0.36 });
          note(540, 0.3, 0.62, FLAT, { partials: HOLLOW, breath: 0.12, level: 0.32 });
        }
        return time;
      }
      case 'sparrows': {
        const chirps = 1 + Math.floor(random.next() * 5);
        const pitch = random.between(2900, 4300) * scale;
        for (let n = 0; n < chirps; n++) {
          const start = pitch * random.between(0.95, 1.08);
          this.pings.strike(start * 1.25, 0.2 * bird.level, 0.07, bird.pan, 0.001, 0.004, time);
          this.pings.strike(start * 0.82, 0.24 * bird.level, 0.1, bird.pan, 60, 0.008, time + 0.03);
          time += random.between(0.12, 0.3);
        }
        return time;
      }
      case 'woodpecker': {
        const taps = 11 + Math.floor(random.next() * 9);
        for (let n = 0; n < taps; n++) {
          const part = n / taps;
          const level = bird.level * (part < 0.15 ? 0.6 + part * 2.6 : 1 - part * 0.7);
          for (const [pitch, amount, ring] of [
            [610, 0.34, 0.05],
            [1130, 0.22, 0.035],
            [1890, 0.1, 0.02],
          ] as const)
            this.pings.strike(pitch * scale, amount * level, ring, bird.pan, 0.6, 0.0005, time);
          this.taps.strike(2400 * scale, 1, 0.3 * level, 0.006, bird.pan, time);
          time += lerp(0.056, 0.042, part);
        }
        return time;
      }
    }
  }
}

/** Insects that do not chirp: one long even trill, or a rasped two-part answer. */
export class Trills extends TextureModel {
  private singers = Array.from({ length: 6 }, (_, index) => ({
    pan: ((index % 2 ? 1 : -1) * (index + 1)) / 6.6,
    distance: this.random.between(0.35, 1),
    pitch: this.random.next(),
    phase: this.random.next(),
    pulse: this.random.next(),
    clock: this.random.next() * 1.4,
    cycle: this.random.between(0.95, 1.4),
    syllables: 2 + Math.floor(this.random.next() * 2),
    filter: new Sweep(this.sampleRate),
    chorus: new Wander(this.random),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const rasps = (this.layer.variant as VariantOf<'crickets'>) === 'katydids';
    const active = 2 + Math.round(density * 4);
    for (const singer of this.singers.slice(0, active)) {
      const chorus = lerp(0.8, singer.chorus.step(this.seconds, 7) * 1.4, motion * 0.8);
      const gainLeft = Math.cos(((singer.pan + 1) * Math.PI) / 4) * singer.distance * chorus * 0.24;
      const gainRight = Math.sin(((singer.pan + 1) * Math.PI) / 4) * singer.distance * chorus * 0.24;
      const pitch =
        (rasps ? lerp(4300, 7200, singer.pitch) : lerp(2650, 3250, singer.pitch)) * lerp(0.8, 1.2, tone);
      const step = pitch / this.sampleRate;
      const pulse = (rasps ? 115 : 46 + singer.pitch * 9) / this.sampleRate;
      if (rasps) singer.filter.tune(pitch, 4);
      const speed = lerp(0.65, 1.2, density) / this.sampleRate;
      for (let i = 0; i < BLOCK; i++) {
        singer.pulse = (singer.pulse + pulse) % 1;
        let value: number;
        if (rasps) {
          singer.clock = (singer.clock + speed) % singer.cycle;
          const syllable = singer.clock / 0.17;
          const open = syllable < singer.syllables ? Math.sin((syllable % 1) * Math.PI) ** 0.5 : 0;
          singer.filter.process(this.random.bipolar() * (1 - singer.pulse) ** 2 * open);
          value = singer.filter.band * 5;
        } else {
          singer.phase = (singer.phase + step) % 1;
          value = Math.sin(singer.phase * TAU) * Math.sin(singer.pulse * Math.PI) ** 2;
        }
        left[i]! += value * gainLeft;
        right[i]! += value * gainRight;
      }
    }
  }
}

/** Cicadas that throb without a pause. */
export class SteadyCicadas extends TextureModel {
  private trees = Array.from({ length: 5 }, (_, index) => ({
    pan: -0.8 + index * 0.4,
    pitch: this.random.between(3100, 5200),
    rattle: this.random.between(140, 210),
    throb: this.random.between(5, 7.5),
    beat: this.random.next(),
    phase: this.random.next(),
    drift: new Wander(this.random),
    filter: new Sweep(this.sampleRate),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    for (const tree of this.trees.slice(0, 2 + Math.round(density * 3))) {
      tree.filter.tune(tree.pitch * expLerp(0.7, 1.4, tone), 6);
      tree.phase = (tree.phase + tree.throb * this.seconds) % 1;
      const throb = 1 - (0.25 + motion * 0.45) * (0.5 + 0.5 * Math.sin(tree.phase * TAU));
      const level = throb * lerp(1, 0.6 + tree.drift.step(this.seconds, 9) * 0.6, motion) * 1.3;
      const gainLeft = Math.cos(((tree.pan + 1) * Math.PI) / 4) * level;
      const gainRight = Math.sin(((tree.pan + 1) * Math.PI) / 4) * level;
      for (let i = 0; i < BLOCK; i++) {
        tree.beat = (tree.beat + tree.rattle / this.sampleRate) % 1;
        tree.filter.process(this.random.bipolar() * (1 - tree.beat) ** 2);
        left[i]! += tree.filter.band * gainLeft;
        right[i]! += tree.filter.band * gainRight;
      }
    }
  }
}

/** The cicadas of late summer dusk: a run of bell-like notes that falls and slows. */
export class EveningCicadas extends TextureModel {
  private notes = new Pings(this.sampleRate, 120);
  private singers = [0, 1, 2, 3].map((index) => ({
    wait: 0.2 + index * this.random.between(1.2, 2.6),
    pan: [-0.3, 0.6, -0.8, 0.2][index]!,
    pitch: this.random.between(3700, 4300),
    level: [1, 0.6, 0.45, 0.35][index]!,
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { random } = this;
    for (const singer of this.singers.slice(0, 1 + Math.round(density * 3))) {
      singer.wait -= this.seconds;
      if (singer.wait > 0) continue;
      const count = 14 + Math.floor(random.next() * 12);
      let time = 0;
      for (let n = 0; n < count; n++) {
        const part = n / count;
        const pitch = singer.pitch * expLerp(0.75, 1.3, tone) * (1 - part * (0.08 + motion * 0.12));
        const level = 0.22 * singer.level * Math.sin((part * 0.86 + 0.12) * Math.PI);
        this.notes.strike(pitch, level, 0.15, singer.pan, 0.6, 0.014, time);
        this.notes.strike(pitch * 1.31, level * 0.4, 0.1, singer.pan, 0.6, 0.012, time);
        time += lerp(0.085, 0.16, part);
      }
      singer.wait = time + 0.8 + random.wait(expLerp(11, 1.6, density));
    }
    this.notes.render(left, right);
  }
}

const LONE_HOWL: Contour = [
  [0, 0.5],
  [0.1, 0.92],
  [0.22, 1.06],
  [0.6, 1],
  [0.8, 0.9],
  [1, 0.55],
];
const YIP: Contour = [
  [0, 0.8],
  [0.4, 1.4],
  [1, 0.9],
];
const WAIL: Contour = [
  [0, 0.7],
  [0.15, 1.2],
  [0.4, 0.95],
  [0.65, 1.3],
  [0.85, 1.05],
  [1, 0.8],
];
const BARK: Contour = [
  [0, 0.85],
  [0.25, 1.2],
  [1, 0.6],
];
const THROAT = [1, 0.55, 0.36, 0.2, 0.1, 0.05];
const SNARL = [0.6, 1, 0.9, 0.7, 0.5, 0.35, 0.22, 0.12];

export class Canines extends TextureModel {
  private calls = new Calls(this.sampleRate, 48, this.random);
  private wait = 0.3;

  render(left: Float32Array, right: Float32Array): void {
    this.wait -= this.seconds;
    if (this.wait <= 0) this.wait = this.call(this.layer.variant as VariantOf<'wolves'>);
    this.calls.render(left, right);
  }

  private call(kind: VariantOf<'wolves'>): number {
    const { density, tone, motion } = this.layer;
    const { random } = this;
    const scale = expLerp(0.78, 1.28, tone);
    const voice = { attack: 0.18, release: 0.4 };
    if (kind === 'lone') {
      const length = random.between(4.5, 7.5);
      this.calls.start({
        ...voice,
        pitch: random.between(370, 480) * scale,
        length,
        level: 0.34,
        pan: random.bipolar() * 0.35,
        contour: LONE_HOWL,
        partials: THROAT,
        breath: 0.1,
        vibrato: 0.003 + motion * 0.012,
      });
      return length + 1 + random.wait(expLerp(18, 2.5, density));
    }
    if (kind === 'coyotes') {
      let last = 0;
      for (let animal = 0; animal < 2 + Math.round(density * 2); animal++) {
        const pan = random.bipolar() * 0.8;
        const pitch = random.between(620, 900) * scale;
        const level = random.between(0.14, 0.28);
        let time = animal * random.between(0.2, 0.9);
        for (let n = 3 + Math.floor(random.next() * 6); n > 0; n--) {
          const length = random.between(0.09, 0.2);
          this.calls.start({
            ...voice,
            pitch: pitch * random.between(0.85, 1.25),
            length,
            level,
            pan,
            contour: YIP,
            partials: THROAT,
            breath: 0.2,
            rough: 0.25,
            delay: time,
          });
          time += length + random.between(0.03, 0.14);
        }
        const length = random.between(1.1, 2.4);
        this.calls.start({
          ...voice,
          pitch: pitch * 1.15,
          length,
          level,
          pan,
          contour: WAIL,
          partials: THROAT,
          breath: 0.12,
          vibrato: 0.01 + motion * 0.03,
          delay: time,
        });
        last = Math.max(last, time + length);
      }
      return last + 1 + random.wait(expLerp(20, 2.5, density));
    }
    const pan = random.bipolar() * 0.9;
    const pitch = expLerp(270, 560, random.next()) * scale;
    const level = random.between(0.12, 0.3);
    let time = 0;
    for (let n = 1 + Math.floor(random.next() * 5); n > 0; n--) {
      const length = random.between(0.11, 0.19);
      this.calls.start({
        pitch: pitch * random.between(0.95, 1.05),
        length,
        level,
        pan,
        contour: BARK,
        partials: SNARL,
        breath: 0.7,
        rough: 0.7,
        attack: 0.08,
        release: 0.6,
        delay: time,
      });
      time += length + random.between(0.16, 0.5 + motion * 0.4);
    }
    return time + 0.4 + random.wait(expLerp(12, 1.2, density));
  }
}

const MOAN: Contour = [
  [0, 1.04],
  [0.2, 1],
  [0.75, 0.97],
  [1, 0.82],
];
const PULSED: readonly Contour[] = [
  [
    [0, 0.8],
    [0.3, 0.86],
    [0.34, 1.35],
    [0.8, 1.42],
    [1, 1.1],
  ],
  [
    [0, 1.3],
    [0.45, 1.2],
    [0.5, 0.8],
    [1, 0.76],
  ],
  [
    [0, 0.9],
    [0.6, 1],
    [0.72, 1.7],
    [1, 1.75],
  ],
];
const WHISTLES: readonly Contour[] = [
  [
    [0, 0.6],
    [0.5, 1.4],
    [1, 0.7],
  ],
  [
    [0, 0.7],
    [0.25, 1.3],
    [0.5, 0.75],
    [0.75, 1.35],
    [1, 0.8],
  ],
  [
    [0, 0.6],
    [0.8, 1.5],
    [1, 1.45],
  ],
];

/** Other voices in the sea, each with its echo from below. */
export class SeaCalls extends TextureModel {
  private water = new Bed(this.sampleRate, this.random, 'brown');
  private calls = new Calls(this.sampleRate, 24, this.random);
  private clicks = new Bursts(this.sampleRate, 64, this.random);
  private animals = [0, 1, 2].map((index) => ({
    wait: 0.2 + index * this.random.between(1.5, 3),
    pan: [-0.3, 0.55, 0][index]!,
    level: [1, 0.6, 0.4][index]!,
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density } = this.layer;
    const { random } = this;
    const kind = this.layer.variant as VariantOf<'whales'>;
    this.water.render(left, right, 170, 0.7, kind === 'blue' ? 0.22 : 0.1);
    const count = kind === 'blue' ? 1 + Math.round(density) : 1 + Math.round(density * 2);
    for (const animal of this.animals.slice(0, count)) {
      animal.wait -= this.seconds;
      if (animal.wait > 0) continue;
      const gap = kind === 'blue' ? expLerp(9, 0.8, density) : expLerp(9, 0.9, density);
      animal.wait = this.call(kind, animal) + 0.3 + random.wait(gap);
      animal.pan = clamp(animal.pan + random.bipolar() * 0.4 * this.layer.motion, -0.9, 0.9);
    }
    this.calls.render(left, right);
    this.clicks.render(left, right);
  }

  private call(kind: VariantOf<'whales'>, { pan, level }: { pan: number; level: number }): number {
    const { tone, motion } = this.layer;
    const { random } = this;
    const scale = expLerp(0.72, 1.4, tone);
    const start = (call: Omit<Parameters<Calls['start']>[0], 'pan'>, echo: number) => {
      this.calls.start({ ...call, pan });
      this.calls.start({ ...call, level: call.level * 0.3, pan: -pan, delay: (call.delay ?? 0) + echo });
    };
    if (kind === 'blue') {
      const length = random.between(7, 13);
      start(
        {
          // Its real voice is below what speakers can play, so this is an octave or two up.
          pitch: random.between(52, 78) * scale,
          length,
          level: 0.34 * level,
          contour: MOAN,
          partials: [1, 0.7, 0.5, 0.3, 0.16],
          rough: random.next() < 0.5 ? 0.5 : 0,
          vibrato: motion * 0.01,
          attack: 0.2,
          release: 0.35,
        },
        1.4,
      );
      return length;
    }
    if (kind === 'orcas') {
      let time = 0;
      for (let n = 1 + Math.floor(random.next() * 3); n > 0; n--) {
        const length = random.between(0.5, 1.3);
        start(
          {
            pitch: random.between(700, 1250) * scale,
            length,
            level: 0.17 * level,
            contour: random.pick(PULSED),
            partials: [0.7, 1, 0.8, 0.5, 0.35, 0.2],
            breath: 0.1,
            rough: 0.3,
            vibrato: motion * 0.015,
            attack: 0.08,
            release: 0.2,
            delay: time,
          },
          0.45,
        );
        time += length + random.between(0.1, 0.5);
      }
      return time;
    }
    if (random.next() < 0.45) {
      // Clicks to see by, quicker as it gets closer.
      const count = 14 + Math.floor(random.next() * 22);
      let time = 0;
      for (let n = 0; n < count; n++) {
        this.clicks.strike(7200 * scale, 1.2, 0.5 * level, 0.004, pan, time);
        time += lerp(0.075, 0.014, n / count);
      }
      return time;
    }
    const length = random.between(0.5, 1.2);
    start(
      {
        pitch: random.between(4200, 7600) * scale,
        length,
        level: 0.16 * level,
        contour: random.pick(WHISTLES),
        partials: [1, 0.08],
        attack: 0.15,
        release: 0.25,
      },
      0.3,
    );
    return length;
  }
}

const PURRS: Record<
  VariantOf<'purr'>,
  { flutter: number; breath: readonly [number, number]; colour: readonly [number, number]; edge: number }
> = {
  kitten: { flutter: 34, breath: [2.3, 1.3], colour: [380, 1500], edge: 9 },
  'big cat': { flutter: 17, breath: [5, 3], colour: [80, 330], edge: 5 },
};

export class PurrOf extends TextureModel {
  private kind = PURRS[this.layer.variant as VariantOf<'purr'>];
  private chest = new Bed(this.sampleRate, this.random, 'brown');
  private throat = new Bed(this.sampleRate, this.random, 'pink');
  private near = new Float32Array(BLOCK);
  private far = new Float32Array(BLOCK);
  private breath = 0;
  private pulse = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { kind, near, far } = this;
    this.breath = (this.breath + this.seconds / lerp(...kind.breath, density)) % 1;
    const inhale = this.breath < 0.44;
    const part = inhale ? this.breath / 0.44 : (this.breath - 0.5) / 0.5;
    const level = part < 0 ? 0 : Math.sin(clamp(part, 0, 1) * Math.PI) ** 0.5 * (inhale ? 0.65 : 1);
    const colour = expLerp(...kind.colour, tone) * (inhale ? 1.3 : 1);
    near.fill(0);
    far.fill(0);
    this.chest.render(near, far, colour * 0.8, 0.9, level * 2.4);
    this.throat.render(near, far, colour, 0.9, level * 2.2);
    const rate = kind.flutter * (inhale ? 1.12 : 1) * (1 + motion * 0.06 * this.random.bipolar());
    for (let i = 0; i < BLOCK; i++) {
      this.pulse = (this.pulse + rate / this.sampleRate) % 1;
      const flutter = Math.exp(-this.pulse * kind.edge) * Math.min(1, this.pulse * 40);
      left[i]! += near[i]! * flutter;
      right[i]! += (near[i]! * 0.7 + far[i]! * 0.3) * flutter;
    }
  }
}
