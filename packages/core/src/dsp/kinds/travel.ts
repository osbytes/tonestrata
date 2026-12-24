import type { VariantOf } from '../../variants.ts';
import { Calls, type Contour } from '../animals.ts';
import {
  BLOCK,
  Bursts,
  clamp,
  expLerp,
  lerp,
  OnePole,
  Pings,
  Saw,
  Sweep,
  TAU,
  Wander,
} from '../primitives.ts';
import { TextureModel } from '../texture-model.ts';
import { Bed } from './bed.ts';

type Range = readonly [low: number, high: number];

/** First and second vocal-tract resonances of a few vowels. */
const VOWELS = [
  [730, 1090],
  [530, 1840],
  [390, 1990],
  [570, 840],
  [440, 1020],
  [640, 1190],
] as const;

interface Company {
  /** Fewest and most people. */
  people: Range;
  /** Two ranges, as every second person is a different build. */
  pitches: readonly [Range, Range];
  /** Size of the throat: children's vowels sit higher. */
  throat: number;
  /** How far a voice moves up and down as it talks. */
  liveliness: number;
  /** Share of the time each person is talking. */
  talking: number;
  breath: number;
  /** How bright the room lets them be, from dark to bright tone. */
  distance: Range;
  room: number;
  /** Cutlery and glasses a second. */
  clinks: Range;
  /** Chance that a syllable is called out. */
  shouts: number;
}

const COMPANIES: Record<VariantOf<'cafe'>, Company> = {
  restaurant: {
    people: [3, 7],
    pitches: [
      [95, 135],
      [165, 225],
    ],
    throat: 1,
    liveliness: 0.35,
    talking: 0.55,
    breath: 0.12,
    distance: [700, 4200],
    room: 0.22,
    clinks: [0.8, 9],
    shouts: 0,
  },
  crowd: {
    people: [9, 16],
    pitches: [
      [90, 150],
      [160, 250],
    ],
    throat: 1,
    liveliness: 0.5,
    talking: 0.85,
    breath: 0.2,
    distance: [450, 2400],
    room: 0.5,
    clinks: [0, 0],
    shouts: 0.012,
  },
  whispers: {
    people: [1, 5],
    pitches: [
      [100, 130],
      [170, 210],
    ],
    throat: 1.25,
    liveliness: 0.2,
    talking: 0.45,
    breath: 1,
    distance: [2200, 9000],
    room: 0.06,
    clinks: [0, 0],
    shouts: 0,
  },
  playground: {
    people: [4, 11],
    pitches: [
      [250, 340],
      [310, 430],
    ],
    throat: 1.28,
    liveliness: 0.9,
    talking: 0.5,
    breath: 0.16,
    distance: [1100, 5200],
    room: 0.1,
    clinks: [0, 0],
    shouts: 0.1,
  },
};

export class Voices extends TextureModel {
  private company = COMPANIES[this.layer.variant as VariantOf<'cafe'>];
  private talkers = Array.from({ length: this.company.people[1] }, (_, index) => ({
    voice: new Saw(this.random.next()),
    pitch: this.random.between(...this.company.pitches[index % 2]!),
    contour: new Wander(this.random),
    low: new Sweep(this.sampleRate),
    high: new Sweep(this.sampleRate),
    first: 500,
    second: 1200,
    vowel: this.random.pick(VOWELS),
    syllable: this.random.next(),
    length: 0.2,
    shout: 1,
    talking: this.random.next() < this.company.talking,
    left: this.random.between(0.5, 4),
    level: 0,
    pan: this.random.bipolar() * 0.95,
    distance: this.random.between(0.35, 1),
  }));
  private room = new Bed(this.sampleRate, this.random, 'brown');
  private wall = [new OnePole(this.sampleRate, 2600), new OnePole(this.sampleRate, 2600)] as const;
  private clinks = new Pings(this.sampleRate, 48);
  private near = new Float32Array(BLOCK);
  private far = new Float32Array(BLOCK);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { company, random, near, far } = this;
    near.fill(0);
    far.fill(0);
    const count = Math.round(lerp(...company.people, density));
    for (const talker of this.talkers.slice(0, count)) {
      talker.left -= this.seconds;
      if (talker.left <= 0) {
        talker.talking = !talker.talking;
        const length = random.between(1.2, 4.5);
        talker.left = talker.talking ? length : (length * (1 - company.talking)) / company.talking;
      }
      talker.syllable += this.seconds / talker.length;
      if (talker.syllable >= 1) {
        talker.syllable = 0;
        talker.shout = random.next() < company.shouts * (0.5 + motion) ? random.between(1.4, 1.9) : 1;
        talker.length = random.between(0.11, 0.28) * talker.shout ** 1.5;
        talker.vowel = random.pick(VOWELS);
      }
      talker.first += (talker.vowel[0] * company.throat - talker.first) * 0.08;
      talker.second += (talker.vowel[1] * company.throat - talker.second) * 0.08;
      talker.low.tune(talker.first, 6);
      talker.high.tune(talker.second, 8);
      const envelope = talker.talking ? Math.sin(talker.syllable * Math.PI) ** 0.7 * talker.shout : 0;
      const step = (envelope * talker.distance - talker.level) / BLOCK / 5;
      const contour = talker.contour.step(this.seconds, 0.45) - 0.5;
      const pitch = (talker.pitch * talker.shout * (1 + company.liveliness * contour)) / this.sampleRate;
      const gainLeft = Math.cos(((talker.pan + 1) * Math.PI) / 4) * 0.3;
      const gainRight = Math.sin(((talker.pan + 1) * Math.PI) / 4) * 0.3;
      for (let i = 0; i < BLOCK; i++) {
        talker.level += step;
        const source = talker.voice.next(pitch) * (1 - company.breath) + random.bipolar() * company.breath;
        talker.low.process(source);
        talker.high.process(source);
        const value = (talker.low.band + talker.high.band * (0.55 + company.breath)) * talker.level;
        near[i]! += value * gainLeft;
        far[i]! += value * gainRight;
      }
    }
    const cutoff = expLerp(...company.distance, tone);
    this.wall[0].tune(cutoff);
    this.wall[1].tune(cutoff);
    for (let i = 0; i < BLOCK; i++) {
      left[i]! += this.wall[0].low(near[i]!);
      right[i]! += this.wall[1].low(far[i]!);
    }
    this.room.render(left, right, 420, 0.7, company.room);
    if (company.clinks[1] > 0) {
      for (let n = this.arrivals(expLerp(...company.clinks, density)); n > 0; n--) this.clink(tone);
      this.clinks.render(left, right);
    }
  }

  /** A fork on a plate, or two glasses meeting. */
  private clink(tone: number): void {
    const { random } = this;
    const glass = random.next() < 0.3;
    const pitch = (glass ? random.between(2300, 4200) : random.between(1200, 2900)) * lerp(0.85, 1.15, tone);
    const pan = random.bipolar() * 0.9;
    const level = random.between(0.02, 0.11);
    const ring = glass ? random.between(0.3, 0.7) : random.between(0.05, 0.16);
    const time = this.jitter();
    this.clinks.strike(pitch, level, ring, pan, 1, 0.0004, time);
    this.clinks.strike(pitch * (glass ? 2.32 : 1.72), level * 0.6, ring * 0.7, pan, 1, 0.0004, time);
    this.clinks.strike(pitch * (glass ? 4.2 : 3.13), level * 0.35, ring * 0.5, pan, 1, 0.0003, time);
  }
}

interface Road {
  /** The hum of everything too far off to hear on its own. */
  far: number;
  tyres: number;
  /** Seconds a car takes to go by. */
  pass: Range;
  /** Average seconds between cars, for each lane. */
  gap: Range;
  /** Brightness of a car as it passes, dark to bright, in Hz. */
  colour: Range;
  spray: number;
  engine: number;
  horns: Range | undefined;
}

const ROADS: Record<VariantOf<'traffic'>, Road> = {
  motorway: {
    far: 0.5,
    tyres: 0.42,
    pass: [2.2, 4.4],
    gap: [6, 0.35],
    colour: [900, 3400],
    spray: 0.05,
    engine: 0.03,
    horns: undefined,
  },
  'wet road': {
    far: 0.22,
    tyres: 0.05,
    pass: [3.5, 7],
    gap: [14, 1.6],
    colour: [2200, 9000],
    spray: 0.6,
    engine: 0.02,
    horns: undefined,
  },
  horns: {
    far: 0.5,
    tyres: 0.1,
    pass: [5, 10],
    gap: [10, 1.4],
    colour: [600, 2600],
    spray: 0.03,
    engine: 0.12,
    horns: [0.03, 0.42],
  },
};
const STEADY: Contour = [
  [0, 1],
  [1, 1],
];

export class Roads extends TextureModel {
  private road = ROADS[this.layer.variant as VariantOf<'traffic'>];
  private far = new Bed(this.sampleRate, this.random, 'brown', 'low', 40);
  private tyres = new Bed(this.sampleRate, this.random, 'pink', 'band');
  private hum = new Wander(this.random);
  private lanes = Array.from({ length: 5 }, (_, index) => ({
    wait: index * this.random.between(0.3, 1.6),
    age: 0,
    length: 0,
    direction: index % 2 ? 1 : -1,
    level: 0,
    pitch: 70,
    engine: new Saw(this.random.next()),
    roar: new Bed(this.sampleRate, this.random, 'pink'),
    spray: new Bed(this.sampleRate, this.random, 'pink', 'high'),
  }));
  private near = new Float32Array(BLOCK);
  private away = new Float32Array(BLOCK);
  private horns = new Calls(this.sampleRate, 12, this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { road, random, near, away } = this;
    const hum = lerp(1, 0.6 + this.hum.step(this.seconds, 4) * 0.8, motion);
    this.far.render(left, right, 210, 0.7, road.far * hum);
    this.tyres.render(left, right, expLerp(500, 1500, tone), 0.5, road.tyres * hum * lerp(0.4, 1.3, density));
    for (const lane of this.lanes) {
      if (lane.length === 0) {
        lane.wait -= this.seconds;
        if (lane.wait > 0) continue;
        lane.age = 0;
        lane.length = random.between(...road.pass) * lerp(1.25, 0.75, motion);
        lane.level = random.between(0.4, 1);
        lane.pitch = random.between(50, 95);
      }
      lane.age += this.seconds;
      const position = lane.age / lane.length;
      if (position >= 1) {
        lane.length = 0;
        lane.wait = random.wait(expLerp(...road.gap, density));
        continue;
      }
      const offset = (position - 0.5) * 2;
      const nearness = Math.max(0, Math.exp(-offset * offset * 7) - 0.0009);
      const pan = clamp(offset * 1.4, -1, 1) * lane.direction;
      const doppler = 1 - 0.06 * Math.tanh(offset * 5);
      const colour = expLerp(220, expLerp(...road.colour, tone), nearness) * doppler;
      const gain = nearness * lane.level;
      near.fill(0);
      away.fill(0);
      lane.roar.render(near, away, colour, 0.7, gain * 0.8);
      lane.spray.render(near, away, 2800 * doppler, 0.6, gain * road.spray * (0.5 + tone));
      const gainLeft = Math.cos(((pan + 1) * Math.PI) / 4);
      const gainRight = Math.sin(((pan + 1) * Math.PI) / 4);
      for (let i = 0; i < BLOCK; i++) {
        const engine = lane.engine.next((lane.pitch * doppler) / this.sampleRate) * road.engine * gain;
        left[i]! += (near[i]! + engine) * gainLeft;
        right[i]! += (away[i]! + engine) * gainRight;
      }
    }
    if (road.horns) {
      for (let n = this.arrivals(expLerp(...road.horns, density)); n > 0; n--) this.sound(tone);
      this.horns.render(left, right);
    }
  }

  /** A car horn is two notes at once. */
  private sound(tone: number): void {
    const { random } = this;
    const pan = random.bipolar() * 0.9;
    const pitch = random.pick([330, 349, 370, 392, 415]);
    const level = random.between(0.02, 0.09);
    let time = 0;
    for (let n = 1 + Math.floor(random.next() * 2.4); n > 0; n--) {
      const length = random.between(0.13, 0.6);
      for (const ratio of [1, 1.26])
        this.horns.start({
          pitch: pitch * ratio,
          length,
          level,
          pan,
          contour: STEADY,
          partials: [1, 0.8, 0.6, 0.4 * (0.5 + tone), 0.3 * tone, 0.2 * tone],
          attack: 0.06,
          release: 0.12,
          delay: time,
        });
      time += length + random.between(0.08, 0.2);
    }
  }
}

const WHISTLE: Contour = [
  [0, 0.9],
  [0.12, 1],
  [0.8, 1],
  [1, 0.93],
];

export class Trains extends TextureModel {
  private kind = this.layer.variant as VariantOf<'train'>;
  private low = new Bed(this.sampleRate, this.random, 'brown');
  private air = new Bed(this.sampleRate, this.random, 'pink', 'band');
  private hiss = new Bed(this.sampleRate, this.random, 'pink', 'high');
  private steam = new Bursts(this.sampleRate, 24, this.random);
  private rails = new Bursts(this.sampleRate, 24, this.random);
  private thuds = new Pings(this.sampleRate, 24);
  private calls = new Calls(this.sampleRate, 9, this.random);
  private motor = new Saw();
  private motorFilter = new Sweep(this.sampleRate);
  private speed = new Wander(this.random);
  private sway = new Wander(this.random);
  private clock = 0;
  private stroke = 0;
  private wait = this.random.between(5, 12);

  render(left: Float32Array, right: Float32Array): void {
    const { motion } = this.layer;
    const sway = 1 + motion * 0.6 * (this.sway.step(this.seconds, 2.4) - 0.5);
    this.clock -= this.seconds;
    this.wait -= this.seconds;
    if (this.kind === 'steam') this.puff(left, right, sway);
    else if (this.kind === 'underground') this.tunnel(left, right, sway);
    else this.glide(left, right, sway);
    this.steam.render(left, right);
    this.rails.render(left, right);
    this.thuds.render(left, right);
    this.calls.render(left, right);
  }

  /** Four puffs to a turn of the wheels, one of them always a little heavier. */
  private puff(left: Float32Array, right: Float32Array, sway: number): void {
    const { density, tone } = this.layer;
    const { random } = this;
    if (this.clock <= 0) {
      const period = expLerp(0.5, 0.13, density);
      this.clock += period;
      const accent = [1, 0.62, 0.8, 0.6][this.stroke++ % 4]!;
      const level = accent * random.between(0.85, 1);
      const pitch = expLerp(320, 900, tone);
      this.steam.strike(pitch, 0.6, level * 1.5, Math.min(0.3, period * 1.5), -0.1);
      this.steam.strike(pitch * 4, 0.6, level * 0.5, Math.min(0.2, period), 0.1, 0.01);
      this.thuds.strike(62, level * 0.35, 0.12, 0, 0.3, 0.004);
      if (this.stroke % 8 < 2) this.rails.strike(1500, 2, 0.22, 0.05, 0.2, period * 0.4);
    }
    if (this.wait <= 0) {
      this.wait = random.between(20, 45);
      const pan = random.bipolar() * 0.5;
      let time = 0;
      for (const length of random.next() < 0.5 ? [1.6] : [0.7, 1.9]) {
        for (const pitch of [466, 587, 698])
          this.calls.start({
            pitch,
            length,
            level: 0.09,
            pan,
            contour: WHISTLE,
            partials: [1, 0.35, 0.18],
            breath: 0.4,
            attack: 0.08,
            release: 0.3,
            delay: time,
          });
        time += length + 0.25;
      }
    }
    this.low.render(left, right, 150, 0.7, 0.8 * sway);
    this.hiss.render(left, right, 2800, 0.6, 0.05 * (0.4 + tone) * sway);
  }

  private tunnel(left: Float32Array, right: Float32Array, sway: number): void {
    const { density, tone, motion } = this.layer;
    const { random } = this;
    const speed = lerp(0.75, 1, 1 - motion * (1 - this.speed.step(this.seconds, 9)));
    if (this.clock <= 0) {
      this.clock += expLerp(1.5, 0.45, density) / speed;
      for (const [offset, level] of [
        [0, 1],
        [0.085, 0.8],
      ] as const) {
        this.rails.strike(expLerp(700, 2400, tone), 2.4, level * 0.42, 0.045, 0, offset);
        this.thuds.strike(74, level * 0.4, 0.13, 0, 0.2, 0.002, offset);
      }
    }
    if (this.wait <= 0) {
      // Flanges singing on a bend.
      this.wait = random.between(5, 14) * expLerp(1.8, 0.7, motion);
      const pan = random.bipolar() * 0.7;
      const pitch = random.between(1900, 3100) * expLerp(0.8, 1.2, tone);
      for (const ratio of [1, 1.51, 2.03])
        this.thuds.strike(pitch * ratio, 0.035 / ratio, 3.2, pan, random.between(0.96, 1.05), 0.5);
    }
    this.low.render(left, right, expLerp(130, 380, tone) * sway, 0.8, 1.7 * speed);
    this.air.render(left, right, expLerp(500, 1500, tone) * sway, 0.6, 0.38 * speed);
    const pitch = lerp(190, 420, density) * speed;
    this.motorFilter.tune(pitch * 2.5, 1.4);
    for (let i = 0; i < BLOCK; i++) {
      this.motorFilter.process(this.motor.next(pitch / this.sampleRate) * 0.12);
      left[i]! += this.motorFilter.low;
      right[i]! += this.motorFilter.low;
    }
  }

  private glide(left: Float32Array, right: Float32Array, sway: number): void {
    const { density, tone } = this.layer;
    const { random } = this;
    if (this.clock <= 0) {
      this.clock += random.between(1.6, 4);
      this.thuds.strike(random.between(58, 70), 0.14, 0.2, 0, 0.3, 0.01);
    }
    if (this.wait <= 0) this.wait = random.between(14, 40);
    // The last seconds before that are another train going the other way.
    const passing = this.wait < 3 ? Math.sin((this.wait / 3) * Math.PI) ** 2 : 0;
    const speed = lerp(0.7, 1.2, density);
    this.low.render(left, right, expLerp(170, 520, tone) * sway, 0.7, 1.1 * speed + passing * 0.6);
    this.air.render(left, right, expLerp(520, 1900, tone) * sway, 0.5, (0.34 + passing * 0.7) * speed);
    this.hiss.render(left, right, 3800, 0.6, 0.05 * (0.3 + tone) * speed * (1 + passing * 3));
    this.motorFilter.tune(700, 0.8);
    const pitch = 238 * speed;
    for (let i = 0; i < BLOCK; i++) {
      this.motorFilter.process(this.motor.next(pitch / this.sampleRate) * 0.025);
      left[i]! += this.motorFilter.low;
      right[i]! += this.motorFilter.low;
    }
  }
}

export class Cabins extends TextureModel {
  private kind = this.layer.variant as VariantOf<'cabin'>;
  private low = new Bed(this.sampleRate, this.random, 'brown');
  private air = new Bed(this.sampleRate, this.random, 'pink', 'band');
  private motors = [new Saw(), new Saw(0.4)] as const;
  private filters = [new Sweep(this.sampleRate), new Sweep(this.sampleRate)] as const;
  private phases = [0, 0.25, 0.5, 0.7];
  private bumps = new Pings(this.sampleRate, 16);
  private rattles = new Bursts(this.sampleRate, 8, this.random);
  private sway = new Wander(this.random);
  private throb = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const sway = this.sway.step(this.seconds, 6) - 0.5;
    if (this.kind === 'propeller') {
      // Two engines never quite agree, and the beat between them goes round the cabin.
      this.low.render(left, right, expLerp(170, 520, tone), 0.7, 0.75);
      this.air.render(left, right, expLerp(700, 2600, tone), 0.5, 0.14);
      const pitch = lerp(74, 104, density) * (1 + sway * motion * 0.03);
      this.drone(left, right, [pitch, pitch * 1.011], expLerp(190, 700, tone), 0.4);
    } else if (this.kind === 'car') {
      this.low.render(left, right, expLerp(120, 420, tone) * (1 + sway * motion * 0.5), 0.8, 1.5);
      this.air.render(left, right, expLerp(420, 1500, tone), 0.5, 0.16 * (1 + sway * motion));
      const pitch = lerp(38, 66, density) * (1 + sway * motion * 0.12);
      this.drone(left, right, [pitch, pitch * 2.003], expLerp(110, 320, tone), 0.16);
      for (let n = this.arrivals(expLerp(0.12, 1.1, motion)); n > 0; n--) {
        const level = this.random.between(0.08, 0.35);
        const time = this.jitter();
        // The front wheels, then the back ones.
        for (const [offset, share] of [
          [0, 1],
          [0.11, 0.7],
        ] as const) {
          this.bumps.strike(68, level * share, 0.11, 0, 0.3, 0.004, time + offset);
          this.rattles.strike(480, 1, level * share * 0.4, 0.03, 0.1, time + offset);
        }
      }
    } else {
      this.low.render(left, right, expLerp(90, 380, tone), 0.9, 0.9);
      this.air.render(left, right, expLerp(600, 2800, tone) * 2 ** (sway * motion), 0.9, 0.1);
      this.throb = (this.throb + this.seconds * 0.22) % 1;
      const throb = 1 - motion * 0.4 * (0.5 + 0.5 * Math.sin(this.throb * TAU));
      const level = lerp(0.05, 0.17, density) * throb;
      for (let i = 0; i < BLOCK; i++) {
        let value = 0;
        for (let n = 0; n < 4; n++) {
          this.phases[n] = (this.phases[n]! + [55, 82.7, 110.4, 220.9][n]! / this.sampleRate) % 1;
          value += Math.sin(this.phases[n]! * TAU) / (1 + n * 0.8);
        }
        left[i]! += value * level;
        right[i]! += value * level;
      }
    }
    this.bumps.render(left, right);
    this.rattles.render(left, right);
  }

  private drone(
    left: Float32Array,
    right: Float32Array,
    pitches: Range,
    cutoff: number,
    level: number,
  ): void {
    this.filters[0].tune(cutoff, 0.8);
    this.filters[1].tune(cutoff, 0.8);
    for (let i = 0; i < BLOCK; i++) {
      this.filters[0].process(this.motors[0].next(pitches[0] / this.sampleRate) * level);
      this.filters[1].process(this.motors[1].next(pitches[1] / this.sampleRate) * level);
      const [near, far] = [this.filters[0].low, this.filters[1].low];
      left[i]! += near * 0.75 + far * 0.35;
      right[i]! += far * 0.75 + near * 0.35;
    }
  }
}

export class Boats extends TextureModel {
  private kind = this.layer.variant as VariantOf<'ship'>;
  private deep = new Bed(this.sampleRate, this.random, 'brown');
  private wash = new Bed(this.sampleRate, this.random, 'pink');
  private wood = new Bursts(this.sampleRate, 32, this.random);
  private drops = new Pings(this.sampleRate, 56);
  private roll = this.random.next();
  private lap = new Wander(this.random);
  private gust = new Wander(this.random);
  private wait = 0.2;
  private pulse = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.roll = (this.roll + this.seconds / lerp(9, 5, motion)) % 1;
    const lean = Math.sin(this.roll * TAU);
    const lap = (0.4 + 0.6 * this.lap.step(this.seconds, 1.5)) * (1 + lean * 0.5 * motion);
    this.wait -= this.seconds;
    if (this.kind === 'ferry') {
      this.wash.render(left, right, expLerp(300, 1500, tone) * (0.7 + lap * 0.5), 0.7, lap * 0.22);
      this.engine(left, right, density, tone);
    } else if (this.kind === 'sails') {
      this.deep.render(left, right, 120, 0.7, 0.4);
      this.wash.render(left, right, expLerp(420, 2200, tone) * (0.7 + lap * 0.5), 0.6, lap * 0.3);
      this.canvas(density, tone, motion);
    } else {
      this.deep.render(left, right, 140, 0.7, 0.15);
      this.wash.render(left, right, expLerp(260, 1000, tone) * (0.7 + lap * 0.5), 0.7, lap * 0.09);
      if (this.wait <= 0) this.wait += this.stroke(density, tone) * this.random.between(0.96, 1.04);
    }
    this.wood.render(left, right);
    this.drops.render(left, right);
  }

  /** A slow diesel, felt through the floor as much as heard. */
  private engine(left: Float32Array, right: Float32Array, density: number, tone: number): void {
    const before = this.pulse;
    this.pulse = (this.pulse + this.seconds * lerp(4.5, 10, density)) % 1;
    if (this.pulse < before) {
      const force = this.random.between(0.85, 1);
      this.drops.strike(58, 0.42 * force, 0.2, 0, 0.5, 0.008);
      this.drops.strike(117, 0.16 * force, 0.12, 0, 0.6, 0.005);
      this.wood.strike(expLerp(180, 700, tone), 0.9, 0.3 * force, 0.05, 0);
    }
    this.deep.render(left, right, expLerp(90, 260, tone), 0.9, 1.1);
  }

  private canvas(density: number, tone: number, motion: number): void {
    const { random } = this;
    const gust = this.gust.step(this.seconds, 3) ** 2 * (0.6 + motion);
    for (let n = this.arrivals(expLerp(1.5, 16, density) * gust); n > 0; n--) {
      const size = random.next() ** 2;
      const pitch = expLerp(650, 170, size) * expLerp(0.75, 1.5, tone);
      this.wood.strike(
        pitch,
        0.8,
        0.3 + size * 0.9,
        0.05 + size * 0.13,
        random.bipolar() * 0.6,
        this.jitter(),
      );
    }
    if (this.wait > 0) return;
    // A loose line tapping the mast.
    this.wait = random.wait(expLerp(2.6, 0.5, density)) + 0.12;
    const pan = random.bipolar() * 0.5;
    const level = random.between(0.02, 0.08);
    this.drops.strike(1720 * expLerp(0.85, 1.2, tone), level, 0.45, pan, 1, 0.0004);
    this.drops.strike(2963 * expLerp(0.85, 1.2, tone), level * 0.6, 0.3, pan, 1, 0.0004);
    this.wood.strike(900, 1.5, level * 2, 0.012, pan);
  }

  /** The rowlocks creak, the blades go in, the water swirls, and they drip on the way back. */
  private stroke(density: number, tone: number): number {
    const { random } = this;
    const period = expLerp(4.2, 1.5, density);
    const scale = expLerp(0.75, 1.4, tone);
    for (let n = 0; n < 7; n++)
      this.wood.strike((410 + n * 22) * scale, 7, 0.5, 0.03, 0.3, 0.05 + n * random.between(0.032, 0.042));
    for (const pan of [-0.55, 0.55]) {
      const dip = 0.34 + random.next() * 0.04;
      this.wood.strike(950 * scale, 0.7, 0.8, 0.16, pan, dip);
      this.wood.strike(430 * scale, 0.7, 0.7, 0.4, pan, dip + 0.06);
      for (let n = 0; n < 7; n++)
        this.drops.strike(random.between(260, 640) * scale, 0.09, 0.09, pan, 5, 0.004, dip + n * 0.07);
      for (let n = 0; n < 5; n++) {
        const time = period * 0.55 + n * random.between(0.1, 0.16);
        this.drops.strike(random.between(900, 1900) * scale, 0.08 - n * 0.012, 0.05, pan, 9, 0.002, time);
      }
    }
    return period;
  }
}

interface Ground {
  heel: number;
  heelLevel: number;
  /** What the floor itself rings at. */
  floor?: { pitches: readonly number[]; ring: number; level: number };
  /** The sole meeting the ground. */
  sole: { pitch: number; level: number; decay: number };
  /** Loose bits moved by each step: how many without and with motion, and their size. */
  loose: Range;
  pitch: Range;
  level: number;
  decay: Range;
  /** Seconds the foot takes to roll. */
  roll: number;
  splash?: number;
}

const GROUNDS: Record<VariantOf<'footsteps'>, Ground> = {
  snow: {
    heel: 70,
    heelLevel: 0.3,
    sole: { pitch: 300, level: 0.5, decay: 0.12 },
    loose: [24, 58],
    pitch: [500, 2100],
    level: 0.34,
    decay: [0.008, 0.03],
    roll: 0.34,
  },
  gravel: {
    heel: 90,
    heelLevel: 0.3,
    sole: { pitch: 700, level: 0.5, decay: 0.04 },
    loose: [16, 44],
    pitch: [1300, 6200],
    level: 0.6,
    decay: [0.004, 0.018],
    roll: 0.24,
  },
  wood: {
    heel: 96,
    heelLevel: 0.6,
    floor: { pitches: [172, 318, 545, 902], ring: 0.12, level: 0.24 },
    sole: { pitch: 900, level: 0.4, decay: 0.012 },
    loose: [0, 3],
    pitch: [900, 2400],
    level: 0.12,
    decay: [0.006, 0.02],
    roll: 0.13,
  },
  heels: {
    heel: 140,
    heelLevel: 0.12,
    floor: { pitches: [1240, 2180, 3390], ring: 0.05, level: 0.16 },
    sole: { pitch: 2700, level: 0.9, decay: 0.007 },
    loose: [0, 2],
    pitch: [1800, 4800],
    level: 0.12,
    decay: [0.004, 0.012],
    roll: 0.1,
  },
  puddles: {
    heel: 84,
    heelLevel: 0.3,
    sole: { pitch: 750, level: 0.9, decay: 0.1 },
    loose: [8, 26],
    pitch: [1100, 5600],
    level: 0.34,
    decay: [0.015, 0.07],
    roll: 0.22,
    splash: 6,
  },
};

export class Walking extends TextureModel {
  private ground = GROUNDS[this.layer.variant as VariantOf<'footsteps'>];
  private grit = new Bursts(this.sampleRate, 128, this.random);
  private rings = new Pings(this.sampleRate, 40);
  private wait = 0.1;
  private foot = 1;

  render(left: Float32Array, right: Float32Array): void {
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      this.wait += (60 / lerp(62, 158, this.layer.density)) * this.random.between(0.96, 1.04);
      this.step();
    }
    this.grit.render(left, right);
    this.rings.render(left, right);
  }

  private step(): void {
    const { tone, motion } = this.layer;
    const { ground, random } = this;
    this.foot = -this.foot;
    const pan = this.foot * 0.18;
    const force = random.between(0.75, 1) * (this.foot > 0 ? 1 : 0.92);
    const scale = expLerp(0.7, 1.4, tone);
    // The heel, then the front of the foot, softer.
    for (const [time, share] of [
      [0, 1],
      [ground.roll * 0.55, 0.45],
    ] as const) {
      this.rings.strike(ground.heel, force * share * ground.heelLevel, 0.09, pan, 0.2, 0.002, time);
      const { pitch, level, decay } = ground.sole;
      this.grit.strike(pitch * scale, 0.9, force * share * level, decay, pan, time);
      ground.floor?.pitches.forEach((mode, index) => {
        const { ring, level: loud } = ground.floor!;
        const amount = (force * share * loud) / (1 + index * 0.5);
        this.rings.strike(mode * scale * random.between(0.97, 1.03), amount, ring, pan, 1, 0.0006, time);
      });
    }
    for (let n = Math.round(lerp(...ground.loose, motion)); n > 0; n--) {
      const size = random.next() ** 2;
      const time = ground.roll * random.next() ** 0.8;
      this.grit.strike(
        expLerp(...ground.pitch, random.next()) * scale,
        1.4,
        force * ground.level * (0.2 + size) * Math.sin((time / ground.roll) * 0.8 * Math.PI + 0.5),
        lerp(...ground.decay, size),
        pan + random.bipolar() * 0.15,
        time,
      );
    }
    for (let n = 0; n < (ground.splash ?? 0); n++)
      this.rings.strike(
        random.between(420, 1500) * scale,
        force * 0.1,
        0.06,
        pan + random.bipolar() * 0.3,
        9,
        0.002,
        0.05 + random.next() * 0.25,
      );
  }
}

interface Keys {
  /** Seconds between letters, from slow to quick. */
  gap: Range;
  click: number;
  clickLevel: number;
  /** The body the key lands on. */
  body: readonly (readonly [pitch: number, level: number, ring: number])[];
  /** How loud the key is on its way back up. */
  up: number;
}

const KEYS: Record<VariantOf<'typing'>, Keys> = {
  mechanical: {
    gap: [0.26, 0.075],
    click: 4300,
    clickLevel: 1.1,
    body: [
      [330, 0.26, 0.06],
      [1240, 0.13, 0.03],
      [2150, 0.06, 0.02],
    ],
    up: 0.75,
  },
  laptop: {
    gap: [0.24, 0.07],
    click: 1900,
    clickLevel: 0.4,
    body: [
      [165, 0.16, 0.035],
      [540, 0.08, 0.02],
    ],
    up: 0.18,
  },
  typewriter: {
    gap: [0.34, 0.105],
    click: 2300,
    clickLevel: 1.4,
    body: [
      [148, 0.3, 0.07],
      [640, 0.24, 0.05],
      [1730, 0.14, 0.07],
      [2920, 0.08, 0.06],
    ],
    up: 0.3,
  },
};

export class Keyboards extends TextureModel {
  private kind = this.layer.variant as VariantOf<'typing'>;
  private keys = KEYS[this.kind];
  private clicks = new Bursts(this.sampleRate, 56, this.random);
  private rings = new Pings(this.sampleRate, 48);
  private wait = 0.1;
  private letters = 5;
  private words = 6;

  render(left: Float32Array, right: Float32Array): void {
    const { density, motion } = this.layer;
    const { random } = this;
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      const gap = expLerp(...this.keys.gap, density);
      const space = this.letters-- <= 0;
      this.press(space);
      this.wait += gap * lerp(1, random.between(0.6, 1.6), 0.3 + motion * 0.7);
      if (space) {
        this.letters = 2 + Math.floor(random.next() * 7);
        this.wait += gap * 0.7;
        if (--this.words <= 0) {
          this.words = 5 + Math.floor(random.next() * 5);
          if (this.kind === 'typewriter') this.wait += this.newLine();
          this.wait += 0.3 + random.wait(0.2 + motion * 2);
        }
      }
    }
    this.clicks.render(left, right);
    this.rings.render(left, right);
  }

  private press(space: boolean): void {
    const { tone } = this.layer;
    const { keys, random } = this;
    const pan = space ? 0 : random.bipolar() * 0.4;
    const force = random.between(0.6, 1) * (space ? 1.15 : 1);
    const scale = (space ? 0.7 : random.between(0.92, 1.1)) * expLerp(0.7, 1.4, tone);
    const click = keys.clickLevel * force * lerp(0.5, 1.2, tone);
    this.clicks.strike(keys.click * scale, 1.3, click, 0.012, pan);
    for (const [pitch, level, ring] of keys.body)
      this.rings.strike(pitch * scale, level * force, ring, pan, 0.8, 0.0008, 0.003);
    const up = random.between(0.06, 0.1);
    this.clicks.strike(keys.click * 1.2 * scale, 1.5, click * keys.up, 0.009, pan, up);
  }

  /** The bell at the margin, then the carriage pushed back along its ratchet. */
  private newLine(): number {
    const { random } = this;
    this.rings.strike(2093, 0.16, 1.7, 0.4, 1, 0.0006, 0.12);
    this.rings.strike(5480, 0.05, 0.8, 0.4, 1, 0.0004, 0.12);
    const start = 0.75;
    const teeth = 22;
    for (let n = 0; n < teeth; n++) {
      const time = start + (n / teeth) ** 0.85 * 0.55;
      this.clicks.strike(3100 * random.between(0.95, 1.05), 2, 0.32, 0.006, 0.4 - (n / teeth) * 0.8, time);
    }
    this.clicks.strike(900, 0.9, 1.1, 0.03, -0.4, start + 0.57);
    this.rings.strike(180, 0.35, 0.09, -0.4, 0.7, 0.001, start + 0.57);
    return start + 0.7;
  }
}
