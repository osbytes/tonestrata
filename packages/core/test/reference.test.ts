import { describe, expect, it } from 'vitest';
import { compose } from '../src/compose/compose.ts';
import { walkingBass } from '../src/compose/genres.ts';
import { noteToMidi } from '../src/music.ts';
import { PRESETS } from '../src/presets.ts';
import { Scene } from '../src/scene.ts';
import { PatternPlayer } from '../src/strudel/player.ts';
import {
  CHORD_BOOKS,
  CHORD_KINDS,
  PATTERN_SCALES,
  PATTERN_SOUNDS,
  REFERENCE,
} from '../src/strudel/reference.ts';
import { IGNORED } from '../src/strudel/vocabulary.ts';

function play(code: string, bars = 4) {
  const player = new PatternPlayer();
  player.setScene(Scene.parse({ bpm: 60, layers: [{ kind: 'pattern', code }] }));
  const notes = player.advance(bars * 4);
  return {
    notes,
    problems: player.getProblems().map((problem) => problem.message),
    warnings: player.getWarnings(),
  };
}

describe('what the editor suggests', () => {
  it.each(REFERENCE.map((entry) => [entry.name, entry] as const))('%s plays as written', (name, entry) => {
    expect(IGNORED.has(name)).toBe(false);
    expect(entry.help).not.toBe('');
    const call = `${name}(${entry.args})`;
    const onChords = /^(voicing|dict|mode|anchor|rootNotes|arp)$/.test(name);
    const code =
      entry.use === 'value'
        ? name === 'silence'
          ? 'silence'
          : `note("c3*4").lpf(${name}.range(300, 900))`
        : entry.use === 'method'
          ? onChords
            ? `chord("<Am7 Dm7>").${call}${/^(voicing|rootNotes)$/.test(name) ? '' : '.voicing()'}`
            : `n("0 2 4").scale("C4:minor").${call}`
          : `${call}${name === 'chord' ? '.voicing()' : ''}`;
    const special: Record<string, string> = {
      arp: `chord("Am7").voicing().${call}`,
      irand: `n(${call}.segment(4)).scale("C4:minor")`,
      run: `n(${call}).scale("C4:minor")`,
    };
    const result = play(special[name] ?? code);
    expect(result.problems).toEqual([]);
    expect(result.warnings).toEqual([]);
    if (name !== 'silence') expect(result.notes.length).toBeGreaterThan(0);
  });

  it('only offers chords, scales, chord books and sounds that play', () => {
    for (const [kind] of CHORD_KINDS)
      expect(play(`chord("C${kind}").voicing()`), `C${kind}`).toMatchObject({ problems: [] });
    for (const scale of PATTERN_SCALES)
      expect(play(`n("0 1 2").scale("C4:${scale}")`), scale).toMatchObject({ problems: [] });
    for (const [book] of CHORD_BOOKS)
      expect(
        play(`chord("${book === 'triads' ? 'Am' : 'Am7'}").dict("${book}").voicing()`),
        book,
      ).toMatchObject({
        problems: [],
      });
    for (const { name } of PATTERN_SOUNDS) expect(play(`s("${name}")`), name).toMatchObject({ warnings: [] });
  });
});

const CHORD_TONES: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '5': [0, 7],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  m9: [0, 3, 7, 10, 2],
  '9': [0, 4, 7, 10, 2],
  '13': [0, 4, 7, 10, 9],
  '^9': [0, 4, 7, 11, 2],
  '^7': [0, 4, 7, 11],
  '69': [0, 4, 7, 9, 2],
  m7b5: [0, 3, 6, 10],
  '7b9': [0, 4, 7, 10, 1],
};

describe('bass parts', () => {
  const tracks = PRESETS.filter((preset) => preset.category === 'Backing tracks').flatMap((preset) => {
    const patterns = preset.scene.layers.flatMap((layer) => (layer.kind === 'pattern' ? [layer] : []));
    const bass = patterns.find((layer) => layer.name === 'Bass');
    const chords = patterns.map((layer) => /chord\("<([^>]+)>"\)/.exec(layer.code)?.[1]).find(Boolean);
    return bass && chords ? [[preset.id, bass.code, chords.split(/\s+/)] as const] : [];
  });

  it('are covered', () => expect(tracks.length).toBeGreaterThan(8));

  it.each(tracks)('%s stays in range and lands on the chord', (_, code, chords) => {
    const { notes, problems } = play(code, chords.length);
    expect(problems).toEqual([]);
    for (const note of notes) {
      expect(note.midi).toBeGreaterThanOrEqual(24);
      expect(note.midi).toBeLessThanOrEqual(55);
      const beat = note.time % 4;
      const chord = chords[Math.floor(note.time / 4 + 1e-6)]!;
      const [, root = '', kind = ''] = /^([A-G]b?#?)(.*)$/.exec(chord)!;
      const step = (((Math.round(note.midi!) - noteToMidi(`${root}1`)!) % 12) + 12) % 12;
      // The last beat may lead into the next chord; everything before it belongs to this one.
      const isWalking = code.startsWith('note(');
      if (isWalking && beat > 2.9) continue;
      const passing = isWalking ? [9, 10] : kind === 'm7' || kind === '7' ? [10, 0] : [];
      expect([...CHORD_TONES[kind]!, ...passing], `${chord} at beat ${beat + 1}`).toContain(step);
    }
  });

  it('walks a new bass when the chords change', () => {
    const before = PRESETS.find((preset) => preset.id === 'two-five-one')!.scene;
    const after = compose('change the chords to Am7 D7 G^7 C^7', before, 1).scene;
    const bass = after.layers.find((layer) => layer.name === 'Bass');
    expect(bass?.kind === 'pattern' && bass.code).toContain(
      walkingBass(['Am7', 'D7', 'G^7', 'C^7'], 'swing'),
    );
  });
});
