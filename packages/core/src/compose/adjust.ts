import type { Layer, Scene } from '../scene.ts';
import { capitalize, layerLabel } from '../scene.ts';
import { findVariant } from '../variants.ts';
import { variantNamed } from './lexicon.ts';
import { useTechnique, withSound } from './techniques.ts';

/** Finds the sounds in the open scene that some words name, by position. */
type Find = (words: string) => number[];

interface Adjustment {
  pattern: RegExp;
  /** `quiet` sounds are the ones not named. Returns what was done, for the person to read. */
  apply: (match: RegExpExecArray, layer: Layer) => { layer: Layer; meaning: string };
  /** Whether it can be done to a sound that was named. */
  fits?: (match: RegExpExecArray, layer: Layer) => boolean;
  /** The group that names the sounds. The first that matched, otherwise. */
  names?: number;
  /** Changes every sound that is not named, instead of the ones that are. */
  others?: 'mute' | 'remove' | 'change';
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const round = (value: number) => Math.round(value * 100) / 100;
const MOVE = '(?:bring|move|push|pull|put|pan|send|place|shift|make|have)';

/** Moves a sound towards (1) or away from (-1) the listener: level, brightness and reverb change together. */
function distance(layer: Layer, way: 1 | -1): Layer {
  const moved = {
    ...layer,
    level: round(clamp(layer.level + way * 0.14, 0.05, 1)),
    send: round(clamp(layer.send - way * 0.2, 0, 1)),
  };
  return 'tone' in moved ? { ...moved, tone: round(clamp(moved.tone + way * 0.12, 0, 1)) } : moved;
}

const closer = (layer: Layer) => ({ layer: distance(layer, 1), meaning: 'closer' });
const further = (layer: Layer) => ({ layer: distance(layer, -1), meaning: 'further away' });

const AWAY =
  '(?:further|farther)(?: away| back| off)?|into the (?:background|distance)|to the back|back a (?:bit|little)|away';

const ALL_BUT =
  '(?:everything|all(?: the)?(?: (?:sounds|others|rest|other sounds|layers))?|the rest)(?: else)? ?(?:except(?: for)?|but|apart from|other than|besides|aside from)(?: the| for)?';

const louder = (layer: Layer, change: number, meaning = change > 0 ? 'louder' : 'quieter') => ({
  layer: { ...layer, level: round(clamp(layer.level + change, 0.05, 1)) },
  meaning,
});

/** Instruments by the names people use, and the sound that plays each. */
const INSTRUMENTS: Record<string, string> = {
  'upright bass|double bass|acoustic bass|upright': 'gm_acoustic_bass',
  'bass guitar|electric bass|fretless bass|fretless': 'gm_electric_bass_finger',
  'slap bass': 'gm_slap_bass_1',
  'synth bass|moog bass|moog': 'gm_synth_bass_1',
  'electric piano|rhodes|wurlitzer|wurli|e-?piano|epiano|keys': 'gm_epiano1',
  'grand piano|upright piano|felt piano|piano': 'piano',
  'electric guitar|clean guitar': 'gm_electric_guitar_clean',
  'distorted guitar|overdriven guitar|heavy guitar|power chords': 'gm_overdriven_guitar',
  'steel(?:[- ]string)?(?: guitar)?|acoustic guitar|banjo|mandolin|sitar': 'gm_acoustic_guitar_steel',
  'nylon(?:[- ]string)?(?: guitar)?|classical guitar|spanish guitar|guitar|ukulele|lute|koto':
    'gm_acoustic_guitar_nylon',
  'pan flute|recorder|whistle|flute': 'gm_flute',
  'trumpet|trombone|french horn|horns?|brass|sax|saxophone': 'gm_trumpet',
  'strings?|string section|violins?|viola|cello|orchestra': 'gm_string_ensemble_1',
  'choir|voices|vocals|aahs': 'gm_choir_aahs',
  'church organ|pipe organ|hammond(?: organ)?|organ|accordion|harmonica': 'gm_drawbar_organ',
  'music box|glockenspiel|celesta': 'gm_music_box',
  'vibraphone|vibes': 'gm_vibraphone',
  'marimba|xylophone': 'gm_marimba',
  'kalimba|thumb piano|steel drums?|steel pan': 'gm_kalimba',
  'tubular bells|bells': 'gm_tubular_bells',
  harp: 'gm_orchestral_harp',
  '(?:warm |synth )?pad': 'gm_pad_warm',
  'super ?saw': 'supersaw',
  'saw(?:tooth)?(?: wave| synth| lead)?|synth(?:esi[sz]er)?(?: lead)?': 'sawtooth',
  'square(?: wave| lead)?|chiptune|8[- ]bit synth': 'square',
  'triangle(?: wave)?': 'triangle',
  'sine(?: wave)?|sub': 'sine',
};
export const INSTRUMENT = Object.keys(INSTRUMENTS).join('|');
export const instrumentSound = (words: string): string | undefined =>
  Object.entries(INSTRUMENTS).find(([names]) => new RegExp(`^(?:${names})$`).test(words))?.[1];

function playedOn(layer: Layer, words: string) {
  const sound = instrumentSound(words);
  return { layer: sound ? withSound(layer, sound) : layer, meaning: `on ${words}` };
}

/** Requests about a sound that is already there. The words between are looked up in the scene. */
const ADJUSTMENTS: Adjustment[] = [
  // Everything but some
  {
    pattern: new RegExp(`^(?:remove|delete|take out|get rid of|lose|drop|cut) ${ALL_BUT} (.+)$`),
    others: 'remove',
    apply: (_, layer) => ({ layer, meaning: 'is all that is left' }),
  },
  {
    pattern: new RegExp(`^(?:mute|turn off|silence|switch off|stop) ${ALL_BUT} (.+)$`),
    others: 'mute',
    apply: (_, layer) => ({ layer, meaning: 'on its own' }),
  },
  {
    pattern: new RegExp(
      `^(?:make |turn |bring )?${ALL_BUT} (.+?) (?:(?:a bit|a little|a lot|much|way) )?(quieter|softer|down|lower|louder|up)$`,
    ),
    others: 'change',
    apply: ([, , way = ''], layer) => louder(layer, /louder|up/.test(way) ? 0.15 : -0.15, 'stands out'),
  },
  {
    pattern: new RegExp(`^(?:turn |bring )?(down|up|quieter|louder) ${ALL_BUT} (.+)$`),
    others: 'change',
    names: 2,
    apply: ([, way = ''], layer) => louder(layer, /louder|up/.test(way) ? 0.15 : -0.15, 'stands out'),
  },
  // What somebody can or cannot hear
  {
    pattern:
      /^(?:i |we |you )?(?:(?:can't|can not|couldn't|don't) (?:really |even |quite )?hear|can (?:barely|hardly|just about) hear|(?:barely|hardly) hear|want to hear more of|(?:need|want) more of|more of)(?: the| that| any of the| any)? (.+?)(?: (?:very well|enough|at all|properly|clearly|anymore|any more|over .+))?$/,
    apply: (_, layer) => louder(layer, 0.18),
  },
  {
    pattern:
      /^(?:the )?(.+?) (?:is|are|'s|gets?|seems?|sounds?) (?:(?:a bit|a little|too|so|really|very|kind of|completely|just) )*(?:buried|hidden|lost|drowned out|quiet|faint|hard to hear|in the background)(?: in the mix)?$/,
    apply: (_, layer) => louder(layer, 0.18),
  },
  {
    pattern:
      /^where(?:'s| is| are| did)(?: the)? (.+?)(?: go(?:ne)?| at)?$|^(?:the )?(.+?) (?:needs?|should|could) (?:to )?(?:come (?:up|forward|out)|stand out|cut through|pop)(?: (?:a bit|a little|more))*$/,
    apply: (_, layer) => louder(layer, 0.18),
  },
  {
    pattern:
      /^(?:the |that )?(.+?) (?:is|are|'s|gets?|seems?|keeps?) (?:(?:a bit|a little|too|way|so|really|very|kind of|kinda|just|getting) )*(?:loud|much|annoying|irritating|distracting|bothering me|overpowering|overwhelming|dominant|prominent|in your face|on top of everything|drowning .*|covering .*|masking .*|taking over.*|too loud)$/,
    apply: (_, layer) => louder(layer, -0.2),
  },
  {
    pattern:
      /^(?:the |that )?(.+?) (?:annoys|bothers|distracts|irritates) me$|^(?:there's |there is )?(?:way |far )?too much (?:of the |of that )?(.+)$|^less of (?:the |that )?(.+)$/,
    apply: (_, layer) => louder(layer, -0.2),
  },
  // Another kind of a sound: "change the rain to a tin roof", "make the birds doves"
  {
    pattern:
      /^(?:(?:can|could) (?:you|we) )?(?:change|switch|swap|turn|make|replace|set|have|put) (?:the |my )?(.+?) (?:(?:be|to|into|for|with|on|sound like|more like) )?((?:an? |the |some )?\S+(?: \S+){0,4}?)(?: instead)?$/,
    fits: ([, , words = ''], layer) =>
      layer.kind === 'texture' && variantNamed(layer.sound, words) !== undefined,
    apply: ([, , words = ''], layer) => {
      if (layer.kind !== 'texture') return { layer, meaning: '' };
      const variant = variantNamed(layer.sound, words) ?? '';
      return {
        layer: { ...layer, variant },
        meaning: `is now ${findVariant(layer.sound, variant).short.toLowerCase()}`,
      };
    },
  },
  // Another instrument for a part
  {
    pattern: new RegExp(
      `^(?:(?:can|could) (?:you|we) )?(?:play|do|have|put|make|change|switch|turn|swap|replace|set|give|exchange)(?: me)? (?:the )?(.+?) (?:be |sound |play(?:ed)? )?(?:on|with|to|into|as|for|like|using|by)? ?(?:an? |the |some )?(${INSTRUMENT})(?: (?:instead|sound|please))*$`,
    ),
    apply: ([, , sound = ''], layer) => playedOn(layer, sound),
  },
  {
    pattern: new RegExp(
      `^(?:use |put |play |try |have |get )?(?:an? |the |some )?(${INSTRUMENT}) (?:instead of|rather than|in place of) (?:the |an? )?(.+)$`,
    ),
    names: 2,
    apply: ([, sound = ''], layer) => playedOn(layer, sound),
  },
  {
    pattern: new RegExp(
      `^(?:use|put|play|try|have|get)?(?: an?| the| some)? ?(${INSTRUMENT}) (?:for|on|as|to play|playing|doing) (?:the )?(.+)$`,
    ),
    names: 2,
    apply: ([, sound = ''], layer) => playedOn(layer, sound),
  },
  {
    pattern: new RegExp(
      `^(?:the )?(.+?) (?:played )?(?:on|with|as) (?:an? |the |some )?(${INSTRUMENT})(?: instead)?$`,
    ),
    apply: ([, , sound = ''], layer) => playedOn(layer, sound),
  },
  {
    pattern: new RegExp(
      `^(?:${MOVE} )?(.+?) (?:a (?:bit|little|lot) |much |even )?(?:closer|nearer|(?:in)?to the front|forwards?)$`,
    ),
    apply: (_, layer) => closer(layer),
  },
  {
    pattern: new RegExp(`^(?:${MOVE} )?(.+?) (?:a (?:bit|little|lot) |much |even )?(?:${AWAY})$`),
    apply: (_, layer) => further(layer),
  },
  {
    pattern: new RegExp(
      `^(?:${MOVE} )?(.+?) (?:over |more )?(?:to|on|in|at) the (?:far )?(left|right|cent(?:er|re)|middle)(?: side)?$`,
    ),
    apply: ([, , side = ''], layer) => {
      const pan = side === 'left' ? -0.6 : side === 'right' ? 0.6 : 0;
      return { layer: { ...layer, pan }, meaning: pan === 0 ? 'in the middle' : `on the ${side}` };
    },
  },
  {
    pattern: new RegExp(
      `^(?:(?:turn|set|${MOVE}) )?([^\\d]+?)(?: (?:up|down))? (?:at|to) (\\d{1,3}) ?(?:%|percent)?$`,
    ),
    apply: ([, , percent], layer) => {
      const level = clamp(Number(percent), 0, 100) / 100;
      return { layer: { ...layer, level }, meaning: `at ${Math.round(level * 100)}%` };
    },
  },
  {
    pattern:
      /^(?:play |keep |leave |have |i (?:only |just )?want )?(?:only|just|nothing but|solo|isolate)(?: hear)?(?: the)? (.+?)(?: (?:on its own|alone|by itself|solo))?$/,
    others: 'mute',
    apply: (_, layer) => ({ layer: { ...layer, mute: true }, meaning: 'on its own' }),
  },
];

const NOT_A_LEVEL = /\b(?:bpm|tempo|key|minutes?|mins?|hours?|speed|hz)\b/;
const JOINS = /\s*(?:[,;]|\.(?!\d)|\band then\b|\bthen\b|\band\b|\bbut\b)\s*/;

/**
 * Applies requests such as "bring the rain closer" or "only the piano". Undefined when nothing here fits; `rest`
 * is what is left to read, such as "add owls" in "rain further away and add owls".
 */
export function adjust(
  text: string,
  scene: Scene,
  find: Find,
): { scene: Scene; understood: { text: string; meaning: string }[]; rest: string } | undefined {
  const plain = text
    .trim()
    .toLowerCase()
    .replace(
      /^(?:(?:please|can you|could you|can we|could we|would you|now|ok|okay|and|hey|so|actually|but|maybe|i think|i'd like you to|let's)[,\s]+)+/,
      '',
    )
    .replace(/[\s.!?]+(?:please)?[.!?]*$/, '');
  let current = scene;
  const understood: { text: string; meaning: string }[] = [];

  const apply = (clause: string): boolean => {
    const technique = useTechnique(clause, current, find);
    if (technique) {
      current = technique.scene;
      understood.push({ text: clause, meaning: technique.meaning });
      return true;
    }
    for (const { pattern, apply: change, others, names: group, fits } of ADJUSTMENTS) {
      const match = pattern.exec(clause);
      if (!match || (/\d/.test(clause) && NOT_A_LEVEL.test(clause))) continue;
      const words = group ? match[group] : match.slice(1).find(Boolean);
      const named = find(words ?? '');
      if (named.length === 0) continue;
      if (fits && !named.every((index) => fits(match, current.layers[index]!))) continue;
      let meaning = '';
      const names = named.map((index) => layerLabel(current.layers[index]!));
      const layers = current.layers.flatMap((layer, index) => {
        const isNamed = named.includes(index);
        const done = change(match, layer);
        if (isNamed || others) meaning = done.meaning;
        if (!others) return [isNamed ? done.layer : layer];
        if (isNamed) return [others === 'change' ? layer : { ...layer, mute: false }];
        return others === 'remove' ? [] : [done.layer];
      });
      current = { ...current, layers };
      understood.push({ text: clause, meaning: capitalize(`${names.join(', ')} ${meaning}`.trim()) });
      return true;
    }
    return false;
  };

  // Whole first: "bring the rain and the thunder closer" is one request.
  if (apply(plain)) return { scene: current, understood, rest: '' };
  const left = plain.split(JOINS).filter((clause) => clause && !apply(clause));
  return understood.length > 0 ? { scene: current, understood, rest: left.join(', ') } : undefined;
}
