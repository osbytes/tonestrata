import { gentleSteps, midiToNote, rootToPitchClass } from '../music.ts';
import { type Layer, layerLabel, type Scene, type TextureLayer } from '../scene.ts';
import { playsAt } from '../sections.ts';
import { encodeScene } from '../share.ts';

/** Marks the comment that carries the exact scene, so code pasted back in loses nothing. */
export const SCENE_COMMENT = '// tonestrata:';

/**
 * Strudel code for a scene. Pattern layers are exact. Everything else is rebuilt from Strudel's own noise and
 * oscillators, so it resembles the original rather than matching it.
 */
export function toStrudel(scene: Scene): string {
  const lines = [
    `// ${scene.title.replace(/\s+/g, ' ')}`,
    `${SCENE_COMMENT}${encodeScene(scene)}`,
    `setcpm(${number(scene.bpm / 4)})`,
    ...(scene.evolve > 0 ? ['// Tonestrata also varies this as it plays. Strudel plays it as written.'] : []),
    '',
  ];
  for (const layer of scene.layers) {
    const gain = number(layer.level ** 2 * 2);
    const approximate = layer.kind === 'pattern' ? '' : ' (approximation)';
    lines.push(`// ${layerLabel(layer).replace(/\s+/g, ' ')}${approximate}`);
    const body = layer.kind === 'pattern' ? forStrudel(layer.code) : approximation(layer, scene);
    lines.push(`${layer.mute ? '_' : ''}$: ${wrap(body)}${rests(scene, layer)}.postgain(${gain})`, '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** Sections become a mask that lets the sound through or not. */
function rests(scene: Scene, layer: Layer): string {
  if (layer.rests.length === 0 || scene.sections.length === 0) return '';
  let bar = 0;
  const steps = scene.sections.map(({ bars }) => {
    const step = `${playsAt(scene, layer, bar) ? 1 : 0}@${bars}`;
    bar += bars;
    return step;
  });
  return `.mask("<${steps.join(' ')}>")`;
}

/** Opens the code in the Strudel editor. The code is in the hash, so it is not sent to the site's server. */
export function toStrudelUrl(scene: Scene): string {
  return `https://strudel.cc/#${encodeURIComponent(utf8ToBase64(toStrudel(scene)))}`;
}

function wrap(code: string): string {
  const body = code.trim().replace(/;+$/, '');
  // A method after a trailing comment would be commented out too.
  return /\/\/[^\n]*$/.test(body) ? `(${body}\n)` : body;
}

/** `brush` is ours; Strudel's default kits have no brushes. */
function forStrudel(code: string): string {
  return code.replace(/\bbrush\b/g, 'hh');
}

function approximation(layer: Exclude<Layer, { kind: 'pattern' }>, scene: Scene): string {
  switch (layer.kind) {
    case 'noise': {
      const [sound, extra] = {
        white: ['white', ''],
        pink: ['pink', ''],
        brown: ['brown', ''],
        blue: ['white', '.hpf(2500)'],
        violet: ['white', '.hpf(6000)'],
        grey: ['pink', '.hpf(120)'],
        green: ['pink', '.hpf(250).lpf(1400)'],
      }[layer.color] as [string, string];
      return `s("${sound}").clip(1.05)${extra}${tilt(layer.bands)}`;
    }
    case 'texture':
      return texture(layer, scene);
    case 'drone': {
      const wave = {
        warm: 'sawtooth',
        glass: 'sine',
        choir: 'triangle',
        organ: 'square',
        strings: 'sawtooth',
        sub: 'sine',
      }[layer.timbre];
      const cutoff = Math.round(200 * 2 ** (layer.tone * 4.5));
      return `note("[${layer.notes.join(',')}]").slow(4).s("${wave}").lpf(sine.range(${cutoff}, ${Math.round(cutoff * (1 + layer.motion))}).slow(9))\n  .attack(1.5).release(3).gain(.4).room(${number(layer.send)})`;
    }
    case 'beat': {
      // Two tones this far apart pulse at the beat rate, which stands in for the switched tone of isochronic mode.
      const [left, right] = layer.mode === 'binaural' ? [0, 1] : [0.5, 0.5];
      return `stack(freq(${layer.carrier}).pan(${left}), freq(${number(layer.carrier + layer.rate)}).pan(${right})).s("sine").clip(1).gain(.4)`;
    }
  }
}

/** Ten sliders reduced to the low and high cut that best follow them. */
function tilt(bands: readonly number[]): string {
  const heard = bands.map((value) => value >= 0.2);
  const first = heard.indexOf(true);
  const last = heard.lastIndexOf(true);
  const low = first > 0 ? `.hpf(${Math.round(22 * 2 ** first)})` : '';
  const high = last >= 0 && last < 9 ? `.lpf(${Math.round(44 * 2 ** last)})` : '';
  return low + high;
}

function texture(layer: TextureLayer, scene: Scene): string {
  const { density, tone, motion } = layer;
  const bright = 2 ** ((tone - 0.5) * 2);
  const hz = (value: number) => Math.round(value * bright);
  const root = 12 * 5 + rootToPitchClass(scene.root);
  const scaleNotes = (octave: number) =>
    gentleSteps(scene.scale).map((step) => midiToNote(root + step + octave * 12).toLowerCase());
  const chance = number(1 - density * 0.8);
  switch (layer.sound) {
    case 'rain':
      return `stack(s("pink").clip(1.05).hpf(${hz(700)}).lpf(${hz(7000)}).gain(.5),\n  s("white*32").decay(.012).sustain(0).hpf(${hz(3000)}).degradeBy(${chance}).pan(rand).gain(rand.range(.1, .6)))`;
    case 'ocean':
      return `s("pink*4").clip(1.1).lpf(sine.range(${hz(350)}, ${hz(2600)}).slow(3)).gain(sine.range(.12, .7).slow(3))`;
    case 'wind':
      return `s("pink*4").clip(1.1).lpf(perlin.range(${hz(250)}, ${hz(250 + 1500 * motion)}).slow(2)).lpq(6).gain(perlin.range(.25, .7).slow(2))`;
    case 'leaves':
      return `s("white*8").clip(1.1).hpf(${hz(2500)}).gain(perlin.range(.02, .25).slow(2))`;
    case 'stream':
      return `stack(s("pink").clip(1.05).hpf(${hz(500)}).lpf(${hz(3500)}).gain(.4),\n  freq(rand.range(${hz(400)}, ${hz(1400)}).segment(24)).s("sine").decay(.05).sustain(0).degradeBy(.4).pan(rand).gain(.15))`;
    case 'underwater':
      return `stack(s("brown").clip(1.05).lpf(${hz(280)}),\n  freq(rand.range(200, 700).segment(12)).s("sine").decay(.07).sustain(0).degradeBy(${chance}).pan(rand).gain(.15).room(.6))`;
    case 'thunder':
      return `s("brown").slow(4).degradeBy(.4).lpf(rand.range(90, 400)).attack(.05).decay(3).sustain(0).gain(1).room(.8)`;
    case 'fire':
      return `stack(s("brown").clip(1.05).lpf(${hz(400)}).gain(.5),\n  s("white*32").decay(rand.range(.004, .03)).sustain(0).hpf(${hz(1200)}).degradeBy(.8).pan(rand).gain(rand.range(.1, .8)))`;
    case 'birds':
      return `freq(rand.range(${hz(2400)}, ${hz(4800)}).segment(16)).s("sine").fm(2).vib(18).vibmod(1.5).decay(.08).sustain(0)\n  .degradeBy(${number(0.95 - density * 0.4)}).pan(rand).gain(.2).room(.5)`;
    case 'crickets':
      return `freq(${hz(4300)}).s("sine").struct("[x x x ~]*6").decay(.02).sustain(0).pan(sine.slow(5)).gain(.12)`;
    case 'cafe':
      return `stack(s("pink*8").clip(1.1).hpf(250).lpf(${hz(1400)}).gain(perlin.range(.2, .5).fast(4)),\n  freq(rand.range(1800, 4200)).s("triangle").decay(.06).sustain(0).degradeBy(.85).pan(rand).gain(.1).room(.4))`;
    case 'traffic':
      return `s("brown*2").clip(1.1).lpf(sine.range(${hz(150)}, ${hz(900)}).slow(5)).pan(sine.slow(5)).gain(sine.range(.3, .9).slow(5))`;
    case 'train':
      return `stack(s("brown").clip(1.05).lpf(${hz(500)}).gain(.6), s("brown").struct("[x x ~ ~]*2").lpf(${hz(700)}).decay(.09).sustain(0).gain(.9))`;
    case 'cabin':
      return `stack(s("brown").clip(1.05).lpf(${hz(700)}), s("pink").clip(1.05).hpf(1500).lpf(${hz(5000)}).gain(.12))`;
    case 'fan':
      return `stack(s("pink").clip(1.05).lpf(${hz(1800)}).gain(.5), note("a1").s("triangle").clip(1).gain(.12))`;
    case 'vinyl':
      return `stack(s("brown").clip(1.05).lpf(200).gain(.2), s("white*32").decay(.003).sustain(0).hpf(${hz(2000)}).degradeBy(${number(0.97 - density * 0.15)}).pan(rand).gain(rand.range(.1, .7)))`;
    case 'clock':
      return `s("white").struct("x*${Math.max(1, Math.round(240 / scene.bpm))}").decay(.012).sustain(0).hpf("<${hz(2400)} ${hz(1800)}>*4").gain(.5)`;
    case 'heartbeat':
      return `freq("<55 48>*2").s("sine").struct("x x ~ ~ ~ ~ ~ ~").decay(.14).sustain(0).gain(.9)`;
    case 'purr':
      return `s("brown*24").decay(.03).sustain(0).lpf(${hz(300)}).gain(sine.range(.4, .9).slow(1))`;
    case 'bowls':
      return `note("<${scaleNotes(-1).join(' ')}>").slow(2).s("sine").fm(.6).fmh(2.71).attack(.02).decay(6).sustain(0).gain(.4).room(.7)`;
    case 'chimes':
      return `note("[${scaleNotes(1).join('|')}]*8").s("sine").fm(1.2).fmh(2.76).decay(1.6).sustain(0)\n  .degradeBy(${chance}).pan(rand).gain(.25).room(.5)`;
    case 'owls':
      return `freq("<[${hz(760)} ~ ~ ~] [~ ${hz(700)}@.5 ${hz(770)}@2 ~]>").s("sine").attack(.08).release(.2).clip(.8).vib(6).vibmod(.2).gain(.4).room(.6)`;
    case 'frogs':
      return `stack(freq("${hz(430)}*32").s("triangle").struct("<[x*16 ~] [~ x*16]>").decay(.03).sustain(0).pan(.3),\n  freq("${hz(1100)}*4").s("sine").struct("[x*8 ~ ~]*2").decay(.03).sustain(0).pan(.7)).degradeBy(${chance}).gain(.3)`;
    case 'gulls':
      return `freq(saw.range(${hz(1000)}, ${hz(700)}).fast(8).segment(32)).s("sawtooth").struct("<[x x] ~ [x x x x] ~>*2").lpf(${hz(3200)}).decay(.3).sustain(0).pan(rand).gain(.14).room(.4)`;
    case 'cicadas':
      return `s("white*32").decay(.02).sustain(0).bpf(${hz(5200)}).bpq(5).gain(sine.range(${number(0.5 - motion * 0.45)}, .5).slow(5))`;
    case 'wolves':
      return `freq("<${hz(420)} ~ ${hz(520)} ~>").s("triangle").attack(.6).release(1).vib(5).vibmod(.2).gain(.3).room(.8)`;
    case 'whales':
      return `stack(s("brown").clip(1.05).lpf(180).gain(.3),\n  freq(perlin.range(${hz(160)}, ${hz(620)}).segment(8)).slow(2).s("triangle").attack(.4).release(.8).gain(.25).delay(.4).delaytime(.7).room(.8))`;
    case 'drips':
      return `freq(rand.range(${hz(700)}, ${hz(1600)}).segment(8)).s("sine").decay(.06).sustain(0).degradeBy(${chance}).pan(rand).gain(.35).delay(.3).delaytime(.21).room(.7)`;
    case 'washing machine':
      return `stack(s("pink*4").clip(1.1).bpf(${hz(750)}).gain(sine.range(.1, .6).fast(3)),\n  s("brown").clip(1.05).lpf(140).gain(.6), freq(100).s("sine").clip(1).gain(.06))`;
    case 'typing':
      return `s("white*16").decay(rand.range(.006, .014)).sustain(0).bpf(rand.range(${hz(2400)}, ${hz(3800)})).degradeBy(${chance}).pan(rand.range(.3, .7)).gain(rand.range(.3, .7))`;
    case 'footsteps':
      return `s("white*4").decay(.09).sustain(0).lpf("<${hz(1100)} ${hz(900)}>*4").pan("<.4 .6>*4").gain(.5)`;
    case 'church bells':
      return `note("<${scaleNotes(0).reverse().join(' ')}>*${Math.max(1, Math.round(density * 6))}").s("sine").fm(1.4).fmh(1.19).attack(.003).decay(4).sustain(0).gain(.3).room(.6)`;
    case 'ship':
      return `stack(s("pink*4").clip(1.1).lpf(${hz(600)}).gain(sine.range(.1, .4).slow(2)),\n  freq(rand.range(${hz(350)}, ${hz(850)}).segment(32)).s("triangle").struct("<[x*24 ~] ~ [~ x*16] ~>").decay(.02).sustain(0).pan(rand).gain(.2).room(.3))`;
  }
}

function number(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function utf8ToBase64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
