import type { Scene, Texture, TextureLayer } from '../scene.ts';
import { findVariant } from '../variants.ts';
import { Cicadas, Frogs, Gulls, Owls, Whales, Wolves } from './animals.ts';
import { kindModel, type Model } from './kinds/index.ts';
import { ChurchBells, Drips, Footsteps, Ship, Typing, WashingMachine } from './places.ts';
import {
  BLOCK,
  Brown,
  Bursts,
  clamp,
  expLerp,
  lerp,
  OnePole,
  Pings,
  Pink,
  Saw,
  Sweep,
  TAU,
  Wander,
} from './primitives.ts';
import { TextureModel } from './texture-model.ts';

class Rain extends TextureModel {
  private pinkLeft = new Pink(this.random);
  private pinkRight = new Pink(this.random);
  private bodyLeft = new Sweep(this.sampleRate);
  private bodyRight = new Sweep(this.sampleRate);
  private lowCutLeft = new OnePole(this.sampleRate, 350);
  private lowCutRight = new OnePole(this.sampleRate, 350);
  private drops = new Pings(this.sampleRate, 48);
  private splashes = new Bursts(this.sampleRate, 24, this.random);
  private gust = new Wander(this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const gust = 1 + motion * 0.9 * (this.gust.step(this.seconds, 5) - 0.5);
    const cutoff = expLerp(1800, 13_000, tone) * gust;
    this.bodyLeft.tune(cutoff, 0.6);
    this.bodyRight.tune(cutoff, 0.6);
    const bed = lerp(0.05, 0.5, density) * gust;
    for (let i = 0; i < BLOCK; i++) {
      this.bodyLeft.process(this.lowCutLeft.high(this.pinkLeft.next()));
      this.bodyRight.process(this.lowCutRight.high(this.pinkRight.next()));
      left[i]! += this.bodyLeft.low * bed;
      right[i]! += this.bodyRight.low * bed;
    }
    const rate = expLerp(6, 260, density) * gust;
    for (let n = this.arrivals(rate); n > 0; n--) {
      const size = this.random.next() ** 3;
      const pan = this.random.bipolar() * 0.9;
      const frequency = expLerp(900, 5200, this.random.next()) * lerp(0.7, 1.3, tone);
      this.drops.strike(frequency, 0.03 + size * 0.13, 0.008 + size * 0.03, pan, 1.5, 0.0004, this.jitter());
      if (size > 0.25) {
        this.splashes.strike(frequency * 0.8, 1.2, size * 0.28, 0.02 + size * 0.05, pan, this.jitter());
      }
    }
    this.drops.render(left, right);
    this.splashes.render(left, right);
  }
}

interface Swell {
  phase: number;
  length: number;
  height: number;
  pan: number;
  noise: Pink;
  rumble: Brown;
  filter: Sweep;
  hiss: OnePole;
}

class Ocean extends TextureModel {
  private swells: Swell[] = [0, 0.37, 0.71].map((phase) => ({
    phase,
    length: this.random.between(9, 13),
    height: this.random.between(0.7, 1),
    pan: this.random.bipolar() * 0.6,
    noise: new Pink(this.random),
    rumble: new Brown(this.random),
    filter: new Sweep(this.sampleRate),
    hiss: new OnePole(this.sampleRate, 2500),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    for (const swell of this.swells) {
      swell.phase += this.seconds / (swell.length * lerp(1.7, 0.65, density));
      if (swell.phase >= 1) {
        swell.phase -= 1;
        swell.length = this.random.between(8, 14);
        swell.height = this.random.between(1 - 0.7 * motion, 1);
        swell.pan = this.random.bipolar() * 0.7;
      }
      // A wave builds slowly, breaks, then drains back with a hiss.
      const build = swell.phase < 0.55 ? (swell.phase / 0.55) ** 2.2 : ((1 - swell.phase) / 0.45) ** 1.6;
      const drain = swell.phase > 0.5 ? Math.sin(((swell.phase - 0.5) / 0.5) * Math.PI) : 0;
      const level = (0.12 + build * 0.88) * swell.height;
      swell.filter.tune(expLerp(220, expLerp(1200, 7000, tone), build), 0.6);
      const gainLeft = Math.cos(((swell.pan + 1) * Math.PI) / 4);
      const gainRight = Math.sin(((swell.pan + 1) * Math.PI) / 4);
      const hiss = drain * 0.14 * tone * swell.height;
      for (let i = 0; i < BLOCK; i++) {
        const noise = swell.noise.next();
        swell.filter.process(noise * 0.9 + swell.rumble.next() * 0.35);
        const value = swell.filter.low * level * 0.8 + swell.hiss.high(noise) * hiss;
        left[i]! += value * gainLeft;
        right[i]! += value * gainRight;
      }
    }
  }
}

interface Gust {
  noise: Pink;
  filter: Sweep;
  pitch: Wander;
  strength: Wander;
  pan: number;
  level: number;
}

class Wind extends TextureModel {
  private gusts: Gust[] = [-0.7, 0.1, 0.8].map((pan) => ({
    noise: new Pink(this.random),
    filter: new Sweep(this.sampleRate),
    pitch: new Wander(this.random),
    strength: new Wander(this.random),
    pan,
    level: 0,
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const centre = expLerp(160, 900, tone);
    this.gusts.forEach((gust, index) => {
      const pitch = gust.pitch.step(this.seconds, lerp(7, 2, motion));
      const strength = gust.strength.step(this.seconds, lerp(9, 2.5, motion));
      const frequency = centre * (1 + index * 0.45) * 2 ** ((pitch - 0.5) * lerp(0.6, 2, motion));
      gust.filter.tune(frequency, lerp(1.2, 4.5, density * 0.6 + pitch * 0.3));
      const target = lerp(0.35, 1, density) * lerp(1, strength ** 1.8 * 1.8, motion);
      const step = (target - gust.level) / BLOCK / 12;
      const gainLeft = Math.cos(((gust.pan + 1) * Math.PI) / 4);
      const gainRight = Math.sin(((gust.pan + 1) * Math.PI) / 4);
      for (let i = 0; i < BLOCK; i++) {
        gust.level += step;
        gust.filter.process(gust.noise.next());
        const value = (gust.filter.band * 0.9 + gust.filter.low * 0.25) * gust.level;
        left[i]! += value * gainLeft;
        right[i]! += value * gainRight;
      }
    });
  }
}

class Leaves extends TextureModel {
  private rustle = new Bursts(this.sampleRate, 40, this.random);
  private pinkLeft = new Pink(this.random);
  private pinkRight = new Pink(this.random);
  private cutLeft = new Sweep(this.sampleRate);
  private cutRight = new Sweep(this.sampleRate);
  private gust = new Wander(this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const gust = lerp(0.6, this.gust.step(this.seconds, 3.5) ** 1.6 * 1.4, motion);
    this.cutLeft.tune(expLerp(900, 3600, tone), 0.7);
    this.cutRight.tune(expLerp(1000, 3900, tone), 0.7);
    for (let i = 0; i < BLOCK; i++) {
      this.cutLeft.process(this.pinkLeft.next());
      this.cutRight.process(this.pinkRight.next());
      left[i]! += this.cutLeft.high * gust * 0.55;
      right[i]! += this.cutRight.high * gust * 0.55;
    }
    for (let n = this.arrivals(expLerp(20, 260, density) * gust); n > 0; n--) {
      const frequency = expLerp(1800, 8000, this.random.next()) * lerp(0.7, 1.3, tone);
      const level = 0.06 + 0.3 * this.random.next() ** 3;
      this.rustle.strike(
        frequency,
        1.5,
        level,
        0.015 + this.random.next() * 0.05,
        this.random.bipolar(),
        this.jitter(),
      );
    }
    this.rustle.render(left, right);
  }
}

class Stream extends TextureModel {
  private bubbles = new Pings(this.sampleRate, 64);
  private pinkLeft = new Pink(this.random);
  private pinkRight = new Pink(this.random);
  private filterLeft = new Sweep(this.sampleRate);
  private filterRight = new Sweep(this.sampleRate);
  private flow = new Wander(this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const flow = 1 + motion * (this.flow.step(this.seconds, 1.4) - 0.5);
    this.filterLeft.tune(expLerp(700, 3000, tone) * flow, 0.8);
    this.filterRight.tune(expLerp(800, 3300, tone) * flow, 0.8);
    const bed = lerp(0.12, 0.5, density);
    for (let i = 0; i < BLOCK; i++) {
      this.filterLeft.process(this.pinkLeft.next());
      this.filterRight.process(this.pinkRight.next());
      left[i]! += this.filterLeft.band * bed;
      right[i]! += this.filterRight.band * bed;
    }
    for (let n = this.arrivals(expLerp(12, 170, density) * flow); n > 0; n--) {
      // A bubble rings at a pitch set by its size and rises as it nears the surface.
      const size = this.random.next();
      const frequency = expLerp(380, 2600, 1 - size) * lerp(0.7, 1.5, tone);
      const level = 0.03 + 0.12 * size * this.random.next();
      const rise = this.random.between(2, 40);
      this.bubbles.strike(
        frequency,
        level,
        0.02 + size * 0.09,
        this.random.bipolar() * 0.8,
        rise,
        0.002,
        this.jitter(),
      );
    }
    this.bubbles.render(left, right);
  }
}

class Underwater extends TextureModel {
  private brownLeft = new Brown(this.random);
  private brownRight = new Brown(this.random);
  private filterLeft = new Sweep(this.sampleRate);
  private filterRight = new Sweep(this.sampleRate);
  private sway = new Wander(this.random);
  private bubbles = new Pings(this.sampleRate, 24);
  private wait = 1.5;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const sway = this.sway.step(this.seconds, 5) - 0.5;
    const cutoff = expLerp(120, 700, tone) * 2 ** (sway * motion * 1.6);
    this.filterLeft.tune(cutoff, 1.1);
    this.filterRight.tune(cutoff * 1.08, 1.1);
    for (let i = 0; i < BLOCK; i++) {
      this.filterLeft.process(this.brownLeft.next());
      this.filterRight.process(this.brownRight.next());
      left[i]! += this.filterLeft.low;
      right[i]! += this.filterRight.low;
    }
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      this.wait = this.random.wait(expLerp(9, 1, density)) + 0.2;
      const pan = this.random.bipolar() * 0.8;
      const count = 2 + Math.floor(this.random.next() * 9);
      let delay = 0;
      for (let n = 0; n < count; n++) {
        delay += this.random.between(0.03, 0.12);
        const frequency = this.random.between(220, 720);
        this.bubbles.strike(frequency, this.random.between(0.04, 0.16), 0.09, pan, 12, 0.006, delay);
      }
    }
    this.bubbles.render(left, right);
  }
}

class Thunder extends TextureModel {
  private brownLeft = new Brown(this.random);
  private brownRight = new Brown(this.random);
  private filterLeft = new Sweep(this.sampleRate);
  private filterRight = new Sweep(this.sampleRate);
  private wait = this.random.between(1.5, 4);
  private age = 1e9;
  private length = 6;
  private strength = 0;
  private closeness = 0;
  private roll = new Wander(this.random);
  private level = 0;
  private floor = new Wander(this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      this.wait = this.random.between(0.6, 1.5) * expLerp(45, 9, density);
      this.age = 0;
      this.length = this.random.between(4, 9);
      this.strength = this.random.between(0.55, 1);
      this.closeness = this.random.next() * tone;
    }
    this.age += this.seconds;
    const fade = Math.exp(-this.age / (this.length * 0.35));
    const onset = Math.min(1, this.age / lerp(0.5, 0.02, this.closeness));
    const roll = lerp(1, this.roll.step(this.seconds, 0.22) * 1.7, 0.4 + motion * 0.6);
    const distant = 0.05 + 0.06 * this.floor.step(this.seconds, 4);
    const target = this.strength * onset * fade * roll * 2.4 + distant;
    const cutoff = expLerp(90, expLerp(260, 2600, this.closeness), fade) * lerp(0.8, 1.6, tone);
    this.filterLeft.tune(cutoff, 0.7);
    this.filterRight.tune(cutoff * 1.12, 0.7);
    const step = (target - this.level) / BLOCK / 3;
    for (let i = 0; i < BLOCK; i++) {
      this.level += step;
      this.filterLeft.process(this.brownLeft.next());
      this.filterRight.process(this.brownRight.next());
      left[i]! += this.filterLeft.low * this.level;
      right[i]! += this.filterRight.low * this.level;
    }
  }
}

class Fire extends TextureModel {
  private brown = new Brown(this.random);
  private pink = new Pink(this.random);
  private rumble = new Sweep(this.sampleRate);
  private hiss = new OnePole(this.sampleRate, 3000);
  private flicker = new Wander(this.random);
  private activity = new Wander(this.random);
  private crackles = new Bursts(this.sampleRate, 32, this.random);
  private snaps = new Pings(this.sampleRate, 12);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const flicker = lerp(0.8, this.flicker.step(this.seconds, 0.25) * 1.5, 0.3 + motion * 0.5);
    this.rumble.tune(expLerp(120, 420, tone) * (0.7 + flicker * 0.5), 0.7);
    for (let i = 0; i < BLOCK; i++) {
      this.rumble.process(this.brown.next());
      const air = this.hiss.high(this.pink.next()) * 0.07 * flicker * (0.4 + tone);
      left[i]! += this.rumble.low * 0.75 * flicker + air;
      right[i]! += this.rumble.low * 0.75 * flicker + air * 0.8;
    }
    const activity = 0.25 + 1.6 * this.activity.step(this.seconds, 1.3) ** 2;
    for (let n = this.arrivals(expLerp(3, 45, density) * activity); n > 0; n--) {
      const size = this.random.next() ** 5;
      const pan = this.random.bipolar() * 0.6;
      const frequency = expLerp(900, 7000, this.random.next()) * lerp(0.6, 1.3, tone);
      this.crackles.strike(frequency, 1.6, 0.12 + size * 1.3, 0.004 + size * 0.03, pan, this.jitter());
      if (size > 0.3) this.snaps.strike(frequency * 0.35, size * 0.25, 0.03, pan, 0.2, 0.0003, this.jitter());
    }
    this.crackles.render(left, right);
    this.snaps.render(left, right);
  }
}

interface Bird {
  wait: number;
  pitch: number;
  pan: number;
  distance: number;
  style: number;
}

class Birds extends TextureModel {
  private voices = new Pings(this.sampleRate, 48);
  private flock: Bird[] = Array.from({ length: 6 }, (_, index) => ({
    wait: this.random.between(0.2, 3) + index * 0.4,
    pitch: this.random.between(2200, 5200),
    pan: this.random.bipolar() * 0.95,
    distance: this.random.between(0.25, 1),
    style: Math.floor(this.random.next() * 4),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const active = 2 + Math.round(density * 4);
    for (let index = 0; index < active; index++) {
      const bird = this.flock[index]!;
      bird.wait -= this.seconds;
      if (bird.wait > 0) continue;
      bird.wait = this.sing(bird, lerp(0.75, 1.3, tone)) + this.random.wait(expLerp(7, 1.3, density)) + 0.3;
      if (this.random.next() < motion * 0.3) bird.pan = this.random.bipolar() * 0.95;
    }
    this.voices.render(left, right);
  }

  /** Schedules one phrase and returns how long it lasts. */
  private sing(bird: Bird, brightness: number): number {
    const { random } = this;
    const base = bird.pitch * brightness * random.between(0.94, 1.06);
    const level = 0.3 * bird.distance;
    let time = 0;
    const note = (frequency: number, length: number, glide: number) => {
      this.voices.strike(frequency, level, length * 2.2, bird.pan, glide, length * 0.25, time);
      time += length;
    };
    switch (bird.style) {
      case 0: {
        const count = 6 + Math.floor(random.next() * 12);
        const gap = random.between(0.045, 0.075);
        for (let n = 0; n < count; n++) {
          note(base * (n % 2 ? 1.12 : 1), 0.035, 0.05);
          time += gap - 0.035;
        }
        break;
      }
      case 1:
        note(base * 0.8, 0.24, 1.5);
        time += 0.05;
        note(base * 0.98, 0.32, 0.55);
        break;
      case 2: {
        const count = 3 + Math.floor(random.next() * 3);
        for (let n = 0; n < count; n++) {
          note(base * 1.35, 0.075, 0.004);
          time += 0.11;
        }
        break;
      }
      default: {
        const count = 4 + Math.floor(random.next() * 5);
        for (let n = 0; n < count; n++) {
          note(
            base * random.pick([0.75, 0.85, 1, 1.12, 1.25]),
            random.between(0.06, 0.16),
            random.pick([0.3, 1, 4]),
          );
          time += random.between(0.02, 0.07);
        }
      }
    }
    return time;
  }
}

class Crickets extends TextureModel {
  private singers = Array.from({ length: 7 }, (_, index) => ({
    pitch: this.random.between(3600, 5400),
    phase: this.random.next(),
    clock: this.random.next() * 2,
    cycle: this.random.between(0.55, 1.1),
    pulses: 3 + Math.floor(this.random.next() * 2),
    pulseRate: this.random.between(24, 34),
    pan: ((index % 2 ? 1 : -1) * (index + 1)) / 7.5,
    distance: this.random.between(0.25, 1),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const active = 2 + Math.round(density * 5);
    const speed = lerp(0.7, 1.25, density);
    for (let index = 0; index < active; index++) {
      const singer = this.singers[index]!;
      const increment = (singer.pitch * lerp(0.75, 1.2, tone)) / this.sampleRate;
      const gainLeft = Math.cos(((singer.pan + 1) * Math.PI) / 4) * singer.distance * 0.2;
      const gainRight = Math.sin(((singer.pan + 1) * Math.PI) / 4) * singer.distance * 0.2;
      for (let i = 0; i < BLOCK; i++) {
        singer.clock += speed / this.sampleRate;
        if (singer.clock >= singer.cycle) {
          singer.clock -= singer.cycle;
          singer.cycle = clamp(singer.cycle * (1 + (this.random.next() - 0.5) * 0.25 * motion), 0.45, 1.6);
        }
        const position = singer.clock * singer.pulseRate;
        singer.phase += increment;
        if (singer.phase >= 1) singer.phase -= 1;
        if (position >= singer.pulses) continue;
        const pulse = Math.sin((position % 1) * Math.PI);
        const value = Math.sin(singer.phase * TAU) * pulse * pulse;
        left[i]! += value * gainLeft;
        right[i]! += value * gainRight;
      }
    }
  }
}

/** First and second vocal-tract resonances of a few vowels. */
const VOWELS = [
  [730, 1090],
  [530, 1840],
  [390, 1990],
  [570, 840],
  [440, 1020],
  [640, 1190],
] as const;

class Cafe extends TextureModel {
  private talkers = Array.from({ length: 8 }, (_, index) => ({
    voice: new Saw(this.random.next()),
    pitch: index % 2 ? this.random.between(95, 135) : this.random.between(165, 225),
    contour: new Wander(this.random),
    low: new Sweep(this.sampleRate),
    high: new Sweep(this.sampleRate),
    first: 500,
    second: 1200,
    vowel: VOWELS[index % VOWELS.length]!,
    syllable: this.random.next(),
    syllableLength: 0.2,
    talking: this.random.next() > 0.4,
    left: this.random.between(1, 4),
    level: 0,
    pan: this.random.bipolar() * 0.9,
    distance: this.random.between(0.4, 1),
  }));
  private room = new Brown(this.random);
  private roomFilter = new OnePole(this.sampleRate, 500);
  private distance = [new OnePole(this.sampleRate, 2600), new OnePole(this.sampleRate, 2600)] as const;
  private clinks = new Pings(this.sampleRate, 24);
  private bufferLeft = new Float32Array(BLOCK);
  private bufferRight = new Float32Array(BLOCK);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { random, bufferLeft, bufferRight } = this;
    bufferLeft.fill(0);
    bufferRight.fill(0);
    const active = 3 + Math.round(density * 5);
    for (let index = 0; index < active; index++) {
      const talker = this.talkers[index]!;
      talker.left -= this.seconds;
      if (talker.left <= 0) {
        talker.talking = !talker.talking;
        talker.left = talker.talking ? random.between(1.2, 4.5) : random.between(0.4, 3);
      }
      talker.syllable += this.seconds / talker.syllableLength;
      if (talker.syllable >= 1) {
        talker.syllable = 0;
        talker.syllableLength = random.between(0.12, 0.3);
        talker.vowel = random.pick(VOWELS);
      }
      talker.first += (talker.vowel[0] - talker.first) * 0.08;
      talker.second += (talker.vowel[1] - talker.second) * 0.08;
      talker.low.tune(talker.first, 6);
      talker.high.tune(talker.second, 8);
      const envelope = talker.talking ? Math.sin(talker.syllable * Math.PI) ** 0.7 : 0;
      const step = (envelope * talker.distance - talker.level) / BLOCK / 5;
      const pitch = talker.pitch * (0.85 + 0.35 * talker.contour.step(this.seconds, 0.45));
      const gainLeft = Math.cos(((talker.pan + 1) * Math.PI) / 4);
      const gainRight = Math.sin(((talker.pan + 1) * Math.PI) / 4);
      for (let i = 0; i < BLOCK; i++) {
        talker.level += step;
        const source = talker.voice.next(pitch / this.sampleRate) + random.bipolar() * 0.12;
        talker.low.process(source);
        talker.high.process(source);
        const value = (talker.low.band + talker.high.band * 0.55) * talker.level * 0.3;
        bufferLeft[i]! += value * gainLeft;
        bufferRight[i]! += value * gainRight;
      }
    }
    for (let n = this.arrivals(expLerp(0.08, 0.9, density) * (0.5 + motion)); n > 0; n--) {
      const pitch = random.between(2100, 4300);
      const pan = random.bipolar() * 0.9;
      const level = random.between(0.02, 0.1);
      for (const [ratio, amount] of [
        [1, 1],
        [2.32, 0.6],
        [3.85, 0.35],
      ] as const) {
        this.clinks.strike(
          pitch * ratio,
          level * amount,
          random.between(0.12, 0.4),
          pan,
          1,
          0.0004,
          this.jitter(),
        );
      }
    }
    this.clinks.render(left, right);
    const cutoff = expLerp(900, 6000, tone);
    this.distance[0].tune(cutoff);
    this.distance[1].tune(cutoff);
    for (let i = 0; i < BLOCK; i++) {
      const room = this.roomFilter.low(this.room.next()) * 0.25;
      left[i]! += this.distance[0].low(bufferLeft[i]!) + room;
      right[i]! += this.distance[1].low(bufferRight[i]!) + room;
    }
  }
}

class Traffic extends TextureModel {
  private rumble = [new Brown(this.random), new Brown(this.random)] as const;
  private rumbleFilter = [new OnePole(this.sampleRate, 220), new OnePole(this.sampleRate, 240)] as const;
  private cars = Array.from({ length: 4 }, (_, index) => ({
    wait: index * 2.5 + this.random.next() * 2,
    age: 0,
    length: 0,
    direction: 1,
    level: 0,
    noise: new Pink(this.random),
    filter: new Sweep(this.sampleRate),
    engine: new Saw(this.random.next()),
    pitch: 70,
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    for (let i = 0; i < BLOCK; i++) {
      left[i]! += this.rumbleFilter[0].low(this.rumble[0].next()) * 0.5;
      right[i]! += this.rumbleFilter[1].low(this.rumble[1].next()) * 0.5;
    }
    for (const car of this.cars) {
      if (car.length === 0) {
        car.wait -= this.seconds;
        if (car.wait > 0) continue;
        car.age = 0;
        car.length = this.random.between(4, 9) * lerp(1.3, 0.7, motion);
        car.direction = this.random.next() > 0.5 ? 1 : -1;
        car.level = this.random.between(0.4, 1);
        car.pitch = this.random.between(55, 95);
      }
      car.age += this.seconds;
      const position = car.age / car.length;
      if (position >= 1) {
        car.length = 0;
        car.wait = this.random.wait(expLerp(16, 2, density));
        continue;
      }
      const offset = (position - 0.5) * 2;
      const nearness = Math.exp(-offset * offset * 7) - 0.0009;
      const pan = clamp(offset * 1.4, -1, 1) * car.direction;
      const doppler = 1 - 0.05 * Math.tanh(offset * 5);
      car.filter.tune(expLerp(250, expLerp(900, 4200, tone), Math.max(0, nearness)) * doppler, 0.7);
      const gain = Math.max(0, nearness) * car.level * 0.9;
      const gainLeft = Math.cos(((pan + 1) * Math.PI) / 4) * gain;
      const gainRight = Math.sin(((pan + 1) * Math.PI) / 4) * gain;
      for (let i = 0; i < BLOCK; i++) {
        car.filter.process(
          car.noise.next() + car.engine.next((car.pitch * doppler) / this.sampleRate) * 0.05,
        );
        left[i]! += car.filter.low * gainLeft;
        right[i]! += car.filter.low * gainRight;
      }
    }
  }
}

class Train extends TextureModel {
  private brown = [new Brown(this.random), new Brown(this.random)] as const;
  private filter = [new OnePole(this.sampleRate, 180), new OnePole(this.sampleRate, 190)] as const;
  private pink = new Pink(this.random);
  private air = new Sweep(this.sampleRate);
  private clacks = new Bursts(this.sampleRate, 16, this.random);
  private thuds = new Pings(this.sampleRate, 16);
  private clock = 0;
  private sway = new Wander(this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const period = expLerp(1.7, 0.62, density);
    this.clock -= this.seconds;
    if (this.clock <= 0) {
      this.clock += period;
      // Two axles of one bogie, then two of the next, over a rail joint.
      for (const [offset, level] of [
        [0, 1],
        [0.13, 0.75],
        [0.42, 0.55],
        [0.55, 0.42],
      ] as const) {
        const strength = level * this.random.between(0.8, 1);
        const time = offset * period + this.random.next() * 0.006;
        this.clacks.strike(lerp(500, 1900, tone), 2.2, strength * 0.75, 0.07, -0.15, time);
        this.thuds.strike(82, strength * 0.4, 0.16, 0.1, 0.05, 0.002, time);
      }
    }
    this.clacks.render(left, right);
    this.thuds.render(left, right);
    const sway = 1 + motion * 0.7 * (this.sway.step(this.seconds, 2.2) - 0.5);
    this.air.tune(expLerp(400, 2200, tone) * sway, 0.6);
    for (let i = 0; i < BLOCK; i++) {
      this.air.process(this.pink.next());
      const air = this.air.band * 0.16;
      left[i]! += this.filter[0].low(this.brown[0].next()) * 0.85 * sway + air;
      right[i]! += this.filter[1].low(this.brown[1].next()) * 0.85 * sway + air;
    }
  }
}

class Cabin extends TextureModel {
  private brown = [new Brown(this.random), new Brown(this.random)] as const;
  private pink = [new Pink(this.random), new Pink(this.random)] as const;
  private low = [new Sweep(this.sampleRate), new Sweep(this.sampleRate)] as const;
  private air = [new Sweep(this.sampleRate), new Sweep(this.sampleRate)] as const;
  private phases = [0, 0.3, 0.6];
  private sway = new Wander(this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const sway = 1 + motion * 0.3 * (this.sway.step(this.seconds, 7) - 0.5);
    this.low[0].tune(expLerp(200, 700, tone) * sway, 0.6);
    this.low[1].tune(expLerp(210, 730, tone) * sway, 0.6);
    this.air[0].tune(expLerp(900, 3500, tone), 0.5);
    this.air[1].tune(expLerp(950, 3700, tone), 0.5);
    const hum = lerp(0.01, 0.09, density);
    for (let i = 0; i < BLOCK; i++) {
      let tones = 0;
      for (let partial = 0; partial < 3; partial++) {
        const frequency = [84, 126.4, 168.7][partial]! * sway;
        this.phases[partial] = (this.phases[partial]! + frequency / this.sampleRate) % 1;
        tones += Math.sin(this.phases[partial]! * TAU) / (partial + 1);
      }
      this.low[0].process(this.brown[0].next());
      this.low[1].process(this.brown[1].next());
      this.air[0].process(this.pink[0].next());
      this.air[1].process(this.pink[1].next());
      left[i]! += this.low[0].low + this.air[0].band * 0.25 + tones * hum;
      right[i]! += this.low[1].low + this.air[1].band * 0.25 + tones * hum;
    }
  }
}

class Fan extends TextureModel {
  private pink = [new Pink(this.random), new Pink(this.random)] as const;
  private filter = [new Sweep(this.sampleRate), new Sweep(this.sampleRate)] as const;
  private blade = 0;
  private motor = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.filter[0].tune(expLerp(500, 3800, tone), 0.6);
    this.filter[1].tune(expLerp(520, 4000, tone), 0.6);
    const bladeRate = lerp(11, 26, density);
    for (let i = 0; i < BLOCK; i++) {
      this.blade = (this.blade + bladeRate / this.sampleRate) % 1;
      this.motor = (this.motor + 119.6 / this.sampleRate) % 1;
      const angle = this.motor * TAU;
      const hum = Math.sin(angle) * 0.05 + Math.sin(angle * 2) * 0.022 + Math.sin(angle * 3) * 0.008;
      const chop = 1 + motion * 0.35 * Math.sin(this.blade * TAU);
      this.filter[0].process(this.pink[0].next());
      this.filter[1].process(this.pink[1].next());
      left[i]! += this.filter[0].low * chop * 0.8 + hum;
      right[i]! += this.filter[1].low * chop * 0.8 + hum;
    }
  }
}

class Vinyl extends TextureModel {
  private pops = new Bursts(this.sampleRate, 32, this.random);
  private pink = new Pink(this.random);
  private brown = new Brown(this.random);
  private hiss = new OnePole(this.sampleRate, 1800);
  private rumble = new OnePole(this.sampleRate, 70);
  private turn = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.turn = (this.turn + this.seconds / 1.8) % 1;
    const turning = 1 + motion * 0.8 * Math.sin(this.turn * TAU);
    for (let i = 0; i < BLOCK; i++) {
      const value =
        this.hiss.high(this.pink.next()) * 0.06 * (0.4 + tone) + this.rumble.low(this.brown.next()) * 0.12;
      left[i]! += value;
      right[i]! += value;
    }
    for (let n = this.arrivals(expLerp(4, 60, density) * turning); n > 0; n--) {
      const size = this.random.next() ** 6;
      const frequency = expLerp(1200, 7500, this.random.next()) * lerp(0.6, 1.3, tone);
      this.pops.strike(
        frequency,
        0.9,
        0.05 + size * 1.1,
        0.002 + size * 0.008,
        this.random.bipolar() * 0.5,
        this.jitter(),
      );
    }
    this.pops.render(left, right);
  }
}

class Clock extends TextureModel {
  private ticks = new Bursts(this.sampleRate, 6, this.random);
  private body = new Pings(this.sampleRate, 16);
  private countdown = 0;
  private beat = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.countdown -= this.seconds;
    if (this.countdown <= 0) {
      this.countdown += density < 0.35 ? 1 : density < 0.7 ? 0.5 : 0.25;
      const tock = this.beat++ % 2 === 1;
      const pitch =
        expLerp(1100, 3400, tone) * (tock ? 0.82 : 1) * (1 + motion * 0.02 * this.random.bipolar());
      const pan = (tock ? 1 : -1) * motion * 0.4;
      this.ticks.strike(pitch * 1.7, 1.4, 0.9, 0.012, pan);
      this.body.strike(pitch, 0.35, 0.035, pan, 1, 0.0003);
      this.body.strike(pitch * 0.41, 0.2, 0.07, pan, 1, 0.0005);
      this.ticks.strike(pitch * 1.2, 1.4, 0.3, 0.01, pan, 0.028);
    }
    this.ticks.render(left, right);
    this.body.render(left, right);
  }
}

class Heartbeat extends TextureModel {
  private thumps = new Pings(this.sampleRate, 12);
  private countdown = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.countdown -= this.seconds;
    if (this.countdown <= 0) {
      const period = 60 / lerp(48, 100, density);
      this.countdown += period * (1 + motion * 0.08 * this.random.bipolar());
      const pitch = lerp(46, 78, tone);
      this.thumps.strike(pitch, 0.9, 0.2, 0, 0.12, 0.008);
      this.thumps.strike(pitch * 2.1, 0.25, 0.1, 0, 0.1, 0.006);
      this.thumps.strike(pitch * 1.25, 0.6, 0.16, 0, 0.12, 0.007, period * 0.3);
      this.thumps.strike(pitch * 2.6, 0.18, 0.08, 0, 0.1, 0.005, period * 0.3);
    }
    this.thumps.render(left, right);
  }
}

class Purr extends TextureModel {
  private pink = new Pink(this.random);
  private brown = new Brown(this.random);
  private filter = new Sweep(this.sampleRate);
  private pulse = 0;
  private breath = 0;
  private level = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.breath = (this.breath + this.seconds / lerp(3.4, 2, density)) % 1;
    const inhale = this.breath < 0.46;
    const part = inhale ? this.breath / 0.46 : (this.breath - 0.52) / 0.48;
    const target = part < 0 ? 0 : Math.sin(clamp(part, 0, 1) * Math.PI) ** 0.5 * (inhale ? 0.7 : 1);
    const rate = (inhale ? 27.5 : 24.5) * (1 + motion * 0.05 * this.random.bipolar());
    this.filter.tune(expLerp(160, 650, tone) * (inhale ? 1.25 : 1), 0.9);
    const step = (target - this.level) / BLOCK / 8;
    for (let i = 0; i < BLOCK; i++) {
      this.level += step;
      this.pulse = (this.pulse + rate / this.sampleRate) % 1;
      const flutter = Math.exp(-this.pulse * 7) * Math.min(1, this.pulse * 40);
      this.filter.process((this.pink.next() + this.brown.next() * 0.8) * flutter * 3);
      const value = this.filter.low * this.level;
      left[i]! += value;
      right[i]! += value;
    }
  }
}

class Bowls extends TextureModel {
  private partials = new Pings(this.sampleRate, 48);
  private wait = 0.3;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      this.wait = this.random.between(0.7, 1.4) * expLerp(18, 4, density);
      const pitch = this.scaleNote(3, 2);
      const level = this.random.between(0.6, 1) * 0.34;
      const beating = lerp(0.3, 1.6, motion);
      [1, 2.71, 5.15, 8.43].forEach((ratio, index) => {
        const amount = level * lerp(0.28, 0.75, tone) ** index;
        const decay = 13 / (1 + index * 0.9);
        const attack = index === 0 ? 0.03 : 0.004;
        this.partials.strike(pitch * ratio, amount, decay, -0.5, 1, attack);
        this.partials.strike(pitch * ratio + beating * (1 + index * 0.4), amount, decay, 0.5, 1, attack);
      });
    }
    this.partials.render(left, right);
  }
}

class Chimes extends TextureModel {
  private tubes = new Pings(this.sampleRate, 64);
  private gust = new Wander(this.random);
  private tuning: number[] = [];

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    if (this.tuning.length === 0) {
      for (let n = 0; n < 7; n++) this.tuning.push(this.scaleNote(5, 2));
    }
    const gust = this.gust.step(this.seconds, 3) ** (1 + motion * 3) * (1 + motion);
    for (let n = this.arrivals(expLerp(0.35, 5, density) * gust); n > 0; n--) {
      const tube = Math.floor(this.random.next() * this.tuning.length);
      const pitch = this.tuning[tube]! * lerp(0.5, 1.02, tone > 0.3 ? 1 : 0);
      const level = this.random.between(0.05, 0.2);
      const pan = (tube / 6) * 1.6 - 0.8;
      this.tubes.strike(pitch, level, 3.2, pan, 1, 0.001, this.jitter());
      this.tubes.strike(pitch * 2.756, level * lerp(0.15, 0.6, tone), 1.5, pan, 1, 0.0006, this.jitter());
      this.tubes.strike(pitch * 5.404, level * lerp(0.05, 0.3, tone), 0.6, pan, 1, 0.0004, this.jitter());
    }
    this.tubes.render(left, right);
  }

  override update(layer: TextureLayer, scene: Scene): void {
    if (scene.root !== this.scene.root || scene.scale !== this.scene.scale) this.tuning = [];
    super.update(layer, scene);
  }
}

const MODELS = {
  rain: Rain,
  ocean: Ocean,
  wind: Wind,
  leaves: Leaves,
  stream: Stream,
  underwater: Underwater,
  thunder: Thunder,
  fire: Fire,
  birds: Birds,
  crickets: Crickets,
  cafe: Cafe,
  traffic: Traffic,
  train: Train,
  cabin: Cabin,
  fan: Fan,
  vinyl: Vinyl,
  clock: Clock,
  heartbeat: Heartbeat,
  purr: Purr,
  bowls: Bowls,
  chimes: Chimes,
  owls: Owls,
  frogs: Frogs,
  gulls: Gulls,
  cicadas: Cicadas,
  wolves: Wolves,
  whales: Whales,
  drips: Drips,
  'washing machine': WashingMachine,
  typing: Typing,
  footsteps: Footsteps,
  'church bells': ChurchBells,
  ship: Ship,
} satisfies Record<Texture, Model>;

export type TextureSource = TextureModel;

export function createTexture(
  sampleRate: number,
  seed: number,
  layer: TextureLayer,
  scene: Scene,
): TextureSource {
  const Model = findVariant(layer.sound, layer.variant).id ? kindModel(layer) : MODELS[layer.sound];
  return new Model(sampleRate, seed, layer, scene);
}
