import type { Rendered } from '../render.ts';

export interface AudioTags {
  title: string;
  /** The scene's share payload, so the file can be opened again as an editable scene. */
  payload?: string;
}

/** Text that marks our payload inside an audio file's comment field. */
export const PAYLOAD_MARK = 'tonestrata:';

/** 24-bit stereo WAV. `loop` adds the sampler chunk that tells players to repeat the whole file. */
export function encodeWav(audio: Rendered, tags: AudioTags, options: { loop?: boolean } = {}): Uint8Array {
  const { left, right, sampleRate } = audio;
  const frames = left.length;
  const chunks: [string, Uint8Array][] = [['fmt ', formatChunk(sampleRate)]];
  if (options.loop) chunks.push(['smpl', loopChunk(sampleRate, frames)]);
  chunks.push(['LIST', infoChunk(tags)]);
  const data = new Uint8Array(frames * 6);
  for (let frame = 0, offset = 0; frame < frames; frame++) {
    offset = write24(data, offset, left[frame]!);
    offset = write24(data, offset, right[frame]!);
  }
  chunks.push(['data', data]);

  const size = chunks.reduce((sum, [, body]) => sum + 8 + body.length + (body.length % 2), 4);
  const file = new Uint8Array(8 + size);
  const view = new DataView(file.buffer);
  file.set(ascii('RIFF'), 0);
  view.setUint32(4, size, true);
  file.set(ascii('WAVE'), 8);
  let offset = 12;
  for (const [id, body] of chunks) {
    file.set(ascii(id), offset);
    view.setUint32(offset + 4, body.length, true);
    file.set(body, offset + 8);
    offset += 8 + body.length + (body.length % 2);
  }
  return file;
}

function formatChunk(sampleRate: number): Uint8Array {
  const chunk = new DataView(new ArrayBuffer(16));
  chunk.setUint16(0, 1, true);
  chunk.setUint16(2, 2, true);
  chunk.setUint32(4, sampleRate, true);
  chunk.setUint32(8, sampleRate * 6, true);
  chunk.setUint16(12, 6, true);
  chunk.setUint16(14, 24, true);
  return new Uint8Array(chunk.buffer);
}

function loopChunk(sampleRate: number, frames: number): Uint8Array {
  const chunk = new DataView(new ArrayBuffer(60));
  chunk.setUint32(8, Math.round(1e9 / sampleRate), true);
  chunk.setUint32(12, 60, true);
  chunk.setUint32(28, 1, true);
  // One forward loop over the whole file, repeated forever. The end frame is inclusive.
  chunk.setUint32(48, frames - 1, true);
  return new Uint8Array(chunk.buffer);
}

function infoChunk({ title, payload }: AudioTags): Uint8Array {
  const parts: Uint8Array[] = [ascii('INFO')];
  const add = (id: string, text: string) => {
    const body = new TextEncoder().encode(`${text}\0`);
    const field = new Uint8Array(8 + body.length + (body.length % 2));
    field.set(ascii(id), 0);
    new DataView(field.buffer).setUint32(4, body.length, true);
    field.set(body, 8);
    parts.push(field);
  };
  add('INAM', title);
  add('ISFT', 'Tonestrata');
  if (payload) add('ICMT', PAYLOAD_MARK + payload);
  return concat(parts);
}

function write24(target: Uint8Array, offset: number, sample: number): number {
  const value = Math.round(Math.min(1, Math.max(-1, sample)) * 8_388_607);
  target[offset] = value & 0xff;
  target[offset + 1] = (value >> 8) & 0xff;
  target[offset + 2] = (value >> 16) & 0xff;
  return offset + 3;
}

export function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0) & 0xff);
}

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
