import { octaveSpectrum } from '../analysis.ts';
import { PAYLOAD_MARK } from '../exporters/wav.ts';
import { renderScene } from '../render.ts';
import { NoiseLayer, Scene } from '../scene.ts';
import { decodeScene, MAX_PAYLOAD_CHARS } from '../share.ts';
import { ImportError, type Imported } from './types.ts';

export interface DecodedAudio {
  /** One channel, or several mixed down. */
  samples: Float32Array;
  sampleRate: number;
}

/** Browsers pass Web Audio's decoder here; the command line passes ffmpeg. An `ImportError` is shown as it is. */
export type AudioDecoder = (bytes: Uint8Array) => Promise<DecodedAudio>;

/** Files exported by Tonestrata carry their scene, so they open as that scene. */
export function sceneInAudio(bytes: Uint8Array): Scene | undefined {
  // The tag sits before the audio in our files; look there and at the end, not through hours of samples.
  const windows = [bytes.subarray(0, 100_000), bytes.subarray(Math.max(0, bytes.length - 100_000))];
  for (const window of windows) {
    let text = '';
    for (let start = 0; start < window.length; start += 8192)
      text += String.fromCharCode(...window.subarray(start, start + 8192));
    // Files from when the app was called Strata say "strata:".
    const payload = new RegExp(`(?:${PAYLOAD_MARK}|strata:)([A-Za-z0-9_-]{8,${MAX_PAYLOAD_CHARS}})`).exec(
      text,
    )?.[1];
    if (payload) return decodeScene(payload);
  }
  return undefined;
}

const MATCH_SECONDS = 6;
const MATCH_ROUNDS = 3;

/** Turns any recording into noise with the same tonal balance: a fan, a shower, a favourite aeroplane. */
export async function matchNoise({ samples, sampleRate }: DecodedAudio, name = ''): Promise<Imported> {
  if (samples.length < sampleRate / 2)
    throw new ImportError('This recording is too short. Half a second is the least that works.');
  // The middle minute avoids handling noise at the start and end.
  const wanted = Math.min(samples.length, sampleRate * 60);
  const from = Math.floor((samples.length - wanted) / 2);
  const target = normalized(octaveSpectrum(samples.subarray(from, from + wanted), sampleRate));
  let layer = NoiseLayer.parse({
    kind: 'noise',
    color: 'pink',
    name: 'Matched noise',
    level: 0.75,
    send: 0,
    drift: 0,
  });
  // Neighbouring bands leak into each other, so measure the result and correct it a few times.
  for (let round = 0; round < MATCH_ROUNDS; round++) {
    const rendered = await renderScene(Scene.parse({ layers: [layer] }), {
      seconds: MATCH_SECONDS,
      ignoreSession: true,
    });
    const got = normalized(octaveSpectrum(rendered.left, rendered.sampleRate));
    const bands = layer.bands.map((value, band) => {
      const difference = target[band]! - got[band]!;
      return Math.max(0.004, value * 10 ** (Math.max(-24, Math.min(24, difference)) / 20));
    });
    // Sliders are relative, so scale the tallest to full travel.
    const top = Math.max(...bands);
    layer = { ...layer, bands: bands.map((value) => Math.round(Math.min(1, value / top) * 1000) / 1000) };
  }
  const title = name.replace(/\.[^.]+$/, '').slice(0, 72) || 'Recording';
  return {
    scene: Scene.parse({ title: `${title} match`, layers: [layer] }),
    notes: [
      'The recording itself is not kept. Its balance of lows and highs was matched with generated noise, which suits steady sounds best.',
    ],
  };
}

/** dB per band around their mean, ignoring bands that hold nothing. */
function normalized(bands: number[]): number[] {
  const top = Math.max(...bands);
  if (!Number.isFinite(top) || top < -100) throw new ImportError('This recording is silent.');
  const floored = bands.map((value) => Math.max(value, top - 60));
  return floored.map((value) => value - top);
}

/** Reads PCM and float WAV without any platform decoder. */
export function decodeWav(bytes: Uint8Array): DecodedAudio | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (bytes.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return undefined;
  let format: { code: number; channels: number; rate: number; bits: number } | undefined;
  for (let offset = 12; offset + 8 <= bytes.length; ) {
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (tag(offset) === 'fmt ') {
      const code = view.getUint16(body, true);
      format = {
        // Extensible WAV keeps the real code further in.
        code: code === 0xfffe && size >= 26 ? view.getUint16(body + 24, true) : code,
        channels: view.getUint16(body + 2, true),
        rate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      };
    } else if (tag(offset) === 'data' && format) {
      const { code, channels, rate, bits } = format;
      const width = bits / 8;
      const read = sampleReader(view, code, bits);
      if (!read || channels < 1) return undefined;
      const end = Math.min(bytes.length, body + size);
      const frames = Math.floor((end - body) / (width * channels));
      const samples = new Float32Array(frames);
      for (let frame = 0; frame < frames; frame++) {
        let sum = 0;
        for (let channel = 0; channel < channels; channel++)
          sum += read(body + (frame * channels + channel) * width);
        samples[frame] = sum / channels;
      }
      return { samples, sampleRate: rate };
    }
    offset = body + size + (size % 2);
  }
  return undefined;
}

function sampleReader(view: DataView, code: number, bits: number): ((offset: number) => number) | undefined {
  if (code === 3 && bits === 32) return (offset) => view.getFloat32(offset, true);
  if (code !== 1) return undefined;
  if (bits === 8) return (offset) => (view.getUint8(offset) - 128) / 128;
  if (bits === 16) return (offset) => view.getInt16(offset, true) / 32_768;
  if (bits === 24)
    return (offset) => ((view.getInt8(offset + 2) << 16) | view.getUint16(offset, true)) / 8_388_608;
  if (bits === 32) return (offset) => view.getInt32(offset, true) / 2_147_483_648;
  return undefined;
}
