import { BAND_HZ } from './bands.ts';
import { Biquad } from './dsp/primitives.ts';

/** Integrated loudness in LUFS (ITU-R BS.1770, with both gates). */
export function loudness(left: Float32Array, right: Float32Array, sampleRate: number): number {
  const window = Math.round(sampleRate * 0.4);
  const hop = Math.round(sampleRate * 0.1);
  const weighted = [left, right].map((channel) => {
    const shelf = new Biquad(sampleRate).set('highshelf', 1681.97, 0.7072, 4);
    const highpass = new Biquad(sampleRate).set('highpass', 38.14, 0.5);
    return channel.map((sample) => highpass.process(shelf.process(sample)));
  });
  const powers: number[] = [];
  for (let start = 0; start + window <= left.length; start += hop) {
    let sum = 0;
    for (const channel of weighted) {
      for (let i = start; i < start + window; i++) sum += channel[i]! ** 2;
    }
    powers.push(sum / window);
  }
  const toLufs = (power: number) => -0.691 + 10 * Math.log10(power + 1e-12);
  const average = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const audible = powers.filter((power) => toLufs(power) > -70);
  if (audible.length === 0) return Number.NEGATIVE_INFINITY;
  const threshold = toLufs(average(audible)) - 10;
  return toLufs(average(audible.filter((power) => toLufs(power) > threshold)));
}

export function peak(...channels: Float32Array[]): number {
  let highest = 0;
  for (const channel of channels) for (const sample of channel) highest = Math.max(highest, Math.abs(sample));
  return highest;
}

/** Mean power in each octave band, in dB. */
export function octaveSpectrum(samples: Float32Array, sampleRate: number): number[] {
  const power = powerSpectrum(samples, 8192);
  const binHz = sampleRate / 8192;
  return BAND_HZ.map((centre) => {
    const low = Math.max(1, Math.round(centre / Math.SQRT2 / binHz));
    const high = Math.min(power.length - 1, Math.max(low + 1, Math.round((centre * Math.SQRT2) / binHz)));
    let sum = 0;
    for (let bin = low; bin < high; bin++) sum += power[bin]!;
    return 10 * Math.log10(sum + 1e-15);
  });
}

/** Welch average of Hann-windowed frames. */
export function powerSpectrum(samples: Float32Array, size: number): Float64Array {
  const result = new Float64Array(size / 2 + 1);
  const real = new Float64Array(size);
  const imaginary = new Float64Array(size);
  const hop = Math.max(size / 2, Math.floor((samples.length - size) / 400));
  let frames = 0;
  for (let start = 0; start + size <= samples.length; start += hop) {
    for (let i = 0; i < size; i++) {
      real[i] = samples[start + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
      imaginary[i] = 0;
    }
    fft(real, imaginary);
    for (let bin = 0; bin <= size / 2; bin++) result[bin]! += real[bin]! ** 2 + imaginary[bin]! ** 2;
    frames++;
  }
  return result.map((value) => value / Math.max(1, frames) / size / size);
}

/** In-place radix-2 transform. */
function fft(real: Float64Array, imaginary: Float64Array): void {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j]!, real[i]!];
      [imaginary[i], imaginary[j]] = [imaginary[j]!, imaginary[i]!];
    }
  }
  for (let length = 2; length <= size; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    for (let start = 0; start < size; start += length) {
      for (let k = 0; k < length / 2; k++) {
        const cos = Math.cos(angle * k);
        const sin = Math.sin(angle * k);
        const a = start + k;
        const b = a + length / 2;
        const re = real[b]! * cos - imaginary[b]! * sin;
        const im = real[b]! * sin + imaginary[b]! * cos;
        real[b] = real[a]! - re;
        imaginary[b] = imaginary[a]! - im;
        real[a]! += re;
        imaginary[a]! += im;
      }
    }
  }
}
