import type { Random } from '../dsp/primitives.ts';
import { isMinorish, midiToNote, noteToMidi, rootToPitchClass } from '../music.ts';
import type { LayerInput, Root, Scale, Texture } from '../scene.ts';

/** Backing-track recipes. Each part becomes its own Strudel layer, so it can be mixed, muted or rewritten. */

export type Part = 'chords' | 'bass' | 'drums' | 'melody' | 'pad';
export const PARTS: readonly Part[] = ['drums', 'bass', 'chords', 'pad', 'melody'];

const PITCH_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

interface Context {
  /** The progression again, one chord per item. */
  progression: readonly string[];
  /** Mini-notation for one chord per bar, like `<Am7 Dm9 G13 C^7>`. */
  chords: string;
  /** Strudel scale name, like `A:minor:pentatonic`. */
  scale: string;
  /** The same scale starting in an octave. High keys drop one, so melodies stay in a comfortable range. */
  at: (octave: number) => string;
  /** Sound for the lead part; the person may have asked for one by name. */
  lead: string;
  pick: <T>(items: readonly T[]) => T;
}

export interface Genre {
  bpm: readonly [number, number];
  scale: Scale;
  /** Progressions as `semitones above the root : chord quality`, one per bar. */
  progressions: readonly string[];
  parts: Partial<Record<Part, (context: Context) => string>>;
  levels?: Partial<Record<Part, number>>;
  sends?: Partial<Record<Part, number>>;
  space: number;
  textures?: readonly { sound: Texture; level: number }[];
  lead: string;
}

/** Strudel's small three-note voicings, for chords plain enough to have one. */
const TRIADS = /^[A-G][b#]?(m|o|aug)?$/;
/** Third and seventh only: what a pianist plays when someone else has the root. */
const SHELLS = /^[A-G][b#]?(7|m7|m9|\^7|\^9|m7b5|7b9|7b13|7#9|7#11|6|m6|69)$/;

function voiced(progression: readonly string[], book: 'triads' | 'guidetones'): string {
  const fits = book === 'triads' ? TRIADS : SHELLS;
  const dictionary = progression.every((chord) => fits.test(chord)) ? `.dict("${book}")` : '';
  return `chord("<${progression.join(' ')}>")${dictionary}.voicing()`;
}

/**
 * A bass part that follows the chords. Steps count up through each chord from its root: 0 is the root, then its
 * other notes in order. The range is that of a bass guitar, from low E.
 */
const bassLine = (chords: string, steps: string) =>
  `n("${steps}").chord("${chords}").mode("root:e1").voicing()`;

const LOW_E = 28;
const HIGHEST_ROOT = 40;

interface ChordTones {
  root: number;
  third: number;
  fifth: number;
  top: number;
}

export function chordTones(chord: string): ChordTones {
  const [, name = 'C', quality = ''] = /^([A-G][b#]?)(.*)$/.exec(chord) ?? [];
  const minor = /^(m(?!aj)|-|o|h)/.test(quality);
  return {
    root: (noteToMidi(`${name}0`) ?? 12) % 12,
    third: minor ? 3 : 4,
    fifth: /b5|^o|^h/.test(quality) ? 6 : /aug|#5/.test(quality) ? 8 : 7,
    top: /\^|maj/.test(quality) ? 11 : /6/.test(quality) ? 9 : /7|9|11|13/.test(quality) ? 10 : 9,
  };
}

/**
 * A walking bass as a pattern: chord notes on the way through each bar, and a half step into the next root.
 * `shuffle` climbs and comes back down over two bars of one chord, as blues players do.
 */
export function walkingBass(progression: readonly string[], style: 'swing' | 'shuffle'): string {
  // Two passes, so a short progression does not repeat note for note.
  const passes = style === 'swing' && progression.length <= 8 ? 2 : 1;
  const bars = Array.from({ length: passes }, () => progression).flat();
  const nearestRoot = (pitchClass: number, from: number) =>
    [pitchClass + 24, pitchClass + 36, pitchClass + 48]
      .filter((note) => note >= LOW_E && note <= HIGHEST_ROOT)
      .reduce((best, note) => (Math.abs(note - from) < Math.abs(best - from) ? note : best));
  const approach = (target: number, from: number) => {
    const side = from >= target ? 1 : -1;
    return target + side === from ? target - side : target + side;
  };
  const first = nearestRoot(chordTones(bars[0]!).root, 33);
  let root = first;
  let climbed = false;
  const written = bars.map((chord, bar) => {
    const { third, fifth, top } = chordTones(chord);
    const next = bars[bar + 1];
    const same = next === chord;
    let notes: number[];
    if (style === 'shuffle') {
      notes = climbed ? [top, 9, fifth, third] : [0, third, fifth, 9];
      climbed = same && !climbed;
    } else {
      // The second pass swaps the two shapes, so eight bars go by before anything repeats.
      const pass = Math.floor(bar / progression.length);
      notes = (bar + pass) % 2 === 0 ? [0, third, fifth, top] : [0, fifth, third, fifth];
    }
    const line = notes.map((step) => root + step);
    const target = next === undefined ? first : same ? root : nearestRoot(chordTones(next).root, line[2]!);
    // Into a new root, or back down to the same one in swing, from the side the line is already on.
    if (!same || style === 'swing') line[3] = approach(target, line[2]!);
    root = target;
    return `[${line.map((note) => midiToNote(note).toLowerCase()).join(' ')}]`;
  });
  return `note("<${written.join(' ')}>")`;
}

const MINOR_TURNS = [
  '0:m7 5:m7 10:7 3:^7',
  '0:m9 8:^7 3:^7 10:6',
  '0:m7 3:^7 8:^7 7:m7',
  '0:m9 5:m9 0:m9 7:m7',
];
const MAJOR_TURNS = ['0:^7 9:m7 2:m7 7:7', '5:^7 4:m7 2:m7 0:^7', '0:^9 5:^9 9:m9 7:9sus'];

export const GENRES = {
  lofi: {
    bpm: [68, 84],
    scale: 'minor',
    progressions: [...MINOR_TURNS, ...MAJOR_TURNS],
    space: 0.4,
    lead: 'gm_vibraphone',
    textures: [{ sound: 'vinyl', level: 0.5 }],
    parts: {
      drums: ({ pick }) =>
        `s("${pick(['bd ~ ~ bd ~ ~ bd ~', 'bd ~ ~ ~ ~ bd bd ~', 'bd ~ bd ~ ~ ~ bd ~'])}, ~ ~ sd ~ ~ ~ sd ~, hh*8")\n  .gain("${pick(['.7 .4 .6 .4', '.65 .35 .6 .45'])}").swingBy(1/5, 4).lpf(4200)`,
      bass: ({ chords, pick }) =>
        `${bassLine(chords, pick(['0 ~ ~ 0 ~ ~ 2 ~', '0@3 ~ ~ 0 ~ ~', '0 ~ 0 ~ ~ ~ 2 ~']))}\n  .s("gm_acoustic_bass").gain(.75)`,
      chords: ({ chords, pick }) =>
        `chord("${chords}").voicing()\n  .struct("${pick(['x ~ ~ ~ ~ x ~ ~', 'x ~ ~ x ~ ~ ~ ~', 'x@5 x@3'])}").s("gm_epiano1").lpf(1800).gain(.42).room(.25)`,
      melody: ({ scale, lead, pick }) =>
        `n("${pick(['<0 2 4 5>(3,8) ~', '~ <4 2 7 5> ~ <2 0>', '<[7 ~ 5 4] [~ 2 4 ~] [5 ~ ~ 2] ~>'])}")\n  .scale("${scale}").s("${lead}").sometimesBy(.3, x => x.add(note(12))).gain(.32).delay(.35).delaytime(.36).room(.3)`,
    },
  },
  ambient: {
    bpm: [56, 68],
    scale: 'major pentatonic',
    progressions: ['0:^9 5:^9', '0:^7 9:m9 5:^9 7:9sus', '0:m9 8:^7', '5:^9 0:^9 7:9sus 9:m9'],
    space: 0.85,
    lead: 'gm_kalimba',
    parts: {
      pad: ({ chords }) =>
        `chord("${chords}").voicing().slow(2)\n  .s("gm_pad_warm").attack(1.8).release(2.5).lpf(sine.range(500, 1500).slow(16)).gain(.3).room(.6)`,
      melody: ({ scale, lead }) =>
        `n(irand(8).segment(4)).scale("${scale}")\n  .degradeBy(.55).s("${lead}").pan(rand).gain(.35).delay(.5).delaytime(.55).delayfeedback(.6).room(.6)`,
      bass: ({ chords }) =>
        `chord("${chords}").rootNotes(2).slow(2)\n  .s("sine").attack(.8).release(1.5).gain(.45)`,
    },
  },
  jazz: {
    bpm: [104, 138],
    scale: 'dorian',
    progressions: ['0:m9 5:13 10:^9 3:^7', '2:m9 7:13 0:^9 9:7b9', '0:m7 5:7 0:m7 7:7#9'],
    space: 0.35,
    lead: 'gm_vibraphone',
    parts: {
      drums: () =>
        `s("rd ~ [rd ~ rd] ~ rd ~ [rd ~ rd] ~, ~ hh ~ hh, bd ~ ~ ~ ~ ~ <~ bd> ~, brush*4")\n  .gain("<.42 .38>").room(.15)`,
      bass: ({ progression }) =>
        `${walkingBass(progression, 'swing')}\n  .s("gm_acoustic_bass").clip(.95).gain(.7)`,
      chords: ({ chords, pick }) =>
        `chord("${chords}").voicing()\n  .struct("${pick(['~ ~ ~ x ~ ~ ~ ~', 'x ~ ~ x ~ ~ ~ ~', '~ x ~ ~ ~ x ~ ~'])}").s("piano").clip(.6).gain(.38).room(.2)`,
      melody: ({ scale, lead }) =>
        `n("<[~ 4 5 7] [9 7 ~ 4] [~ 6 5 3] [4 ~ ~ 2]>")\n  .scale("${scale}").s("${lead}").swingBy(1/3, 4).degradeBy(.2).gain(.42).room(.3)`,
    },
  },
  bossa: {
    bpm: [118, 134],
    scale: 'major',
    progressions: ['0:^9 2:7 2:m9 7:13', '0:69 9:m7 2:m7 7:9', '0:m9 5:9 10:^9 3:^9'],
    space: 0.3,
    lead: 'gm_flute',
    parts: {
      drums: () => `s("bd ~ ~ bd bd ~ ~ bd, rim ~ ~ rim ~ ~ rim ~, sh*8")\n  .gain("[.5 .35 .4 .35]*2")`,
      bass: ({ chords }) => `${bassLine(chords, '0 ~ ~ 1 1 ~ ~ 0')}\n  .s("gm_acoustic_bass").gain(.65)`,
      chords: ({ chords }) =>
        `chord("${chords}").voicing()\n  .struct("x ~ x ~ ~ x ~ x").s("gm_acoustic_guitar_nylon").clip(.8).gain(.4).room(.15)`,
      melody: ({ lead, at }) =>
        `n("<[4 ~ 5 4] [2 ~ ~ 1] [3 ~ 4 2] [1 ~ ~ ~]>")\n  .scale("${at(5)}").s("${lead}").gain(.3).room(.35)`,
    },
  },
  blues: {
    bpm: [72, 104],
    scale: 'blues',
    progressions: [
      '0:7 0:7 5:7 5:7 0:7 0:7 7:7 5:7 0:7 0:7 7:7 7:7',
      '0:7 5:7 0:7 0:7 5:7 5:7 0:7 0:7 7:7 5:7 0:7 7:7',
    ],
    space: 0.3,
    lead: 'gm_electric_guitar_clean',
    parts: {
      drums: () => `s("[bd ~ ~] [~ ~ bd] [bd ~ ~] ~, ~ sd ~ sd, [hh ~ hh]*4")\n  .gain(.55)`,
      bass: ({ progression }) =>
        `${walkingBass(progression, 'shuffle')}\n  .s("gm_electric_bass_finger").clip(.9).gain(.65)`,
      chords: ({ progression }) =>
        `${voiced(progression, 'guidetones')}\n  .struct("~ [~ ~ x] ~ [~ ~ x]").s("gm_drawbar_organ").clip(1.6).gain(.4).room(.2)`,
      melody: ({ scale, lead }) =>
        `n("<[~ 3 4 5] [5 4 2 0] [~ 0 2 3] ~ [5 ~ 7 5] [4 2 0 ~]>")\n  .scale("${scale}").s("${lead}").vib(5).vibmod(.2).gain(.4).room(.25)`,
    },
  },
  house: {
    bpm: [118, 126],
    scale: 'minor',
    progressions: [...MINOR_TURNS, ...MAJOR_TURNS],
    space: 0.35,
    lead: 'gm_marimba',
    parts: {
      drums: () => `s("bd*4, ~ cp ~ cp, [~ oh]*4, hh*16")\n  .gain("[.75 .4 .6 .4]*4")`,
      bass: ({ chords, pick }) =>
        `chord("${chords}").rootNotes(2)\n  .struct("${pick(['~ x ~ x ~ x ~ x', 'x ~ ~ x ~ x ~ ~'])}").s("gm_synth_bass_1").lpf(700).gain(.6)`,
      chords: ({ chords }) =>
        `chord("${chords}").voicing()\n  .struct("~ x ~ ~ x ~ x ~").s("sawtooth").lpf(sine.range(700, 2400).slow(8)).decay(.18).sustain(0).gain(.45).delay(.25).delaytime(.36).room(.3)`,
      melody: ({ scale, lead }) =>
        `n("0 ~ 4 2 ~ 5 ~ 4").scale("${scale}")\n  .s("${lead}").every(4, rev).gain(.4).delay(.3).delaytime(.36)`,
    },
  },
  techno: {
    bpm: [126, 136],
    scale: 'phrygian',
    progressions: ['0:m7 0:m7 0:m7 1:^7', '0:m7 0:m7 8:^7 10:7'],
    space: 0.5,
    lead: 'sawtooth',
    parts: {
      drums: () => `s("bd*4, [~ hh]*4, ~ ~ ~ <~ cp>, rim(5,16)")\n  .gain("[.8 .45]*4")`,
      bass: ({ at }) =>
        `n("0 0 0 0 0 <0 3> 0 <1 0>").scale("${at(1)}")\n  .s("sawtooth").lpf(sine.range(180, 900).slow(16)).lpq(8).decay(.14).sustain(0).gain(.6)`,
      chords: ({ chords }) =>
        `chord("${chords}").voicing()\n  .struct("~ ~ x ~ ~ ~ ~ ~").s("supersaw").lpf(900).decay(.3).sustain(0).gain(.4).delay(.6).delaytime(.345).delayfeedback(.65).room(.5)`,
      melody: ({ scale, lead }) =>
        `n("0 7 3 0 10 0 7 <1 5>").scale("${scale}")\n  .s("${lead}").lpf(perlin.range(400, 2600).slow(4)).lpq(6).decay(.1).sustain(0).gain(.35).delay(.3).delaytime(.23)`,
    },
  },
  synthwave: {
    bpm: [84, 108],
    scale: 'minor',
    progressions: ['0:m 8: 3: 10:', '0:m 5:m 8: 10:', '8: 10: 0:m 0:m', '0: 7: 9:m 5:', '5: 7: 9:m 0:'],
    space: 0.55,
    lead: 'gm_lead_2_sawtooth',
    parts: {
      drums: () => `s("bd ~ bd ~, ~ sd ~ sd, hh*8").gain(.65).room("0 .4 0 .4")`,
      bass: ({ chords }) =>
        `chord("${chords}").rootNotes(2).struct("x*8")\n  .s("sawtooth").lpf(520).lpenv(1.5).decay(.16).sustain(.2).gain(.5)`,
      pad: ({ chords }) =>
        `chord("${chords}").voicing()\n  .s("supersaw").lpf(1500).attack(.3).release(.6).gain(.26).room(.4)`,
      melody: ({ scale, lead }) =>
        `n("0 2 4 7 4 2 <5 6> 4").scale("${scale}").add(note(12))\n  .s("${lead}").decay(.2).sustain(.1).gain(.26).delay(.45).delaytime(.42).room(.3)`,
    },
  },
  folk: {
    bpm: [84, 112],
    scale: 'major',
    progressions: [
      '0: 7: 9:m 5:',
      '0: 5: 0: 7:',
      '9:m 5: 0: 7:',
      '0: 9:m 5: 7:',
      '0:m 8: 3: 10:',
      '0:m 10: 8: 10:',
      '0:m 5:m 0:m 7:',
    ],
    space: 0.3,
    lead: 'gm_flute',
    parts: {
      chords: ({ chords, pick }) =>
        `chord("${chords}").voicing()\n  .arp("${pick(['0 1 2 3 2 1 2 3', '0 2 1 3 2 1 3 2', '0 [2 3] 1 3 0 [2 3] 1 2'])}").s("gm_acoustic_guitar_steel").clip(3).gain(.55).room(.15)`,
      bass: ({ chords }) => `${bassLine(chords, '0 ~ 1 ~')}\n  .s("gm_acoustic_bass").gain(.6)`,
      drums: () => `s("bd ~ ~ ~ bd ~ ~ ~, ~ ~ brush ~ ~ ~ brush ~, sh*8").gain(.4)`,
      melody: ({ lead, at }) =>
        `n("<[4 ~ 5 4] [2 ~ ~ ~] [3 4 5 ~] [4 ~ 2 ~]>")\n  .scale("${at(5)}").s("${lead}").gain(.28).room(.4)`,
    },
  },
  rock: {
    bpm: [104, 140],
    scale: 'minor pentatonic',
    progressions: ['0:5 10:5 5:5 0:5', '0:5 8:5 10:5 0:5', '0:5 3:5 5:5 10:5'],
    space: 0.3,
    lead: 'gm_overdriven_guitar',
    parts: {
      drums: () => `s("bd ~ ~ bd bd ~ ~ ~, ~ sd ~ sd, hh*8, <cr ~ ~ ~>").gain(.75).room(.12)`,
      bass: ({ chords }) =>
        `${bassLine(chords, '0*8')}\n  .s("gm_electric_bass_finger").clip(.9).gain("[.68 .56]*4")`,
      chords: ({ chords }) =>
        `chord("${chords}").rootNotes(2).struct("x ~ x x ~ x x ~").layer(x => x, x => x.add(note(7)), x => x.add(note(12)))\n  .s("gm_overdriven_guitar").clip("<.95 .6>*4").gain(.42).room(.15)`,
      melody: ({ lead, at }) =>
        `n("<[~ 4 5 7] [7 5 4 2] ~ [2 4 ~ 0]>").scale("${at(4)}")\n  .s("${lead}").vib(5).vibmod(.25).gain(.34).delay(.25).delaytime(.3)`,
    },
  },
  funk: {
    bpm: [96, 112],
    scale: 'mixolydian',
    progressions: ['0:9 0:9 5:9 0:9', '0:9 0:9 0:9 10:9', '0:m7 0:m7 5:9 5:9'],
    space: 0.25,
    lead: 'gm_clavinet',
    parts: {
      drums: () => `s("[bd ~ ~ bd] [~ ~ bd ~] [~ ~ bd ~] ~, ~ sd ~ sd, hh*16").gain("[.7 .35 .5 .4]*4")`,
      bass: ({ chords }) =>
        `chord("${chords}").rootNotes(2).struct("[x ~ ~ x] [~ ~ x ~] [x ~ ~ ~] [~ x x ~]")\n  .add(note("0 <0 12> 0 [10 12]")).s("gm_slap_bass_1").clip(.7).gain(.7)`,
      chords: ({ chords }) =>
        `chord("${chords}").voicing().struct("[~ x ~ ~] [~ ~ x ~] [~ x ~ ~] [x ~ ~ ~]")\n  .s("gm_electric_guitar_clean").clip(.35).hpf(500).gain(.45)`,
      melody: ({ scale, lead }) =>
        `n("[0 ~ 4 ~] [~ 5 4 ~] [2 ~ ~ 0] ~").scale("${scale}").s("${lead}").clip(.5).gain(.4)`,
    },
  },
  reggae: {
    bpm: [68, 80],
    scale: 'minor',
    progressions: ['0:m7 5:m7 0:m7 7:m7', '0:m 10: 8: 10:', '0: 5: 0: 7:'],
    space: 0.55,
    lead: 'square',
    parts: {
      drums: () => `s("~ ~ [bd,sd] ~, hh*8, ~ ~ ~ <~ rim*2>").gain(.65).swingBy(1/6, 4)`,
      bass: ({ chords }) =>
        `${bassLine(chords, '0 ~ ~ 2 0 ~ 1 ~')}\n  .s("gm_electric_bass_finger").lpf(600).gain(.85)`,
      chords: ({ progression }) =>
        `${voiced(progression, 'triads')}.struct("~ x ~ x").s("gm_drawbar_organ").clip(.35).hpf(300).gain(.45).delay(.25).delaytime(.6)`,
      melody: ({ scale }) =>
        `n("<[4 ~ 3 2] ~ [0 2 ~ 4] ~>").scale("${scale}").s("square").lpf(1500).gain(.22).delay(.55).delaytime(.6).delayfeedback(.6)`,
    },
  },
  cinematic: {
    bpm: [60, 84],
    scale: 'minor',
    progressions: ['0:m 8: 3: 10:', '0:m 0:m 8: 5:m', '0:m 3: 10: 5:', '0: 9:m 5: 7:', '0: 4:m 5: 0:'],
    space: 0.85,
    lead: 'piano',
    parts: {
      pad: ({ chords }) =>
        `chord("${chords}").voicing()\n  .s("gm_string_ensemble_1").attack(.7).release(1.6).lpf(saw.range(600, 2600).slow(8)).gain(.36).room(.5)`,
      bass: ({ chords }) =>
        `chord("${chords}").rootNotes(2).s("gm_cello").attack(.4).release(1).gain(.5).room(.3)`,
      drums: () => `s("<[lt ~ ~ ~] [lt ~ lt lt]>, <bd ~>").gain(.7).room(.6)`,
      melody: ({ lead, at }) =>
        `n("<[0 2 4 ~] [5 4 2 ~] [4 ~ 7 ~] [6 4 ~ 2]>").scale("${at(4)}")\n  .s("${lead}").gain(.5).room(.5)`,
    },
  },
  classical: {
    bpm: [66, 92],
    scale: 'major',
    progressions: [
      '0: 7: 9:m 4:m 5: 0: 5: 7:',
      '0: 5: 7: 0:',
      '0: 2:m 7: 0:',
      '0:m 5:m 7: 0:m',
      '0:m 7: 0:m 5:m 8: 3: 5:m 7:',
      '0:m 8: 3: 7:',
    ],
    space: 0.55,
    lead: 'piano',
    parts: {
      chords: ({ chords, pick }) =>
        `chord("${chords}").voicing()\n  .arp("${pick(['0 2 1 2 0 2 1 2', '0 1 2 [1 2] 0 1 2 1'])}").s("piano").clip(1.5).gain(.42).room(.3)`,
      bass: ({ chords }) => `chord("${chords}").rootNotes(2).s("piano").clip(1.2).gain(.5).room(.3)`,
      melody: ({ lead, at }) =>
        `n("<[4 ~ 2 ~] [1 ~ 4 ~] [5 4 3 2] [2 ~ ~ ~]>").scale("${at(5)}")\n  .s("${lead}").gain(.5).room(.35)`,
    },
  },
  waltz: {
    // Three beats share a bar that lasts four beats of the scene's tempo, so it feels three quarters as fast.
    bpm: [116, 148],
    scale: 'major',
    progressions: ['0: 9:m 2:m 7:7', '0: 0: 7:7 7:7 7:7 7:7 0: 0:', '0:m 5:m 7:7 0:m', '0:m 8: 5:m 7:7'],
    space: 0.45,
    lead: 'gm_flute',
    parts: {
      drums: () => `s("bd ~ ~, ~ brush brush, <~ ~ ~ [~ ~ sh]>").gain("[.6 .32 .28]").room(.15)`,
      bass: ({ chords }) => `${bassLine(chords, '<0 2> ~ ~')}\n  .s("gm_acoustic_bass").clip(1.2).gain(.65)`,
      chords: ({ chords }) =>
        `chord("${chords}").voicing()\n  .struct("~ x x").s("piano").clip(.7).gain("[.4 .4 .33]").room(.25)`,
      pad: ({ chords }) =>
        `chord("${chords}").voicing()\n  .s("gm_string_ensemble_1").attack(.4).release(.8).lpf(1800).gain(.22).room(.4)`,
      melody: ({ lead, at }) =>
        `n("<[4 ~ 5] [4 2 ~] [3 ~ 4] [1 ~ ~] [2 ~ 4] [7 ~ 5] [4 3 1] [0 ~ ~]>")\n  .scale("${at(5)}").s("${lead}").clip(1.1).gain(.34).room(.35)`,
    },
  },
  trap: {
    bpm: [130, 150],
    scale: 'harmonic minor',
    progressions: ['0:m 0:m 8: 7:', '0:m 8: 5:m 7:', '0: 9:m 5: 7:'],
    space: 0.45,
    lead: 'gm_tubular_bells',
    parts: {
      drums: () =>
        `s("bd ~ ~ ~ ~ ~ <bd ~> ~, ~ ~ ~ ~ cp ~ ~ ~, hh*8")\n  .sometimesBy(.2, x => x.ply(2)).gain(.6)`,
      bass: ({ chords }) =>
        `chord("${chords}").rootNotes(1).struct("x ~ ~ ~ ~ ~ x ~").add(note(12))\n  .s("sine").distort(.5).release(.4).gain(.8)`,
      melody: ({ lead, at }) =>
        `n("<[0 2 4 2] [7 ~ 4 ~] [5 4 2 ~] [1 ~ 0 ~]>").scale("${at(4)}")\n  .s("${lead}").gain(.3).delay(.3).delaytime(.32).room(.4)`,
      pad: ({ chords }) =>
        `chord("${chords}").voicing().s("gm_choir_aahs").attack(.4).release(1).gain(.28).room(.5)`,
    },
  },
  dnb: {
    bpm: [168, 176],
    scale: 'minor',
    progressions: ['0:m9 0:m9 8:^9 8:^9', '0:m9 0:m9 5:m9 7:m7', '0:^9 9:m9 5:^9 7:9sus'],
    space: 0.6,
    lead: 'gm_epiano1',
    parts: {
      drums: () =>
        `s("bd ~ ~ ~ ~ bd ~ ~, ~ ~ sd ~ ~ ~ sd ~, hh*8, ~ ~ ~ ~ ~ ~ ~ <~ [~ rim]>").gain("[.65 .4]*4")`,
      bass: ({ chords }) =>
        `chord("${chords}").rootNotes(2).struct("x ~ ~ x ~ ~ ~ ~")\n  .s("sawtooth").lpf(320).lpq(3).release(.3).gain(.7)`,
      pad: ({ chords }) =>
        `chord("${chords}").voicing().s("gm_pad_warm").attack(.6).release(1.4).gain(.32).room(.5)`,
      melody: ({ scale, lead }) =>
        `n("<[7 ~ 4 ~] ~ [5 ~ 2 4] ~>").scale("${scale}").s("${lead}").gain(.36).delay(.5).delaytime(.26).room(.5)`,
    },
  },
} satisfies Record<string, Genre>;

export type GenreName = keyof typeof GENRES;

export function isGenre(name: string): name is GenreName {
  return Object.hasOwn(GENRES, name);
}

export function strudelScale(root: Root, scale: Scale): string {
  return `${PITCH_NAMES[rootToPitchClass(root)]}:${scale.replace(/ /g, ':')}`;
}

/** "0:m7 5:m7" in A → "Am7 Dm7" */
export function spellProgression(progression: string, root: Root): string[] {
  return progression.split(' ').map((item) => {
    const [semitones = '0', quality = ''] = item.split(':');
    return `${PITCH_NAMES[(rootToPitchClass(root) + Number(semitones)) % 12]}${quality}`;
  });
}

export interface BandRequest {
  genre: GenreName;
  root: Root;
  scale: Scale;
  random: Random;
  /** Chords the person typed, used instead of a stock progression. */
  chords?: string[];
  /** Parts to include; all of the genre's parts when absent. */
  parts?: readonly Part[];
  lead?: string;
}

const PART_NAMES: Record<Part, string> = {
  chords: 'Chords',
  bass: 'Bass',
  drums: 'Drums',
  melody: 'Melody',
  pad: 'Pad',
};
const PART_LEVELS: Record<Part, number> = { drums: 0.62, bass: 0.66, chords: 0.62, pad: 0.6, melody: 0.55 };
const MELODIC_PARTS: readonly Part[] = ['bass', 'melody'];

/** Pattern layers for a genre, one per part. */
export function buildBand(request: BandRequest): LayerInput[] {
  const genre: Genre = GENRES[request.genre];
  const pick = <T>(items: readonly T[]) => request.random.pick(items);
  // Prefer progressions that share the scale's major or minor feel.
  const wantsMinor = isMinorish(request.scale);
  const fitting = genre.progressions.filter((item) => /(?:^| )0:m|^0:[579]/.test(item) === wantsMinor);
  const progression = pick(fitting.length > 0 ? fitting : genre.progressions);
  const chords = request.chords ?? spellProgression(progression, request.root);
  const context: Context = {
    progression: chords,
    chords: `<${chords.join(' ')}>`,
    scale: strudelScale(request.root, request.scale),
    at: (octave) => {
      const pitchClass = rootToPitchClass(request.root);
      const shifted = pitchClass >= 6 && octave > 2 ? octave - 1 : octave;
      return strudelScale(request.root, request.scale).replace(/^[A-G][b#]?/, (name) => `${name}${shifted}`);
    },
    lead: request.lead ?? genre.lead,
    pick,
  };
  const wanted = request.parts ?? PARTS;
  return PARTS.filter((part) => wanted.includes(part)).flatMap((part): LayerInput[] => {
    const write = genre.parts[part];
    if (!write) return [];
    return [
      {
        kind: 'pattern',
        name: PART_NAMES[part],
        code: write(context),
        level: genre.levels?.[part] ?? PART_LEVELS[part],
        send: genre.sends?.[part] ?? (part === 'bass' || part === 'drums' ? 0.05 : 0.2),
        drift: MELODIC_PARTS.includes(part) ? 0.6 : 0.3,
      },
    ];
  });
}

export function genreHasPart(genre: GenreName, part: Part): boolean {
  const { parts }: Genre = GENRES[genre];
  return parts[part] !== undefined;
}
