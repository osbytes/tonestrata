import { deflateSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { linksFor, MAX_CHAT_LINK } from '../src/exporters/embeds.ts';
import { PRESETS } from '../src/presets.ts';
import { Scene } from '../src/scene.ts';
import { decodeScene, encodeScene, MAX_PAYLOAD_CHARS, ShareError, toBase64Url } from '../src/share.ts';

describe('share links', () => {
  it('restores every preset exactly and fits in a chat link', () => {
    for (const { id, scene } of PRESETS) {
      expect(decodeScene(encodeScene(scene)), id).toEqual(scene);
      expect(linksFor(scene, 'https://tonestrata.example.com').chat.length, id).toBeLessThan(MAX_CHAT_LINK);
    }
  });

  it('keeps reading version 1 links', () => {
    // Never regenerate this link. If it stops working, links people have already shared are broken: add a version.
    const scene = decodeScene('1QzgjCJJ6idJljuQ1jCCExnBxCiiWamNrAQ');
    expect(scene).toMatchObject({
      title: 'Rain',
      layers: [{ sound: 'rain', level: 0.7 }, { code: 's("bd sd")' }],
    });
  });

  it('explains damaged, foreign and oversized links', () => {
    const good = encodeScene(PRESETS[0]!.scene);
    expect(() => decodeScene(good.slice(0, -6))).toThrow(ShareError);
    expect(() => decodeScene('9abc')).toThrow(/newer or unknown version/);
    expect(() => decodeScene(`1${'A'.repeat(60_000)}`)).toThrow(/too long/);
  });

  it('carries text in any script', () => {
    const scene = Scene.parse({ title: '雨と猫 🐈', description: 'Дождь & "quotes"' });
    expect(decodeScene(encodeScene(scene))).toEqual(scene);
  });
});

describe('unusual links', () => {
  const wrap = (json: string) => `1${toBase64Url(deflateSync(strToU8(json), { level: 9 }))}`;
  it('refuses one that unpacks to far more than a scene', () => {
    const bomb = wrap(`{"title":"${'a'.repeat(20_000_000)}"}`);
    expect(bomb.length).toBeLessThan(MAX_PAYLOAD_CHARS);
    const start = performance.now();
    expect(() => decodeScene(bomb)).toThrow(/damaged/);
    expect(performance.now() - start).toBeLessThan(500);
  });
  it('opens a dense twelve-track scene', () => {
    let seed = 1;
    const next = () => (seed = (seed * 48271) % 2147483647);
    const code = () => `note("${Array.from({ length: 1200 }, () => (next() % 48) + 36).join(' ')}")`;
    const scene = Scene.parse({
      layers: Array.from({ length: 12 }, () => ({ kind: 'pattern', code: code() })),
    });
    const payload = encodeScene(scene);
    expect(payload.length).toBeGreaterThan(16_000);
    expect(decodeScene(payload)).toEqual(scene);
  });
});
