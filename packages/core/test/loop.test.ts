import { describe, expect, it } from 'vitest';
import { exportScene } from '../src/exporters/index.ts';
import { findPeriod, planLoop } from '../src/loop.ts';
import { PRESETS } from '../src/presets.ts';
import { renderLoop } from '../src/render.ts';
import { Scene } from '../src/scene.ts';

const pattern = (code: string, name = '') => ({ kind: 'pattern', code, name, drift: 0, send: 0 }) as const;
const music = (...codes: string[]) =>
  Scene.parse({ bpm: 120, layers: codes.map((code, index) => pattern(code, `Part ${index + 1}`)) });

const rms = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);

describe('finding where a pattern repeats', () => {
  it.each([
    ['s("bd*4")', 1],
    ['note("<c2 d2 e2>")', 3],
    ['note("<c2 d2 e2>").every(4, x => x.fast(2))', 12],
    ['note("c2 e2").lpf(sine.slow(7).range(300, 900))', 7],
    ['note("c2 e2 g2").fast(1.02)', 50],
  ])('%s', (code, bars) => expect(findPeriod(code)).toEqual({ bars, random: false }));

  it('sees the fixed part of a pattern that is partly random', () => {
    expect(findPeriod('s("hh*8").degradeBy(.5)')).toEqual({ bars: 1, random: true });
    expect(findPeriod('n("<0 1 2>*4").degradeBy(.5)')).toEqual({ bars: 3, random: true });
  });
});

describe('loop length', () => {
  it('waits for a progression to finish', () => {
    // Twelve bars at 88 bpm are 32.7 seconds, a little more than asked for.
    const blues = PRESETS.find((preset) => preset.id === 'blues-in-a')!.scene;
    const plan = planLoop(blues, 30);
    expect(plan).toMatchObject({ bars: 12, period: 12, varied: [], cut: [] });
    expect(plan.seconds).toBeCloseTo((12 * 240) / 88);
  });

  it('counts tape speed, and lines up patterns of different lengths', () => {
    const scene = music('note("<c2 d2 e2>")', 'note("<c4 d4>")');
    expect(planLoop(scene, 30)).toMatchObject({ seconds: 36 / 3 + 24, bars: 18, period: 6 });
    expect(planLoop({ ...scene, master: { ...scene.master, speed: 0.5 } }, 24).seconds).toBe(24);
  });

  it('names what varies and what is cut short', () => {
    const plan = planLoop(music('note("<c2 d2>")', 's("hh*8").degradeBy(.5)'), 20);
    expect(plan).toMatchObject({ bars: 10, period: 2, varied: ['Part 2'], cut: [] });
    expect(planLoop(music('note("<0 1 2 3 4 5 6>/8")'), 4).cut).toEqual(['Part 1']);
  });

  it('keeps the length asked for when nothing has a beat', () => {
    expect(planLoop(Scene.parse({ layers: [{ kind: 'noise' }] }), 30).seconds).toBe(30);
  });
});

describe('looped audio', () => {
  const RATE = 24_000;

  it('plays the second time round exactly like the first', async () => {
    // Two passes in one file: the first already has the tail of the last bar in it, so both must match.
    const scene = music('note("<c3 e3> g3").s("sine").release(1.5)');
    const { left } = await renderLoop(scene, { seconds: 8, sampleRate: RATE });
    const half = left.length / 2;
    const difference = left.slice(0, half).map((sample, index) => sample - left[half + index]!);
    expect(rms(difference)).toBeLessThan(rms(left) * 0.01);
  });

  it.each([
    ['noise', { kind: 'noise', drift: 0 }],
    ['a drone', { kind: 'drone', notes: ['A2', 'E3'], motion: 0, drift: 0 }],
    ['a beat', { kind: 'beat', mode: 'monaural', rate: 10, drift: 0 }],
  ])('keeps %s level through the seam', async (_, layer) => {
    const { left } = await renderLoop(Scene.parse({ layers: [layer] }), { seconds: 11.3, sampleRate: RATE });
    const whole = rms(left);
    for (let second = 0; second < 3; second += 0.5) {
      const part = rms(left.subarray(second * RATE, (second + 0.5) * RATE));
      expect(Math.abs(20 * Math.log10(part / whole)), `at ${second} s`).toBeLessThan(3);
    }
  });

  it('tells MP3 players which samples to cut', async () => {
    const scene = music('note("c3 g3")');
    const { bytes, name } = await exportScene(scene, 'mp3', { seconds: 4, sampleRate: 48_000 });
    expect(name).toMatch(/-loop\.mp3$/);
    const at = Buffer.from(bytes).indexOf('Info');
    const view = new DataView(bytes.buffer, bytes.byteOffset + at);
    const packed = (view.getUint8(137) << 16) | view.getUint16(138);
    const [delay, padding] = [packed >> 12, packed & 4095];
    expect(view.getUint32(8) * 1152 - delay - padding).toBe(4 * 48_000);
    // A decoder needs 529 samples more than the sound.
    expect(padding).toBeGreaterThan(529);
  });

  it('ends with a fade when told not to loop', async () => {
    const file = await exportScene(music('note("c3 g3")'), 'wav', {
      seconds: 5,
      sampleRate: RATE,
      loop: false,
    });
    expect(file.name).not.toContain('loop');
    expect(file.bytes.length).toBeGreaterThan(5 * RATE * 6);
    expect(file.bytes.length).toBeLessThan(5.1 * RATE * 6);
  });
});
