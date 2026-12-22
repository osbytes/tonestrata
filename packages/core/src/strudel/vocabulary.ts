/**
 * What shared pattern code may call. Strudel links normally carry JavaScript that gets eval'd; ours are opened
 * by strangers and rendered on servers, so only these names resolve and nothing else is reachable.
 */

const words = (text: string) => text.trim().split(/\s+/);

/** Controls the engine renders. */
export const RENDERED_CONTROLS = words(`
  note n s sound freq gain velocity postgain pan
  lpf cutoff lp ctf lpq resonance lpenv lpattack lpdecay hpf hp hcutoff hpq
  attack att decay dec sustain sus release rel adsr
  room delay delaytime delayfeedback delayfb
  distort dist shape crush clip legato
  vib vibrato vibmod fm fmi fmh detune octave
`);

/** Real Strudel controls that are accepted so code still plays, but that this engine does not render. */
export const IGNORED_CONTROLS = words(`
  bank size sz roomsize rsize roomlp rlp roomdim rdim roomfade rfade orbit phaser phasercenter phaserdepth
  phasersweep tremolo tremolosync tremolodepth coarse compressor bpf bandf bpq bandq ftype lpsustain lps lprelease
  lpr hpenv hpattack hpdecay hpsustain hprelease fmattack fmdecay fmsustain fmenv spread unison dry channels
  penv pattack pdecay prelease pcurve panchor speed begin end loop loopBegin loopEnd cut noise zcrush zdelay
  accelerate stretch duck duckorbit duckattack duckdepth color colour analyze fft
`);

const PATTERN_METHODS = words(`
  fast slow hurry early late rev palindrome iter iterBack ply linger segment range rangex range2
  struct mask euclid euclidRot euclidLegato euclidLegatoRot bjorklund
  every firstOf lastOf when whenmod whenKey sometimes sometimesBy often rarely almostNever almostAlways always never
  someCycles someCyclesBy degrade degradeBy undegradeBy
  off superimpose layer stack jux juxBy echo echoWith stut
  add sub mul div mod pow round floor ceil toBipolar fromBipolar ratio
  cat seq slowcat fastcat fastGap compress zoom focus chunk chunkBack fastChunk inside outside
  ribbon rib swing swingBy brak press pressBy pick pickmod pickF pickReset pickRestart inhabit squeeze
  arp arpWith voicing voicings mode dict anchor offset scale scaleTranspose scaleTrans transpose trans chord rootNotes
  set keep reset restart gap invert inv bypass hush
  apply sometimesBy stepcat pace expand contract take drop repeatCycles
  _scope _punchcard _pianoroll _spiral scope punchcard pianoroll spiral
`);

/** Drawing calls common in shared code: accepted and skipped. */
export const VISUAL_METHODS = new Set(
  words('_scope _punchcard _pianoroll _spiral scope punchcard pianoroll spiral color colour analyze fft'),
);

export const CONTROLS = new Set([...RENDERED_CONTROLS, ...IGNORED_CONTROLS]);
export const IGNORED = new Set(IGNORED_CONTROLS);
export const METHODS = new Set([...PATTERN_METHODS, ...CONTROLS]);

/** Free functions. Many double as curried transforms, as in `.every(4, fast(2))`. */
export const FUNCTIONS = new Set([
  ...METHODS,
  ...words(`
    stack cat seq sequence slowcat fastcat arrange polymeter polyrhythm pr pm timeCat timecat stepcat silence pure
    run irand choose wchoose chooseCycles randcat wrandcat mini m x
  `),
]);

/** Signals and constants usable as bare names. */
export const VALUES = new Set(
  words(`
    sine cosine saw isaw tri itri square rand perlin silence
    sine2 cosine2 saw2 isaw2 tri2 square2 rand2 rev brak palindrome degrade press voicing id invert hush
    sometimes often rarely almostNever almostAlways
  `),
);

/** Rate arguments above this only serve to lock up whoever opens the link. */
export const MAX_RATE = 64;
export const RATE_FUNCTIONS = new Set(
  words('fast hurry ply segment run echo echoWith stut iter chunk euclid euclidRot bjorklund repeatCycles'),
);
