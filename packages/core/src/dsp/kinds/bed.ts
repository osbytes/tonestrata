import { BLOCK, Brown, OnePole, Pink, type Random, Sweep } from '../primitives.ts';

const NOISES = { pink: Pink, brown: Brown };

/** Steady noise through a filter, different in each ear: the ground that most places stand on. */
export class Bed {
  private noise: readonly [Pink | Brown, Pink | Brown];
  private filter: readonly [Sweep, Sweep];
  private cut: readonly [OnePole, OnePole] | undefined;
  private gain: number | undefined;

  /** `floor` takes away what is lower than this, in Hz, for thin sounds that have no rumble of their own. */
  constructor(
    sampleRate: number,
    random: Random,
    color: keyof typeof NOISES,
    private through: 'low' | 'band' | 'high' = 'low',
    floor = 0,
  ) {
    const Noise = NOISES[color];
    this.noise = [new Noise(random), new Noise(random)];
    this.filter = [new Sweep(sampleRate), new Sweep(sampleRate)];
    if (floor > 0) this.cut = [new OnePole(sampleRate, floor), new OnePole(sampleRate, floor)];
  }

  /** Adds one block. The gain glides from the last one, so it can be moved freely. */
  render(left: Float32Array, right: Float32Array, frequency: number, q: number, gain: number): void {
    const [filterLeft, filterRight] = this.filter;
    const [noiseLeft, noiseRight] = this.noise;
    const { cut } = this;
    filterLeft.tune(frequency, q);
    filterRight.tune(frequency * 1.06, q);
    let level = this.gain ?? gain;
    const step = (gain - level) / BLOCK;
    for (let i = 0; i < BLOCK; i++) {
      level += step;
      filterLeft.process(cut ? cut[0].high(noiseLeft.next()) : noiseLeft.next());
      filterRight.process(cut ? cut[1].high(noiseRight.next()) : noiseRight.next());
      left[i]! += filterLeft[this.through] * level;
      right[i]! += filterRight[this.through] * level;
    }
    this.gain = gain;
  }
}
