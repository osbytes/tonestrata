import workletCode from 'inline:./worklet.ts';
import type { ListenerSettings } from '@tonestrata/core/engine';
import type { Scene } from '@tonestrata/core/scene';
import type { LayerProblem } from '@tonestrata/core/strudel/player';
import type { FromPatterns, Tick, ToPatterns, ToWorklet } from './messages.ts';

export type Status = 'idle' | 'loading' | 'playing' | 'paused' | 'failed';

export interface PlayerState {
  status: Status;
  /** Listener seconds since the session began. */
  session: number;
  /** Whole bars since the scene began. */
  bar: number;
  problems: LayerProblem[];
  warnings: LayerProblem[];
  error: string | undefined;
}

const PING_EVERY_MS = 1000;
/** A pattern thread that has not answered for this long is stuck on a pattern. */
const STUCK_AFTER_MS = 4000;
const FADE_SECONDS = 0.12;
/** How loud the scene stays while someone talks over it. */
const DUCKED = 0.3;
/** A browser that blocks sound never answers, so waiting longer than this means it is blocked. */
const BLOCKED_AFTER_MS = 1500;

/** Plays a scene. The studio and the embeddable player both use this one class. */
export class ScenePlayer {
  private context: AudioContext | undefined;
  private node: AudioWorkletNode | undefined;
  private output: GainNode | undefined;
  private worker: Worker | undefined;
  private starting: Promise<void> | undefined;
  private listeners = new Set<() => void>();
  private state: PlayerState = {
    status: 'idle',
    session: 0,
    bar: 0,
    problems: [],
    warnings: [],
    error: undefined,
  };
  private meters: number[] = [];
  private settings: Partial<ListenerSettings> = {};
  private finished = false;
  private ducked = false;
  private carrier: HTMLAudioElement | undefined;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private lastAnswer = 0;
  private messageId = 0;
  private patternCode: string | undefined;
  /** Code that hung its thread. It stays off until it is edited. */
  private banned = new Set<string>();

  constructor(private scene: Scene) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): PlayerState => this.state;

  /** Level of each layer from 0 to 1, updated about 20 times a second. */
  getMeters(): readonly number[] {
    return this.meters;
  }

  setScene(scene: Scene): void {
    if (scene === this.scene) return;
    this.scene = scene;
    this.toWorklet({ type: 'scene', scene });
    this.sendPatterns();
  }

  setListener(settings: Partial<ListenerSettings>): void {
    this.settings = { ...this.settings, ...settings };
    this.toWorklet({ type: 'listener', settings });
  }

  /** Steps back while someone is talking. */
  duck(ducked: boolean): void {
    if (ducked === this.ducked) return;
    this.ducked = ducked;
    if (this.state.status === 'playing') this.fadeTo(ducked ? DUCKED : 1);
  }

  /** Call from a click or key press: browsers only allow sound to start from one. */
  async play(): Promise<void> {
    if (this.state.status === 'playing' || this.state.status === 'loading') return;
    this.update({ status: 'loading', error: undefined });
    this.carry();
    try {
      this.starting ??= this.start();
      await this.starting;
      if (!this.context || !this.output) return;
      if (this.finished) this.restartSession();
      if (!(await this.wake(this.context))) {
        // Back to a Play button: pressing it is what lets the browser start.
        this.update({ status: 'idle' });
        this.carrier?.pause();
        return;
      }
      this.fadeTo(this.ducked ? DUCKED : 1);
      this.watch();
      this.update({ status: 'playing' });
    } catch (error) {
      this.discard();
      const reason = error instanceof Error ? error.message : String(error);
      this.update({ status: 'failed', error: `Sound could not start in this browser. ${reason}` });
    }
  }

  async pause(): Promise<void> {
    if (this.state.status !== 'playing' || !this.context) return;
    this.update({ status: 'paused' });
    this.carrier?.pause();
    clearInterval(this.watchdog);
    this.fadeTo(0);
    await new Promise((resolve) => setTimeout(resolve, FADE_SECONDS * 1000 + 40));
    // Play may have been pressed again during the fade.
    if (this.getState().status === 'paused') {
      await this.context.suspend();
      this.meters = this.meters.map(() => 0);
      this.update({});
    }
  }

  /**
   * Phones show lock-screen controls, and send headphone buttons, only to a page with a playing media element, which
   * the engine is not. So a silent one plays along.
   */
  private carry(): void {
    this.carrier ??= Object.assign(new Audio(silence()), { loop: true });
    // Without it only the lock-screen controls are missing.
    this.carrier.play().catch(() => undefined);
  }

  private async wake(context: AudioContext): Promise<boolean> {
    const waited = new Promise((resolve) => setTimeout(resolve, BLOCKED_AFTER_MS));
    await Promise.race([context.resume(), waited]);
    return context.state === 'running';
  }

  toggle(): Promise<void> {
    return this.state.status === 'playing' ? this.pause() : this.play();
  }

  /** Counts the sleep timer from now. */
  restartTimer(): void {
    this.finished = false;
    this.toWorklet({ type: 'restart-timer' });
    this.update({ session: 0 });
  }

  restartSession(): void {
    this.finished = false;
    this.toWorklet({ type: 'restart-session' });
    this.update({ session: 0, bar: 0 });
  }

  async destroy(): Promise<void> {
    clearInterval(this.watchdog);
    this.worker?.terminate();
    this.worker = undefined;
    this.listeners.clear();
    this.carrier?.pause();
    await this.context?.close();
    this.context = undefined;
  }

  /** Lets go of an engine that broke, so that Play builds a new one. */
  private discard(): void {
    this.carrier?.pause();
    clearInterval(this.watchdog);
    this.worker?.terminate();
    void this.context?.close();
    this.worker = undefined;
    this.context = undefined;
    this.node = undefined;
    this.output = undefined;
    this.starting = undefined;
  }

  private async start(): Promise<void> {
    // Lets sound play with the ring switch on silent, and with the screen off, on iPhones.
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (audioSession) audioSession.type = 'playback';
    const context = new AudioContext({ latencyHint: 'playback' });
    this.context = context;
    // Safari counts a press only until the first wait, so ask before loading anything.
    void context.resume();
    // A phone call or another app can take the sound away. Show that, and wait for Play.
    context.addEventListener('statechange', () => {
      if (context.state !== 'running' && context.state !== 'closed' && this.state.status === 'playing')
        void this.pause();
    });
    if (!context.audioWorklet) throw new Error('It needs a secure page (https).');
    await Promise.all([addModule(context, workletCode), this.needsPatterns() && this.loadPatternCode()]);
    this.node = new AudioWorkletNode(context, 'tonestrata', {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { scene: this.scene },
    });
    this.node.onprocessorerror = () => {
      this.discard();
      this.update({ status: 'failed', error: 'The sound engine stopped. Press play to start it again.' });
    };
    this.node.port.onmessage = ({ data }: MessageEvent<Tick>) => this.onTick(data);
    this.output = new GainNode(context, { gain: 0 });
    this.node.connect(this.output).connect(context.destination);
    this.toWorklet({ type: 'listener', settings: this.settings });
    this.sendPatterns();
  }

  private onTick(tick: Tick): void {
    this.meters = tick.meters;
    if (tick.finished && !this.finished) {
      this.finished = true;
      void this.pause();
    }
    const bar = Math.floor(tick.bar);
    if (Math.floor(tick.session) !== Math.floor(this.state.session) || bar !== this.state.bar)
      this.update({ session: tick.session, bar });
  }

  private fadeTo(level: number): void {
    if (!this.context || !this.output) return;
    const { gain } = this.output;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(level, now + FADE_SECONDS);
  }

  /** Only scenes with patterns pay for the pattern thread. */
  private sendPatterns(): void {
    if (!this.node) return;
    if (!this.needsPatterns()) {
      this.worker?.terminate();
      this.worker = undefined;
      if (this.state.problems.length > 0 || this.state.warnings.length > 0)
        this.update({ problems: [], warnings: [] });
      return;
    }
    if (!this.patternCode) {
      this.loadPatternCode().then(
        () => this.sendPatterns(),
        () => this.update({ error: 'The pattern player could not be loaded. Check your connection.' }),
      );
      return;
    }
    if (!this.worker) {
      this.worker = createWorker(this.patternCode);
      this.worker.onmessage = ({ data }: MessageEvent<FromPatterns>) => this.onPatterns(data);
      const { port1, port2 } = new MessageChannel();
      this.worker.postMessage({ type: 'connect', port: port1 } satisfies ToPatterns, [port1]);
      this.node.port.postMessage({ type: 'connect', port: port2 } satisfies ToWorklet, [port2]);
    }
    this.lastAnswer = performance.now();
    const layers = this.scene.layers.map((layer) =>
      layer.kind === 'pattern' && this.banned.has(layer.code) ? { ...layer, code: 'silence' } : layer,
    );
    this.worker.postMessage({
      type: 'scene',
      scene: { ...this.scene, layers },
      id: ++this.messageId,
    } satisfies ToPatterns);
  }

  private needsPatterns(): boolean {
    return this.scene.layers.some((layer) => layer.kind === 'pattern');
  }

  /** Strudel is most of the player's size, so the studio fetches it only when a scene has a pattern. */
  private async loadPatternCode(): Promise<void> {
    this.patternCode ??= (await import('inline:./patterns.worker.ts')).default;
  }

  private onPatterns(message: FromPatterns): void {
    this.lastAnswer = performance.now();
    if (message.type !== 'ready') return;
    const stopped = this.scene.layers.flatMap((layer, index): LayerProblem[] =>
      layer.kind === 'pattern' && this.banned.has(layer.code)
        ? [
            {
              layer: index,
              message:
                'This pattern takes too long to work out, so it was stopped. Make it simpler to hear it.',
            },
          ]
        : [],
    );
    this.update({ problems: [...message.problems, ...stopped], warnings: message.warnings });
  }

  private watch(): void {
    clearInterval(this.watchdog);
    this.lastAnswer = performance.now();
    let lastCheck = performance.now();
    this.watchdog = setInterval(() => {
      const now = performance.now();
      // A gap here means this page was asleep, not the pattern thread.
      const asleep = now - lastCheck > PING_EVERY_MS * 3;
      lastCheck = now;
      if (!this.worker) return;
      if (asleep) this.lastAnswer = now;
      if (now - this.lastAnswer > STUCK_AFTER_MS) this.replaceStuckWorker();
      else this.worker.postMessage({ type: 'ping', id: ++this.messageId } satisfies ToPatterns);
    }, PING_EVERY_MS);
  }

  private replaceStuckWorker(): void {
    this.worker?.terminate();
    this.worker = undefined;
    // The newest pattern is the likeliest cause, but any could be, so all of them stop until edited.
    for (const layer of this.scene.layers) if (layer.kind === 'pattern') this.banned.add(layer.code);
    this.sendPatterns();
  }

  private toWorklet(message: ToWorklet): void {
    this.node?.port.postMessage(message);
  }

  private update(change: Partial<PlayerState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}

/** Ten seconds of nothing as a WAV file. Chrome shows no controls for anything under five. */
function silence(): string {
  const rate = 8000;
  const length = rate * 10;
  const file = new DataView(new ArrayBuffer(44 + length));
  const write = (at: number, text: string) =>
    [...text].forEach((letter, index) => {
      file.setUint8(at + index, letter.charCodeAt(0));
    });
  write(0, 'RIFF');
  file.setUint32(4, 36 + length, true);
  write(8, 'WAVEfmt ');
  file.setUint32(16, 16, true);
  file.setUint16(20, 1, true);
  file.setUint16(22, 1, true);
  file.setUint32(24, rate, true);
  file.setUint32(28, rate, true);
  file.setUint16(32, 1, true);
  file.setUint16(34, 8, true);
  write(36, 'data');
  file.setUint32(40, length, true);
  new Uint8Array(file.buffer, 44).fill(128);
  return URL.createObjectURL(new Blob([file.buffer], { type: 'audio/wav' }));
}

async function addModule(context: AudioContext, code: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  try {
    await context.audioWorklet.addModule(url);
  } catch {
    // Chrome refuses blob addresses on a page opened from disk, which is how an exported web page is used.
    await context.audioWorklet.addModule(`data:text/javascript;charset=utf-8,${encodeURIComponent(code)}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function createWorker(code: string): Worker {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const worker = new Worker(url);
  // The worker has read the script by the time it first answers.
  worker.addEventListener('message', () => URL.revokeObjectURL(url), { once: true });
  return worker;
}
