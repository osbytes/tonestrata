import { describe, expect, it } from 'vitest';
import { changeInWords, changesBetween } from '../src/compose/changes.ts';
import { compose } from '../src/compose/compose.ts';
import { findChords, findProgression, normalizeChord, spell } from '../src/compose/harmony.ts';
import { wantsSurprise } from '../src/compose/surprise.ts';
import { layerLabel, type PatternLayer, type Scene } from '../src/scene.ts';
import { interpret } from '../src/strudel/interpret.ts';

const band = compose('lofi beats in C minor at 80 bpm with rain').scene;
const change = (text: string, scene: Scene = band) => {
  const result = compose(text, scene);
  return { ...result, said: changesBetween(scene, result.scene).map(changeInWords).join('; ') };
};
const part = (scene: Scene, name: string) =>
  scene.layers.find((layer) => layer.name === name) as PatternLayer;
const codeOf = (scene: Scene) =>
  scene.layers.flatMap((layer) => (layer.kind === 'pattern' ? [layer.code] : [])).join('\n');
const names = (scene: Scene) => scene.layers.map(layerLabel);
const chordsOf = (scene: Scene) => /chord\("<([^>]+)>/.exec(codeOf(scene))?.[1];

describe('musicians', () => {
  it.each([
    ['ii-V-I in Bb', 'Cm7 F7 Bb^7'],
    ['I-V-vi-IV in G, 120bpm', 'G D Em C'],
    ['1 5 6 4 in D', 'D A Bm G'],
    ['andalusian cadence', 'Cm Bb Ab G'],
    ['Am7b5 D7alt Gm', 'Am7b5 D7alt Gm'],
    ['Cmaj9 Fmaj7#11 Em7 A7b9', 'C^9 F^7#11 Em7 A7b9'],
    ['modal jazz in D dorian', 'Dm7 Dm7 G7 G7'],
  ])('%s', (text, chords) => {
    const { scene, mode } = compose(text);
    expect(mode).toBe('new');
    expect(chordsOf(scene)).toBe(chords);
  });

  it.each([
    ['Dm7 G7 Cmaj7', 'C', 'major'],
    ['Am7b5 D7alt Gm', 'G', 'minor'],
    ['E7 A7 B7 E7', 'E', 'major'],
    ['Am F C G', 'A', 'minor'],
  ])('hears the key of %s', (text, root, scale) => {
    expect(compose(text).scene).toMatchObject({ root, scale });
  });

  it('keeps the case of numerals in the title', () => {
    expect(compose('ii-V-I in Bb').scene.title).toBe('ii-V-I in Bb');
    expect(compose('i am tired').scene.title).toBe('I am tired');
  });

  it('reads keys, modes, tempo and feel in one go', () => {
    const { scene } = compose('blues shuffle in A at 100, slap bass, no drums');
    expect(scene).toMatchObject({ root: 'A', bpm: 100 });
    expect(names(scene)).not.toContain('Drums');
    expect(part(scene, 'Bass').code).toContain('gm_slap_bass_1');
    expect(compose('G aeolian ballad 60bpm').scene).toMatchObject({ root: 'G', scale: 'minor', bpm: 60 });
  });

  it.each<[string, Partial<Scene>]>([
    ['up 3 semitones', { root: 'Eb' }],
    ['transpose up a fifth', { root: 'G' }],
    ['modulate to the relative major', { root: 'Eb', scale: 'major' }],
    ['switch to dorian', { root: 'C', scale: 'dorian' }],
    ['10 bpm faster', { bpm: 90 }],
    ['double the tempo', { bpm: 160 }],
  ])('%s', (text, wanted) => {
    expect(change(text).scene).toMatchObject(wanted);
  });

  it('measures level in decibels', () => {
    const rain = (scene: Scene) => scene.layers.find((layer) => layerLabel(layer) === 'Rain')!.level;
    const { scene } = change('rain -6 dB');
    // Loudness is the fader squared.
    expect(40 * Math.log10(rain(scene) / rain(band))).toBeCloseTo(-6, 0);
  });

  it.each([
    ['low pass the drums', 'Drums', 'lpf'],
    ['syncopated bass', 'Bass', ''],
    ['staccato chords', 'Chords', 'clip'],
    ['add delay to the melody', 'Melody', 'delay'],
    ['play the chords on piano', 'Chords', 's("piano")'],
    ['play the melody up an octave', 'Melody', ''],
    ['remove the hi hats', 'Drums', ''],
  ])('%s changes only that part', (text, name, code) => {
    const { scene, mode } = change(text);
    expect(mode).toBe('edit');
    expect(names(scene)).toEqual(names(band));
    expect(part(scene, name).code).not.toBe(part(band, name).code);
    expect(part(scene, name).code).toContain(code);
    const others = (from: Scene) => from.layers.filter((layer) => layer.name !== name);
    expect(others(scene)).toEqual(others(band));
  });

  it('says plainly what cannot be done', () => {
    for (const text of ['add sidechain', 'compress it', 'put a phaser on it', 'play it in 5/4'])
      expect(change(text).notes.length, text).toBeGreaterThan(0);
    expect(compose('bluegrass banjo').notes.join()).toContain('banjo');
  });
});

describe('people who know no music terms', () => {
  it.each([
    ["it's too boomy", 'less lows'],
    ['its harsh', 'less highs'],
    ['its too echoey', 'Room 40% → 15%'],
    ['its boring', 'Evolve'],
    ['i cant hear the rain', 'Rain 60% → 78%'],
    ['the thumpy thing is too loud', 'Drums'],
    ['the snare is too loud', 'Drums'],
    ['make it sound like an old radio', 'less lows'],
    ['tone it down', 'Volume'],
    ['a tiny bit faster', 'Tempo'],
    ['add something', 'Added'],
  ])('%s', (text, wanted) => {
    const { said, mode } = change(text, {
      ...band,
      layers: band.layers.map((layer) => (layerLabel(layer) === 'Rain' ? { ...layer, level: 0.6 } : layer)),
    });
    expect(mode).toBe('edit');
    expect(said).toContain(wanted);
  });

  it('hears two wishes in one sentence', () => {
    const { said } = change('its too boomy and i cant hear the bass');
    expect(said).toContain('Bass 66% → 84%');
    expect(said).toContain('less lows');
  });

  it.each([
    ["i can't sleep", 'Brown noise'],
    ['my neighbours are loud', 'Green noise'],
    ['exam tomorrow', 'Pink noise'],
    ['that whooshing sound', 'Pink noise'],
    ["my baby won't stop crying", 'Heartbeat'],
    ['rainy day in paris', 'Rain'],
    ['workout music', 'Drums'],
  ])('%s', (text, sound) => {
    expect(names(compose(text).scene)).toContain(sound);
  });

  it('picks something for somebody with nothing in mind, the same for the same seed', () => {
    expect(wantsSurprise('i dont know surprise me')).toBe(true);
    expect(wantsSurprise('surprise me with jazz')).toBe(false);
    expect(compose('surprise me', undefined, 3)).toEqual(compose('surprise me', undefined, 3));
  });

  it('tells them when a sound does not exist or nothing was understood', () => {
    expect(compose('dog barking').notes.join()).toContain('dog barking');
    expect(compose('hmmm').notes.length).toBeGreaterThan(0);
    expect(change('what').notes.length).toBeGreaterThan(0);
  });
});

describe('the open scene', () => {
  it('is never replaced by a request about it', () => {
    for (const text of [
      'i cant hear the rain',
      'drier drums',
      'pan the drums hard left',
      'rain -6 dB',
      'add swing',
      'boost 200 hz',
      'swap the vibraphone for a rhodes',
      'too much bass',
      'sax instead of the piano',
      'sounds like its in a bathroom',
      'the drums sound cheap',
      'darker and slower with more swing',
      'slow lfo on the pad',
    ])
      expect(change(text).mode, text).toBe('edit');
  });

  it('is replaced by a request for something else', () => {
    for (const text of ['make me some jazz', 'something to help me sleep', 'ocean waves', 'techno 130'])
      expect(change(text).mode, text).toBe('new');
  });

  it('keeps what "everything except" names', () => {
    expect(names(change('remove everything except the rain').scene)).toEqual(['Rain']);
  });

  it('plays after any of it', () => {
    for (const text of [
      'arpeggiate the chords',
      'detune it',
      'half time',
      'more syncopation',
      'faster drums',
      'the drums busier',
      'add sevenths',
      'triads only',
      'slow lfo on the pad',
      'legato',
      'four on the floor',
      'add a walking bass',
      'make it hirajoshi',
      'bass down an octave',
    ])
      for (const layer of change(text).scene.layers)
        if (layer.kind === 'pattern') {
          const events = interpret(layer.code).pattern.queryArc(0, 8);
          expect(events.length, `${text}: ${layer.code}`).toBeGreaterThan(0);
        }
  });
});

describe('harmony', () => {
  it('spells chords the way the player reads them', () => {
    expect(['Cmaj7', 'F#m7b5', 'G7sus4', 'D7alt', 'Am13'].map(normalizeChord)).toEqual([
      'C^7',
      'F#m7b5',
      'G7sus',
      'D7alt',
      'Am11',
    ]);
    expect(normalizeChord('Hello')).toBeUndefined();
  });

  it('does not take plain English for chords', () => {
    for (const text of ['a big day', 'Add a bit', 'I am at a cafe', 'Go'])
      expect(findChords(text), text).toBeUndefined();
    for (const text of ['i want 2 birds', 'i am a fan', 'rain for 30 minutes'])
      expect(findProgression(text, undefined, false), text).toBeUndefined();
  });

  it('repeats a bar marked %', () => {
    expect(findChords('Dm7 | G7 | Cmaj7 | %')?.chords).toEqual(['Dm7', 'G7', 'C^7', 'C^7']);
    expect(spell(findProgression('ii V I', 'major', true)!, 'C')).toEqual(['Dm7', 'G7', 'C^7']);
  });
});
