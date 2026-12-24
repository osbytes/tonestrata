import { BAND_HZ } from '../bands.ts';
import type { Drift, Layer, Scene } from '../scene.ts';
import { playsAt } from '../sections.ts';
import { evolveName, evolveSeed, wave } from '../strudel/evolve.ts';
import type { NoteEvent } from '../strudel/player.ts';
import { findVariant } from '../variants.ts';
import { Echo, Equalizer, Limiter, Reverb } from './effects.ts';
import { NoiseSource } from './noise.ts';
import { NotePlayer } from './notes.ts';
import { BLOCK, clamp, dbToGain, lerp, Pings, Random } from './primitives.ts';
import { createTexture, type TextureSource } from './textures.ts';
import { BeatSource, DroneSource } from './tones.ts';
import { TRIMS } from './trims.generated.ts';

type Source =
  | { kind: 'noise'; source: NoiseSource }
  | { kind: 'texture'; source: TextureSource }
  | { kind: 'drone'; source: DroneSource }
  | { kind: 'beat'; source: BeatSource }
  | { kind: 'pattern'; source: NotePlayer };

interface Channel {
  layer: Layer;
  /** What the source was built for. A different identity needs a new source. */
  identity: string;
  playing: Source;
  gain: number;
  /** Loudness for meters, 0 to 1. */
  meter: number;
  /** 0 while its section is over, 1 while it plays. Moves slowly, so an environment fades. */
  presence: number;
  /** Fading out after removal. */
  leaving: boolean;
}

/** What only this listener hears: never saved or shared. */
export interface ListenerSettings {
  volume: number;
  /** Hearing or headphone compensation, dB per octave band. */
  calibration: readonly number[];
  /** Layer indices to hear alone. Empty plays everything. */
  solo: readonly number[];
}

const DEFAULT_LISTENER: ListenerSettings = { volume: 1, calibration: Array(10).fill(0), solo: [] };

function identityOf(layer: Layer): string {
  return layer.kind === 'texture' ? trimKey(layer) : layer.kind;
}

/** Key into the loudness table for sources whose level depends only on their settings. */
export function trimKey(layer: Layer): string {
  switch (layer.kind) {
    case 'noise':
      return `noise:${layer.color}`;
    case 'texture': {
      const { id } = findVariant(layer.sound, layer.variant);
      return id ? `texture:${layer.sound}:${id}` : `texture:${layer.sound}`;
    }
    case 'drone':
      return `drone:${layer.timbre}`;
    case 'beat':
      return `beat:${layer.mode}`;
    case 'pattern':
      return 'pattern';
  }
}

/** Seconds between new directions when noise, textures and drones evolve. */
const EVOLVE_SECONDS = 24;
const EVOLVE_EVERY_BLOCKS = 64;
const SECTION_FADE_SECONDS = 2;

/** Room above unity, so a scene of quiet layers can still be brought up to a normal listening level. */
export const MASTER_MAKEUP = 3;

/**
 * The whole instrument: scene in, stereo samples out. It has no browser or Node dependencies, so the page, the
 * exporters and the server all make exactly the same sound.
 */
export class Engine {
  private channels: Channel[] = [];
  private drift!: Drift;
  private driftSteps = Number.POSITIVE_INFINITY;
  private scene!: Scene;
  private listener = DEFAULT_LISTENER;
  private reverb: Reverb;
  private echo: Echo;
  private eq: Equalizer;
  private calibration: Equalizer;
  private limiter: Limiter;
  private bell: Pings;
  private random = new Random(99);

  private busLeft = new Float32Array(BLOCK);
  private busRight = new Float32Array(BLOCK);
  private layerLeft = new Float32Array(BLOCK);
  private layerRight = new Float32Array(BLOCK);
  private reverbInput = new Float32Array(BLOCK);
  private echoInput = new Float32Array(BLOCK);

  /** Scene seconds since start, before tape speed. */
  private time = 0;
  /** The same moment in bars, which tempo changes do not disturb. */
  private bar = 0;
  private blocks = 0;
  private loopSeconds = Number.POSITIVE_INFINITY;
  /** Listener seconds since the session began. */
  private sessionTime = 0;
  private nextBell = Number.POSITIVE_INFINITY;
  private bellIndex = 0;
  private master = 0;
  private width = 1;
  private speed = 1;
  private finished = false;

  /** Fractional read position in the pre-tape block, and the samples before it. */
  private tapePosition = BLOCK;
  private previousLeft = 0;
  private previousRight = 0;
  private outLeft = new Float32Array(BLOCK);
  private outRight = new Float32Array(BLOCK);
  private outPosition = BLOCK;

  constructor(
    readonly sampleRate: number,
    scene: Scene,
  ) {
    this.reverb = new Reverb(sampleRate);
    this.echo = new Echo(sampleRate);
    this.eq = new Equalizer(sampleRate, BAND_HZ);
    this.calibration = new Equalizer(sampleRate, BAND_HZ);
    this.limiter = new Limiter(sampleRate);
    this.bell = new Pings(sampleRate, 12);
    this.setScene(scene);
    this.channels.forEach((channel, index) => {
      channel.presence = this.isPresent(channel.layer) ? 1 : 0;
      channel.gain = this.targetGain(channel, index);
    });
    this.master = MASTER_MAKEUP * this.scene.master.level ** 2;
    this.width = scene.master.width;
    this.speed = scene.master.speed;
  }

  /** Applies any change to the scene without restarting what already plays. */
  setScene(scene: Scene): void {
    const previousBell = this.scene?.session.bell;
    this.scene = scene;
    this.drift = scene.drift;
    this.finished = false;
    const available = this.channels.filter((channel) => !channel.leaving);
    const claimed = new Set<Channel>();
    const claim = (channel: Channel | undefined, layer: Layer): Channel | undefined => {
      if (!channel || claimed.has(channel) || channel.identity !== identityOf(layer)) return undefined;
      claimed.add(channel);
      return channel;
    };
    // A layer that kept its slot keeps its sound; the rest reuse any matching source that is left over.
    const sameSlot = scene.layers.map((layer, index) => claim(available[index], layer));
    const next = scene.layers.map((layer, index): Channel => {
      const spare = available.find(
        (channel) => !claimed.has(channel) && channel.identity === identityOf(layer),
      );
      const existing = sameSlot[index] ?? claim(spare, layer);
      if (existing) {
        this.updateSource(existing.playing, layer);
        existing.layer = layer;
        return existing;
      }
      const seed = (scene.seed + Math.imul(index + 1, 0x9e3779b1)) >>> 0;
      const playing = this.createSource(layer, seed);
      return { layer, identity: identityOf(layer), playing, gain: 0, meter: 0, presence: 1, leaving: false };
    });
    const leaving = this.channels.filter((channel) => !next.includes(channel));
    for (const channel of leaving) channel.leaving = true;
    this.channels = [...next, ...leaving];
    this.reverb.setSize(scene.master.space);
    this.eq.set(scene.master.eq);
    if (scene.session.bell !== previousBell) {
      this.bellIndex = 0;
      this.nextBell = this.sessionTime + this.bellGap();
    }
  }

  setListener(settings: Partial<ListenerSettings>): void {
    this.listener = { ...this.listener, ...settings };
    this.calibration.set(this.listener.calibration);
  }

  /**
   * Fits every slow change into a loop of this many scene seconds, so it ends where it began. `before` starts that
   * long ahead of the loop's first bar, to let the sound settle.
   */
  setLoop(seconds: number, before = 0): void {
    this.loopSeconds = seconds;
    this.time = before > 0 ? seconds * Math.ceil(before / seconds) - before : 0;
    this.bar = (this.time * this.scene.bpm) / 240;
    for (const channel of this.channels) channel.presence = this.isPresent(channel.layer) ? 1 : 0;
    const steps = Math.max(1, Math.round(seconds / this.drift.period));
    this.driftSteps = steps;
    this.drift = { ...this.drift, period: seconds / steps };
  }

  /** Restarts the sleep timer, the bell and the sections, not the sound. */
  restartSession(): void {
    this.bar = 0;
    this.sessionTime = this.scene.session.fadeIn;
    this.bellIndex = 0;
    this.nextBell = this.sessionTime + this.bellGap();
    this.finished = false;
  }

  /** Counts the sleep timer from now and leaves the music where it is. */
  restartTimer(): void {
    this.sessionTime = this.scene.session.fadeIn;
    this.nextBell = this.sessionTime + this.bellGap();
    this.finished = false;
  }

  schedule(events: readonly NoteEvent[]): void {
    for (const event of events) {
      const channel = this.channels[event.layer];
      if (channel?.playing.kind === 'pattern') channel.playing.source.schedule(event);
    }
  }

  /** Scene time up to which sound has been made: schedule notes ahead of this. */
  getTime(): number {
    return this.time;
  }

  getBar(): number {
    return this.bar;
  }

  getSessionTime(): number {
    return this.sessionTime;
  }

  /** True once the sleep timer has faded everything out. */
  isFinished(): boolean {
    return this.finished;
  }

  getMeters(): number[] {
    return this.scene.layers.map((_, index) => this.channels[index]?.meter ?? 0);
  }

  /** Fills any number of frames. */
  process(left: Float32Array, right: Float32Array): void {
    for (let i = 0; i < left.length; i++) {
      if (this.outPosition >= BLOCK) {
        this.renderOutputBlock();
        this.outPosition = 0;
      }
      left[i] = this.outLeft[this.outPosition]!;
      right[i] = this.outRight[this.outPosition]!;
      this.outPosition++;
    }
  }

  /** One block after tape speed, master chain and session fades. */
  private renderOutputBlock(): void {
    const { outLeft, outRight, scene, listener } = this;
    this.speed += (scene.master.speed - this.speed) * 0.02;
    if (Math.abs(this.speed - scene.master.speed) < 0.0005) this.speed = scene.master.speed;
    if (this.speed === 1 && this.tapePosition === BLOCK) {
      this.renderScene();
      outLeft.set(this.busLeft);
      outRight.set(this.busRight);
      this.previousLeft = this.busLeft[BLOCK - 1]!;
      this.previousRight = this.busRight[BLOCK - 1]!;
    } else {
      this.renderTape();
    }

    this.eq.process(outLeft, outRight);
    const targetMaster = MASTER_MAKEUP * scene.master.level ** 2;
    const targetWidth = scene.master.width;
    const session = this.sessionGain();
    this.sessionTime += BLOCK / this.sampleRate;
    const nextSession = this.sessionGain();
    this.ringBell(outLeft, outRight, session);
    for (let i = 0; i < BLOCK; i++) {
      this.master += (targetMaster - this.master) * 0.0008;
      this.width += (targetWidth - this.width) * 0.0008;
      const gain = this.master * lerp(session, nextSession, i / BLOCK);
      const middle = (outLeft[i]! + outRight[i]!) * 0.5 * gain;
      const side = (outLeft[i]! - outRight[i]!) * 0.5 * this.width * gain;
      outLeft[i] = middle + side;
      outRight[i] = middle - side;
    }
    this.calibration.process(outLeft, outRight);
    this.limiter.process(outLeft, outRight);
    if (listener.volume !== 1) {
      const volume = clamp(listener.volume, 0, 1) ** 2;
      for (let i = 0; i < BLOCK; i++) {
        outLeft[i]! *= volume;
        outRight[i]! *= volume;
      }
    }
  }

  /** Reads the scene faster or slower than it is made, like changing the speed of a tape. */
  private renderTape(): void {
    for (let i = 0; i < BLOCK; i++) {
      while (this.tapePosition >= BLOCK) {
        this.previousLeft = this.busLeft[BLOCK - 1]!;
        this.previousRight = this.busRight[BLOCK - 1]!;
        this.renderScene();
        this.tapePosition -= BLOCK;
      }
      const index = Math.floor(this.tapePosition);
      const fraction = this.tapePosition - index;
      const beforeLeft = index === 0 ? this.previousLeft : this.busLeft[index - 1]!;
      const beforeRight = index === 0 ? this.previousRight : this.busRight[index - 1]!;
      this.outLeft[i] = lerp(beforeLeft, this.busLeft[index]!, fraction);
      this.outRight[i] = lerp(beforeRight, this.busRight[index]!, fraction);
      this.tapePosition += this.speed;
    }
  }

  /** One block of all layers with their sends, into the bus. */
  private renderScene(): void {
    const { busLeft, busRight, layerLeft, layerRight, reverbInput, echoInput } = this;
    busLeft.fill(0);
    busRight.fill(0);
    reverbInput.fill(0);
    echoInput.fill(0);
    const seconds = BLOCK / this.sampleRate;
    const evolving = this.scene.evolve > 0 && this.blocks++ % EVOLVE_EVERY_BLOCKS === 0;

    this.channels.forEach((channel, index) => {
      const toward = this.isPresent(channel.layer) ? 1 : 0;
      if (channel.presence !== toward) {
        const step = seconds / SECTION_FADE_SECONDS;
        channel.presence = clamp(channel.presence + (toward > channel.presence ? step : -step), 0, 1);
      }
      if (evolving && !channel.leaving) this.evolveSource(channel, index);
      const target = this.targetGain(channel, index);
      if (target < 1e-6 && channel.gain < 1e-5 && channel.playing.kind !== 'pattern') {
        channel.gain = 0;
        channel.meter *= 0.9;
        return;
      }
      layerLeft.fill(0);
      layerRight.fill(0);
      const send = channel.layer.send;
      this.renderSource(channel.playing, layerLeft, layerRight);
      const angle = ((channel.layer.pan + 1) * Math.PI) / 4;
      const panLeft = Math.cos(angle) * Math.SQRT2;
      const panRight = Math.sin(angle) * Math.SQRT2;
      let peak = 0;
      for (let i = 0; i < BLOCK; i++) {
        channel.gain += (target - channel.gain) * 0.0009;
        const outLeft = layerLeft[i]! * channel.gain * panLeft;
        const outRight = layerRight[i]! * channel.gain * panRight;
        busLeft[i]! += outLeft;
        busRight[i]! += outRight;
        reverbInput[i]! += (outLeft + outRight) * 0.5 * send;
        peak = Math.max(peak, Math.abs(outLeft), Math.abs(outRight));
      }
      channel.meter = Math.max(channel.meter * 0.985, Math.min(1, peak * 2.2));
    });
    this.channels = this.channels.filter((channel) => !channel.leaving || channel.gain > 1e-4);
    this.echo.process(echoInput, busLeft, busRight);
    this.reverb.process(reverbInput, busLeft, busRight);
    this.time += seconds;
    this.bar += (seconds * this.scene.bpm) / 240;
  }

  private renderSource(playing: Source, left: Float32Array, right: Float32Array): void {
    const moving = this.drift.mode !== 'off';
    switch (playing.kind) {
      case 'noise':
        playing.source.render(
          left,
          right,
          moving ? this.drift.high - this.drift.low : 0,
          this.drift.period / 2,
        );
        break;
      case 'texture':
        playing.source.render(left, right);
        break;
      case 'drone':
        playing.source.render(left, right);
        break;
      case 'beat':
        playing.source.render(left, right, this.speed);
        break;
      case 'pattern':
        playing.source.render(this.time, left, right, { reverb: this.reverbInput, echo: this.echoInput });
        break;
    }
  }

  private targetGain(channel: Channel, index: number): number {
    const { layer } = channel;
    const silenced =
      channel.leaving || layer.mute || (this.listener.solo.length > 0 && !this.listener.solo.includes(index));
    if (silenced) return 0;
    const trim = TRIMS[trimKey(layer)] ?? 1;
    return (
      layer.level ** 2 *
      trim *
      this.driftGain(layer, index) *
      this.evolveGain(layer, index) *
      channel.presence ** 2
    );
  }

  /** Patterns are told by their notes when to stop, so that what still rings can ring out. */
  private isPresent(layer: Layer): boolean {
    return layer.kind === 'pattern' || playsAt(this.scene, layer, this.bar + 1e-6);
  }

  private evolveWave(index: number, what: string): number {
    const seed = evolveSeed(this.scene, `${evolveName(this.scene, index)} ${what}`);
    return wave(seed, this.time / EVOLVE_SECONDS, this.loopSeconds / EVOLVE_SECONDS) * 2 - 1;
  }

  private evolveGain(layer: Layer, index: number): number {
    const amount = this.scene.evolve * layer.evolve;
    if (amount === 0 || layer.kind === 'pattern' || layer.kind === 'beat') return 1;
    return 1 + amount * 0.4 * this.evolveWave(index, 'level');
  }

  /** Moves a source's own settings, as if someone were slowly turning its controls. */
  private evolveSource(channel: Channel, index: number): void {
    const { layer } = channel;
    const amount = this.scene.evolve * layer.evolve;
    if (amount === 0 || layer.kind === 'pattern' || layer.kind === 'beat') return;
    const tone = amount * 0.3 * this.evolveWave(index, 'tone');
    if (layer.kind === 'noise') {
      const bands = layer.bands.map((value, band) => clamp(value * (1 + (tone * (band - 4.5)) / 2.5), 0, 1));
      this.updateSource(channel.playing, { ...layer, bands });
      return;
    }
    const motion = clamp(layer.motion + amount * 0.3 * this.evolveWave(index, 'motion'), 0, 1);
    const moved = { tone: clamp(layer.tone + tone, 0, 1), motion };
    if (layer.kind === 'drone') this.updateSource(channel.playing, { ...layer, ...moved });
    else {
      const density = clamp(layer.density + amount * 0.35 * this.evolveWave(index, 'density'), 0, 1);
      this.updateSource(channel.playing, { ...layer, ...moved, density });
    }
  }

  /** Scene-wide automatic mixing: every layer moves between a low and a high level on its own path. */
  private driftGain(layer: Layer, index: number): number {
    const { mode, low, high, period } = this.drift;
    if (mode === 'off' || layer.drift === 0) return 1;
    const count = Math.max(1, this.scene.layers.length);
    const position = this.time / period;
    let amount: number;
    if (mode === 'soft' || mode === 'hard') {
      const step = Math.floor(position);
      const from = hash(this.scene.seed, index, step % this.driftSteps);
      const to = hash(this.scene.seed, index, (step + 1) % this.driftSteps);
      amount = lerp(from, to, smooth(position - step));
      if (mode === 'hard') amount = smooth(clamp((amount - 0.5) * 3 + 0.5, 0, 1));
    } else {
      // One, two or three layers take the lead, and the lead moves round the scene.
      const leads = Math.min(count, mode === 'solo' ? 1 : mode === 'duo' ? 2 : 3);
      amount = 0;
      for (let lead = 0; lead < leads; lead++) {
        const centre = (position + (lead * count) / leads) % count;
        const distance = Math.min(Math.abs(index - centre), count - Math.abs(index - centre));
        amount = Math.max(amount, smooth(clamp(1.1 - distance, 0, 1)));
      }
    }
    return lerp(1, lerp(low, high, amount), layer.drift);
  }

  private sessionGain(): number {
    const { fadeIn, fadeOut, minutes } = this.scene.session;
    const rise = fadeIn > 0 ? smooth(clamp(this.sessionTime / fadeIn, 0, 1)) : 1;
    if (minutes === 0) return rise;
    const left = minutes * 60 - this.sessionTime;
    if (left <= 0) {
      this.finished = true;
      return 0;
    }
    const length = Math.min(fadeOut, minutes * 60);
    return length > 0 ? rise * clamp(left / length, 0, 1) ** 1.5 : rise;
  }

  /** Seconds until the next bell, from "10", "5~15" or "25+5". */
  private bellGap(): number {
    const { bell } = this.scene.session;
    if (!bell) return Number.POSITIVE_INFINITY;
    const [first = 0, second = 0] = bell.split(/[~+]/).map(Number);
    const minutes = bell.includes('~')
      ? this.random.between(Math.min(first, second), Math.max(first, second))
      : bell.includes('+') && this.bellIndex % 2 === 1
        ? second
        : first;
    return Math.max(0.1, minutes) * 60;
  }

  private ringBell(left: Float32Array, right: Float32Array, session: number): void {
    if (this.sessionTime >= this.nextBell && session > 0) {
      this.bellIndex++;
      this.nextBell = this.sessionTime + this.bellGap();
      const level = 0.16 * dbToGain(this.bellIndex % 2 ? 0 : -1);
      for (const [ratio, amount, decay] of [
        [1, 1, 9],
        [2.71, 0.5, 5],
        [5.15, 0.22, 2.5],
      ] as const) {
        this.bell.strike(311 * ratio, level * amount, decay, -0.2, 1, 0.004);
        this.bell.strike(311 * ratio + 0.8, level * amount, decay, 0.2, 1, 0.004);
      }
    }
    this.bell.render(left, right);
  }

  private createSource(layer: Layer, seed: number): Source {
    const { sampleRate } = this;
    switch (layer.kind) {
      case 'noise':
        return { kind: 'noise', source: new NoiseSource(sampleRate, seed, layer) };
      case 'texture':
        return { kind: 'texture', source: createTexture(sampleRate, seed, layer, this.scene) };
      case 'drone':
        return { kind: 'drone', source: new DroneSource(sampleRate, seed, layer) };
      case 'beat':
        return { kind: 'beat', source: new BeatSource(sampleRate, layer) };
      case 'pattern':
        return {
          kind: 'pattern',
          source: new NotePlayer(sampleRate, seed, (time, feedback) => this.echo.set(time, feedback)),
        };
    }
  }

  private updateSource(playing: Source, layer: Layer): void {
    if (playing.kind === 'noise' && layer.kind === 'noise') playing.source.update(layer);
    else if (playing.kind === 'texture' && layer.kind === 'texture') playing.source.update(layer, this.scene);
    else if (playing.kind === 'drone' && layer.kind === 'drone') playing.source.update(layer);
    else if (playing.kind === 'beat' && layer.kind === 'beat') playing.source.update(layer);
  }
}

function smooth(value: number): number {
  return value * value * (3 - 2 * value);
}

function hash(seed: number, index: number, step: number): number {
  return new Random(seed ^ Math.imul(index + 1, 0x85ebca6b) ^ Math.imul(step + 7, 0xc2b2ae35)).next();
}
