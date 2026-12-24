import { capitalize, type Layer, layerLabel, type Scene } from '../scene.ts';
import type { Understood } from './compose.ts';

const POLITE = /^(?:(?:please|can you|could you|now|ok|okay|and|hey|so|let's)[,\s]+)+/i;
const QUOTES = /^["'“‘«]|["'”’»]$/g;
const WHOLE = /^(?:it|this|(?:this |the )?(?:whole )?(?:scene|title|thing|soundscape))$/i;

/** Every way to part "the drums Big Beat" in two, the longest name of a sound first. */
function splits(words: string): [string, string][] {
  const list = words.split(' ');
  return list.slice(1).map((_, index) => {
    const at = list.length - 1 - index;
    return [list.slice(0, at).join(' '), list.slice(at).join(' ')];
  });
}

/** The one sound that goes by these words, by position. "The pattern" is one only when there is one. */
function soundCalled(words: string, scene: Scene): number | undefined {
  const wanted = words
    .trim()
    .replace(/^(?:the|my|that|this) /i, '')
    .replace(QUOTES, '')
    .toLowerCase();
  const by = (names: (layer: Layer) => string) => {
    const found = scene.layers.flatMap((layer, index) =>
      names(layer).toLowerCase() === wanted ? [index] : [],
    );
    return found[0];
  };
  const exact = by(layerLabel) ?? by((layer) => (layer.kind === 'texture' ? layer.sound : ''));
  if (exact !== undefined) return exact;
  const kinds = scene.layers.flatMap(({ kind }, index) => (kind === wanted ? [index] : []));
  return kinds.length === 1 ? kinds[0] : undefined;
}

/**
 * Gives a sound or the scene another name: "rename the pattern to Night bells", "call the drums Big Beat" or
 * "call this Rainy attic". Undefined when that is not what is asked.
 */
export function rename(
  text: string,
  scene: Scene,
): { scene: Scene; understood: Understood[]; notes: string[] } | undefined {
  const said = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(POLITE, '')
    .replace(/[.!?]+$/, '');
  const match = /^(rename|retitle|call|name|title) (.+)$/i.exec(said);
  if (!match) return undefined;
  const [, verb, rest] = match as unknown as [string, string, string];
  const linked = /^(.+?) (?:to|as) (.+)$/i.exec(rest);
  // "Call me an ambulance" and "name a sound" are not about anything here.
  const pairs = [
    ...(linked ? [[linked[1]!, linked[2]!] as [string, string]] : []),
    ...(/^(?:rename|retitle)$/i.test(verb) && linked ? [] : splits(rest)),
  ];
  for (const [what, asked] of pairs) {
    const name = capitalize(asked.trim().replace(QUOTES, '').trim());
    if (!name) continue;
    const index = soundCalled(what, scene);
    if (index !== undefined) {
      const layers = scene.layers.map((layer, at) =>
        at === index ? { ...layer, name: name.slice(0, 60) } : layer,
      );
      const meaning = `${layerLabel(scene.layers[index]!)} is now called ${name.slice(0, 60)}`;
      return { scene: { ...scene, layers }, understood: [{ text: said, meaning }], notes: [] };
    }
    if (WHOLE.test(what.trim())) {
      const title = name.slice(0, 80);
      return {
        scene: { ...scene, title },
        understood: [{ text: said, meaning: `The scene is now called ${title}` }],
        notes: [],
      };
    }
  }
  // "Name the bells Evening" with no bells must not make a scene of bells.
  if (!/^(?:rename .+ (?:to|as)|(?:call|name) (?:the|my)) /i.test(said)) return undefined;
  const names = [...new Set(scene.layers.map(layerLabel))].join(', ');
  return {
    scene,
    understood: [],
    notes: [
      linked
        ? `Nothing here is called “${linked[1]!.replace(/^the /i, '')}”. There is ${names}.`
        : `Nothing here goes by that name. There is ${names}.`,
    ],
  };
}
