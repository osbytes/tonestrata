import type { ListenerSettings } from '@tonestrata/core/engine';
import type { Scene } from '@tonestrata/core/scene';
import type { LayerProblem, NoteEvent } from '@tonestrata/core/strudel/player';

/** Page to audio thread. */
export type ToWorklet =
  | { type: 'scene'; scene: Scene }
  | { type: 'listener'; settings: Partial<ListenerSettings> }
  | { type: 'restart-session' }
  | { type: 'restart-timer' }
  | { type: 'connect'; port: MessagePort };

/** Audio thread to page. */
export interface Tick {
  type: 'tick';
  session: number;
  /** Bars since the scene began. */
  bar: number;
  finished: boolean;
  meters: number[];
}

/** Audio thread to pattern thread, over their own port so a busy page cannot delay notes. */
export interface Clock {
  time: number;
  speed: number;
  /** Bars since the scene began. */
  bar: number;
  /** Set once when the scene starts over. */
  restart?: boolean;
}
export type Notes = NoteEvent[];

/** Page to pattern thread. */
export type ToPatterns =
  | { type: 'scene'; scene: Scene; id: number }
  | { type: 'connect'; port: MessagePort }
  | { type: 'ping'; id: number };

/** Pattern thread to page. */
export type FromPatterns =
  | { type: 'ready'; id: number; problems: LayerProblem[]; warnings: LayerProblem[] }
  | { type: 'pong'; id: number };
