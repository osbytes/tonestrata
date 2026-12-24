import type { VariantOf } from '../../variants.ts';
import { Bursts, clamp, expLerp, lerp, Pings, Wander } from '../primitives.ts';
import { TextureModel } from '../texture-model.ts';
import { Bed } from './bed.ts';

type Range = readonly [low: number, high: number];
const along = ([low, high]: Range, amount: number) => expLerp(low, high, amount);

/** What rain falls on decides nearly everything about how it sounds. */
interface Surface {
  /** The hiss of the rain all round: how bright it is from dark to bright tone, and how loud. */
  bed: Range;
  bedLevel: number;
  /** Drops a second. */
  rate: Range;
  /** What a drop makes ring, in Hz. */
  pitch: Range;
  /** Pitches the surface always rings at, in place of ones that depend on the drop. */
  modes?: readonly number[];
  ring: number;
  ringLevel: number;
  /** How many times the pitch multiplies in a second: a bubble closing rises. */
  glide?: number;
  splash: Range;
  splashLevel: number;
  splashDecay: number;
  bounces?: number;
  /** Fat drops that gather and then fall. */
  gathered?: { rate: Range; pitch: Range; ring: number; level: number };
}

const SURFACES: Record<VariantOf<'rain'>, Surface> = {
  'tin roof': {
    bed: [900, 5000],
    bedLevel: 0.12,
    rate: [5, 130],
    pitch: [400, 3600],
    modes: [412, 731, 1187, 1724, 2563, 3610],
    ring: 0.1,
    ringLevel: 0.12,
    splash: [1600, 4200],
    splashLevel: 0.22,
    splashDecay: 0.012,
  },
  tent: {
    bed: [280, 1100],
    bedLevel: 0.3,
    rate: [5, 120],
    pitch: [130, 380],
    ring: 0.04,
    ringLevel: 0.26,
    splash: [350, 1100],
    splashLevel: 0.6,
    splashDecay: 0.022,
  },
  window: {
    bed: [260, 1300],
    bedLevel: 0.24,
    rate: [3, 75],
    pitch: [1700, 4600],
    ring: 0.014,
    ringLevel: 0.14,
    splash: [2200, 6500],
    splashLevel: 0.2,
    splashDecay: 0.008,
    gathered: { rate: [0.15, 1.6], pitch: [300, 700], ring: 0.05, level: 0.1 },
  },
  leaves: {
    bed: [1300, 6500],
    bedLevel: 0.16,
    rate: [8, 190],
    pitch: [700, 1500],
    ring: 0.01,
    ringLevel: 0.02,
    splash: [800, 4200],
    splashLevel: 0.42,
    splashDecay: 0.02,
    gathered: { rate: [0.4, 4], pitch: [240, 620], ring: 0.045, level: 0.2 },
  },
  puddles: {
    bed: [2000, 11_000],
    bedLevel: 0.13,
    rate: [5, 120],
    pitch: [480, 2300],
    ring: 0.055,
    ringLevel: 0.13,
    glide: 14,
    splash: [2500, 7000],
    splashLevel: 0.12,
    splashDecay: 0.015,
  },
  hail: {
    bed: [1300, 7000],
    bedLevel: 0.08,
    rate: [3, 55],
    pitch: [1400, 5200],
    ring: 0.009,
    ringLevel: 0.2,
    splash: [1800, 6500],
    splashLevel: 0.55,
    splashDecay: 0.006,
    bounces: 3,
  },
};

export class RainOn extends TextureModel {
  private surface = SURFACES[this.layer.variant as VariantOf<'rain'>];
  private bed = new Bed(this.sampleRate, this.random, 'pink', 'low', this.surface.bed[0] / 3);
  private rings = new Pings(this.sampleRate, 96);
  private splashes = new Bursts(this.sampleRate, 40, this.random);
  private gust = new Wander(this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { surface } = this;
    const gust = 1 + motion * 0.9 * (this.gust.step(this.seconds, 5) - 0.5);
    const level = surface.bedLevel * lerp(0.25, 1.75, density) * gust;
    this.bed.render(left, right, along(surface.bed, tone) * gust, 0.6, level);
    for (let n = this.arrivals(along(surface.rate, density) * gust); n > 0; n--) this.land(tone);
    if (surface.gathered) {
      const { rate, pitch, ring, level: loud } = surface.gathered;
      for (let n = this.arrivals(along(rate, density)); n > 0; n--) {
        const pan = this.random.bipolar() * 0.8;
        const frequency = along(pitch, this.random.next()) * lerp(0.8, 1.25, tone);
        this.rings.strike(frequency, loud, ring, pan, 1.5, 0.001, this.jitter());
        this.splashes.strike(frequency * 4, 0.9, loud * 1.4, 0.025, pan, this.jitter());
      }
    }
    this.rings.render(left, right);
    this.splashes.render(left, right);
  }

  private land(tone: number): void {
    const { surface, random } = this;
    const pan = random.bipolar() * 0.9;
    const own = along(surface.pitch, random.next()) * lerp(0.75, 1.3, tone);
    const splash = along(surface.splash, random.next()) * lerp(0.75, 1.3, tone);
    let size = 0.12 + random.next() ** 3;
    let time = this.jitter();
    for (let bounce = 0; bounce <= (surface.bounces ?? 0); bounce++) {
      if (surface.modes) {
        // A drop wakes a couple of the sheet's own notes, and which ones depends on where it lands.
        for (let n = 0; n < 2; n++) {
          const mode = random.pick(surface.modes) * lerp(0.8, 1.2, tone);
          const ring = surface.ring * random.between(0.5, 1.3);
          this.rings.strike(mode, surface.ringLevel * size, ring, pan, 1, 0.0004, time);
        }
      } else {
        const ring = surface.ring * (0.6 + size);
        this.rings.strike(own, surface.ringLevel * size, ring, pan, surface.glide ?? 1.5, 0.0005, time);
      }
      this.splashes.strike(
        splash,
        1.2,
        surface.splashLevel * size,
        surface.splashDecay * (0.6 + size),
        pan,
        time,
      );
      time += random.between(0.03, 0.09) * (1 - bounce * 0.25);
      size *= 0.4;
    }
  }
}

interface Coast {
  /** Seconds from one wave to the next in the same place. */
  length: Range;
  /** Brightness of a wave at its quietest and loudest, in Hz. */
  colour: Range;
  /** How sudden the break is: higher waits longer and then falls at once. */
  steep: number;
  rumble: number;
  /** Foam running back down the shore. */
  drain: number;
  /** Stones a second dragged back with the water. */
  stones?: number;
  /** Small slaps of water against the edge. */
  laps?: number;
  floor: number;
}

const COASTS: Record<VariantOf<'ocean'>, Coast> = {
  breakers: { length: [11, 17], colour: [140, 5200], steep: 5, rumble: 1.1, drain: 0.22, floor: 0.1 },
  pebbles: {
    length: [6.5, 10],
    colour: [260, 3400],
    steep: 2.6,
    rumble: 0.3,
    drain: 0.1,
    stones: 260,
    floor: 0.06,
  },
  lake: {
    length: [2.4, 4.6],
    colour: [180, 1300],
    steep: 1.6,
    rumble: 0.15,
    drain: 0.02,
    laps: 9,
    floor: 0.12,
  },
};

export class Shore extends TextureModel {
  private coast = COASTS[this.layer.variant as VariantOf<'ocean'>];
  private waves = [0, 0.4, 0.75].map((phase) => ({
    phase,
    length: this.random.between(...this.coast.length),
    height: this.random.between(0.7, 1),
    water: new Bed(this.sampleRate, this.random, 'pink', 'low', 70),
    foam: new Bed(this.sampleRate, this.random, 'pink', 'high'),
  }));
  private deep = new Bed(this.sampleRate, this.random, 'brown');
  private stones = new Pings(this.sampleRate, 96);
  private laps = new Pings(this.sampleRate, 32);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { coast, random } = this;
    let weight = 0;
    for (const wave of this.waves) {
      wave.phase += this.seconds / (wave.length * lerp(1.6, 0.65, density));
      if (wave.phase >= 1) {
        wave.phase -= 1;
        wave.length = random.between(...coast.length);
        wave.height = random.between(1 - 0.7 * motion, 1);
      }
      const breaking = 0.5;
      const build =
        wave.phase < breaking
          ? (wave.phase / breaking) ** coast.steep
          : ((1 - wave.phase) / (1 - breaking)) ** 1.8;
      const back = wave.phase > breaking ? Math.sin(((wave.phase - breaking) / (1 - breaking)) * Math.PI) : 0;
      const level = (coast.floor + build) * wave.height;
      weight += build * wave.height;
      const [dark, bright] = coast.colour;
      const cutoff = expLerp(dark, bright * expLerp(0.45, 2, tone), Math.min(1, build));
      wave.water.render(left, right, cutoff, 0.6, level * 0.6);
      wave.foam.render(left, right, 2600, 0.6, back * coast.drain * wave.height * (0.4 + tone));
      const stones = (coast.stones ?? 0) * back ** 1.5 * wave.height * lerp(0.5, 1.4, density);
      for (let n = this.arrivals(stones); n > 0; n--) {
        const size = random.next() ** 2;
        const pitch = expLerp(4200, 900, size) * lerp(0.75, 1.3, tone);
        this.stones.strike(
          pitch * random.between(0.8, 1.2),
          0.03 + size * 0.11,
          0.007 + size * 0.012,
          random.bipolar() * 0.8,
          1,
          0.0003,
          this.jitter(),
        );
      }
      for (let n = this.arrivals((coast.laps ?? 0) * build * lerp(0.5, 1.6, density)); n > 0; n--) {
        const pitch = expLerp(260, 1000, random.next()) * lerp(0.75, 1.35, tone);
        this.laps.strike(
          pitch,
          random.between(0.03, 0.14),
          0.08,
          random.bipolar() * 0.7,
          9,
          0.004,
          this.jitter(),
        );
      }
    }
    this.deep.render(left, right, lerp(90, 170, tone), 0.7, coast.rumble * Math.min(1.2, weight));
    this.stones.render(left, right);
    this.laps.render(left, right);
  }
}

interface Air {
  /** What the wind sings through: pitch from dark to bright tone, in Hz, and how narrow the gap is. */
  voices: readonly { pan: number; pitch: number; q: number; level: number }[];
  tone: Range;
  /** Seconds between gusts, from calm to restless. */
  gust: Range;
  bend: number;
  rumble: number;
  hiss: number;
}

const AIRS: Record<VariantOf<'wind'>, Air> = {
  whistling: {
    voices: [
      { pan: -0.5, pitch: 1, q: 26, level: 1.5 },
      { pan: 0.45, pitch: 1.52, q: 34, level: 1.1 },
    ],
    tone: [330, 1050],
    gust: [6, 1.6],
    bend: 1.1,
    rumble: 0.5,
    hiss: 0.02,
  },
  pines: {
    voices: [
      { pan: -0.7, pitch: 1, q: 0.6, level: 0.7 },
      { pan: 0.7, pitch: 1.35, q: 0.6, level: 0.7 },
    ],
    tone: [550, 1900],
    gust: [10, 4],
    bend: 0.5,
    rumble: 0.12,
    hiss: 0.13,
  },
  gale: {
    voices: [
      { pan: -0.6, pitch: 1, q: 1.2, level: 1 },
      { pan: 0.6, pitch: 1.4, q: 1.4, level: 1 },
      { pan: 0, pitch: 4.4, q: 9, level: 0.22 },
    ],
    tone: [130, 420],
    gust: [2.6, 0.7],
    bend: 0.9,
    rumble: 1.5,
    hiss: 0.05,
  },
};

export class WindThrough extends TextureModel {
  private air = AIRS[this.layer.variant as VariantOf<'wind'>];
  private voices = this.air.voices.map((voice) => ({
    ...voice,
    bed: new Bed(this.sampleRate, this.random, 'pink', 'band'),
    strength: new Wander(this.random),
    bend: new Wander(this.random),
  }));
  private low = new Bed(this.sampleRate, this.random, 'brown');
  private high = new Bed(this.sampleRate, this.random, 'pink', 'high');
  private gust = new Wander(this.random);
  private side = [new Float32Array(128), new Float32Array(128)] as const;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { air } = this;
    const period = lerp(...air.gust, motion);
    const gust = lerp(0.65, this.gust.step(this.seconds, period) ** 1.4 * 1.5, 0.25 + motion * 0.7);
    const force = lerp(0.45, 1.3, density) * gust;
    const [near, far] = this.side;
    for (const voice of this.voices) {
      const own = voice.strength.step(this.seconds, period * 0.8);
      const bend = 2 ** ((voice.bend.step(this.seconds, period) - 0.5) * air.bend + (gust - 0.7) * 0.4);
      near.fill(0);
      far.fill(0);
      const level = voice.level * force * lerp(1, own * 1.7, 0.35 + motion * 0.5);
      voice.bed.render(near, far, along(air.tone, tone) * voice.pitch * bend, voice.q, level);
      const gainLeft = Math.cos(((voice.pan + 1) * Math.PI) / 4) * Math.SQRT2;
      const gainRight = Math.sin(((voice.pan + 1) * Math.PI) / 4) * Math.SQRT2;
      for (let i = 0; i < near.length; i++) {
        left[i]! += near[i]! * gainLeft;
        right[i]! += far[i]! * gainRight;
      }
    }
    this.low.render(left, right, lerp(110, 220, tone), 0.7, air.rumble * force);
    this.high.render(left, right, lerp(2600, 4200, tone), 0.6, air.hiss * force * (0.4 + tone));
  }
}

interface Foliage {
  bed: number;
  bedPitch: Range;
  /** Rustles a second. */
  rate: Range;
  pitch: Range;
  decay: Range;
  level: number;
  /** Quick shakes a second within a gust, as stiff leaves clatter. */
  flutter?: number;
  /** Hollow stems knocking together. */
  knocks?: Range;
}

const FOLIAGE: Record<VariantOf<'leaves'>, Foliage> = {
  dry: {
    bed: 0.05,
    bedPitch: [2200, 5000],
    rate: [10, 170],
    pitch: [1500, 7000],
    decay: [0.004, 0.03],
    level: 0.4,
  },
  bamboo: {
    bed: 0.3,
    bedPitch: [1400, 4600],
    rate: [8, 120],
    pitch: [1800, 6500],
    decay: [0.012, 0.05],
    level: 0.14,
    knocks: [0.25, 4.5],
  },
  palms: {
    bed: 0.16,
    bedPitch: [900, 2800],
    rate: [20, 260],
    pitch: [700, 3400],
    decay: [0.012, 0.05],
    level: 0.4,
    flutter: 8.5,
  },
};

export class Rustle extends TextureModel {
  private foliage = FOLIAGE[this.layer.variant as VariantOf<'leaves'>];
  private bed = new Bed(this.sampleRate, this.random, 'pink', 'high');
  private leaves = new Bursts(this.sampleRate, 56, this.random);
  private stems = new Pings(this.sampleRate, 36);
  private gust = new Wander(this.random);
  private shake = 0;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { foliage, random } = this;
    const gust = lerp(0.55, this.gust.step(this.seconds, 2.8) ** 2 * 1.8, 0.2 + motion * 0.8);
    this.bed.render(left, right, along(foliage.bedPitch, tone), 0.7, foliage.bed * gust);
    this.shake = (this.shake + this.seconds * (foliage.flutter ?? 0)) % 1;
    const flutter = foliage.flutter ? 2.4 * Math.sin(this.shake * Math.PI) ** 4 : 1;
    for (let n = this.arrivals(along(foliage.rate, density) * gust * flutter); n > 0; n--) {
      const size = random.next() ** 3;
      const pitch = along(foliage.pitch, random.next()) * lerp(0.7, 1.3, tone);
      const level = foliage.level * (0.2 + size);
      this.leaves.strike(pitch, 1.6, level, lerp(...foliage.decay, size), random.bipolar(), this.jitter());
    }
    if (foliage.knocks) {
      for (let n = this.arrivals(along(foliage.knocks, density) * gust); n > 0; n--) this.knock(tone);
    }
    this.leaves.render(left, right);
    this.stems.render(left, right);
  }

  /** Two stems touch, and often bounce. */
  private knock(tone: number): void {
    const { random } = this;
    const pitch = expLerp(320, 900, random.next()) * expLerp(0.75, 1.35, tone);
    const pan = random.bipolar() * 0.85;
    let level = random.between(0.08, 0.3);
    let time = this.jitter();
    for (let n = 1 + Math.floor(random.next() * 3); n > 0; n--) {
      this.stems.strike(pitch, level, 0.09, pan, 1, 0.0006, time);
      this.stems.strike(pitch * 2.62, level * 0.45, 0.045, pan, 1, 0.0004, time);
      time += random.between(0.06, 0.16);
      level *= 0.55;
    }
  }
}

interface Water {
  colour: 'pink' | 'brown';
  bed: Range;
  bedLevel: Range;
  floor: number;
  low: number;
  spray: number;
  /** Bubbles or drops a second. */
  rate: Range;
  pitch: Range;
  ring: Range;
  level: number;
  glide: Range;
  /** Jets that rise and fall. */
  pulse?: number;
}

const WATERS: Record<VariantOf<'stream'>, Water> = {
  river: {
    colour: 'brown',
    bed: [320, 1300],
    bedLevel: [0.6, 1.3],
    floor: 40,
    low: 0.5,
    spray: 0.03,
    rate: [2, 26],
    pitch: [150, 620],
    ring: [0.06, 0.2],
    level: 0.16,
    glide: [1.5, 6],
  },
  waterfall: {
    colour: 'pink',
    bed: [1600, 9000],
    bedLevel: [0.35, 0.8],
    floor: 60,
    low: 1.1,
    spray: 0.12,
    rate: [4, 40],
    pitch: [240, 1100],
    ring: [0.02, 0.06],
    level: 0.1,
    glide: [2, 12],
  },
  fountain: {
    colour: 'pink',
    bed: [1800, 6000],
    bedLevel: [0.05, 0.14],
    floor: 400,
    low: 0.05,
    spray: 0.06,
    rate: [30, 260],
    pitch: [650, 3300],
    ring: [0.012, 0.05],
    level: 0.13,
    glide: [3, 30],
    pulse: 2.2,
  },
};

export class Flow extends TextureModel {
  private water = WATERS[this.layer.variant as VariantOf<'stream'>];
  private bed = new Bed(this.sampleRate, this.random, this.water.colour, 'low', this.water.floor);
  private low = new Bed(this.sampleRate, this.random, 'brown');
  private spray = new Bed(this.sampleRate, this.random, 'pink', 'high');
  private bubbles = new Pings(this.sampleRate, 72);
  private flow = new Wander(this.random);
  private jet = new Wander(this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { water, random } = this;
    const flow = 1 + motion * 0.7 * (this.flow.step(this.seconds, 2.4) - 0.5);
    const jet = water.pulse ? lerp(1, this.jet.step(this.seconds, water.pulse) * 2, 0.3 + motion * 0.6) : 1;
    this.bed.render(
      left,
      right,
      along(water.bed, tone) * flow,
      0.6,
      lerp(...water.bedLevel, density) * flow * jet,
    );
    this.low.render(left, right, 150, 0.7, water.low * lerp(0.6, 1.2, density));
    this.spray.render(left, right, 4000, 0.6, water.spray * (0.3 + tone * 1.2) * jet);
    for (let n = this.arrivals(along(water.rate, density) * flow * jet); n > 0; n--) {
      const size = random.next();
      this.bubbles.strike(
        along(water.pitch, 1 - size) * lerp(0.75, 1.4, tone),
        water.level * (0.2 + size * random.next()),
        lerp(...water.ring, size),
        random.bipolar() * 0.8,
        random.between(...water.glide),
        0.002,
        this.jitter(),
      );
    }
    this.bubbles.render(left, right);
  }
}

/** Under the surface: a tank with its pump, someone breathing through a regulator, or the dark far below. */
export class Below extends TextureModel {
  private water = new Bed(this.sampleRate, this.random, 'brown');
  private air = new Bed(this.sampleRate, this.random, 'pink', 'band');
  private bubbles = new Pings(this.sampleRate, 72);
  private hum = new Pings(this.sampleRate, 12);
  private sway = new Wander(this.random);
  private breath = 0;
  private wait = 0.4;

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const sway = this.sway.step(this.seconds, 5);
    const bend = 2 ** ((sway - 0.5) * motion * 1.4);
    switch (this.layer.variant as VariantOf<'underwater'>) {
      case 'aquarium':
        this.water.render(left, right, expLerp(160, 700, tone), 0.8, 0.25);
        this.pump();
        this.bubble(lerp(8, 60, density) * lerp(1, sway * 2, motion), 480 * expLerp(0.7, 1.4, tone), 4, 0.1);
        break;
      case 'diver':
        this.water.render(left, right, expLerp(120, 500, tone) * bend, 0.9, 0.35);
        this.breathe(left, right);
        break;
      case 'abyss':
        this.water.render(left, right, expLerp(55, 230, tone) * bend, 1.3, 1.6);
        this.groan();
        break;
    }
    this.bubbles.render(left, right);
    this.hum.render(left, right);
  }

  private bubble(rate: number, pitch: number, range: number, level: number): void {
    const { random } = this;
    for (let n = this.arrivals(rate); n > 0; n--) {
      const size = random.next();
      this.bubbles.strike(
        pitch * expLerp(range, 1, size),
        level * (0.3 + size),
        0.03 + size * 0.06,
        random.bipolar() * 0.6,
        random.between(3, 12),
        0.003,
        this.jitter(),
      );
    }
  }

  /** An air pump: a buzz made of its first few harmonics, topped up before it can fade. */
  private pump(): void {
    this.wait -= this.seconds;
    if (this.wait > 0) return;
    this.wait = 0.5;
    [0.05, 0.035, 0.012, 0.01].forEach((level, index) => {
      this.hum.strike(100 * (index + 1), level, 2.4, 0, 1, 0.5);
    });
  }

  private breathe(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    this.breath = (this.breath + this.seconds / expLerp(9, 4, density)) % 1;
    const inhale = this.breath < 0.32 ? Math.sin((this.breath / 0.32) * Math.PI) ** 0.6 : 0;
    this.air.render(left, right, expLerp(900, 2400, tone) * (0.85 + inhale * 0.3), 1.8, inhale * 0.55);
    if (this.breath > 0.4 && this.breath < 0.85) {
      const out = Math.sin(((this.breath - 0.4) / 0.45) * Math.PI);
      this.bubble(out * lerp(35, 70, motion), 130 * expLerp(0.8, 1.3, tone), 5, 0.2);
    }
  }

  /** Something very large, or only the pressure. */
  private groan(): void {
    this.wait -= this.seconds;
    if (this.wait > 0) return;
    const { density, tone } = this.layer;
    const { random } = this;
    this.wait = random.between(0.6, 1.4) * expLerp(16, 3.5, density);
    const pitch = random.between(48, 92) * expLerp(0.8, 1.4, tone);
    const pan = random.bipolar() * 0.7;
    const glide = random.pick([0.96, 1.03, 0.9]);
    [0.5, 0.22, 0.12, 0.05].forEach((level, index) => {
      this.hum.strike(pitch * (index + 1) * 1.003 ** index, level, 6 - index, pan, glide, 1.4);
    });
  }
}

interface Storm {
  /** Average seconds between strikes. */
  gap: Range;
  length: Range;
  closeness: Range;
  /** Highest a rumble reaches, far away and overhead, in Hz. */
  reach: Range;
  onset: Range;
  crack: number;
  floor: number;
}

const STORMS: Record<VariantOf<'thunder'>, Storm> = {
  distant: {
    gap: [38, 8],
    length: [7, 13],
    closeness: [0, 0.2],
    reach: [130, 340],
    onset: [1.6, 0.7],
    crack: 0,
    floor: 0.08,
  },
  close: {
    gap: [40, 9],
    length: [4, 7],
    closeness: [0.8, 1],
    reach: [500, 4200],
    onset: [0.03, 0.004],
    crack: 1,
    floor: 0.05,
  },
  rolling: {
    gap: [16, 4],
    length: [8, 14],
    closeness: [0.15, 0.55],
    reach: [240, 1300],
    onset: [0.9, 0.2],
    crack: 0,
    floor: 0.1,
  },
};

export class Thunderstorm extends TextureModel {
  private storm = STORMS[this.layer.variant as VariantOf<'thunder'>];
  private wait = this.random.between(0.6, 2);
  private next = 0;
  /** Two at once, so that one peal can roll into the next. */
  private peals = [0, 1].map(() => ({
    bed: new Bed(this.sampleRate, this.random, 'brown'),
    roll: new Wander(this.random),
    age: 1e9,
    length: 6,
    strength: 0,
    closeness: 0,
  }));
  private floor = new Bed(this.sampleRate, this.random, 'brown');
  private cracks = new Bursts(this.sampleRate, 24, this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { storm, random } = this;
    this.wait -= this.seconds;
    if (this.wait <= 0) {
      this.wait = random.between(0.6, 1.4) * along(storm.gap, density);
      const peal = this.peals[this.next++ % 2]!;
      peal.age = 0;
      peal.length = random.between(...storm.length);
      peal.strength = random.between(0.6, 1);
      peal.closeness = random.between(...storm.closeness);
      if (storm.crack) this.crack(peal.strength, tone);
    }
    for (const peal of this.peals) {
      peal.age += this.seconds;
      const fade = Math.exp(-peal.age / (peal.length * 0.35));
      const onset = Math.min(1, peal.age / lerp(...storm.onset, peal.closeness));
      const roll = lerp(1, peal.roll.step(this.seconds, 0.24) * 1.8, 0.4 + motion * 0.6);
      const reach = along(storm.reach, peal.closeness) * lerp(0.7, 1.5, tone);
      peal.bed.render(left, right, expLerp(75, reach, fade), 0.7, peal.strength * onset * fade * roll * 2.4);
    }
    this.floor.render(left, right, 95, 0.7, storm.floor);
    this.cracks.render(left, right);
  }

  /** The tear just before the boom: the near end of the flash is heard first. */
  private crack(strength: number, tone: number): void {
    const { random } = this;
    const pan = random.bipolar() * 0.5;
    let time = 0;
    for (let n = 0; n < 14; n++) {
      const pitch = expLerp(5200, 700, n / 14) * lerp(0.7, 1.3, tone) * random.between(0.8, 1.2);
      this.cracks.strike(
        pitch,
        0.7,
        strength * (1.5 - n * 0.07),
        0.05 + n * 0.02,
        clamp(pan + random.bipolar() * 0.3, -1, 1),
        time,
      );
      time += random.between(0.004, 0.035);
    }
  }
}

interface Hearth {
  rumble: Range;
  roar: number;
  air: number;
  /** Seconds between flickers. */
  flicker: number;
  crackles: Range;
  pitch: Range;
  crackle: number;
  /** Largest logs giving way. */
  knock: number;
  /** Warm metal ticking as it moves. */
  iron?: Range;
}

const HEARTHS: Record<VariantOf<'fire'>, Hearth> = {
  bonfire: {
    rumble: [170, 800],
    roar: 1.7,
    air: 0.16,
    flicker: 0.16,
    crackles: [8, 80],
    pitch: [700, 6000],
    crackle: 1,
    knock: 0.45,
  },
  stove: {
    rumble: [90, 260],
    roar: 1.2,
    air: 0.01,
    flicker: 0.4,
    crackles: [2, 26],
    pitch: [240, 1300],
    crackle: 1.1,
    knock: 0.3,
    iron: [0.08, 0.7],
  },
  embers: {
    rumble: [80, 200],
    roar: 0.16,
    air: 0.035,
    flicker: 0.9,
    crackles: [1.5, 18],
    pitch: [1800, 8000],
    crackle: 0.55,
    knock: 0.06,
  },
};

export class Hearths extends TextureModel {
  private hearth = HEARTHS[this.layer.variant as VariantOf<'fire'>];
  private roar = new Bed(this.sampleRate, this.random, 'brown');
  private air = new Bed(this.sampleRate, this.random, 'pink', 'high');
  private crackles = new Bursts(this.sampleRate, 40, this.random);
  private knocks = new Pings(this.sampleRate, 24);
  private flicker = new Wander(this.random);
  private activity = new Wander(this.random);

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { hearth, random } = this;
    const flicker = lerp(0.8, this.flicker.step(this.seconds, hearth.flicker) * 1.6, 0.3 + motion * 0.5);
    this.roar.render(
      left,
      right,
      along(hearth.rumble, tone) * (0.7 + flicker * 0.5),
      0.8,
      hearth.roar * flicker,
    );
    this.air.render(left, right, 3000, 0.6, hearth.air * flicker * (0.4 + tone));
    const activity = 0.25 + 1.6 * this.activity.step(this.seconds, 1.3) ** 2;
    for (let n = this.arrivals(along(hearth.crackles, density) * activity); n > 0; n--) {
      const size = random.next() ** 4;
      const pan = random.bipolar() * 0.6;
      const pitch = along(hearth.pitch, random.next()) * lerp(0.7, 1.3, tone);
      const time = this.jitter();
      this.crackles.strike(pitch, 1.6, hearth.crackle * (0.1 + size), 0.004 + size * 0.03, pan, time);
      if (size > 0.25) this.knocks.strike(pitch * 0.3, hearth.knock * size, 0.05, pan, 0.3, 0.0004, time);
    }
    if (hearth.iron) {
      for (let n = this.arrivals(along(hearth.iron, density)); n > 0; n--) {
        const pitch = random.pick([1240, 1870, 2630]) * expLerp(0.8, 1.2, tone);
        const pan = random.bipolar() * 0.4;
        this.knocks.strike(pitch, 0.07, 0.16, pan, 1, 0.0004, this.jitter());
        this.knocks.strike(pitch * 2.41, 0.03, 0.08, pan, 1, 0.0003, this.jitter());
      }
    }
    this.crackles.render(left, right);
    this.knocks.render(left, right);
  }
}

/** Drops that land on something other than still water. */
export class DripsInto extends TextureModel {
  private drops = new Pings(this.sampleRate, 64);
  private splashes = new Bursts(this.sampleRate, 16, this.random);
  private spots = [0, 1, 2].map((index) => ({
    wait: 0.1 + index * 0.45,
    pan: [0, -0.5, 0.55][index]!,
    level: [1, 0.6, 0.45][index]!,
    pitch: this.random.between(0.85, 1.2),
  }));
  private trickle = new Bed(this.sampleRate, this.random, 'pink', 'band');

  render(left: Float32Array, right: Float32Array): void {
    const { density, tone, motion } = this.layer;
    const { random } = this;
    const bucket = (this.layer.variant as VariantOf<'drips'>) === 'bucket';
    const period = bucket ? expLerp(3.6, 0.28, density) : expLerp(1.4, 0.13, density);
    const count = bucket ? 1 + Math.round(motion) : 2 + Math.round(motion);
    for (const spot of this.spots.slice(0, count)) {
      spot.wait -= this.seconds;
      if (spot.wait > 0) continue;
      spot.wait += period * count ** 0.7 * lerp(1, random.between(0.4, 1.7), 0.15 + motion * 0.8);
      const force = spot.level * random.between(0.75, 1);
      const scale = spot.pitch * expLerp(0.75, 1.35, tone);
      if (bucket) {
        // The rim and the floor of the pail each have notes of their own.
        for (const [pitch, level, ring] of [
          [523, 0.3, 0.32],
          [1161, 0.22, 0.24],
          [1893, 0.13, 0.16],
          [3127, 0.07, 0.08],
        ] as const)
          this.drops.strike(pitch * scale, level * force, ring, spot.pan, 1, 0.0004);
        this.splashes.strike(2600 * scale, 1, 0.3 * force, 0.01, spot.pan);
      } else {
        this.splashes.strike(expLerp(700, 2300, random.next()) * scale, 0.9, 0.6 * force, 0.02, spot.pan);
        this.drops.strike(random.between(380, 900) * scale, 0.2 * force, 0.05, spot.pan, 10, 0.001, 0.006);
      }
    }
    if (!bucket) this.trickle.render(left, right, 1500 * expLerp(0.7, 1.4, tone), 1.2, 0.03 * density);
    this.splashes.render(left, right);
    this.drops.render(left, right);
  }
}
