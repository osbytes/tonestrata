import { readFileSync } from 'node:fs';
import midi from '@tonejs/midi';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { validateXML } from 'xmllint-wasm';
import { linksFor, SNIPPETS, snippetFor, standaloneHtml } from '../src/exporters/embeds.ts';
import { ExportError, exportScene, FORMATS } from '../src/exporters/index.ts';
import { toStrudel, toStrudelUrl } from '../src/exporters/strudel.ts';
import { toZip } from '../src/exporters/zip.ts';
import { ImportError, importFile, importText } from '../src/importers/index.ts';
import { findPreset, PRESETS } from '../src/presets.ts';
import { renderScene } from '../src/render.ts';
import { Scene } from '../src/scene.ts';
import { decodeScene } from '../src/share.ts';
import { interpret } from '../src/strudel/interpret.ts';

const lofi = findPreset('lofi-rain')!.scene;
const origin = 'https://tonestrata.example.com';
const quick = { seconds: 4, sampleRate: 44_100 };

describe('round trips', () => {
  it('restores the scene from every link, code, JSON and audio file we write', async () => {
    const links = linksFor(lofi, origin);
    for (const text of [
      links.studio,
      links.chat,
      links.player,
      links.mp3,
      toStrudel(lofi),
      toStrudelUrl(lofi),
    ]) {
      expect(importText(text).scene, text.slice(0, 60)).toEqual(lofi);
    }
    for (const format of ['json', 'mp3', 'wav'] as const) {
      const file = await exportScene(lofi, format, quick);
      expect((await importFile(file.name, file.bytes)).scene, format).toEqual(lofi);
    }
  });

  it('writes Strudel code that runs for every preset', () => {
    for (const { id, scene } of PRESETS) {
      expect(() => interpret(toStrudel(scene)).pattern.queryArc(0, 2), id).not.toThrow();
    }
  });
});

describe('exports', () => {
  it.each(FORMATS)('writes a file as %s', async (format) => {
    const file = await exportScene(lofi, format, quick);
    expect(file.bytes.length).toBeGreaterThan(200);
  });

  it('puts several exports in one zip', () => {
    const files = ['a.txt', 'b.txt'].map((name) => ({ name, bytes: strToU8(name.repeat(3)) }));
    const opened = unzipSync(toZip(files));
    expect(Object.keys(opened)).toEqual(['a.txt', 'b.txt']);
    expect(strFromU8(opened['b.txt']!)).toBe('b.txtb.txtb.txt');
  });

  it('writes a DAWproject that follows the published schema', async () => {
    const file = await exportScene({ ...lofi, title: 'A & B <"test">' }, 'dawproject', quick);
    const files = unzipSync(file.bytes);
    const schema = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
    for (const [name, xsd] of [
      ['project.xml', 'Project.xsd'],
      ['metadata.xml', 'MetaData.xsd'],
    ] as const) {
      const contents = strFromU8(files[name]!);
      const result = await validateXML({ xml: [{ fileName: name, contents }], schema: [schema(xsd)] });
      expect(
        result.errors.map((error) => error.message),
        name,
      ).toEqual([]);
    }
    const project = strFromU8(files['project.xml']!);
    for (const [, path] of project.matchAll(/<File path="([^"]+)"/g))
      expect(files[path!], path).toBeDefined();
  });

  it('writes MIDI with drums on channel 10 at the right tempo', async () => {
    const file = await exportScene(lofi, 'midi', { seconds: 26 });
    const parsed = new midi.Midi(file.bytes);
    expect(Math.round(parsed.header.tempos[0]!.bpm)).toBe(lofi.bpm);
    expect(parsed.tracks.some((track) => track.channel === 9 && track.notes.length > 0)).toBe(true);
    await expect(exportScene(findPreset('white-noise')!.scene, 'midi')).rejects.toThrow(ExportError);
  });

  it('escapes titles in every snippet', () => {
    const scene = Scene.parse({ ...lofi, title: '"><script>alert(1)</script>' });
    for (const name of SNIPPETS.filter(
      (name) => name !== 'markdown' && name !== 'm3u' && name !== 'component',
    )) {
      expect(snippetFor(name, scene, origin), name).not.toContain('<script>');
    }
    const page = standaloneHtml(scene, 'const a = "</script>";', origin);
    expect(page.match(/<\/script>/g)).toHaveLength(1);
    expect(page).not.toContain('<script>alert');
  });

  it('links a web page back to the same scene in the studio', () => {
    const page = standaloneHtml(lofi, '', origin);
    const [, address] = /<a href="([^"]+)"[^>]*>Open in Tonestrata</.exec(page)!;
    expect(address).toBe(linksFor(lofi, origin).studio);
    expect(decodeScene(address!.split('#s=')[1]!)).toEqual(lofi);
  });
});

describe('imports', () => {
  it('splits Strudel code into layers', () => {
    const { scene } = importText(
      '// my tune\nsetcpm(100/4)\nconst riff = "0 2 4"\ndrums: s("bd sd")\n_bass: note("c2")\n$: n(riff).scale("C:minor")',
    );
    expect(scene).toMatchObject({ title: 'my tune', bpm: 100 });
    expect(scene.layers.map((layer) => [layer.name, layer.mute])).toEqual([
      ['drums', false],
      ['bass', true],
      ['Pattern 3', false],
    ]);
    expect(scene.layers[2]).toMatchObject({ code: 'n(("0 2 4")).scale("C:minor")' });
    expect(importText('stack(s("bd"), s("hh*4"))').scene.layers).toHaveLength(2);
  });

  it('reads the settings in a myNoise link', () => {
    const { scene, notes } = importText(
      'https://mynoise.net/NoiseMachines/rainNoiseGenerator.php?l=5040302010203040506000&am=soft&tm=45&bl=5%3F15&title=Rain'.replace(
        '5040302010203040506000',
        '50403020102030405060',
      ),
    );
    expect(scene.layers[0]).toMatchObject({
      kind: 'noise',
      bands: [0.5, 0.4, 0.3, 0.2, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
    });
    expect(scene).toMatchObject({ drift: { mode: 'soft' }, session: { minutes: 45, bell: '5~15' } });
    expect(notes[0]).toMatch(/will not sound like/);
  });

  it('brings back MIDI notes it wrote', async () => {
    const start = importText('setcpm(30)\n$: note("c4 e4 g4 [b4,d5]").s("piano")\n$: s("bd hh sd hh")').scene;
    const file = await exportScene(start, 'midi', { seconds: 8 });
    const { scene } = await importFile(file.name, file.bytes);
    const keys = (source: Scene) =>
      source.layers.flatMap((layer) =>
        layer.kind === 'pattern' ? interpret(layer.code).pattern.queryArc(0, 1) : [],
      ).length;
    expect(scene.bpm).toBe(120);
    expect(scene.layers).toHaveLength(2);
    expect(keys(scene)).toBe(keys(start));
  });

  it('matches the balance of a recording', async () => {
    const source = Scene.parse({ layers: [{ kind: 'noise', color: 'brown', level: 0.8 }] });
    const audio = await renderScene(source, { seconds: 8, ignoreSession: true });
    const { encodeWav } = await import('../src/exporters/wav.ts');
    const { scene } = await importFile('fan.wav', encodeWav(audio, { title: 'fan' }));
    const [layer] = scene.layers;
    if (layer?.kind !== 'noise') throw new Error('expected noise');
    // Brown noise from a pink starting point: each octave 3 dB lower than the last.
    const drop = 20 * Math.log10(layer.bands[2]! / layer.bands[6]!);
    expect(drop).toBeGreaterThan(9);
    expect(drop).toBeLessThan(15);
  });

  it('explains what it cannot read', async () => {
    for (const text of [
      '',
      'https://example.com/song',
      'fetch("x")',
      '{"layers": 3}',
      '{broken',
      'https://strudel.cc/?abc',
    ]) {
      expect(() => importText(text), text).toThrow(ImportError);
    }
    await expect(
      importFile('photo.png', strToU8('\x89PNG....................................................')),
    ).rejects.toThrow(/not a MIDI/);
  });
});
