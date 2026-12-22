import { describe, expect, it } from 'vitest';
import { octaveSpectrum, peak, powerSpectrum } from '../src/analysis.ts';
import { levelScene, renderLoop, renderScene } from '../src/render.ts';
import { type LayerInput, Scene } from '../src/scene.ts';

const render = (layers: LayerInput[], seconds = 6, rest = {}) =>
  renderScene(Scene.parse({ layers, ...rest }), { seconds, sampleRate: 48_000, ignoreSession: true });

const loudestHz = (samples: Float32Array) => {
  const size = 65_536;
  const power = powerSpectrum(samples.subarray(48_000), size);
  return (power.indexOf(Math.max(...power)) * 48_000) / size;
};

describe('sound', () => {
  it.each([
    ['white', 0],
    ['pink', -3],
    ['brown', -6],
    ['blue', 3],
    ['violet', 6],
  ] as const)('%s noise slopes %i dB per octave', async (color, slope) => {
    const { left } = await render([{ kind: 'noise', color, level: 0.7, send: 0 }], 10);
    const bands = octaveSpectrum(left, 48_000);
    // Octave bands double in width, which adds 3 dB per octave to the density slope.
    const measured = (bands[7]! - bands[2]!) / 5 - 3;
    expect(measured).toBeGreaterThan(slope - 0.8);
    expect(measured).toBeLessThan(slope + 0.8);
  });

  it('puts the binaural beat between the ears', async () => {
    const { left, right } = await render(
      [{ kind: 'beat', mode: 'binaural', carrier: 200, rate: 10, level: 0.8, send: 0 }],
      4,
    );
    expect(loudestHz(left)).toBeCloseTo(200, -0.5);
    expect(loudestHz(right)).toBeCloseTo(210, -0.5);
  });

  it('plays notes in tune', async () => {
    const { left } = await render(
      [{ kind: 'pattern', code: 'note("a4").s("sine").slow(4)', level: 0.8, send: 0 }],
      4,
    );
    expect(Math.abs(loudestHz(left) - 440)).toBeLessThan(2);
  });

  it('is the same every time for one seed, and different for another', async () => {
    const layers: LayerInput[] = [{ kind: 'texture', sound: 'rain' }];
    const [first, again, other] = await Promise.all([
      render(layers, 1),
      render(layers, 1),
      render(layers, 1, { seed: 2 }),
    ]);
    expect(first.left).toEqual(again.left);
    expect(first.left).not.toEqual(other.left);
  });

  it('never clips, however loud the mix', async () => {
    const layers = Array.from({ length: 12 }, (): LayerInput => ({ kind: 'noise', color: 'pink', level: 1 }));
    const { left, right } = await render(layers, 2, { master: { level: 1, eq: Array(10).fill(12) } });
    expect(peak(left, right)).toBeLessThanOrEqual(0.9);
  });

  it('brings quiet and loud scenes to one level', async () => {
    const quiet = await levelScene(Scene.parse({ layers: [{ kind: 'noise', color: 'pink', level: 0.45 }] }));
    const loud = await levelScene(Scene.parse({ layers: [{ kind: 'noise', color: 'pink', level: 0.9 }] }));
    expect(quiet.master.level).toBeGreaterThan(loud.master.level * 1.5);
  });

  it('loops without a jump at the seam', async () => {
    const { left } = await renderLoop(
      Scene.parse({ layers: [{ kind: 'drone', notes: ['A2'], level: 0.7 }] }),
      { seconds: 6 },
    );
    const seam = Math.abs(left[0]! - left.at(-1)!);
    let largest = 0;
    for (let index = 1; index < left.length; index++)
      largest = Math.max(largest, Math.abs(left[index]! - left[index - 1]!));
    expect(seam).toBeLessThanOrEqual(largest);
  });

  it('fades out and stops at the sleep timer', async () => {
    const scene = Scene.parse({
      layers: [{ kind: 'noise', level: 0.8 }],
      session: { minutes: 0.1, fadeIn: 0, fadeOut: 2 },
    });
    const { left } = await renderScene(scene, { seconds: 8 });
    expect(peak(left.subarray(48_000, 96_000))).toBeGreaterThan(0.01);
    expect(peak(left.subarray(48_000 * 7))).toBeLessThan(1e-3);
  });
});
