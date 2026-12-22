import { BAND_HZ } from '../bands.ts';
import type { NoiseColor, NoiseLayer } from '../scene.ts';
import { Biquad, BLOCK, dbToGain, Random, Wander } from './primitives.ts';

/** Level of each octave band in dB, relative to white noise through the same filter bank. */
const COLOR_DB: Record<NoiseColor, (band: number) => number> = {
  white: () => 0,
  pink: (band) => -3.01 * (band - 5),
  brown: (band) => -6.02 * (band - 5),
  blue: (band) => 3.01 * (band - 5),
  violet: (band) => 6.02 * (band - 5),
  // Inverse of the ear's sensitivity (ISO 226 shape at moderate level), so every band sounds equally loud.
  grey: (band) => [38, 25, 14, 6, 1.5, 0, -2.5, -5, 7, 14][band]! - 3.01 * (band - 5),
  // Pink with the weight on the mid bands, where speech lives.
  green: (band) => [-24, -16, -9, -3, 1, 0, -5, -13, -22, -30][band]!,
};

interface Band {
  left1: Biquad;
  left2: Biquad;
  right1: Biquad;
  right2: Biquad;
  gain: number;
  wander: Wander;
}

/** Noise shaped by ten octave sliders: white noise through a bank of two-stage band-pass filters. */
export class NoiseSource {
  private bands: Band[];
  private random: Random;
  private targets = new Float64Array(10);

  constructor(
    private sampleRate: number,
    seed: number,
    private layer: NoiseLayer,
  ) {
    this.random = new Random(seed);
    this.bands = BAND_HZ.map((frequency) => {
      const filter = () => new Biquad(sampleRate).set('bandpass', frequency, 0.9);
      return {
        left1: filter(),
        left2: filter(),
        right1: filter(),
        right2: filter(),
        gain: 0,
        wander: new Wander(this.random),
      };
    });
    this.update(layer);
    this.bands.forEach((band, index) => {
      band.gain = this.targets[index]!;
    });
  }

  update(layer: NoiseLayer): void {
    this.layer = layer;
    // Hold overall power steady across colours, so changing colour does not change loudness much.
    let power = 0;
    const amplitudes = BAND_HZ.map((frequency, index) => {
      const amplitude = dbToGain(COLOR_DB[layer.color](index));
      power += amplitude * amplitude * frequency;
      return amplitude;
    });
    const scale = 70 / Math.sqrt(power);
    amplitudes.forEach((amplitude, index) => {
      this.targets[index] = amplitude * scale * (layer.bands[index]! / 0.5);
    });
  }

  /** `movement` above 0 lets each band wander on its own, `period` seconds per turn. */
  render(left: Float32Array, right: Float32Array, movement = 0, period = 40): void {
    const seconds = BLOCK / this.sampleRate;
    const { random, layer } = this;
    this.bands.forEach((band, index) => {
      const wander = band.wander.step(seconds, period);
      const factor = 1 + movement * layer.drift * (wander - 0.5) * 1.4;
      const target = this.targets[index]! * factor;
      const step = (target - band.gain) * 0.04;
      if (band.gain < 1e-6 && target < 1e-6) return;
      for (let i = 0; i < BLOCK; i++) {
        const gain = band.gain + (step * i) / BLOCK;
        left[i]! += band.left2.process(band.left1.process(random.bipolar())) * gain;
        right[i]! += band.right2.process(band.right1.process(random.bipolar())) * gain;
      }
      band.gain += step;
    });
  }
}
