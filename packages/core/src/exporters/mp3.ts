import { Mp3Encoder } from '@breezystack/lamejs';
import type { Rendered } from '../render.ts';
import { type AudioTags, ascii, concat, PAYLOAD_MARK } from './wav.ts';

const FRAME = 1152;

/** Samples an MP3 encoder puts before the sound, by convention. Players add their own 529. */
const ENCODER_DELAY = 576;

/**
 * MP3 pads both ends with silence. The first frame says how much, so that players which read it (browsers, phones,
 * most music software) can cut it away and repeat the file without a gap.
 */
export function encodeMp3(
  audio: Rendered,
  tags: AudioTags,
  { kbps = 192, loop = false }: { kbps?: number; loop?: boolean } = {},
): Uint8Array {
  const { left, right, sampleRate } = audio;
  const encoder = new Mp3Encoder(2, sampleRate, kbps);
  // For a loop the hidden samples hold the other end of the sound, as each frame leans on its neighbours.
  const before = loop ? Math.min(FRAME, left.length) : 0;
  const channels = [left, right].map((samples) => {
    const padded = new Float32Array(before + samples.length + FRAME * 2);
    padded.set(samples.subarray(samples.length - before));
    padded.set(samples, before);
    if (loop) padded.set(samples.subarray(0, FRAME * 2), before + samples.length);
    return to16Bit(padded);
  }) as [Int16Array, Int16Array];

  const sound: Uint8Array[] = [];
  for (let start = 0; start < channels[0].length; start += FRAME) {
    const [a, b] = channels.map((samples) => samples.subarray(start, start + FRAME)) as [
      Int16Array,
      Int16Array,
    ];
    const encoded = encoder.encodeBuffer(a, b);
    if (encoded.length > 0) sound.push(new Uint8Array(encoded));
  }
  sound.push(new Uint8Array(encoder.flush()));
  const body = concat(sound);
  const frames = countFrames(body, kbps, sampleRate);
  const delay = ENCODER_DELAY + before;
  const padding = frames * FRAME - delay - left.length;
  return concat([id3(tags), gaplessFrame(body, { frames, delay, padding, kbps, sampleRate }), body]);
}

const frameBytes = (header: Uint8Array, kbps: number, sampleRate: number) =>
  Math.floor((144_000 * kbps) / sampleRate) + ((header[2]! >> 1) & 1);

function countFrames(body: Uint8Array, kbps: number, sampleRate: number): number {
  let count = 0;
  for (let offset = 0; offset + 4 <= body.length; count++)
    offset += frameBytes(body.subarray(offset), kbps, sampleRate);
  return count;
}

/** A silent frame carrying the "Info" header that LAME introduced and others adopted. */
function gaplessFrame(
  body: Uint8Array,
  info: { frames: number; delay: number; padding: number; kbps: number; sampleRate: number },
): Uint8Array {
  const { frames, delay, padding, kbps, sampleRate } = info;
  const header = body.slice(0, 4);
  // No padding byte in this one.
  header[2]! &= ~2;
  const frame = new Uint8Array(frameBytes(header, kbps, sampleRate));
  const view = new DataView(frame.buffer);
  frame.set(header);
  const at = 36;
  frame.set(ascii('Info'), at);
  view.setUint32(at + 4, 0b0111);
  view.setUint32(at + 8, frames);
  view.setUint32(at + 12, body.length + frame.length);
  for (let i = 0; i < 100; i++) frame[at + 16 + i] = Math.floor((i * 256) / 100);
  const lame = at + 116;
  frame.set(ascii('LAME3.100'), lame);
  frame.set([delay >> 4, ((delay & 15) << 4) | (padding >> 8), padding & 255], lame + 21);
  view.setUint32(lame + 28, body.length + frame.length);
  return frame;
}

function to16Bit(samples: Float32Array): Int16Array {
  // One step of triangular dither keeps quiet fades from turning grainy at 16 bits.
  return Int16Array.from(samples, (sample) =>
    Math.max(-32_768, Math.min(32_767, Math.round(sample * 32_767 + Math.random() - Math.random()))),
  );
}

/** ID3v2.3: title, encoder, and the scene payload as a named text field. */
function id3({ title, payload }: AudioTags): Uint8Array {
  const frames = [textFrame('TIT2', utf16(title)), textFrame('TSSE', utf16('Tonestrata'))];
  if (payload) {
    frames.push(textFrame('TXXX', concat([ascii('\0TONESTRATA\0'), ascii(PAYLOAD_MARK + payload)])));
  }
  const body = concat(frames);
  const size = body.length;
  const header = new Uint8Array([
    0x49,
    0x44,
    0x33,
    3,
    0,
    0,
    (size >> 21) & 0x7f,
    (size >> 14) & 0x7f,
    (size >> 7) & 0x7f,
    size & 0x7f,
  ]);
  return concat([header, body]);
}

function textFrame(id: string, body: Uint8Array): Uint8Array {
  const header = new Uint8Array(10);
  header.set(ascii(id), 0);
  new DataView(header.buffer).setUint32(4, body.length);
  return concat([header, body]);
}

function utf16(text: string): Uint8Array {
  const bytes = new Uint8Array(3 + text.length * 2);
  bytes.set([1, 0xff, 0xfe]);
  for (let index = 0; index < text.length; index++)
    new DataView(bytes.buffer).setUint16(3 + index * 2, text.charCodeAt(index), true);
  return bytes;
}
