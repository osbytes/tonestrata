import { noteToMidi } from '../music.ts';
import { type Layer, layerLabel, type Scene } from '../scene.ts';
import { playsAt } from '../sections.ts';
import { PatternPlayer } from '../strudel/player.ts';

/** A note in beats, as DAWs count them. */
export interface TrackNote {
  key: number;
  start: number;
  length: number;
  /** 0 to 1 */
  velocity: number;
}

export interface NoteTrack {
  /** Index of the layer it came from. */
  layer: number;
  name: string;
  drums: boolean;
  /** General MIDI program, 0 to 127. */
  program: number;
  notes: TrackNote[];
}

/** General MIDI percussion keys. */
export const DRUM_KEYS: Record<string, number> = {
  bd: 36,
  kick: 36,
  sd: 38,
  snare: 38,
  rim: 37,
  cp: 39,
  clap: 39,
  hh: 42,
  hat: 42,
  oh: 46,
  cr: 49,
  rd: 51,
  sh: 70,
  shaker: 70,
  tb: 54,
  cb: 56,
  perc: 56,
  lt: 45,
  mt: 47,
  ht: 50,
  brush: 44,
};

const PROGRAMS: readonly (readonly [RegExp, number])[] = [
  [/^gm_epiano|rhodes/, 4],
  [/piano/, 0],
  [/celesta/, 8],
  [/glockenspiel/, 9],
  [/music_box/, 10],
  [/vibraphone/, 11],
  [/marimba|xylophone/, 12],
  [/tubular/, 14],
  [/organ/, 16],
  [/nylon/, 24],
  [/electric_guitar/, 27],
  [/guitar/, 25],
  [/acoustic_bass|contrabass/, 32],
  [/synth_bass/, 38],
  [/bass/, 33],
  [/harp/, 46],
  [/string|violin|viola|cello|bowed/, 48],
  [/choir|voice/, 52],
  [/trumpet|brass|sax|horn|trombone/, 56],
  [/flute|recorder|whistle|ocarina/, 73],
  [/kalimba/, 108],
  [/pad|supersaw/, 89],
  [/square/, 80],
  [/saw/, 81],
  [/sine|tri/, 88],
];

const DRONE_PROGRAMS = { warm: 89, glass: 92, choir: 52, organ: 19, strings: 48, sub: 38 } as const;

/** Notes from pattern and drone layers. One bar is four beats. Muted layers are left out. */
export function noteTracks(scene: Scene, bars: number): NoteTrack[] {
  const player = new PatternPlayer();
  player.setScene(scene);
  const beatsPerSecond = scene.bpm / 60;
  const events = player.advance((bars * 4) / beatsPerSecond);
  return scene.layers.flatMap((layer, index): NoteTrack[] => {
    if (layer.mute) return [];
    if (layer.kind === 'drone') {
      const notes = heldFor(scene, layer, bars).flatMap(({ start, length }) =>
        layer.notes.map((note) => ({ key: noteToMidi(note) ?? 48, start, length, velocity: 0.6 })),
      );
      return [
        { layer: index, name: layerLabel(layer), drums: false, program: DRONE_PROGRAMS[layer.timbre], notes },
      ];
    }
    if (layer.kind !== 'pattern') return [];
    const own = events.filter((event) => event.layer === index);
    const melodic = own.filter((event) => !(event.sound in DRUM_KEYS) && event.midi !== undefined);
    const drums = own.filter((event) => event.sound in DRUM_KEYS);
    const name = layerLabel(layer);
    const tracks: NoteTrack[] = [];
    if (melodic.length > 0) {
      const sound = melodic[0]!.sound;
      const program = PROGRAMS.find(([pattern]) => pattern.test(sound))?.[1] ?? 0;
      tracks.push({
        layer: index,
        name,
        drums: false,
        program,
        notes: melodic.map((event) => ({
          key: Math.min(127, Math.max(0, Math.round(event.midi!))),
          start: event.time * beatsPerSecond,
          length: event.duration * beatsPerSecond,
          velocity: Math.min(1, Math.max(0.05, event.gain)),
        })),
      });
    }
    if (drums.length > 0) {
      tracks.push({
        layer: index,
        name: melodic.length > 0 ? `${name} drums` : name,
        drums: true,
        program: 0,
        notes: drums.map((event) => ({
          key: DRUM_KEYS[event.sound]!,
          start: event.time * beatsPerSecond,
          length: 0.2,
          velocity: Math.min(1, Math.max(0.05, event.gain)),
        })),
      });
    }
    return tracks;
  });
}

/** The stretches, in beats, in which a held sound plays. */
function heldFor(scene: Scene, layer: Layer, bars: number): { start: number; length: number }[] {
  const stretches: { start: number; length: number }[] = [];
  let open = false;
  for (let bar = 0; bar < bars; bar++) {
    const plays = playsAt(scene, layer, bar);
    if (plays && open) stretches.at(-1)!.length += 4;
    else if (plays) stretches.push({ start: bar * 4, length: 4 });
    open = plays;
  }
  return stretches;
}
