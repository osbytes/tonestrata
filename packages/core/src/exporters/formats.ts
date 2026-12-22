export const FORMATS = ['mp3', 'wav', 'stems', 'midi', 'dawproject', 'strudel', 'json'] as const;
export type Format = (typeof FORMATS)[number];

export interface FormatInfo {
  label: string;
  hint: string;
  extension: string;
  mime: string;
  /** Whether the length matters, which it does for anything rendered. */
  timed: boolean;
}

export const FORMAT_INFO: Record<Format, FormatInfo> = {
  mp3: { label: 'MP3', hint: 'Small, plays anywhere', extension: 'mp3', mime: 'audio/mpeg', timed: true },
  wav: { label: 'WAV', hint: '24-bit, for editing', extension: 'wav', mime: 'audio/wav', timed: true },
  stems: {
    label: 'Stems',
    hint: 'One WAV per layer, zipped',
    extension: 'zip',
    mime: 'application/zip',
    timed: true,
  },
  dawproject: {
    label: 'DAWproject',
    hint: 'Bitwig, Studio One, Cubase',
    extension: 'dawproject',
    mime: 'application/zip',
    timed: true,
  },
  midi: { label: 'MIDI', hint: 'Notes only, for any DAW', extension: 'mid', mime: 'audio/midi', timed: true },
  strudel: {
    label: 'Strudel code',
    hint: 'To carry on at strudel.cc',
    extension: 'js',
    mime: 'text/javascript',
    timed: false,
  },
  json: {
    label: 'Scene JSON',
    hint: 'Every setting, readable',
    extension: 'json',
    mime: 'application/json',
    timed: false,
  },
};

/** Formats that can be made to repeat without a seam. They are, unless told otherwise. */
export const canLoop = (format: Format) => FORMAT_INFO[format].timed;
