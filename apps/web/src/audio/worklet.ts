import { Engine } from '@tonestrata/core/engine';
import type { Scene } from '@tonestrata/core/scene';
import type { Clock, Notes, Tick, ToWorklet } from './messages.ts';

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: unknown): void;

const TICKS_PER_SECOND = 20;

class TonestrataProcessor extends AudioWorkletProcessor {
  private engine: Engine;
  private speed: number;
  private patterns: MessagePort | undefined;
  private sinceTick = 0;

  constructor(options: { processorOptions: { scene: Scene } }) {
    super();
    const { scene } = options.processorOptions;
    this.engine = new Engine(sampleRate, scene);
    this.speed = scene.master.speed;
    this.port.onmessage = ({ data }: MessageEvent<ToWorklet>) => {
      switch (data.type) {
        case 'scene':
          this.engine.setScene(data.scene);
          this.speed = data.scene.master.speed;
          break;
        case 'listener':
          this.engine.setListener(data.settings);
          break;
        case 'restart-session':
          this.engine.restartSession();
          this.sendClock(true);
          break;
        case 'restart-timer':
          this.engine.restartTimer();
          break;
        case 'connect':
          this.patterns?.close();
          this.patterns = data.port;
          this.patterns.onmessage = ({ data: notes }: MessageEvent<Notes>) => this.engine.schedule(notes);
          this.sendClock();
          break;
      }
    };
  }

  process(_inputs: unknown, [output]: Float32Array[][]): boolean {
    const [left, right] = output ?? [];
    if (!left) return true;
    this.engine.process(left, right ?? new Float32Array(left.length));
    this.sinceTick += left.length;
    if (this.sinceTick >= sampleRate / TICKS_PER_SECOND) {
      this.sinceTick = 0;
      const tick: Tick = {
        type: 'tick',
        session: this.engine.getSessionTime(),
        bar: this.engine.getBar(),
        finished: this.engine.isFinished(),
        meters: this.engine.getMeters(),
      };
      this.port.postMessage(tick);
      this.sendClock();
    }
    return true;
  }

  private sendClock(restart = false): void {
    const clock: Clock = {
      time: this.engine.getTime(),
      speed: this.speed,
      bar: this.engine.getBar(),
      restart,
    };
    this.patterns?.postMessage(clock);
  }
}

registerProcessor('tonestrata', TonestrataProcessor);
