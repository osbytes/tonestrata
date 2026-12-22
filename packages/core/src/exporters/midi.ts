import midi from '@tonejs/midi';
import type { Scene } from '../scene.ts';
import { noteTracks } from './notes.ts';

const DRUM_CHANNEL = 9;

/** Standard MIDI file with one track per musical layer. Undefined when the scene has no notes. */
export function toMidi(scene: Scene, bars = 16): Uint8Array | undefined {
  const tracks = noteTracks(scene, bars);
  if (tracks.length === 0) return undefined;
  const file = new midi.Midi();
  file.name = scene.title;
  file.header.setTempo(scene.bpm);
  file.header.timeSignatures.push({ ticks: 0, timeSignature: [4, 4] });
  let channel = 0;
  for (const source of tracks) {
    const track = file.addTrack();
    track.name = source.name;
    track.channel = source.drums ? DRUM_CHANNEL : channel;
    if (!source.drums) {
      track.instrument.number = source.program;
      channel = (channel + 1) % 16;
      if (channel === DRUM_CHANNEL) channel++;
    }
    for (const note of source.notes) {
      track.addNote({
        midi: note.key,
        ticks: Math.max(0, Math.round(note.start * file.header.ppq)),
        durationTicks: Math.max(1, Math.round(note.length * file.header.ppq)),
        velocity: note.velocity,
      });
    }
  }
  return file.toArray();
}
