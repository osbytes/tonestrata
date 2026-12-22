import type { NoteEvent } from '../strudel/player.ts';
import {
  type DrumRecipe,
  type ModalRecipe,
  type OscRecipe,
  resolveSound,
  type StringRecipe,
} from './instruments.ts';
import { BLOCK, clamp, polyBlep, Random, Sweep, TAU } from './primitives.ts';

const MAX_VOICES = 56;
const PLUCK_POINT = 0.18;

/** One playing note. `render` returns false once it has gone silent. */
interface Voice {
  render(output: Float32Array): boolean;
}

class OscVoice implements Voice {
  private phases = new Float64Array(5);
  private modulator = 0;
  private tinePhase = 0;
  private vibrato = 0;
  private age = 0;
  private pinkState = new Float64Array(3);
  private brown = 0;
  private filter: Sweep;
  private highpass: Sweep | undefined;
  private attack: number;
  private decay: number;
  private sustain: number;
  private release: number;
  private cutoff: number;
  private sweep: number;
  private filterAttack: number;
  private filterDecay: number;
  private resonance: number;
  private level = 0;
  private releaseLevel = -1;

  constructor(
    private sampleRate: number,
    private recipe: OscRecipe,
    private event: NoteEvent,
    private random: Random,
  ) {
    const { controls } = event;
    // Strudel's rule: naming only a decay means the note does not sustain.
    const shaped =
      controls.decay !== undefined && controls.sustain === undefined && controls.release === undefined;
    this.attack = Math.max(0.001, controls.attack ?? recipe.attack);
    this.decay = Math.max(0.005, controls.decay ?? recipe.decay);
    this.sustain = clamp(controls.sustain ?? (shaped ? 0 : recipe.sustain), 0, 1);
    this.release = Math.max(0.008, controls.release ?? recipe.release);
    this.cutoff = controls.cutoff ?? recipe.cutoff ?? 20_000;
    this.sweep = controls.lpenv ?? recipe.sweep ?? 0;
    this.filterAttack = Math.max(0.002, controls.lpattack ?? 0.005);
    this.filterDecay = Math.max(0.01, controls.lpdecay ?? 0.18);
    this.resonance = 0.6 + clamp(controls.resonance ?? 0, 0, 30) * 0.35;
    this.filter = new Sweep(sampleRate);
    if (controls.hcutoff !== undefined) {
      this.highpass = new Sweep(sampleRate);
      this.highpass.tune(controls.hcutoff, 0.7);
    }
    for (let i = 0; i < 5; i++) this.phases[i] = i === 0 ? 0 : random.next();
  }

  render(output: Float32Array): boolean {
    const { recipe, event, sampleRate, phases, random } = this;
    const { controls } = event;
    const filterTime = this.age;
    const filterShape =
      filterTime < this.filterAttack
        ? filterTime / this.filterAttack
        : Math.exp(-(filterTime - this.filterAttack) / this.filterDecay);
    const filtering = this.cutoff < 19_000 || this.sweep !== 0;
    if (filtering) this.filter.tune(this.cutoff * 2 ** (this.sweep * filterShape), this.resonance);

    const vibratoDepth = controls.vib ? (controls.vibmod ?? 0.5) : 0;
    this.vibrato += ((controls.vib ?? 0) * BLOCK) / sampleRate;
    const bend = vibratoDepth ? 2 ** ((Math.sin(this.vibrato * TAU) * vibratoDepth) / 12) : 1;
    const increment = (event.frequency * bend) / sampleRate;
    const fmIndex = controls.fmi ?? 0;
    const fmRatio = controls.fmh ?? recipe.fm?.ratio ?? 1;
    const recipeIndex = recipe.fm ? recipe.fm.index * Math.exp(-this.age / recipe.fm.decay) : 0;
    const fm = fmIndex + (controls.fmi === undefined ? recipeIndex : 0);
    const tine = recipe.tine ? recipe.tine.index * Math.exp(-this.age / recipe.tine.decay) : 0;
    const gain = recipe.gain;

    for (let i = 0; i < BLOCK; i++) {
      const time = this.age + i / sampleRate;
      let envelope: number;
      if (time < this.attack) envelope = time / this.attack;
      else envelope = this.sustain + (1 - this.sustain) * Math.exp((-(time - this.attack) / this.decay) * 3);
      if (time >= event.duration) {
        if (this.releaseLevel < 0) this.releaseLevel = this.level;
        const past = (time - event.duration) / this.release;
        envelope = past >= 1 ? 0 : this.releaseLevel * (1 - past) ** 2;
      }
      this.level = envelope;

      let phase = phases[0]!;
      let value: number;
      switch (recipe.wave) {
        case 'sine': {
          if (fm > 0) {
            this.modulator = (this.modulator + increment * fmRatio) % 1;
            let shift = Math.sin(this.modulator * TAU) * fm;
            if (tine > 0.001 && recipe.tine) {
              this.tinePhase = (this.tinePhase + increment * recipe.tine.ratio) % 1;
              shift += Math.sin(this.tinePhase * TAU) * tine;
            }
            value = Math.sin(phase * TAU + shift);
          } else value = Math.sin(phase * TAU);
          break;
        }
        case 'triangle':
          value = 1 - 4 * Math.abs(phase - 0.5);
          break;
        case 'saw':
          value = 2 * phase - 1 - polyBlep(phase, increment);
          break;
        case 'square':
          value =
            (phase < 0.5 ? 1 : -1) + polyBlep(phase, increment) - polyBlep((phase + 0.5) % 1, increment);
          break;
        case 'supersaw': {
          value = 0;
          for (let k = 0; k < 5; k++) {
            const detuned = increment * (1 + (k - 2) * 0.0035);
            phases[k] = (phases[k]! + (k === 0 ? 0 : detuned)) % 1;
            value += (2 * phases[k]! - 1 - polyBlep(phases[k]!, detuned)) * 0.42;
          }
          phase = phases[0]!;
          break;
        }
        case 'noise':
          value = random.bipolar();
          break;
        case 'pink': {
          const white = random.bipolar();
          this.pinkState[0] = 0.99765 * this.pinkState[0]! + white * 0.099046;
          this.pinkState[1] = 0.963 * this.pinkState[1]! + white * 0.2965164;
          this.pinkState[2] = 0.57 * this.pinkState[2]! + white * 1.0526913;
          value = (this.pinkState[0]! + this.pinkState[1]! + this.pinkState[2]!) * 0.25;
          break;
        }
        case 'brown':
          this.brown = (this.brown + 0.02 * random.bipolar()) / 1.02;
          value = this.brown * 3.5;
          break;
        case 'crackle':
          value = random.next() < 0.0015 ? random.bipolar() * 4 : 0;
          break;
      }
      if (recipe.sub) {
        phases[4] = (phases[4]! + increment * 0.5) % 1;
        value += Math.sin(phases[4]! * TAU) * recipe.sub;
      }
      if (recipe.breath) value += random.bipolar() * recipe.breath;
      phases[0] = (phase + increment) % 1;
      if (filtering) {
        this.filter.process(value);
        value = this.filter.low;
      }
      if (this.highpass) {
        this.highpass.process(value);
        value = this.highpass.high;
      }
      output[i]! += value * envelope * gain;
    }
    this.age += BLOCK / sampleRate;
    return this.age < event.duration + this.release;
  }
}

/** Struck bars, bells, organ pipes and plucked strings: a set of partials, each fading at its own rate. */
class ModalVoice implements Voice {
  /** Each partial is a two-step recurrence, far cheaper than calling Math.sin for every sample. */
  private now: Float64Array;
  private before: Float64Array;
  private turn: Float64Array;
  private shrink: Float64Array;
  private levels: Float64Array;
  private blockDecay: Float64Array;
  private age = 0;
  private knock: number;
  private knockState = 0;
  private damper = 1;
  private damperStep: number;
  private attack: number;
  private filter: Sweep | undefined;
  private highpass: Sweep | undefined;
  private speaker: Sweep | undefined;

  constructor(
    private sampleRate: number,
    private recipe: ModalRecipe,
    private event: NoteEvent,
    private random: Random,
  ) {
    const { controls, frequency } = event;
    const count = recipe.partials.length;
    this.now = new Float64Array(count);
    this.before = new Float64Array(count);
    this.turn = new Float64Array(count);
    this.shrink = new Float64Array(count);
    this.levels = new Float64Array(count);
    this.blockDecay = new Float64Array(count);
    const register = clamp((261 / frequency) ** 0.5, 0.25, 2.2);
    recipe.partials.forEach(([ratio, amplitude, seconds], index) => {
      const angle = (frequency * ratio * TAU) / sampleRate;
      const level = angle < 0.9 * Math.PI ? amplitude * recipe.gain : 0;
      const length = Math.min(seconds * register, controls.decay === undefined ? 60 : controls.decay * 3);
      const decay = 0.001 ** (1 / (length * sampleRate));
      this.levels[index] = Math.abs(level);
      this.before[index] = (-level * Math.sin(angle)) / decay;
      this.turn[index] = 2 * decay * Math.cos(angle);
      this.shrink[index] = decay * decay;
      this.blockDecay[index] = decay ** BLOCK;
    });
    this.knock = recipe.knock ?? 0;
    this.attack = Math.max(0.0015, controls.attack ?? recipe.attack ?? 0);
    const release = controls.release ?? recipe.release ?? (recipe.rings ? 2.5 : 0.18);
    this.damperStep = 0.001 ** (1 / (release * sampleRate));
    if (controls.cutoff !== undefined) {
      this.filter = new Sweep(sampleRate);
      this.filter.tune(controls.cutoff, 0.6 + (controls.resonance ?? 0) * 0.35);
    }
    if (controls.hcutoff !== undefined) {
      this.highpass = new Sweep(sampleRate);
      this.highpass.tune(controls.hcutoff, 0.7);
    }
    if (recipe.amp) {
      this.speaker = new Sweep(sampleRate);
      this.speaker.tune(recipe.amp.cutoff, 0.8);
    }
  }

  render(output: Float32Array): boolean {
    const { now, before, turn, shrink, levels, sampleRate, recipe, attack } = this;
    const { knockTone = 1, rotary, amp } = recipe;
    let energy = 0;
    for (let i = 0; i < BLOCK; i++) {
      const time = this.age + i / sampleRate;
      let value = 0;
      for (let k = 0; k < now.length; k++) {
        if (levels[k]! < 1e-6) continue;
        const next = turn[k]! * now[k]! - shrink[k]! * before[k]!;
        value += now[k]!;
        before[k] = now[k]!;
        now[k] = next;
      }
      if (rotary) value *= 1 - rotary.depth * (0.5 + 0.5 * Math.sin(time * rotary.rate * TAU));
      if (this.knock > 0.0001) {
        this.knockState += (this.random.bipolar() - this.knockState) * knockTone;
        // Dull knocks lose level in the filter, so they are made up here.
        value += (this.knockState * this.knock) / Math.sqrt(knockTone);
        this.knock *= 0.9965;
      }
      if (time > this.event.duration) this.damper *= this.damperStep;
      value *= this.damper * Math.min(1, time / attack);
      if (amp && this.speaker) {
        this.speaker.process(Math.tanh(value * amp.drive) * 0.3);
        value = this.speaker.low;
      }
      if (this.filter) {
        this.filter.process(value);
        value = this.filter.low;
      }
      if (this.highpass) {
        this.highpass.process(value);
        value = this.highpass.high;
      }
      energy = Math.max(energy, Math.abs(value));
      output[i]! += value;
    }
    for (let k = 0; k < levels.length; k++) levels[k]! *= this.blockDecay[k]!;
    this.age += BLOCK / sampleRate;
    return this.age < attack + 0.05 || (energy > 2e-5 && this.damper > 1e-3);
  }
}

/** Karplus-Strong plucked string. */
class StringVoice implements Voice {
  private line: Float32Array;
  private position = 0;
  private last = 0;
  private allpass = 0;
  private allpassInput = 0;
  private tuning: number;
  private age = 0;
  private loss: number;
  private smoothing: number;
  private damper = 1;
  private damperStep: number;
  private filter: Sweep | undefined;
  private highpass: Sweep | undefined;

  constructor(
    private sampleRate: number,
    private recipe: StringRecipe,
    private event: NoteEvent,
    random: Random,
  ) {
    const { frequency, controls } = event;
    this.smoothing = 0.5 * (1 - recipe.brightness * 0.75);
    // The averaging filter delays by `smoothing` samples; an all-pass takes up the fractional rest.
    const exact = sampleRate / frequency - this.smoothing;
    const whole = Math.max(2, Math.floor(exact - 0.3));
    const fraction = exact - whole;
    this.tuning = (1 - fraction) / (1 + fraction);
    this.line = new Float32Array(whole);
    let smooth = 0;
    const excitation = 0.12 + recipe.brightness * 0.75;
    for (let i = 0; i < whole; i++) {
      smooth += (random.bipolar() - smooth) * excitation;
      this.line[i] = smooth;
    }
    // A pluck near the bridge leaves out the harmonics that stand still at that point.
    const raw = this.line.slice();
    const pluckedAt = Math.max(1, Math.round(whole * PLUCK_POINT));
    for (let i = 0; i < whole; i++) this.line[i]! -= raw[(i + whole - pluckedAt) % whole]! * 0.5;
    // Remove the average so the string does not start with a thump, then even out the loudness.
    const mean = this.line.reduce((sum, value) => sum + value, 0) / whole;
    let peak = 0.001;
    for (let i = 0; i < whole; i++) {
      this.line[i]! -= mean;
      peak = Math.max(peak, Math.abs(this.line[i]!));
    }
    for (let i = 0; i < whole; i++) this.line[i]! *= 0.6 / peak;
    const seconds = (0.8 + recipe.sustain * 7) * clamp((220 / frequency) ** 0.6, 0.15, 1.6);
    this.loss = 0.001 ** (1 / (seconds * frequency));
    this.damperStep = 0.001 ** (1 / ((controls.release ?? 0.22) * sampleRate));
    if (controls.cutoff !== undefined) {
      this.filter = new Sweep(sampleRate);
      this.filter.tune(controls.cutoff, 0.6 + (controls.resonance ?? 0) * 0.35);
    }
    if (controls.hcutoff !== undefined) {
      this.highpass = new Sweep(sampleRate);
      this.highpass.tune(controls.hcutoff, 0.7);
    }
  }

  render(output: Float32Array): boolean {
    const { line, sampleRate, recipe } = this;
    let energy = 0;
    for (let i = 0; i < BLOCK; i++) {
      const current = line[this.position]!;
      const averaged = (current * (1 - this.smoothing) + this.last * this.smoothing) * this.loss;
      this.last = current;
      const tuned = this.tuning * averaged + this.allpassInput - this.tuning * this.allpass;
      this.allpassInput = averaged;
      this.allpass = tuned;
      line[this.position] = tuned;
      this.position = (this.position + 1) % line.length;
      if (this.age + i / sampleRate > this.event.duration) this.damper *= this.damperStep;
      let value = current * recipe.gain * this.damper;
      if (this.filter) {
        this.filter.process(value);
        value = this.filter.low;
      }
      if (this.highpass) {
        this.highpass.process(value);
        value = this.highpass.high;
      }
      energy = Math.max(energy, Math.abs(value));
      output[i]! += value;
    }
    this.age += BLOCK / sampleRate;
    return this.age < 0.05 || (energy > 2e-5 && this.damper > 1e-3);
  }
}

/** Metallic partials of the classic analogue hi-hat circuit. */
const HAT_RATIOS = [2, 3, 4.16, 5.43, 6.79, 8.21];

class DrumVoice implements Voice {
  private age = 0;
  private phase = 0;
  private phase2 = 0;
  private metal = new Float64Array(6);
  private noise: Sweep;
  private tone: Sweep;

  constructor(
    private sampleRate: number,
    private recipe: DrumRecipe,
    private event: NoteEvent,
    private random: Random,
  ) {
    this.noise = new Sweep(sampleRate);
    this.tone = new Sweep(sampleRate);
    const { controls } = event;
    this.noise.tune(recipe.pitch, recipe.drum === 'clap' ? 1.6 : 0.8);
    this.tone.tune(controls.cutoff ?? 18_000, 0.6 + (controls.resonance ?? 0) * 0.35);
  }

  render(output: Float32Array): boolean {
    const { recipe, sampleRate, random, noise } = this;
    const stretch =
      this.event.controls.decay === undefined ? 1 : clamp(this.event.controls.decay * 4, 0.1, 6);
    let length = 0.5;
    for (let i = 0; i < BLOCK; i++) {
      const time = this.age + i / sampleRate;
      const fade = (seconds: number) => Math.exp((-time / (seconds * stretch)) * 4);
      let value = 0;
      switch (recipe.drum) {
        case 'kick': {
          length = 0.55;
          const pitch = recipe.pitch * (1 + 3.6 * Math.exp(-time * 42) + 0.4 * Math.exp(-time * 9));
          this.phase = (this.phase + pitch / sampleRate) % 1;
          const click = random.bipolar() * Math.exp(-time * 700) * 0.18;
          value = Math.tanh(Math.sin(this.phase * TAU) * 1.5 * fade(0.42)) + click;
          break;
        }
        case 'tom': {
          length = 0.6;
          const pitch = recipe.pitch * (1 + 0.8 * Math.exp(-time * 22));
          this.phase = (this.phase + pitch / sampleRate) % 1;
          value = Math.sin(this.phase * TAU) * fade(0.45);
          break;
        }
        case 'snare': {
          length = 0.32;
          this.phase = (this.phase + (recipe.pitch * (1 + 0.6 * Math.exp(-time * 60))) / sampleRate) % 1;
          this.phase2 = (this.phase2 + (recipe.pitch * 1.78) / sampleRate) % 1;
          noise.process(random.bipolar());
          const body = Math.sin(this.phase * TAU) * 0.6 + Math.sin(this.phase2 * TAU) * 0.3;
          value = body * fade(0.12) + (noise.high + noise.band) * 0.55 * fade(0.22);
          break;
        }
        case 'rim': {
          length = 0.08;
          this.phase = (this.phase + recipe.pitch / sampleRate) % 1;
          this.phase2 = (this.phase2 + (recipe.pitch * 0.31) / sampleRate) % 1;
          value = (Math.sin(this.phase * TAU) + Math.sin(this.phase2 * TAU)) * 0.55 * fade(0.035);
          break;
        }
        case 'clap': {
          length = 0.32;
          noise.process(random.bipolar());
          const flutter = time < 0.033 ? Math.exp(-(time % 0.011) * 260) : Math.exp(-(time - 0.033) * 17);
          value = noise.band * 1.7 * flutter;
          break;
        }
        case 'hat':
        case 'openhat':
        case 'ride':
        case 'crash': {
          const seconds = { hat: 0.055, openhat: 0.36, ride: 0.85, crash: 1.5 }[recipe.drum];
          length = seconds * 1.4;
          let ring = 0;
          for (let k = 0; k < 6; k++) {
            this.metal[k] = (this.metal[k]! + (HAT_RATIOS[k]! * 205) / sampleRate) % 1;
            ring += this.metal[k]! < 0.5 ? 1 : -1;
          }
          const mix = recipe.drum === 'crash' ? 0.75 : recipe.drum === 'ride' ? 0.25 : 0.45;
          noise.process(random.bipolar() * mix * 1.4 + (ring / 6) * (1 - mix) * 1.4);
          value = noise.high * fade(seconds);
          if (recipe.drum === 'ride') value += Math.sin(time * 3150 * TAU) * 0.09 * fade(0.5);
          break;
        }
        case 'shaker': {
          length = 0.12;
          noise.process(random.bipolar());
          value = noise.high * Math.sin(clamp(time / 0.09, 0, 1) * Math.PI) ** 1.5;
          break;
        }
        case 'brush': {
          length = 0.3;
          noise.process(random.bipolar());
          value = noise.band * 1.3 * Math.min(1, time / 0.02) * fade(0.2);
          break;
        }
      }
      if (this.event.controls.cutoff !== undefined) {
        this.tone.process(value);
        value = this.tone.low;
      }
      output[i]! += value * recipe.gain;
    }
    this.age += BLOCK / sampleRate;
    return this.age < length * stretch;
  }
}

interface Playing {
  voice: Voice;
  event: NoteEvent;
  left: number;
  right: number;
}

export interface NoteSends {
  reverb: Float32Array;
  echo: Float32Array;
}

/** Plays the note events of one pattern layer. */
export class NotePlayer {
  private queue: NoteEvent[] = [];
  private chordTime = -1;
  private chordNote = 0;
  private playing: Playing[] = [];
  private scratch = new Float32Array(BLOCK);
  private random: Random;

  constructor(
    private sampleRate: number,
    seed: number,
    private onEcho: (time: number | undefined, feedback: number | undefined) => void,
  ) {
    this.random = new Random(seed);
  }

  schedule(event: NoteEvent): void {
    const { recipe } = resolveSound(event.sound);
    const strum = 'strum' in recipe ? (recipe.strum ?? 0) : 0;
    this.chordNote = event.time === this.chordTime ? this.chordNote + 1 : 0;
    this.chordTime = event.time;
    this.queue.push(
      strum && this.chordNote ? { ...event, time: event.time + strum * this.chordNote } : event,
    );
  }

  clearQueue(): void {
    this.queue = [];
  }

  /** `time` is the scene time at the start of this block. */
  render(time: number, left: Float32Array, right: Float32Array, sends: NoteSends): void {
    const blockEnd = time + BLOCK / this.sampleRate;
    let kept = 0;
    for (const event of this.queue) {
      if (event.time >= blockEnd) this.queue[kept++] = event;
      // A note more than a quarter second late (the tab was suspended) is dropped, not played in a clump.
      else if (event.time > time - 0.25) this.start(event);
    }
    this.queue.length = kept;

    let alive = 0;
    for (const playing of this.playing) {
      const { scratch } = this;
      scratch.fill(0);
      const continues = playing.voice.render(scratch);
      const { controls, gain } = playing.event;
      const drive = (controls.distort ?? 0) + (controls.shape ?? 0) * 3;
      const levels = controls.crush === undefined ? 0 : 2 ** clamp(controls.crush, 1, 16) / 2;
      const room = clamp(controls.room ?? 0, 0, 1);
      const echo = clamp(controls.delay ?? 0, 0, 1);
      for (let i = 0; i < BLOCK; i++) {
        let value = scratch[i]!;
        if (drive > 0) value = Math.tanh(value * (1 + drive * 4)) / (1 + drive * 0.4);
        if (levels > 0) value = Math.round(value * levels) / levels;
        value *= gain;
        left[i]! += value * playing.left;
        right[i]! += value * playing.right;
        sends.reverb[i]! += value * room;
        sends.echo[i]! += value * echo;
      }
      if (continues) this.playing[alive++] = playing;
    }
    this.playing.length = alive;
  }

  private start(event: NoteEvent): void {
    const { recipe } = resolveSound(event.sound);
    if (this.playing.length >= MAX_VOICES) this.playing.shift();
    if (event.controls.delay) this.onEcho(event.controls.delaytime, event.controls.delayfeedback);
    this.playing.push({
      voice: this.createVoice(recipe, event),
      event,
      left: Math.cos(((event.pan + 1) * Math.PI) / 4) * Math.SQRT2,
      right: Math.sin(((event.pan + 1) * Math.PI) / 4) * Math.SQRT2,
    });
  }

  private createVoice(recipe: ReturnType<typeof resolveSound>['recipe'], event: NoteEvent): Voice {
    switch (recipe.engine) {
      case 'osc':
        return new OscVoice(this.sampleRate, recipe, event, this.random);
      case 'modal':
        return new ModalVoice(this.sampleRate, recipe, event, this.random);
      case 'string':
        return new StringVoice(this.sampleRate, recipe, event, this.random);
      case 'drum':
        return new DrumVoice(this.sampleRate, recipe, event, this.random);
    }
  }
}
