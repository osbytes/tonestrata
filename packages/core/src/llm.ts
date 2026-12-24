import * as z from 'zod';
import { changesBetween } from './compose/changes.ts';
import {
  type Composition,
  compose,
  existingChords,
  guessGenre,
  seedFrom,
  titleFrom,
} from './compose/compose.ts';
import { buildBand, PARTS, type Part } from './compose/genres.ts';
import { variantNamed } from './compose/lexicon.ts';
import { rename } from './compose/rename.ts';
import { SOUND_NAMES } from './dsp/instruments.ts';
import { Random } from './dsp/primitives.ts';
import { createModel, explain, failureOf, ModelError, type ModelSettings, PROVIDERS } from './models.ts';
import {
  DRIFT_MODES,
  type Layer,
  type LayerInput,
  layerLabel,
  NOISE_COLORS,
  ROOTS,
  SCALES,
  Scene,
  TEXTURES,
  TIMBRES,
} from './scene.ts';
import { tidyScene } from './share.ts';
import { interpret, PatternError } from './strudel/interpret.ts';
import { findVariant, variantsOf } from './variants.ts';

/**
 * What the model fills in. One flat layer shape with every field required: small local models follow it far
 * more reliably than a union, and fields that do not apply to a kind are ignored.
 */
const DraftLayer = z.object({
  kind: z.enum(['texture', 'noise', 'drone', 'beat', 'pattern']),
  name: z.string().describe('Short label, such as "Rain" or "Bass"'),
  sound: z
    .string()
    .describe(
      'texture: a texture name, with its kind in brackets if it is not the usual one, such as rain (tin roof). noise: a colour. drone: a timbre. beat: binaural or isochronic. pattern: empty',
    ),
  level: z.number().describe('0 to 1. 0.6 is normal, 0.3 is background'),
  mute: z.boolean().describe('true keeps the layer but silences it. Usually false'),
  pan: z.number().describe('-1 left to 1 right'),
  density: z.number().describe('0 to 1, for textures: how many events'),
  tone: z.number().describe('0 dark to 1 bright, for textures and drones'),
  motion: z.number().describe('0 steady to 1 changing, for textures and drones'),
  reverb: z.number().describe('0 to 1'),
  notes: z.array(z.string()).describe('drone: 1 to 6 notes such as D2. Otherwise empty'),
  rate: z.number().describe('beat: beats per second, 0.5 to 50. Otherwise 0'),
  code: z.string().describe('pattern: one Strudel expression. Otherwise empty'),
  rests: z
    .array(z.number())
    .describe('Positions in sections, from 0, where this layer is silent. Usually empty'),
});

type DraftLayer = z.infer<typeof DraftLayer>;

export const Draft = z.object({
  title: z.string(),
  description: z.string().describe('One plain sentence'),
  bpm: z.number(),
  root: z.enum(ROOTS),
  scale: z.enum(SCALES),
  space: z.number().describe('Reverb size, 0 small room to 1 cathedral'),
  drift: z.enum(DRIFT_MODES).describe('off, or slow automatic level changes'),
  evolve: z
    .number()
    .describe('0 repeats exactly. 0.5 to 1 adds fills, new voicings and slow changes as it plays'),
  sections: z
    .array(z.object({ name: z.string(), bars: z.number() }))
    .describe(
      'Song sections in order, such as Intro 4, Main 8, Breakdown 4. Empty unless a structure is asked for',
    ),
  minutes: z.number().describe('Sleep timer. 0 plays until stopped'),
  layers: z.array(DraftLayer),
  reply: z
    .string()
    .describe(
      'One short, friendly sentence to the person who asked, such as "I moved the rain closer." Or a question if you are unsure',
    ),
});
export type Draft = z.infer<typeof Draft>;

const SETTINGS = [
  'title',
  'description',
  'bpm',
  'root',
  'scale',
  'space',
  'drift',
  'evolve',
  'minutes',
] as const;

/**
 * What the model fills in to change a scene: only what differs. A small model asked for the whole scene again
 * alters things nobody mentioned, and takes much longer.
 */
export const Revision = z.object({
  // First, because saying what it will do keeps a small model to the whole request.
  reply: Draft.shape.reply,
  layers: z
    .array(DraftLayer)
    .describe('Only the layers to change, complete and under the same name, and any new ones'),
  remove: z.array(z.string()).describe('Names of layers to take out. Usually empty'),
  settings: z
    .array(z.object({ setting: z.enum(SETTINGS), value: z.string() }))
    .describe('Only the scene settings the request is about. Usually empty'),
  sections: z
    .array(z.object({ name: z.string(), bars: z.number() }))
    .describe('A new song structure. Empty keeps the one there is'),
  startOver: z.boolean().describe('Usually false. true only when nothing of the current scene should stay'),
});
export type Revision = z.infer<typeof Revision>;

/** Local servers hold a model to the format without telling it what the format means, so an example does. */
const HOW_TO_REVISE = `Return only what the request changes. Everything you leave out stays as it is.
- reply: what you did, in one sentence.
- layers: each layer that changes, copied whole from the scene with your change, and each new layer.
- remove: names of layers to take out.
- settings: scene settings that change, such as bpm for faster or slower.
- startOver: false, unless nothing of the scene should stay.

For "no birds, louder wind, and slower" the answer would be:
{"reply":"I took the birds out, raised the wind and slowed it down.","layers":[{"kind":"texture","name":"Wind","sound":"wind","level":0.75,"mute":false,"pan":0,"density":0.5,"tone":0.4,"motion":0.6,"reverb":0.2,"notes":[],"rate":0,"code":"","rests":[]}],"remove":["Birds"],"settings":[{"setting":"bpm","value":"62"}],"sections":[],"startOver":false}`;

export const SYSTEM = `You design soundscapes and backing tracks for a synthesis engine. You answer in JSON.

A scene is 1 to 8 layers played together. Kinds:
- texture: a synthesised environment. sound is one of these, or one with a kind of it in brackets, such as "rain (tin roof)": ${TEXTURES.map(
  (sound) =>
    `${sound} [${variantsOf(sound)
      .flatMap(({ id }) => id || [])
      .join(', ')}]`,
).join('; ')}.
- noise: sound is one of: ${NOISE_COLORS.join(', ')}.
- drone: a held chord. sound is one of: ${TIMBRES.join(', ')}. notes are like D2 A2 D3.
- beat: a brainwave tone. rate in Hz: 2.5 deep sleep, 6 meditation, 10 calm, 14 to 18 focus, 40 gamma. Only when asked for.
- pattern: music, as one Strudel expression in code. One cycle is one bar of 4 beats; for a waltz put 3 steps in it.

For a place or weather use textures. For music use one pattern per part (drums, bass, chords, melody) in the scene's key.
For music that changes, set evolve, and use sections with rests to bring parts in and out. Do not write it into the patterns.
Requests come from musicians and from people who know no music terms. Follow terms exactly: named chords, Roman numerals, modes, tempo, articulation, filters, decibels.
Turn vague words into sound: muddy means too much low end, harsh too much high end, boring too little change, "I can't sleep" slow, dark and steady. Reply in the person's own register, without jargon they did not use.
Use only what the request calls for. If a sound is not in the lists, use the closest one or leave it out.

Strudel rules:
- A single expression: no variables, comments, semicolons, setcpm, samples() or arrow functions with bodies.
- Notes: note("c3 e3") or n("0 2 4").scale("D:minor"). Chords: chord("<Dm7 G7 C^7 A7>").voicing() and bass from .rootNotes(2).
- Mini-notation: spaces divide the bar, < > takes one per bar, ~ rests, *2 repeats, [ ] groups, (3,8) euclidean, , stacks.
- Useful: .s() .gain() .lpf() .attack() .release() .room() .delay() .pan() .slow() .fast() .struct() .sometimes() .degradeBy() .swingBy(1/3, 4)
- Sounds: ${SOUND_NAMES.join(' ')}.
- Keep gain between 0.2 and 0.8.

Examples:
s("bd ~ sd ~, hh*8").gain(.6)
chord("<Am7 Dm7 G7 C^7>").voicing().s("gm_epiano1").struct("x ~ ~ x ~ ~ x ~").gain(.45).room(.3)
chord("<Am7 Dm7 G7 C^7>").rootNotes(2).struct("x ~ x ~").s("gm_acoustic_bass").gain(.7)
n("<0 2 4 7>(3,8)").scale("A4:minor:pentatonic").s("gm_kalimba").gain(.35).delay(.3)`;

interface Turn {
  role: 'user' | 'assistant';
  content: string;
}

/** Asks for one JSON reply in this format. */
type Ask = <T>(turns: Turn[], format: z.ZodType<T>, signal: AbortSignal | undefined) => Promise<T>;

export interface ModelComposition extends Omit<Composition, 'ignored'> {
  /** What the model says about its work. */
  reply?: string;
}

/**
 * Composes with a model. Its patterns are checked by the same interpreter that plays them; a broken one is sent
 * back once with the error, and dropped if it is still broken.
 */
export async function composeWithModel(
  text: string,
  settings: ModelSettings,
  options: {
    current?: Scene;
    /** What was asked for before, oldest first, so that "a bit more" makes sense. */
    earlier?: string[];
    signal?: AbortSignal;
    ask?: Ask;
  } = {},
): Promise<ModelComposition> {
  const { current, signal } = options;
  // A name is taken word for word, which needs no model.
  const renamed = current && rename(text, current);
  if (renamed && renamed.understood.length > 0) return { ...renamed, mode: 'edit' };
  const ask = options.ask ?? askModel(settings);
  // A matcher knows chord names, keys and slang that small models get wrong.
  const local = compose(text, current);
  const hint = local.understood.length
    ? `\n\nA simple word matcher read this in it, and may be wrong: ${local.understood
        .slice(0, 10)
        .map(({ text: words, meaning }) => `${words.slice(0, 60)} = ${meaning}`)
        .join('; ')}`
    : '';
  const before = options.earlier?.length
    ? `Asked before, oldest first:\n${options.earlier.map((line) => `- ${line}`).join('\n')}\n\n`
    : '';

  if (current && current.layers.length > 0) {
    const revision = await askUntilItPlays(
      ask,
      `${before}Current scene:\n${JSON.stringify(describeScene(current))}\n\nRequest: ${text}${hint}\n\n${HOW_TO_REVISE}`,
      Revision,
      signal,
    );
    // Small models start over at the least excuse, so the built-in composer has to see something new in it too.
    if (!revision.answer.startOver || local.mode === 'edit') {
      const { scene, notes } = revise(current, revision.answer, revision.broken);
      if (revision.answer.startOver && changesBetween(current, scene).length === 0)
        return withNote(local, 'The model changed nothing, so the built-in composer was used.');
      return { scene, mode: 'edit', understood: [], notes, ...replyOf(revision.answer) };
    }
  }

  const { answer, broken } = await askUntilItPlays(ask, `${before}Request: ${text}${hint}`, Draft, signal);
  const { scene, notes } = sceneFromDraft(answer, text, undefined, broken);
  if (scene.layers.length === 0)
    return withNote(local, 'The model returned nothing playable, so the built-in composer was used.');
  return { scene, mode: 'new', understood: [], notes, ...replyOf(answer) };
}

const withNote = (composition: Composition, note: string): ModelComposition => ({
  ...composition,
  notes: [note, ...composition.notes],
});

function replyOf({ reply }: { reply: string }): { reply?: string } {
  const text = reply.trim().slice(0, 400);
  // Small models sometimes write a stray word such as "JSON" here.
  return text.includes(' ') ? { reply: text } : {};
}

/** Asks, and once more with the errors when a pattern does not run. */
async function askUntilItPlays<T extends { layers: DraftLayer[] }>(
  ask: Ask,
  request: string,
  format: z.ZodType<T>,
  signal: AbortSignal | undefined,
): Promise<{ answer: T; broken: BrokenPattern[] }> {
  const turns: Turn[] = [{ role: 'user', content: request }];
  const answer = withDoubleQuotes(await ask(turns, format, signal));
  const broken = findBroken(answer);
  if (broken.length === 0) return { answer, broken };
  turns.push({ role: 'assistant', content: JSON.stringify(answer) });
  turns.push({
    role: 'user',
    content: `These patterns do not run. Return the same reply again with them fixed.\n${broken.map(({ name, message }) => `${name}: ${message}`).join('\n')}`,
  });
  const retry = withDoubleQuotes(await ask(turns, format, signal));
  const stillBroken = findBroken(retry);
  return stillBroken.length <= broken.length ? { answer: retry, broken: stillBroken } : { answer, broken };
}

/** A name for each layer that no other layer has, for the model to refer to. */
function namesIn(scene: Scene): string[] {
  const names: string[] = [];
  for (const layer of scene.layers) {
    const label = layerLabel(layer);
    let name = label;
    for (let count = 2; names.includes(name); count++) name = `${label} ${count}`;
    names.push(name);
  }
  return names;
}

/** The scene in the words of the reply format, so that a layer can be copied and changed. */
function describeScene(scene: Scene): unknown {
  const names = namesIn(scene);
  return {
    title: scene.title,
    description: scene.description,
    bpm: scene.bpm,
    root: scene.root,
    scale: scene.scale,
    space: scene.master.space,
    drift: scene.drift.mode,
    evolve: scene.evolve,
    sections: scene.sections,
    minutes: scene.session.minutes,
    layers: scene.layers.map(
      (layer, index): DraftLayer => ({
        kind: layer.kind,
        name: names[index]!,
        sound: soundOf(layer),
        level: layer.level,
        mute: layer.mute,
        pan: layer.pan,
        density: 'density' in layer ? layer.density : 0,
        tone: 'tone' in layer ? layer.tone : 0,
        motion: 'motion' in layer ? layer.motion : 0,
        reverb: layer.send,
        notes: layer.kind === 'drone' ? layer.notes : [],
        rate: layer.kind === 'beat' ? layer.rate : 0,
        code: layer.kind === 'pattern' ? layer.code : '',
        rests: layer.rests,
      }),
    ),
  };
}

function soundOf(layer: Layer): string {
  switch (layer.kind) {
    case 'texture':
      return layer.variant ? `${layer.sound} (${findVariant(layer.sound, layer.variant).id})` : layer.sound;
    case 'noise':
      return layer.color;
    case 'drone':
      return layer.timbre;
    case 'beat':
      return layer.mode;
    case 'pattern':
      return '';
  }
}

/** Applies what the model wants changed, and nothing else. */
function revise(
  current: Scene,
  revision: Revision,
  broken: BrokenPattern[],
): { scene: Scene; notes: string[] } {
  const names = namesIn(current).map((name) => name.toLowerCase());
  const find = (name: string) => names.indexOf(name.trim().toLowerCase());
  const removed = new Set(revision.remove.map(find));
  const sections = revision.sections.length > 0 ? toSections(revision.sections) : current.sections;
  const settings = Object.fromEntries(revision.settings.map(({ setting, value }) => [setting, value]));
  const root = ROOTS.find((option) => option === settings.root) ?? current.root;
  const base: Scene = {
    ...current,
    title: settings.title?.slice(0, 80) || current.title,
    description: settings.description?.slice(0, 280) || current.description,
    bpm: Math.min(240, Math.max(20, Number(settings.bpm) || current.bpm)),
    root,
    scale: closest(SCALES, settings.scale ?? '') ?? current.scale,
    master: { ...current.master, space: unit(numberIn(settings.space), current.master.space) },
    drift: { ...current.drift, mode: closest(DRIFT_MODES, settings.drift ?? '') ?? current.drift.mode },
    evolve: unit(numberIn(settings.evolve), current.evolve),
    sections,
    session: {
      ...current.session,
      minutes: Math.min(1440, Math.max(0, numberIn(settings.minutes) || 0)),
    },
  };
  if (!Number.isFinite(numberIn(settings.minutes))) base.session = current.session;

  const layers: (LayerInput | undefined)[] = current.layers.map((layer, index) =>
    removed.has(index) ? undefined : layer,
  );
  const notes: string[] = [];
  revision.layers.forEach((wanted, index) => {
    const at = find(wanted.name);
    const original = current.layers[at];
    if (broken.some((pattern) => pattern.index === index)) {
      notes.push(
        original
          ? `The model’s new pattern for “${wanted.name}” does not run, so that part stays as it was.`
          : `The model’s pattern for “${wanted.name}” does not run, so the built-in composer wrote that part.`,
      );
      if (!original) layers.push(standIn(wanted.name, base));
      return;
    }
    const layer = toLayer(wanted, root, sections.length);
    if (!layer) return;
    // Settings the reply has no place for, such as noise bands and drift, stay with the sound.
    if (original)
      layers[at] =
        original.kind === layer.kind
          ? ({ ...withoutStaleVariant(original, layer), ...layer, name: original.name } as LayerInput)
          : layer;
    else layers.push(layer);
  });
  const kept = layers.filter((layer) => layer !== undefined).slice(0, 16);
  return { scene: tidyScene(Scene.parse({ ...base, layers: kept })), notes };
}

/** A kind belongs to one sound, so it goes when the sound does. */
const withoutStaleVariant = (original: Layer, layer: LayerInput): Layer =>
  original.kind === 'texture' && layer.kind === 'texture' && original.sound !== layer.sound
    ? { ...original, variant: '' }
    : original;

const numberIn = (value: string | undefined) => (value?.trim() ? Number.parseFloat(value) : Number.NaN);

/** Turns what a model wrote into a scene. The built-in composer writes the parts that do not run. */
export function sceneFromDraft(
  draft: Draft,
  text: string,
  current: Scene | undefined,
  broken: BrokenPattern[],
): { scene: Scene; notes: string[] } {
  const composed = toScene(
    draft,
    text,
    broken.map(({ index }) => index),
    current,
  );
  const replacements = broken.map(({ name }) => standIn(name, composed));
  const scene = tidyScene(
    Scene.parse({ ...composed, layers: [...composed.layers, ...replacements].slice(0, 16) }),
  );
  return {
    scene,
    notes: broken.map(
      ({ name }) =>
        `The model’s pattern for “${name}” does not run, so the built-in composer wrote that part.`,
    ),
  };
}

/** Strudel only reads mini-notation in double quotes; small models often write single ones. */
export function withDoubleQuotes<T extends { layers: DraftLayer[] }>(draft: T): T {
  return {
    ...draft,
    layers: draft.layers.map((layer) => ({ ...layer, code: layer.code.replace(/'([^'"\n]*)'/g, '"$1"') })),
  };
}

/** A working part for a pattern the model got wrong, in the same key and tempo. */
function standIn(name: string, scene: Scene): LayerInput {
  const part: Part =
    PARTS.find((candidate) => name.toLowerCase().includes(candidate.replace(/s$/, ''))) ??
    (/drum|beat|perc|kick|snare|hat/i.test(name)
      ? 'drums'
      : /chord|piano|key|guitar|pad/i.test(name)
        ? 'chords'
        : 'melody');
  const genre = guessGenre(scene, [part]);
  const random = new Random(scene.seed);
  const [layer] = buildBand({
    genre,
    root: scene.root,
    scale: scene.scale,
    random,
    chords: existingChords(scene),
    parts: [part],
  });
  return { ...layer!, name };
}

export interface BrokenPattern {
  index: number;
  name: string;
  message: string;
}

export function findBroken(draft: { layers: DraftLayer[] }): BrokenPattern[] {
  return draft.layers.flatMap((layer, index) => {
    if (layer.kind !== 'pattern') return [];
    const name = layer.name || `Layer ${index + 1}`;
    if (!layer.code.trim()) return [{ index, name, message: 'code is empty' }];
    if (layer.code.length > 4000) return [{ index, name, message: 'code is longer than 4000 characters' }];
    try {
      const { pattern } = interpret(layer.code);
      if (pattern.queryArc(0, 8).length === 0)
        return [{ index, name, message: 'plays no notes in the first 8 bars' }];
      return [];
    } catch (error) {
      return [
        {
          index,
          name,
          message: error instanceof PatternError || error instanceof Error ? error.message : 'unknown error',
        },
      ];
    }
  });
}

const unit = (value: number, fallback: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

function closest<T extends string>(options: readonly T[], value: string): T | undefined {
  const name = value.trim().toLowerCase();
  return options.find((option) => option === name) ?? options.find((option) => name.includes(option));
}

function toSections(sections: { name: string; bars: number }[]): Scene['sections'] {
  return sections.slice(0, 16).map(({ name, bars }) => ({
    name: name.slice(0, 40),
    bars: Math.min(64, Math.max(1, Math.round(bars) || 8)),
  }));
}

function toLayer(layer: DraftLayer, root: string, sections: number): LayerInput | undefined {
  const base = {
    name: layer.name.slice(0, 60),
    level: unit(layer.level, 0.6),
    mute: layer.mute,
    pan: Math.min(1, Math.max(-1, layer.pan || 0)),
    send: unit(layer.reverb, 0.15),
    rests: [...new Set(layer.rests)].filter((rest) => Number.isInteger(rest) && rest >= 0 && rest < sections),
  };
  const shape = { tone: unit(layer.tone, 0.5), motion: unit(layer.motion, 0.5) };
  switch (layer.kind) {
    case 'texture': {
      // The kind goes first, or "train (steam)" and "stream (waterfall)" could be read as other sounds.
      const [, plain = layer.sound, kind = ''] = /^([^([]+)[([]([^)\]]*)/.exec(layer.sound) ?? [];
      const sound = closest(TEXTURES, plain) ?? closest(TEXTURES, layer.name);
      if (!sound) return undefined;
      const variant = kind ? variantNamed(sound, kind) : undefined;
      return {
        kind: 'texture',
        ...base,
        ...shape,
        sound,
        ...(variant !== undefined && { variant }),
        density: unit(layer.density, 0.5),
      };
    }
    case 'noise':
      return { kind: 'noise', ...base, color: closest(NOISE_COLORS, layer.sound) ?? 'pink' };
    case 'drone': {
      const notes = layer.notes
        .map((note) => note.trim())
        .filter((note) => /^[A-Ga-g](#|b)?[0-8]$/.test(note));
      return {
        kind: 'drone',
        ...base,
        ...shape,
        timbre: closest(TIMBRES, layer.sound) ?? 'warm',
        notes: notes.length > 0 ? notes.slice(0, 6) : [`${root}2`],
      };
    }
    case 'beat':
      return {
        kind: 'beat',
        ...base,
        send: 0,
        drift: 0,
        mode: closest(['binaural', 'monaural', 'isochronic'] as const, layer.sound) ?? 'binaural',
        rate: Math.min(50, Math.max(0.5, layer.rate || 10)),
      };
    case 'pattern':
      return { kind: 'pattern', ...base, code: layer.code.trim() };
  }
}

function toScene(draft: Draft, text: string, skip: number[], current: Scene | undefined): Scene {
  const sections = toSections(draft.sections);
  const layers = draft.layers.flatMap((layer, index): LayerInput[] => {
    const made = skip.includes(index) ? undefined : toLayer(layer, draft.root, sections.length);
    return made ? [made] : [];
  });
  const kept = keepSettings(layers, current?.layers ?? []);
  const base = current ?? Scene.parse({ seed: seedFrom(text) });
  return tidyScene(
    Scene.parse({
      ...base,
      title: draft.title.slice(0, 80) || titleFrom(text),
      description: draft.description.slice(0, 280),
      bpm: Math.min(240, Math.max(20, draft.bpm || 80)),
      root: draft.root,
      scale: draft.scale,
      layers: kept.slice(0, 16),
      master: { ...base.master, space: unit(draft.space, 0.5) },
      drift: { ...base.drift, mode: draft.drift },
      evolve: unit(draft.evolve, 0),
      sections,
      session: { ...base.session, minutes: Math.min(1440, Math.max(0, draft.minutes || 0)) },
    }),
  );
}

/** The draft has no place for some settings, such as noise bands and drift, so they come from the layer it kept. */
function keepSettings(drafted: LayerInput[], current: readonly Layer[]): LayerInput[] {
  const left = [...current];
  const sound = (layer: LayerInput) =>
    layer.kind === 'texture'
      ? layer.sound
      : layer.kind === 'noise'
        ? (layer.color ?? 'pink')
        : layer.kind === 'beat'
          ? 'beat'
          : layer.name;
  return drafted.map((layer) => {
    const same = left.filter((other) => other.kind === layer.kind && sound(other) === sound(layer));
    const match = same.find((other) => other.name === layer.name) ?? same[0];
    if (!match) return layer;
    left.splice(left.indexOf(match), 1);
    return { ...match, ...layer } as LayerInput;
  });
}

const TEXT_LIMITS: Record<string, number> = {
  title: 60,
  description: 160,
  reply: 200,
  name: 30,
  sound: 40,
  code: 400,
  value: 160,
};

/**
 * The reply format with limits on every list and text. Local servers hold the model to the schema, and a small
 * model with no limits can repeat itself without end.
 */
function boundedSchema(format: z.ZodType): z.core.JSONSchema.JSONSchema {
  return z.toJSONSchema(format, {
    target: 'draft-7',
    override: ({ jsonSchema, path }) => {
      const key = String(path.at(-1));
      if (jsonSchema.type === 'array') jsonSchema.maxItems = key === 'notes' ? 6 : 8;
      if (jsonSchema.type === 'string' && TEXT_LIMITS[key]) jsonSchema.maxLength = TEXT_LIMITS[key];
    },
  });
}

/** Claude models whose maker can answer with another model when their safety checks stop a harmless request. */
const HAS_FALLBACK = /^claude-(opus-5|fable-5-[1-9]|sonnet-5-[5-9])/;

function askModel(settings: ModelSettings): Ask {
  const { title, local } = PROVIDERS[settings.provider];
  return async <T>(turns: Turn[], format: z.ZodType<T>, signal: AbortSignal | undefined) => {
    // Loaded on first use, so people who never turn this on never download it.
    const { generateText, jsonSchema, NoObjectGeneratedError, Output } = await import('ai');
    const model = await createModel(settings);
    const shared = {
      model,
      messages: turns,
      // Reasoning counts too. A local model that needs more than this has lost its way.
      maxOutputTokens: local ? 6000 : 16_000,
      maxRetries: 1,
      ...(signal && { abortSignal: signal }),
      ...(settings.provider === 'anthropic' &&
        HAS_FALLBACK.test(settings.model) && { providerOptions: { anthropic: { fallbacks: 'default' } } }),
    };
    const read = (text: string, finish: string | undefined): T => {
      if (finish === 'content-filter')
        throw new ModelError('The model declined this request. Try wording it differently.');
      const draft = format.safeParse(parseJson(text));
      if (draft.success) return draft.data;
      throw new ModelError(
        finish === 'length'
          ? 'The model ran on without finishing. Try again, or use a larger model.'
          : 'The model’s reply was not a valid scene. A larger model may follow the format better.',
      );
    };
    try {
      const schema = local
        ? jsonSchema<T>(boundedSchema(format) as Parameters<typeof jsonSchema>[0])
        : format;
      try {
        const reply = await generateText({ ...shared, system: SYSTEM, output: Output.object({ schema }) });
        return read(reply.text, reply.finishReason);
      } catch (error) {
        // Some servers take no notice of the format and wrap the JSON in prose or a code fence.
        if (NoObjectGeneratedError.isInstance(error)) return read(error.text ?? '', error.finishReason);
        if (!refusesFormat(error)) throw error;
        // Older and smaller models have no strict formats, so the format goes into the instructions.
        const reply = await generateText({
          ...shared,
          system: `${SYSTEM}\n\nReply with only JSON that fits this schema:\n${JSON.stringify(z.toJSONSchema(format))}`,
        });
        return read(reply.text, reply.finishReason);
      }
    } catch (error) {
      if (error instanceof ModelError || signal?.aborted) throw error;
      throw explain(error, settings.model, title, local);
    }
  };
}

function refusesFormat(error: unknown): boolean {
  const { statusCode, responseBody = '', message } = failureOf(error);
  return (
    (statusCode === 400 || statusCode === 422) &&
    /response_format|response format|json_schema|schema|structured|output_config/i.test(
      responseBody + message,
    )
  );
}

function parseJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}
