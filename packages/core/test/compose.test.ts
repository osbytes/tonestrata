import { describe, expect, it } from 'vitest';
import { compose } from '../src/compose/compose.ts';
import { type Layer, layerLabel, Scene } from '../src/scene.ts';

const labels = (layers: readonly Layer[]) => layers.map(layerLabel);
const make = (text: string, current?: Scene) => compose(text, current);

describe('composer', () => {
  it('gives the same scene for the same words', () => {
    expect(make('lofi beats with rain').scene).toEqual(make('lofi beats with rain').scene);
  });

  it.each<[string, string[]]>([
    ['heavy rain with distant thunder', ['Rain', 'Distant thunder']],
    ['thundrestorm', ['Rain', 'Thunder', 'Wind']],
    ['jungle with no birds or crickets', ['Rain', 'Leaves']],
    ['ocean waves without birds but with crickets', ['Ocean', 'Crickets']],
    ['brown noise', ['Brown noise']],
    ['a purring cat by a crackling fire', ['Purr', 'Fire']],
  ])('%s', (text, expected) => {
    expect(labels(make(text).scene.layers)).toEqual(expected);
  });

  it('reads keys, tempo, chords, timers and bells', () => {
    const { scene } = make('backing track Am7 - D7 - Gmaj7 at 95 bpm for 20 minutes, bell every 5 min');
    expect(scene).toMatchObject({ bpm: 95, root: 'G', scale: 'major', session: { minutes: 20, bell: '5' } });
    expect(
      scene.layers.some((layer) => layer.kind === 'pattern' && layer.code.includes('<Am7 D7 G^7>')),
    ).toBe(true);
    expect(make('12 bar blues in E').scene).toMatchObject({ root: 'E', scale: 'blues' });
    expect(make('synthwave in F# minor').scene).toMatchObject({ root: 'F#', scale: 'minor' });
  });

  it('tells apart loud, soft and far away', () => {
    const level = (text: string) => make(text).scene.layers[0]!.level;
    expect(level('heavy rain')).toBeGreaterThan(level('rain'));
    expect(level('rain')).toBeGreaterThan(level('soft rain'));
    expect(level('distant rain')).toBeLessThan(level('rain'));
  });

  it('edits the scene that is open', () => {
    const start = make('beach at night').scene;
    const added = make('add gentle piano and remove the crickets', start);
    expect(added.mode).toBe('edit');
    expect(labels(added.scene.layers)).toContain('Melody');
    expect(labels(added.scene.layers)).not.toContain('Crickets');
    expect(added.scene.title).toBe(start.title);
    const wetter = make('more waves', start).scene;
    expect(wetter.layers[0]!.level).toBeGreaterThan(start.layers[0]!.level);
    expect(make('slower', start).scene.bpm).toBeLessThan(start.bpm);
  });

  it('starts over when the words describe something new', () => {
    expect(make('jazz trio', make('rain').scene).mode).toBe('new');
  });

  it('always returns a playable scene and says what it did not understand', () => {
    const { scene, ignored } = make('zxqv blorptastic');
    expect(scene.layers.length).toBeGreaterThan(0);
    expect(ignored).toEqual(['zxqv', 'blorptastic']);
    for (const text of ['', '!!!', 'no', 'no rain', 'remove everything', '😀', 'a'.repeat(5000)]) {
      expect(() => Scene.parse(make(text).scene)).not.toThrow();
    }
  });
});

describe('edits in everyday words', () => {
  const start = compose('lofi beats with rain and birds').scene;
  const names = (scene: Scene) => labels(scene.layers);
  const level = (scene: Scene, name: string) =>
    scene.layers.find((layer) => layerLabel(layer) === name)!.level;
  const change = (text: string) => {
    const result = compose(text, start);
    expect(result.mode).toBe('edit');
    return result.scene;
  };

  it.each([
    'no birds',
    'stop the birds',
    'get rid of the birds',
    'turn off the birds',
    'turn the birds off',
    'i don’t want birds',
  ])('%s', (text) => {
    expect(names(change(text))).toEqual(names(start).filter((name) => name !== 'Birds'));
  });

  it.each<[string, string, 1 | -1]>([
    ['turn the rain down', 'Rain', -1],
    ['turn up the drums', 'Drums', 1],
    ['rain louder', 'Rain', 1],
    ['make the rain louder', 'Rain', 1],
    ['rain should be quieter', 'Rain', -1],
    ['the drums are too loud', 'Drums', -1],
    ['quieter rain', 'Rain', -1],
  ])('%s', (text, name, way) => {
    const scene = change(text);
    expect(names(scene)).toEqual(names(start));
    expect(Math.sign(level(scene, name) - level(start, name))).toBe(way);
  });

  it('tells two directions apart in one sentence', () => {
    const scene = change('make the rain louder and the birds quieter');
    expect(level(scene, 'Rain')).toBeGreaterThan(level(start, 'Rain'));
    expect(level(scene, 'Birds')).toBeLessThan(level(start, 'Birds'));
  });

  it.each(['replace rain with ocean', 'swap the rain for the ocean', 'change the rain to ocean'])(
    '%s',
    (text) => {
      expect(names(change(text))).toContain('Ocean');
      expect(names(change(text))).not.toContain('Rain');
    },
  );

  it('changes the chords without losing a part', () => {
    const scene = change('replace the chords with Am F C G');
    expect(names(scene)).toEqual(names(start));
    expect(JSON.stringify(scene.layers)).toContain('<Am F C G>');
  });

  it('mutes, and brings back', () => {
    const muted = change('mute the bass');
    expect(muted.layers.find((layer) => layer.name === 'Bass')!.mute).toBe(true);
    const back = compose('unmute the bass', muted).scene;
    expect(back.layers.find((layer) => layer.name === 'Bass')!.mute).toBe(false);
  });

  it('knows reverb, tempo and the whole scene', () => {
    expect(change('more reverb').master.space).toBeGreaterThan(start.master.space);
    expect(change('less reverb').master).toMatchObject({ level: start.master.level });
    expect(change('slow it down').bpm).toBeLessThan(start.bpm);
    expect(change('set tempo to 100').bpm).toBe(100);
    expect(change('too loud').master.level).toBeLessThan(start.master.level);
    expect(
      change('add piano').layers.some((layer) => layer.kind === 'pattern' && /"piano"/.test(layer.code)),
    ).toBe(true);
  });

  it('moves the notes with the key', () => {
    const inC = compose('lofi beats in C minor with a drone').scene;
    const inE = compose('in E minor', inC).scene;
    expect(inE.root).toBe('E');
    const chords = (scene: Scene) =>
      /chord\("<([^>]+)>/.exec(scene.layers.map((l) => ('code' in l ? l.code : '')).join())![1]!;
    expect(chords(inC)).toMatch(/^Cm/);
    expect(chords(inE)).toMatch(/^Em/);
    expect(chords(inE).split(' ')).toHaveLength(chords(inC).split(' ').length);
    expect(JSON.stringify(inE.layers)).not.toContain('scale(\\"C');
    expect(chords(compose('in C major', inC).scene)).toMatch(/^[A-G][b#]?(?!m)/);
    expect(compose('transpose to F', inC).scene.root).toBe('F');
    const back = compose('in C minor', inE).scene;
    expect(chords(back)).toBe(chords(inC));
  });
});

describe('new scenes in everyday words', () => {
  it.each<[string, string[]]>([
    ['no music, just rain', ['Rain']],
    ['i don’t like birds, forest please', ['Leaves', 'Stream']],
    ['airplane noise', ['Cabin']],
    ['fan noise', ['Fan']],
    ['sleep sounds for my baby', ['Heartbeat', 'Pink noise']],
  ])('%s', (text, expected) => {
    expect(labels(compose(text).scene.layers)).toEqual(expected);
  });

  it.each<[string, number]>([
    ['half an hour of rain', 30],
    ['rain for 1h30', 90],
    ['rain for an hour and a half', 90],
    ['rain for 2 hours', 120],
    ['rain for 1 hour 15 minutes', 75],
  ])('%s', (text, minutes) => {
    expect(compose(text).scene.session.minutes).toBe(minutes);
  });

  it.each<[string, object]>([
    ['piano in f sharp minor', { root: 'F#', scale: 'minor' }],
    ['lofi beats in A flat major', { root: 'Ab', scale: 'major' }],
    ['jazz in the key of F#', { root: 'F#', scale: 'major' }],
    ['techno 130', { bpm: 130 }],
    ['tempo 90 funk', { bpm: 90 }],
    ['120 beats per minute drums', { bpm: 120 }],
  ])('%s', (text, expected) => {
    expect(compose(text).scene).toMatchObject(expected);
  });

  it('leaves the lead to the person playing along', () => {
    const layers = labels(compose('backing track for guitar solo in E minor, no guitar').scene.layers);
    expect(layers).toContain('Chords');
    expect(layers).not.toContain('Melody');
  });

  it('says when a number was not used', () => {
    expect(compose('rain 9000').ignored).toEqual(['9000']);
  });
});
