import { type Layer, layerLabel, type Scene } from '../scene.ts';
import { findVariant } from '../variants.ts';

export interface Change {
  kind: 'added' | 'removed' | 'changed';
  /** What changed: a sound's name, or a setting such as "Tempo". */
  what: string;
  /** How, such as "60% → 40%". Empty for sounds that came or went. */
  how: string;
}

/** Positive when the high bands outweigh the low ones. */
const tilt = (bands: readonly number[]) => bands.reduce((sum, gain, band) => sum + gain * (band - 4.5), 0);
const percent = (value: number) => `${Math.round(value * 100)}%`;
const side = (pan: number) =>
  Math.abs(pan) < 0.05 ? 'middle' : `${percent(Math.abs(pan))} ${pan < 0 ? 'left' : 'right'}`;

/** Two layers with the same key are the same sound in two versions of a scene. */
function keyOf(layer: Layer): string {
  if (layer.kind === 'texture') return `texture ${layer.sound} ${layer.variant}`;
  if (layer.kind === 'noise') return `noise ${layer.color}`;
  return layer.kind === 'pattern' ? `pattern ${layer.name.toLowerCase()}` : layer.kind;
}

/** Another kind of the same sound, or the same part under another name. */
function isSameChanged(one: Layer, other: Layer): boolean {
  if (one.kind === 'texture') return other.kind === 'texture' && one.sound === other.sound;
  return one.kind === 'pattern' && other.kind === 'pattern' && one.code === other.code;
}

/** What is different between two versions of a scene, in words, most noticeable first. */
export function changesBetween(before: Scene, after: Scene): Change[] {
  const changes: Change[] = [];
  const setting = (what: string, from: string | number, to: string | number) => {
    if (from !== to) changes.push({ kind: 'changed', what, how: `${from} → ${to}` });
  };
  const left = [...before.layers];
  const kept: [Layer, Layer][] = [];
  const fresh: Layer[] = [];
  for (const layer of after.layers) {
    const at = left.findIndex((other) => keyOf(other) === keyOf(layer));
    if (at < 0) fresh.push(layer);
    else kept.push([left.splice(at, 1)[0]!, layer]);
  }
  for (const layer of fresh) {
    const at = left.findIndex((other) => isSameChanged(other, layer));
    if (at < 0) changes.push({ kind: 'added', what: layerLabel(layer), how: '' });
    else kept.push([left.splice(at, 1)[0]!, layer]);
  }
  for (const layer of left) changes.push({ kind: 'removed', what: layerLabel(layer), how: '' });
  for (const [from, to] of kept) {
    const how = howLayerChanged(from, to);
    if (how) changes.push({ kind: 'changed', what: layerLabel(to), how });
  }
  setting('Title', before.title, after.title);
  setting('Tempo', `${before.bpm}`, `${after.bpm} BPM`.replace(before.bpm === after.bpm ? ' BPM' : '', ''));
  setting('Key', `${before.root} ${before.scale}`, `${after.root} ${after.scale}`);
  setting('Volume', percent(before.master.level), percent(after.master.level));
  setting('Room', percent(before.master.space), percent(after.master.space));
  setting('Width', percent(before.master.width), percent(after.master.width));
  setting('Tape speed', percent(before.master.speed), percent(after.master.speed));
  setting('Evolve', percent(before.evolve), percent(after.evolve));
  setting('Drift', before.drift.mode, after.drift.mode);
  if (before.master.eq.join() !== after.master.eq.join()) {
    changes.push({
      kind: 'changed',
      what: 'Overall tone',
      how: howToneChanged(before.master.eq, after.master.eq),
    });
  }
  const timer = (minutes: number) => (minutes === 0 ? 'never' : `${minutes} min`);
  setting('Stops after', timer(before.session.minutes), timer(after.session.minutes));
  setting('Fades in over', `${before.session.fadeIn} s`, `${after.session.fadeIn} s`);
  // The timer sets its own fade, which goes without saying.
  if (before.session.minutes === after.session.minutes)
    setting('Fades out over', `${before.session.fadeOut} s`, `${after.session.fadeOut} s`);
  setting('Bell', before.session.bell || 'none', after.session.bell || 'none');
  const form = (scene: Scene) =>
    scene.sections.map(({ name, bars }) => `${name} ${bars}`).join(', ') || 'none';
  setting('Sections', form(before), form(after));
  if (before.picture.source !== after.picture.source) {
    const kind = !before.picture.source ? 'added' : after.picture.source ? 'changed' : 'removed';
    changes.push({ kind, what: 'Picture', how: kind === 'changed' ? 'replaced' : '' });
  }
  return changes;
}

const BAND_NAMES = [
  ['lows', 0, 2],
  ['low mids', 3, 4],
  ['mids', 5, 6],
  ['highs', 7, 9],
] as const;

function howToneChanged(before: readonly number[], after: readonly number[]): string {
  const moved = BAND_NAMES.flatMap(([name, first, last]) => {
    let change = 0;
    for (let band = first; band <= last; band++)
      change += (after[band]! - before[band]!) / (last - first + 1);
    return Math.abs(change) < 0.75 ? [] : [`${change > 0 ? 'more' : 'less'} ${name}`];
  });
  return moved.join(', ') || (tilt(after) > tilt(before) ? 'brighter' : 'darker');
}

function howLayerChanged(from: Layer, to: Layer): string {
  if (from.mute !== to.mute) return to.mute ? 'muted' : 'unmuted';
  const parts: string[] = [];
  const variant = from.kind === 'texture' && to.kind === 'texture' && from.variant !== to.variant;
  if (from.name !== to.name || (variant && !from.name)) parts.push(`was ${layerLabel(from)}`);
  else if (variant) parts.push(`now ${findVariant(to.sound, to.variant).short.toLowerCase()}`);
  if (from.level !== to.level) parts.push(`${percent(from.level)} → ${percent(to.level)}`);
  if (from.pan !== to.pan) parts.push(side(to.pan));
  const compare = (name: 'tone' | 'density' | 'motion', more: string, less: string) => {
    const [a, b] = [from, to].map((layer) =>
      name in layer ? (layer as unknown as Record<string, number>)[name]! : 0,
    );
    if (Math.abs(a! - b!) >= 0.01) parts.push(b! > a! ? more : less);
  };
  compare('tone', 'brighter', 'darker');
  compare('density', 'busier', 'sparser');
  compare('motion', 'more movement', 'less movement');
  if (Math.abs(from.send - to.send) >= 0.01) parts.push(to.send > from.send ? 'more reverb' : 'less reverb');
  if (from.kind === 'noise' && to.kind === 'noise' && from.bands.join() !== to.bands.join())
    parts.push(tilt(to.bands) > tilt(from.bands) ? 'brighter' : 'darker');
  if (from.kind === 'pattern' && to.kind === 'pattern' && from.code !== to.code) parts.push('new part');
  if (from.kind === 'drone' && to.kind === 'drone') {
    if (from.timbre !== to.timbre) parts.push(`now ${to.timbre}`);
    if (from.notes.join() !== to.notes.join()) parts.push(to.notes.join(' '));
  }
  if (from.kind === 'beat' && to.kind === 'beat' && from.rate !== to.rate) parts.push(`${to.rate} Hz`);
  if (from.kind === 'beat' && to.kind === 'beat' && from.mode !== to.mode) parts.push(to.mode);
  if (from.rests.join() !== to.rests.join()) parts.push('plays in other sections');
  return parts.join(', ');
}

/** One change as a line of text, such as "Rain 49% → 63%, brighter" or "Added Owls". */
export function changeInWords({ kind, what, how }: Change): string {
  return `${kind === 'added' ? 'Added ' : kind === 'removed' ? 'Removed ' : ''}${what} ${how}`.trim();
}
