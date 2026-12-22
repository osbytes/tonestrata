import { expect, test } from 'vitest';
import { toStrudel } from '../src/exporters/strudel.ts';
import { ascii } from '../src/exporters/wav.ts';
import { sceneInAudio } from '../src/importers/audio.ts';
import { importStrudel } from '../src/importers/strudel.ts';
import { findPreset } from '../src/presets.ts';
import { encodeScene } from '../src/share.ts';

const { scene } = findPreset('campfire')!;

test('files from when the app was called Strata still open', () => {
  expect(sceneInAudio(ascii(`strata:${encodeScene(scene)}\0`))).toEqual(scene);
  expect(sceneInAudio(ascii(`tonestrata:${encodeScene(scene)}\0`))).toEqual(scene);
  const code = toStrudel(scene);
  expect(importStrudel(code.replace('// tonestrata:', '// strata:')).scene).toEqual(scene);
  expect(importStrudel(code).scene).toEqual(scene);
});
