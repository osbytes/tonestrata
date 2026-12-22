import { describe, expect, it } from 'vitest';
import { compose } from '../src/compose/compose.ts';
import { toStrudel } from '../src/exporters/strudel.ts';
import { ownSeconds, planLoop } from '../src/loop.ts';
import { PRESETS } from '../src/presets.ts';
import { renderLoop, renderScene } from '../src/render.ts';
import { Scene } from '../src/scene.ts';
import { arrange, removeSection, sectionAt } from '../src/sections.ts';
import { decodeScene, encodeScene } from '../src/share.ts';
import { interpret } from '../src/strudel/interpret.ts';
import { type NoteEvent, PatternPlayer } from '../src/strudel/player.ts';

const RATE = 24_000;
const lofi = PRESETS.find((preset) => preset.id === 'lofi-sunday')!.scene;
const evolving: Scene = { ...lofi, evolve: 0.8 };
const rms = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);

/** Notes as text, one string per bar. */
function bars(scene: Scene, count: number, step = count, keep = (_: NoteEvent) => true): string[] {
  const player = new PatternPlayer();
  player.setScene(scene);
  const seconds = 240 / scene.bpm;
  const events: NoteEvent[] = [];
  for (let bar = step; bar <= count + 1e-9; bar += step) events.push(...player.advance(bar * seconds));
  expect(player.getProblems()).toEqual([]);
  return Array.from({ length: count }, (_, bar) =>
    events
      .filter((event) => Math.floor(event.time / seconds + 1e-6) === bar && keep(event))
      .map(({ layer, time, sound, midi, gain }) =>
        [layer, (time / seconds - bar).toFixed(3), sound, midi, gain.toFixed(3)].join(' '),
      )
      .sort()
      .join('|'),
  );
}

describe('evolve', () => {
  const drums = (event: NoteEvent) => lofi.layers[event.layer]!.name === 'Drums';

  it('leaves scenes alone when it is off, and varies them when it is on', () => {
    expect(new Set(bars(lofi, 16, 16, drums)).size).toBeLessThanOrEqual(2);
    const varied = bars(evolving, 16, 16, drums);
    expect(varied[0]).toBe(bars(lofi, 1, 1, drums)[0]);
    expect(new Set(varied).size).toBeGreaterThan(10);
  });

  it('plays the same performance every time, however it is asked for', () => {
    expect(bars(evolving, 12, 0.125)).toEqual(bars(evolving, 12));
  });

  it('plays another performance for another take', () => {
    expect(bars({ ...evolving, take: 5 }, 8)).not.toEqual(bars(evolving, 8));
    // Without evolve too, when the pattern itself is random.
    expect(bars({ ...lofi, take: 5 }, 8)).not.toEqual(bars(lofi, 8));
  });

  it('only borrows notes a part already plays', () => {
    const scene = Scene.parse({
      evolve: 1,
      layers: [{ kind: 'pattern', code: 'note("<[c4 e4 g4 b4] [d4 f4 a4 c5]>").s("piano")' }],
    });
    const player = new PatternPlayer();
    player.setScene(scene);
    const allowed = new Set([0, 2, 4, 5, 7, 9, 11]);
    for (const { midi } of player.advance(96)) expect(allowed).toContain(midi! % 12);
  });

  it('never empties the stage', () => {
    for (const bar of bars(evolving, 64)) expect(bar).not.toBe('');
  });

  it('moves noise and textures', async () => {
    const scene = Scene.parse({ layers: [{ kind: 'noise', drift: 0 }] });
    const spread = async (evolve: number) => {
      const { left } = await renderScene(
        { ...scene, evolve },
        { seconds: 90, sampleRate: 8000, ignoreSession: true },
      );
      const levels = Array.from({ length: 9 }, (_, part) =>
        rms(left.subarray(part * 80_000, (part + 1) * 80_000)),
      );
      return Math.max(...levels.slice(1)) / Math.min(...levels.slice(1));
    };
    expect(await spread(0)).toBeLessThan(1.1);
    expect(await spread(1)).toBeGreaterThan(1.2);
  });
});

describe('sections', () => {
  const song = arrange(lofi, ['song']);

  it('brings parts in and out', () => {
    expect(song.sections.map(({ name, bars }) => `${name} ${bars}`)).toEqual([
      'Intro 4',
      'Main 8',
      'Breakdown 4',
      'Return 8',
    ]);
    const heard = bars(song, 24).map(
      (bar) => new Set(bar.split('|').map((note) => song.layers[Number(note.split(' ')[0])]!.name)),
    );
    expect([...heard[0]!]).toEqual(['Chords']);
    expect(heard[4]).toContain('Drums');
    expect(heard[12]).not.toContain('Drums');
    expect(heard[16]).toContain('Drums');
    expect(sectionAt(song, 24)).toBe(0);
  });

  it('keeps what each sound sits out of when a section goes', () => {
    const shorter = removeSection(song, 0);
    const drums = shorter.layers.find((layer) => layer.name === 'Drums')!;
    expect(shorter.sections[drums.rests[0]!]!.name).toBe('Breakdown');
  });

  it('silences environments too', async () => {
    const scene = Scene.parse({
      bpm: 120,
      sections: [{ bars: 4 }, { bars: 4 }],
      layers: [{ kind: 'noise', rests: [1], send: 0 }],
    });
    const { left } = await renderScene(scene, { seconds: 16, sampleRate: RATE, ignoreSession: true });
    expect(rms(left.subarray(RATE * 11, RATE * 15))).toBeLessThan(1e-4);
    expect(rms(left.subarray(RATE * 2, RATE * 7))).toBeGreaterThan(0.01);
    const looped = await renderLoop(scene, { seconds: 16, sampleRate: RATE });
    expect(rms(looped.left.subarray(RATE * 11, RATE * 15))).toBeLessThan(1e-4);
  });

  it('survives a link, and older links open unchanged', () => {
    expect(decodeScene(encodeScene({ ...song, evolve: 0.5, take: 7 }))).toEqual({
      ...song,
      evolve: 0.5,
      take: 7,
    });
    expect(lofi).toMatchObject({ evolve: 0, take: 0, sections: [] });
  });

  it('goes to Strudel as masks', () => {
    const code = toStrudel(song);
    expect(code).toContain('.mask("<0@4 1@8 0@4 1@8>")');
    expect(() => interpret(code)).not.toThrow();
  });
});

describe('loops of evolving scenes', () => {
  const song = arrange(evolving, ['song']);

  it('fits whole sections', () => {
    const own = ownSeconds(song)!;
    expect(own).toBeCloseTo((24 * 240) / song.bpm);
    expect(planLoop(song, own)).toMatchObject({ bars: 24, sections: 'whole', cut: [] });
    expect(planLoop(song, 10).sections).toBe('cut');
    expect(planLoop(song, own).varied).toContain('Melody');
  });

  it('joins its end to its start', async () => {
    const scene: Scene = { ...song, bpm: 160 };
    const { seconds } = planLoop(scene, ownSeconds(scene)!);
    const { left } = await renderLoop(scene, { seconds, sampleRate: RATE });
    const jumps = left.slice(1).map((sample, index) => Math.abs(sample - left[index]!));
    expect(Math.abs(left[0]! - left.at(-1)!)).toBeLessThanOrEqual(
      jumps.reduce((most, jump) => Math.max(most, jump), 0),
    );
    // The surroundings evolve, yet are as loud on one side of the seam as on the other.
    const rain = { ...scene, layers: scene.layers.filter((layer) => layer.kind !== 'pattern') };
    const around = (await renderLoop(rain, { seconds, sampleRate: RATE })).left;
    const change = rms(around.subarray(0, RATE * 2)) / rms(around.subarray(-RATE * 2));
    expect(Math.abs(20 * Math.log10(change))).toBeLessThan(2);
  });
});

describe('words', () => {
  const read = (text: string, current?: Scene) => compose(text, current).scene;

  it('understands evolving music and sections', () => {
    const scene = read('lofi beats that evolve over time with a breakdown');
    expect(scene.evolve).toBeGreaterThan(0.4);
    expect(scene.sections.map(({ name }) => name)).toContain('Breakdown');
    expect(read('lofi beats that builds up slowly').sections[0]!.name).toBe('Intro');
    expect(read('lofi beats')).toMatchObject({ evolve: 0, sections: [] });
  });

  it('changes a scene that is there', () => {
    const more = read('make it evolve', lofi);
    expect(more.evolve).toBeGreaterThan(0);
    expect(more.layers.length).toBe(lofi.layers.length);
    expect(read('no variation', more).evolve).toBe(0);
    expect(read('add a breakdown', lofi).sections.length).toBeGreaterThan(1);
  });
});
