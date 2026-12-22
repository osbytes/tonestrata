import type { Scene, TextureLayer } from '../scene.ts';
import {
  BLOCK,
  Brown,
  Bursts,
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

/** Drops into still water. Without motion it is a dripping tap; with it, a cave. */
export class Drips extends TextureModel {
  private drops = new Pings(this.sampleRate, 48);
  private spots = Array.from({ length: 5 }, (_, index) => ({
    wait: 0.1 + index * 0.6,
    pitch: expLerp(620, 1700, this.random.next()),
    pan: index === 0 ? 0 : this.random.bipolar() * 0.9,
    level: index === 0 ? 1 : this.random.between(0.35, 0.8),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const count = 1 + Math.round(motion * 4);
    const period = expLerp(4.5, 0.3, density) * count ** 0.7;
    for (const spot of this.spots.slice(0, count)) {
      spot.wait -= this.seconds;
      if (spot.wait > 0) continue;
      spot.wait += period * lerp(1, this.random.between(0.4, 1.7), motion);
      const pitch = spot.pitch * expLerp(0.6, 1.6, tone) * (1 + 0.12 * motion * this.random.bipolar());
      const level = 0.4 * spot.level;
      // A click as the drop lands, then the bubble it traps, whose pitch rises as it closes.
      this.drops.strike(pitch * 2.6, level * 0.3, 0.012, spot.pan, 1, 0.0003);
      this.drops.strike(pitch, level, 0.09, spot.pan, 14, 0.002, 0.012);
      this.drops.strike(pitch * 1.4, level * 0.35, 0.06, spot.pan, 10, 0.002, 0.075);
      this.drops.strike(pitch * 1.1, level * 0.12 * motion, 0.12, -spot.pan, 8, 0.004, 0.21);
      this.drops.strike(pitch * 1.1, level * 0.06 * motion, 0.14, spot.pan * 0.5, 8, 0.006, 0.37);
    }
    this.drops.render(left, right);
  }
}

/** A drum turning over wet clothes. Density is its speed, up to a spin; motion lets it stop and reverse. */
export class WashingMachine extends TextureModel {
  private water = [new Pink(this.random), new Pink(this.random)] as const;
  private slosh = [new Sweep(this.sampleRate), new Sweep(this.sampleRate)] as const;
  private rumble = new Brown(this.random);
  private body = new OnePole(this.sampleRate, 130);
  private thuds = new Pings(this.sampleRate, 12);
  private splashes = new Bursts(this.sampleRate, 8, this.random);
  private whine = new Saw();
  private whineFilter = new OnePole(this.sampleRate, 420);
  private hum = 0;
  private turn = 0;
  private cycle = 0;
  private speed = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.cycle = (this.cycle + this.seconds / 16) % 1;
    const running = motion < 0.1 || this.cycle < 0.9 ? 1 : 0;
    // The drum is heavy, so it takes a moment to get going.
    this.speed += (running - this.speed) * Math.min(1, this.seconds * 3);
    const spin = Math.max(0, (density - 0.6) / 0.4);
    const before = Math.floor(this.turn * 3);
    this.turn += expLerp(0.55, 1.1, density) * (1 + spin * 5) * this.speed * this.seconds;
    if (Math.floor(this.turn * 3) !== before && this.speed > 0.2) {
      const weight = this.random.between(0.5, 1) * (1 - spin * 0.6);
      this.thuds.strike(this.random.between(52, 68), weight * 0.5, 0.16, 0, 0.2, 0.006);
      this.splashes.strike(
        expLerp(350, 1300, tone),
        0.9,
        weight * 0.45,
        0.22,
        this.random.bipolar() * 0.3,
        0.03,
      );
    }
    this.turn %= 1;
    const wash =
      (0.25 + 0.75 * Math.abs(Math.sin(this.turn * 3 * Math.PI))) * lerp(1, 0.35, spin) * this.speed;
    const cutoff = expLerp(320, 1700, tone) * (0.7 + wash * 0.6);
    this.slosh[0].tune(cutoff, 0.8);
    this.slosh[1].tune(cutoff * 1.1, 0.8);
    const whinePitch = lerp(96, 210, spin) * (0.3 + 0.7 * this.speed);
    for (let i = 0; i < BLOCK; i++) {
      this.hum = (this.hum + 100 / this.sampleRate) % 1;
      const hum = Math.sin(this.hum * TAU) * 0.035 + Math.sin(this.hum * 2 * TAU) * 0.02;
      const motor = this.whineFilter.low(this.whine.next(whinePitch / this.sampleRate)) * (0.03 + spin * 0.1);
      const shared = hum + (motor + this.body.low(this.rumble.next()) * (0.35 + spin * 0.4)) * this.speed;
      this.slosh[0].process(this.water[0].next());
      this.slosh[1].process(this.water[1].next());
      left[i]! += this.slosh[0].band * wash * 0.55 + shared;
      right[i]! += this.slosh[1].band * wash * 0.55 + shared;
    }
    this.thuds.render(left, right);
    this.splashes.render(left, right);
  }
}

/** Someone writing on a keyboard: words, spaces, and pauses to think. */
export class Typing extends TextureModel {
  private clicks = new Bursts(this.sampleRate, 24, this.random);
  private keys = new Pings(this.sampleRate, 24);
  private wait = 0.1;
  private lettersLeft = 5;
  private wordsLeft = 6;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      const gap = expLerp(0.26, 0.075, density);
      const space = this.lettersLeft-- <= 0;
      this.press(space, tone);
      this.wait += gap * lerp(1, this.random.between(0.6, 1.6), 0.3 + motion * 0.7);
      if (space) {
        this.lettersLeft = 2 + Math.floor(this.random.next() * 7);
        this.wait += gap * 0.7;
        if (--this.wordsLeft <= 0) {
          this.wordsLeft = 4 + Math.floor(this.random.next() * 9);
          this.wait += 0.4 + this.random.wait(0.3 + motion * 2.2);
        }
      }
    }
    this.clicks.render(left, right);
    this.keys.render(left, right);
  }

  private press(space: boolean, tone: number): void {
    const { random } = this;
    const pan = space ? 0 : random.bipolar() * 0.4;
    const force = random.between(0.6, 1) * (space ? 1.2 : 1);
    const pitch = (space ? 0.68 : random.between(0.9, 1.12)) * expLerp(0.65, 1.5, tone);
    const click = lerp(0.25, 0.9, tone) * force;
    this.clicks.strike(3100 * pitch, 1.3, click, 0.014, pan);
    this.keys.strike(215 * pitch, force * 0.3, 0.05, pan, 0.4, 0.001, 0.004);
    this.keys.strike(870 * pitch, force * 0.1, 0.025, pan, 1, 0.0005, 0.004);
    // The key coming back up.
    this.clicks.strike(3900 * pitch, 1.5, click * 0.35, 0.01, pan, random.between(0.06, 0.1));
  }
}

/** Walking. Tone goes from soft snow to bright gravel, and motion is how much loose ground each step moves. */
export class Footsteps extends TextureModel {
  private grit = new Bursts(this.sampleRate, 72, this.random);
  private heels = new Pings(this.sampleRate, 8);
  private wait = 0.1;
  private foot = 1;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      this.wait += (60 / lerp(62, 158, density)) * this.random.between(0.96, 1.04);
      this.foot = -this.foot;
      const pan = this.foot * 0.18;
      const force = this.random.between(0.75, 1) * (this.foot > 0 ? 1 : 0.92);
      this.heels.strike(88, force * 0.5, 0.09, pan, 0.15, 0.002);
      this.grit.strike(expLerp(240, 620, tone), 0.7, force * 0.8, 0.055, pan);
      const grains = Math.round(5 + motion * 26);
      for (let n = 0; n < grains; n++) {
        // Heel first, then the weight rolls on to the toe.
        const time = n % 3 === 0 ? this.random.next() * 0.05 : 0.07 + this.random.next() * 0.15;
        const size = this.random.next() ** 2;
        this.grit.strike(
          expLerp(600, 3600, tone) * this.random.between(0.6, 1.6),
          1.4,
          force * (0.12 + size * 0.45),
          0.008 + size * 0.03,
          pan + this.random.bipolar() * 0.1,
          time,
        );
      }
    }
    this.grit.render(left, right);
    this.heels.render(left, right);
  }
}

/** Partials of a tuned bell against its strike note: hum, prime, tierce, quint, nominal and above. */
const BELL: readonly (readonly [ratio: number, amount: number, decay: number])[] = [
  [0.5, 0.55, 9],
  [1, 0.8, 5.5],
  [1.19, 0.6, 4.5],
  [1.5, 0.25, 3],
  [2, 1, 3.6],
  [2.51, 0.3, 1.6],
  [3.01, 0.35, 1.3],
  [4.17, 0.2, 0.8],
];

/** One bell tolling, or with motion a ring of them, whose order changes each time round. */
export class ChurchBells extends TextureModel {
  private partials = new Pings(this.sampleRate, 120);
  private wait = 0.2;
  private position = 0;
  private round = 0;
  private order: number[] = [];

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      const bells = 1 + Math.round(motion * 5);
      if (this.order.length !== bells) {
        this.order = this.tuning(bells);
        this.position = 0;
      }
      const pitch = this.order[this.position]!;
      this.toll(pitch, bells === 1 ? 0 : (this.position / (bells - 1)) * 1.2 - 0.6, tone);
      this.wait += expLerp(4.5, 0.32, density) * this.random.between(0.97, 1.03);
      if (++this.position >= bells) {
        this.position = 0;
        // Bell ringers swap neighbours, starting from the first bell or the second in turn.
        for (let n = this.round++ % 2; n + 1 < bells; n += 2)
          [this.order[n], this.order[n + 1]] = [this.order[n + 1]!, this.order[n]!];
        if (bells > 1) this.wait += expLerp(1.6, 0.25, density);
      }
    }
    this.partials.render(left, right);
  }

  private toll(pitch: number, pan: number, tone: number): void {
    const level = this.random.between(0.85, 1) * 0.15;
    BELL.forEach(([ratio, amount, decay], index) => {
      const bright = index < 2 ? 1 : lerp(0.35, 1.25, tone);
      this.partials.strike(pitch * ratio, level * amount * bright, decay, pan, 1, 0.002);
    });
  }

  /** The highest bell first, as ringers do. */
  private tuning(bells: number): number[] {
    const notes = new Set<number>();
    for (let tries = 0; notes.size < bells && tries < 200; tries++) notes.add(this.scaleNote(4, 2));
    return [...notes].sort((a, b) => b - a);
  }

  override update(layer: TextureLayer, scene: Scene): void {
    if (scene.root !== this.scene.root || scene.scale !== this.scene.scale) this.order = [];
    super.update(layer, scene);
  }
}

/** Below deck on a wooden ship: timbers creak as it rolls, and water slides past the hull. */
export class Ship extends TextureModel {
  private roll = this.random.next();
  private water = [new Pink(this.random), new Pink(this.random)] as const;
  private hull = [new Sweep(this.sampleRate), new Sweep(this.sampleRate)] as const;
  private deep = new Brown(this.random);
  private deepFilter = new OnePole(this.sampleRate, 110);
  private lap = new Wander(this.random);
  private timbers = [-0.6, 0.1, 0.65].map((pan, index) => ({
    pan,
    wait: 0.2 + index * 1.1,
    age: 0,
    length: 0,
    rate: 40,
    slip: 0,
    level: 0,
    wood: [380, 830, 1500].map((pitch) => ({
      pitch: pitch * (1 + index * 0.17),
      filter: new Sweep(this.sampleRate),
    })),
  }));

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.roll = (this.roll + this.seconds / lerp(9, 5, motion)) % 1;
    const lean = Math.sin(this.roll * TAU);
    const lap = (0.3 + 0.7 * this.lap.step(this.seconds, 1.4)) * (1 + lean * 0.6 * motion);
    this.hull[0].tune(expLerp(260, 1100, tone) * (0.7 + lap * 0.5), 0.7);
    this.hull[1].tune(expLerp(280, 1200, tone) * (0.7 + lap * 0.5), 0.7);
    for (let i = 0; i < BLOCK; i++) {
      this.hull[0].process(this.water[0].next());
      this.hull[1].process(this.water[1].next());
      const deep = this.deepFilter.low(this.deep.next()) * 0.4;
      left[i]! += this.hull[0].low * lap * 0.3 * (1 - lean * 0.25) + deep;
      right[i]! += this.hull[1].low * lap * 0.3 * (1 + lean * 0.25) + deep;
    }
    for (const timber of this.timbers) {
      if (timber.length === 0) {
        // Wood gives way while the ship leans hardest.
        timber.wait -= this.seconds * (0.3 + Math.abs(lean) * 1.4);
        if (timber.wait > 0) continue;
        timber.age = 0;
        timber.length = this.random.between(0.35, 1.5);
        timber.rate = this.random.between(22, 60);
        timber.level = this.random.between(0.4, 1);
        for (const { pitch, filter } of timber.wood)
          filter.tune(pitch * expLerp(0.7, 1.45, tone) * this.random.between(0.93, 1.07), 9);
      }
      timber.age += this.seconds;
      const position = timber.age / timber.length;
      if (position >= 1) {
        timber.length = 0;
        timber.wait = 0.2 + this.random.wait(expLerp(7, 0.8, density));
      }
      const push = Math.sin(Math.min(1, position) * Math.PI);
      const rate = timber.rate * (0.6 + push * 1.5);
      const gainLeft = Math.cos(((timber.pan + 1) * Math.PI) / 4);
      const gainRight = Math.sin(((timber.pan + 1) * Math.PI) / 4);
      for (let i = 0; i < BLOCK; i++) {
        timber.slip += rate / this.sampleRate;
        let shove = 0;
        // Sticks, then slips: each slip knocks the wood once.
        if (timber.slip >= 1) {
          timber.slip = this.random.next() * 0.25;
          shove = push * timber.level * this.random.between(6, 11);
        }
        let value = 0;
        for (let n = 0; n < timber.wood.length; n++) {
          const { filter } = timber.wood[n]!;
          filter.process(shove);
          value += filter.band / (1 + n * 0.5);
        }
        left[i]! += value * gainLeft;
        right[i]! += value * gainRight;
      }
    }
  }
}
