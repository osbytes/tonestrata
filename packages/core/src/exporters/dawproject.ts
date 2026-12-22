import { strToU8, type Zippable, zipSync } from 'fflate';
import type { Rendered } from '../render.ts';
import type { Scene } from '../scene.ts';
import { fileName } from './names.ts';
import { noteTracks } from './notes.ts';
import { encodeWav } from './wav.ts';

export interface Stem {
  name: string;
  layer: number;
  audio: Rendered;
}

/**
 * DAWproject, the open interchange format read by Bitwig Studio, Studio One and Cubase. Every layer becomes an
 * audio track, and musical layers get a muted note track as well, ready for your own instruments.
 */
export function toDawProject(scene: Scene, stems: readonly Stem[], bars: number): Uint8Array {
  const beats = bars * 4;
  const files: Zippable = {};
  const structure: string[] = [];
  const lanes: string[] = [];
  let nextId = 1;
  const id = () => `id${nextId++}`;
  const master = id();

  const addTrack = (
    name: string,
    content: 'audio' | 'notes',
    muted: boolean,
    clip: (trackId: string) => string,
  ) => {
    const track = id();
    const channel = id();
    structure.push(
      `    <Track contentType="${content}" loaded="true" id="${track}" name="${escapeXml(name)}">
      <Channel audioChannels="2" destination="${master}" role="regular" solo="false" id="${channel}">
        <Mute value="${muted}" id="${id()}" name="Mute"/>
        <Pan max="1.0" min="0.0" unit="normalized" value="0.5" id="${id()}" name="Pan"/>
        <Volume max="2.0" min="0.0" unit="linear" value="1.0" id="${id()}" name="Volume"/>
      </Channel>
    </Track>`,
    );
    lanes.push(clip(track));
  };

  stems.forEach((stem, index) => {
    const path = `audio/${String(index + 1).padStart(2, '0')}-${fileName(stem.name)}.wav`;
    files[path] = [encodeWav(stem.audio, { title: stem.name }), { level: 0 }];
    const seconds = stem.audio.left.length / stem.audio.sampleRate;
    addTrack(
      stem.name,
      'audio',
      false,
      (track) =>
        `      <Lanes track="${track}" id="${id()}">
        <Clips id="${id()}">
          <Clip time="0.0" duration="${beats}" playStart="0.0" contentTimeUnit="beats" name="${escapeXml(stem.name)}">
            <Warps contentTimeUnit="seconds" timeUnit="beats" id="${id()}">
              <Audio algorithm="raw" channels="2" duration="${seconds}" sampleRate="${stem.audio.sampleRate}" id="${id()}">
                <File path="${path}"/>
              </Audio>
              <Warp time="0.0" contentTime="0.0"/>
              <Warp time="${beats}" contentTime="${seconds}"/>
            </Warps>
          </Clip>
        </Clips>
      </Lanes>`,
    );
  });

  for (const source of noteTracks(scene, bars)) {
    addTrack(
      `${source.name} notes`,
      'notes',
      true,
      (track) =>
        `      <Lanes track="${track}" id="${id()}">
        <Clips id="${id()}">
          <Clip time="0.0" duration="${beats}" playStart="0.0" name="${escapeXml(source.name)}">
            <Notes id="${id()}">
${source.notes.map((note) => `              <Note time="${round(note.start)}" duration="${round(note.length)}" channel="${source.drums ? 9 : 0}" key="${note.key}" vel="${round(note.velocity)}" rel="${round(note.velocity)}"/>`).join('\n')}
            </Notes>
          </Clip>
        </Clips>
      </Lanes>`,
    );
  }

  files['project.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Project version="1.0">
  <Application name="Tonestrata" version="0.1.0"/>
  <Transport>
    <Tempo max="666.0" min="20.0" unit="bpm" value="${scene.bpm}" id="${id()}" name="Tempo"/>
    <TimeSignature denominator="4" numerator="4" id="${id()}"/>
  </Transport>
  <Structure>
${structure.join('\n')}
    <Track contentType="audio notes" loaded="true" id="${id()}" name="Master">
      <Channel audioChannels="2" role="master" solo="false" id="${master}">
        <Mute value="false" id="${id()}" name="Mute"/>
        <Pan max="1.0" min="0.0" unit="normalized" value="0.5" id="${id()}" name="Pan"/>
        <Volume max="2.0" min="0.0" unit="linear" value="1.0" id="${id()}" name="Volume"/>
      </Channel>
    </Track>
  </Structure>
  <Arrangement id="${id()}">
    <Lanes timeUnit="beats" id="${id()}">
${lanes.join('\n')}
    </Lanes>
  </Arrangement>
</Project>
`);
  files['metadata.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<MetaData>
  <Title>${escapeXml(scene.title)}</Title>
  <Comment>${escapeXml(scene.description)}</Comment>
</MetaData>
`);
  return zipSync(files, { level: 6 });
}

/** Every stem as its own WAV in one ZIP. */
export function toStemsZip(stems: readonly Stem[]): Uint8Array {
  const files: Zippable = {};
  stems.forEach((stem, index) => {
    files[`${String(index + 1).padStart(2, '0')}-${fileName(stem.name)}.wav`] = [
      encodeWav(stem.audio, { title: stem.name }),
      { level: 0 },
    ];
  });
  return zipSync(files);
}

const XML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function escapeXml(text: string): string {
  // Control characters are not allowed in XML even when escaped.
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"']/g, (char) => XML_ENTITIES[char]!);
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
