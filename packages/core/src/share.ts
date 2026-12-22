import { deflateSync, Inflate, strFromU8, strToU8 } from 'fflate';
import { Layer, Scene } from './scene.ts';

/**
 * Share payload: scene JSON with every default removed, deflated against a fixed dictionary, base64url.
 * The first character is the format version. Never edit a released dictionary: add a new version.
 */
const VERSION = '1';
/** A longer payload is refused when it is read, so check before giving one out. */
export const MAX_PAYLOAD_CHARS = 48_000;
/** No real scene unpacks to more, but a few kilobytes made for the purpose could fill the memory. */
const MAX_JSON_BYTES = 1_000_000;

const DICTIONARY_V1 = strToU8(
  [
    '"master":{"level":0.,"space":0.,"width":1.,"speed":0.,"eq":[0,0,0,0,0,0,0,0,0,0]}',
    '"drift":{"mode":"soft","low":0.,"high":1.,"period":60},"session":{"minutes":30,"fadeIn":5,"fadeOut":60,"bell":"25+5"}',
    '{"kind":"beat","name":"","level":0.,"mode":"isochronic","carrier":,"rate":}',
    '{"kind":"drone","timbre":"strings","timbre":"glass","timbre":"choir","timbre":"organ","timbre":"sub","notes":["D2","A2"],"tone":0.,"motion":0.}',
    '{"kind":"noise","color":"white","color":"green","color":"brown","bands":[0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5]}',
    '"sound":"thunder","sound":"crickets","sound":"traffic","sound":"cabin","sound":"heartbeat","sound":"vinyl","sound":"bowls","sound":"chimes"',
    '"sound":"stream","sound":"birds","sound":"train","sound":"cafe","sound":"leaves","sound":"fire","sound":"wind","sound":"ocean","sound":"rain"',
    '.slow(4).gain(.5).lpf(800).room(.4).delay(.3).attack(.5).release(1).legato(.9).s(\\"gm_epiano1\\").s(\\"gm_acoustic_bass\\").voicing()',
    'n(\\"<0 2 4 6>*2\\").scale(\\"D:minor:pentatonic\\")note(\\"<c2 g2>\\")s(\\"bd ~ sd ~, hh*8, ~ rim\\").swingBy(1/6, 4)chord(\\"<Dm9 G13 C^7 A7>\\")',
    '"name":"Drums","name":"Bass","name":"Chords","name":"Melody",{"kind":"pattern","code":"',
    '"pan":-0.,"mute":true,"send":0.,"drift":0,"density":0.,"tone":0.,"motion":0.},{"kind":"texture","sound":"',
    '{"title":"","description":"","seed":,"bpm":,"root":"","scale":"minor","scale":"major pentatonic","layers":[{"kind":"texture","level":0.',
  ].join(''),
);

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function isObject(value: Json | undefined): value is { [key: string]: Json } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameJson(a: Json | undefined, b: Json | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function withoutDefaults(value: { [key: string]: Json }, defaults: { [key: string]: Json }) {
  const result: { [key: string]: Json } = {};
  for (const [key, entry] of Object.entries(value)) {
    const fallback = defaults[key];
    if (sameJson(entry, fallback)) continue;
    result[key] = isObject(entry) && isObject(fallback) ? withoutDefaults(entry, fallback) : entry;
  }
  return result;
}

function toJson(value: unknown): { [key: string]: Json } {
  return JSON.parse(
    JSON.stringify(value, (_key, entry) =>
      typeof entry === 'number' ? Math.round(entry * 1000) / 1000 : entry,
    ),
  );
}

/** The scene exactly as a link would carry it: valid, with numbers rounded to three decimals. */
export function tidyScene(scene: Scene): Scene {
  return Scene.parse(toJson(scene));
}

/** The scene with every value that equals its default left out. `Scene.parse` restores it exactly. */
export function compactScene(scene: Scene): { [key: string]: Json } {
  const compact = withoutDefaults(toJson(scene), toJson(Scene.parse({})));
  if (scene.layers.length > 0) {
    compact.layers = scene.layers.map((layer) => ({
      kind: layer.kind,
      ...withoutDefaults(toJson(layer), toJson(Layer.parse({ kind: layer.kind }))),
    }));
  }
  return compact;
}

export function encodeScene(scene: Scene): string {
  const json = strToU8(JSON.stringify(compactScene(scene)));
  return VERSION + toBase64Url(deflateSync(json, { level: 9, dictionary: DICTIONARY_V1 }));
}

export class ShareError extends Error {}

export function decodeScene(payload: string): Scene {
  if (payload.length > MAX_PAYLOAD_CHARS) throw new ShareError('This link is too long to be a soundscape.');
  if (payload[0] !== VERSION) throw new ShareError('This link was made by a newer or unknown version.');
  let data: unknown;
  try {
    data = JSON.parse(strFromU8(unpack(fromBase64Url(payload.slice(1)))));
  } catch (cause) {
    throw new ShareError('This link is damaged. It may have been cut short when it was copied.', { cause });
  }
  const parsed = Scene.safeParse(data);
  if (!parsed.success) throw new ShareError('This link does not describe a valid soundscape.');
  return parsed.data;
}

function unpack(bytes: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let size = 0;
  let done = false;
  const inflate = new Inflate({ dictionary: DICTIONARY_V1 }, (part, final) => {
    size += part.length;
    if (size > MAX_JSON_BYTES) throw new Error('unpacks to too much');
    parts.push(part);
    done = final;
  });
  const step = 512;
  for (let start = 0; start < bytes.length; start += step)
    inflate.push(bytes.subarray(start, start + step), start + step >= bytes.length);
  if (!done) throw new Error('cut short');
  const whole = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    whole.set(part, offset);
    offset += part.length;
  }
  return whole;
}

/** Links look like `https://host/#s=<payload>`: the part after # never reaches a server. */
export function hashFor(scene: Scene): string {
  return `#s=${encodeScene(scene)}`;
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
