import midi from '@tonejs/midi';
import { DRUM_KEYS } from '../exporters/notes.ts';
import { midiToNote } from '../music.ts';
import { type LayerInput, Scene } from '../scene.ts';
import { ImportError, type Imported } from './types.ts';

const STEPS_PER_BAR = 16;
const MAX_CODE = 3900;
const MAX_TRACKS = 12;

const DRUM_NAMES = new Map(
  Object.entries(DRUM_KEYS)
    .map(([name, key]) => [key, name] as const)
    .reverse(),
);
/** General MIDI families, eight programs each. */
const FAMILY_SOUNDS = [
  'piano',
  'gm_vibraphone',
  'gm_drawbar_organ',
  'gm_acoustic_guitar_nylon',
  'gm_acoustic_bass',
  'gm_string_ensemble_1',
  'gm_choir_aahs',
  'gm_trumpet',
  'gm_trumpet',
  'gm_flute',
  'gm_lead_2_sawtooth',
  'gm_pad_warm',
  'gm_pad_warm',
  'gm_acoustic_guitar_nylon',
  'gm_marimba',
  'gm_pad_warm',
];

/** Writes each track as mini-notation on a sixteenth-note grid, so it can be edited like any other pattern. */
export function importMidi(bytes: Uint8Array, name = ''): Imported {
  let file: InstanceType<typeof midi.Midi>;
  try {
    file = new midi.Midi(bytes);
  } catch (cause) {
    throw new ImportError('This is not a readable MIDI file.', { cause });
  }
  const notes: string[] = [];
  const bpm = Math.min(240, Math.max(20, Math.round(file.header.tempos[0]?.bpm ?? 120)));
  if (file.header.tempos.length > 1)
    notes.push('Tempo changes were dropped; the first tempo is used throughout.');
  const [beats = 4, unit = 4] = file.header.timeSignatures[0]?.timeSignature ?? [];
  const ticksPerBar = (file.header.ppq * 4 * beats) / unit;
  if (beats / unit !== 1)
    notes.push(`${beats}/${unit} bars were fitted into four beats, so the tempo is adjusted to match.`);
  const layers: LayerInput[] = [];
  let shortened = false;
  const tracks = file.tracks.filter((track) => track.notes.length > 0);
  if (tracks.length > MAX_TRACKS) notes.push(`Only the first ${MAX_TRACKS} tracks were kept.`);
  for (const track of tracks.slice(0, MAX_TRACKS)) {
    const drums = track.channel === 9;
    const bars: string[] = [];
    const lastTick = Math.max(...track.notes.map((note) => note.ticks));
    const barCount = Math.floor(lastTick / ticksPerBar) + 1;
    let length = 0;
    for (let bar = 0; bar < barCount; bar++) {
      const text = writeBar(track.notes, bar * ticksPerBar, ticksPerBar, drums);
      length += text.length + 1;
      if (length > MAX_CODE) {
        shortened = true;
        break;
      }
      bars.push(text);
    }
    const pattern = `<${collapseRepeats(bars).join(' ')}>`;
    const velocity = track.notes.reduce((sum, note) => sum + note.velocity, 0) / track.notes.length;
    const gain = Math.round(Math.min(0.9, Math.max(0.2, velocity * 0.7)) * 100) / 100;
    const sound = FAMILY_SOUNDS[Math.floor(track.instrument.number / 8)] ?? 'piano';
    layers.push({
      kind: 'pattern',
      name: (track.name || (drums ? 'Drums' : track.instrument.family || 'Track')).slice(0, 60),
      code: drums ? `s("${pattern}").gain(${gain})` : `note("${pattern}").s("${sound}").gain(${gain})`,
      level: 0.62,
      drift: 0,
    });
  }
  if (layers.length === 0) throw new ImportError('This MIDI file has no notes.');
  if (shortened) notes.push('Long tracks were cut to their opening bars and now loop.');
  notes.push('Notes were placed on a sixteenth-note grid.');
  const title = (file.name || name.replace(/\.midi?$/i, '') || 'MIDI import').slice(0, 80);
  return {
    scene: Scene.parse({ title, bpm: Math.min(240, Math.max(20, (bpm * 4 * unit) / (beats * 4))), layers }),
    notes,
  };
}

interface MidiNote {
  ticks: number;
  durationTicks: number;
  midi: number;
}

function writeBar(notes: readonly MidiNote[], start: number, ticksPerBar: number, drums: boolean): string {
  const tick = ticksPerBar / STEPS_PER_BAR;
  const steps: { names: Set<string>; length: number }[] = Array.from({ length: STEPS_PER_BAR }, () => ({
    names: new Set(),
    length: 1,
  }));
  for (const note of notes) {
    const step = Math.round((note.ticks - start) / tick);
    if (step < 0 || step >= STEPS_PER_BAR) continue;
    const cell = steps[step]!;
    cell.names.add(drums ? (DRUM_NAMES.get(note.midi) ?? 'hh') : midiToNote(note.midi).toLowerCase());
    cell.length = Math.max(cell.length, Math.round(note.durationTicks / tick));
  }
  const written: string[] = [];
  for (let step = 0; step < STEPS_PER_BAR; ) {
    const { names, length } = steps[step]!;
    // A note lasts until it ends, the next one starts, or the bar runs out.
    let span = 1;
    const wanted = names.size === 0 ? STEPS_PER_BAR : drums ? 1 : length;
    while (span < wanted && step + span < STEPS_PER_BAR && steps[step + span]!.names.size === 0) span++;
    const text = names.size === 0 ? '~' : names.size === 1 ? [...names][0]! : `[${[...names].join(',')}]`;
    written.push(span > 1 ? `${text}@${span}` : text);
    step += span;
  }
  return written.length === 1 && written[0]!.startsWith('~') ? '~' : `[${written.join(' ')}]`;
}

/** `a a a b` → `a!3 b` */
function collapseRepeats(bars: string[]): string[] {
  const result: string[] = [];
  for (let index = 0; index < bars.length; ) {
    let count = 1;
    while (bars[index + count] === bars[index]) count++;
    // The interpreter caps repeats at 64.
    for (let left = count; left > 0; left -= 64)
      result.push(left > 1 ? `${bars[index]}!${Math.min(64, left)}` : bars[index]!);
    index += count;
  }
  return result;
}
