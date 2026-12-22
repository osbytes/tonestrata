import type { Layer, Scene } from '../scene.ts';
import { walkingBass } from './genres.ts';

/** The chords that are already playing, which new parts follow. */
export function chordProgressionOf(scene: Scene): string[] | undefined {
  for (const layer of scene.layers) {
    const match = layer.kind === 'pattern' ? /chord\("<([^>]+)>"\)/.exec(layer.code) : null;
    if (match) return match[1]!.trim().split(/\s+/);
  }
  return undefined;
}

/** Writes other chords into every part that follows them. The same scene back means there was none. */
export function setChords(scene: Scene, chords: readonly string[]): Scene {
  const written = `chord("<${chords.join(' ')}>")`;
  let found = false;
  const layers = scene.layers.map((layer): Layer => {
    if (layer.kind !== 'pattern') return layer;
    // A walking bass is written out note by note, so it is walked again over the new chords.
    if (layer.name === 'Bass' && /^note\("<[^"]*"\)/.test(layer.code)) {
      const walk = walkingBass(chords, 'swing');
      return { ...layer, code: layer.code.replace(/^note\("<[^"]*"\)/, () => walk) };
    }
    if (!/chord\("[^"]*"\)/.test(layer.code)) return layer;
    found = true;
    // The small chord books lack many chords; the standard one has them all.
    const code = layer.code.replace(/\.dict\("[^"]*"\)/g, '').replace(/chord\("[^"]*"\)/g, () => written);
    return { ...layer, code };
  });
  return found ? { ...scene, layers } : scene;
}
