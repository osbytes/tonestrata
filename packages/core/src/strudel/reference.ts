import { SOUND_NAMES } from '../dsp/instruments.ts';
import { SCALES } from '../scene.ts';

/**
 * What the pattern editor suggests and explains. Each entry carries arguments that work as they stand: they are
 * shown as the example, inserted when the entry is chosen, and played by a test.
 */
export interface Reference {
  name: string;
  args: string;
  help: string;
  /** `start` begins a pattern, `method` follows a dot, `both` does either, `value` is a bare word. */
  use: 'start' | 'method' | 'both' | 'value';
}

const START = `
stack | s("bd*4"), s("hh*8") | Plays several patterns at the same time.
cat | "c3", "e3" | Plays patterns one after another, a bar each.
seq | "c3", "e3" | Squeezes patterns into one bar, one after another.
arrange | [4, s("bd*4")], [4, s("hh*8")] | Plays patterns for a number of bars each: a song structure.
silence | | Nothing. Useful for a gap.
run | 8 | Counts 0, 1, 2 and so on across the bar.
irand | 8 | Random whole numbers below this one.
`;

const BOTH = `
s | "bd hh sd hh" | Chooses the sound: a drum or an instrument.
note | "c3 e3 g3" | Plays notes by name or by MIDI number.
n | "0 2 4" | Picks steps of a scale or chord, counted from 0. Follow it with scale().
chord | "<Am7 Dm7>" | Names the chords. Follow it with voicing().
`;

const METHODS = `
scale | "C4:minor" | Turns step numbers into notes of a scale: root, octave, then the scale's name.
voicing | | Spreads the named chords into playable notes, moving as little as possible between them.
rootNotes | 2 | Plays only the root of each chord, in this octave.
dict | "guidetones" | Chooses the book of chord shapes that voicing() uses.
mode | "root:e1" | Decides which end of the chord voicing() lines up: below, above, duck or root, and a note.
anchor | "c5" | The note that voicing() stays close to.
arp | "0 1 2 1" | Plays the notes of a chord one at a time, by position from the bottom.
transpose | 12 | Moves notes by this many semitones.
scaleTranspose | 2 | Moves notes by this many steps of their scale.
struct | "x ~ x x" | Gives the pattern a rhythm: x plays, ~ rests.
mask | "<1 0>" | Silences the pattern wherever this is 0.
euclid | 3, 8 | Spreads this many hits as evenly as possible over this many steps.
fast | 2 | Plays the pattern this many times faster.
slow | 2 | Plays the pattern this many times slower.
early | .25 | Starts the pattern earlier, in bars.
late | .25 | Starts the pattern later, in bars.
swingBy | 1/3, 4 | Delays every second step for a swing feel: how much, and how many beats a bar.
ply | 2 | Repeats each note this many times in its own space.
segment | 8 | Samples a smooth signal this many times a bar.
range | 0, 1 | Stretches a signal such as sine to run between two numbers.
rev | | Plays each bar backwards.
palindrome | | Plays every other bar backwards.
iter | 4 | Starts each bar one step further into the pattern.
every | 4, x => x.fast(2) | Changes the pattern once in this many bars.
sometimes | x => x.fast(2) | Changes about half of the notes, at random.
sometimesBy | .3, x => x.fast(2) | Changes this share of the notes, at random.
often | x => x.fast(2) | Changes about three quarters of the notes, at random.
rarely | x => x.fast(2) | Changes about a quarter of the notes, at random.
chunk | 4, x => x.fast(2) | Changes one part of the bar, a different one each time.
degradeBy | .3 | Drops this share of the notes, at random.
off | 1/8, x => x.transpose(12) | Adds a changed copy a little later.
superimpose | x => x.transpose(12) | Adds a changed copy at the same time.
layer | x => x, x => x.transpose(12) | Plays several versions of the pattern together.
jux | rev | Plays a changed copy in the right ear.
echo | 3, 1/8, .6 | Repeats notes: how many, how far apart, and how much quieter each time.
add | 7 | Adds to the numbers or notes.
sub | 7 | Subtracts from the numbers or notes.
gain | .5 | Loudness, from 0 up to about 1.
velocity | .8 | How hard notes are played; multiplies gain.
pan | .3 | Left at 0, centre at 0.5, right at 1.
attack | .02 | Seconds to fade in.
decay | .3 | Seconds to fall to the sustain level.
sustain | .5 | The level held after the decay, from 0 to 1.
release | .5 | Seconds to fade out after the note ends.
adsr | ".01:.2:.5:.3" | Attack, decay, sustain and release in one go.
clip | .8 | Note length as a share of its step. Below 1 is shorter, above 1 rings on.
lpf | 900 | Low-pass filter: takes away everything above this frequency, for a softer sound.
lpq | 5 | How sharply the low-pass filter peaks.
lpenv | 3 | How many octaves the low-pass filter opens on each note.
lpattack | .02 | Seconds the low-pass filter takes to open.
lpdecay | .3 | Seconds the low-pass filter takes to close.
hpf | 300 | High-pass filter: takes away everything below this frequency, for a thinner sound.
hpq | 2 | How sharply the high-pass filter peaks.
room | .3 | How much goes to the reverb, from 0 to 1.
delay | .3 | How much goes to the echo, from 0 to 1.
delaytime | .375 | Seconds between echoes.
delayfeedback | .4 | How much of each echo feeds the next. Keep it below 1.
distort | .5 | Warms, then crushes, the sound.
shape | .4 | A gentler distortion, from 0 to just under 1.
crush | 8 | Fewer bits, for an old-computer sound: 16 is clean, 4 is rough.
vib | 5 | Vibrato, in wobbles a second.
vibmod | .3 | How deep the vibrato goes, in semitones.
fm | 2 | Adds metallic overtones by frequency modulation.
fmh | 2 | The pitch of those overtones, as a multiple of the note.
detune | 8 | Shifts the pitch by this many cents.
`;

const VALUES = `
sine | | A smooth wave from 0 to 1, once a bar. Use it inside a control, as in .lpf(sine.range(300, 900)).
saw | | Climbs from 0 to 1 each bar, then drops.
tri | | Climbs to 1 and back each bar.
square | | Jumps between 0 and 1 each bar.
rand | | Random numbers from 0 to 1.
perlin | | Random numbers that drift smoothly.
`;

const read = (text: string, use: Reference['use']): Reference[] =>
  text
    .trim()
    .split('\n')
    .map((line) => {
      const [name = '', args = '', help = ''] = line.split(' | ').map((part) => part.trim());
      return line.includes(' | | ')
        ? { name, args: '', help: line.slice(line.indexOf(' | | ') + 5), use }
        : { name, args, help, use };
    });

export const REFERENCE: readonly Reference[] = [
  ...read(START, 'start').map((entry) =>
    entry.name === 'silence' ? { ...entry, use: 'value' as const } : entry,
  ),
  ...read(BOTH, 'both'),
  ...read(METHODS, 'method'),
  ...read(VALUES, 'value'),
];

/** The Strudel spelling of our scale names, which have no spaces. */
export const PATTERN_SCALES: readonly string[] = [
  ...SCALES.map((scale) => scale.replace(' ', ':')),
  'major:blues',
  'melodic:minor',
  'whole:tone',
  'chromatic',
];

export const CHORD_KINDS: readonly (readonly [string, string])[] = [
  ['', 'major'],
  ['m', 'minor'],
  ['7', 'seventh'],
  ['m7', 'minor seventh'],
  ['^7', 'major seventh'],
  ['^9', 'major ninth'],
  ['m9', 'minor ninth'],
  ['9', 'ninth'],
  ['13', 'thirteenth'],
  ['6', 'sixth'],
  ['69', 'six nine'],
  ['m6', 'minor sixth'],
  ['sus', 'suspended'],
  ['7sus', 'suspended seventh'],
  ['m7b5', 'half diminished'],
  ['o7', 'diminished seventh'],
  ['aug', 'augmented'],
  ['7b9', 'seventh, flat nine'],
  ['7#9', 'seventh, sharp nine'],
  ['2', 'added ninth'],
  ['5', 'power chord'],
];

/** Chord books for `dict()`, with the chords each one knows. */
export const CHORD_BOOKS: readonly (readonly [string, string])[] = [
  ['ireal', 'Full voicings for every chord. The default.'],
  ['triads', 'Three notes, for plain major and minor chords.'],
  ['guidetones', 'Third and seventh only, for seventh chords.'],
  ['lefthand', 'Four notes without the root, for jazz seventh chords.'],
];

const DRUM_HELP: Record<string, string> = {
  bd: 'kick drum',
  sd: 'snare',
  rim: 'rim shot',
  cp: 'clap',
  hh: 'closed hi-hat',
  oh: 'open hi-hat',
  lt: 'low tom',
  mt: 'middle tom',
  ht: 'high tom',
  cr: 'crash cymbal',
  rd: 'ride cymbal',
  sh: 'shaker',
  cb: 'cowbell',
  tb: 'tambourine',
  perc: 'percussion',
  brush: 'brush',
};

export const PATTERN_SOUNDS: readonly { name: string; help: string; drum: boolean }[] = SOUND_NAMES.map(
  (name) => ({
    name,
    drum: name in DRUM_HELP,
    help: DRUM_HELP[name] ?? name.replace(/^gm_/, '').replace(/_\d+/, '').replaceAll('_', ' '),
  }),
);
