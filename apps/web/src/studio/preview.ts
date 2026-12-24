import type { Scene } from '@tonestrata/core/scene';
import { useSyncExternalStore } from 'react';
import { ScenePlayer } from '../audio/player.ts';
import { studio } from './store.ts';

/** Long enough to hear what something is. After that it was forgotten. */
const LISTEN_MS = 25_000;

/** Lets people hear a scene or a sound before they take it. What was playing waits, and comes back after. */
class Preview {
  private listeners = new Set<() => void>();
  private player: ScenePlayer | undefined;
  private playing: string | undefined;
  /** Whether the studio was playing when this began. */
  private interrupted = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    studio.player.subscribe(() => {
      const { status } = studio.player.getState();
      // Play was pressed in the studio, which wins.
      if (this.playing && (status === 'playing' || status === 'loading')) this.silence();
    });
    studio.subscribe(() => {
      if (this.playing) this.listen();
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getState = (): string | undefined => this.playing;

  toggle(id: string, scene: Scene): void {
    if (this.playing === id) this.stop();
    else this.start(id, scene);
  }

  /** `carryOn` plays the studio in any case, for when what was heard has just been taken into it. */
  stop(carryOn = false): void {
    if (!this.playing) return;
    const resume = carryOn || this.interrupted;
    this.silence();
    if (resume) void studio.player.play();
  }

  private start(id: string, scene: Scene): void {
    if (!this.playing) this.interrupted = studio.player.getState().status === 'playing';
    void studio.player.pause();
    // Its own timer and slow fade in are for a night, not for a taste.
    const taste = { ...scene, session: { ...scene.session, minutes: 0, fadeIn: 0, bell: '' } };
    if (this.player) this.player.setScene(taste);
    else this.player = new ScenePlayer(taste);
    this.listen();
    this.player.restartSession();
    void this.player.play();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.stop(), LISTEN_MS);
    this.set(id);
  }

  private listen(): void {
    const { volume, calibration } = studio.getState();
    this.player?.setListener({ volume, calibration });
  }

  private silence(): void {
    clearTimeout(this.timer);
    this.set(undefined);
    void this.player?.pause();
  }

  private set(playing: string | undefined): void {
    this.playing = playing;
    for (const listener of this.listeners) listener();
  }
}

export const preview = new Preview();

/** What is being listened to, by the name it was given. */
export const usePreview = (): string | undefined => useSyncExternalStore(preview.subscribe, preview.getState);
