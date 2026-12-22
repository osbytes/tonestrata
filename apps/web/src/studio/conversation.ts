import { type Change, changesBetween } from '@tonestrata/core/compose/changes';
import { type Composition, compose } from '@tonestrata/core/compose/compose';
import { layerLabel, Scene } from '@tonestrata/core/scene';
import { useSyncExternalStore } from 'react';
import { composeWithAi, getAi, NotReadyError } from './ai.ts';
import { studio } from './store.ts';
import { levelInWorker } from './tools.ts';

/** One request and what came of it. */
export interface Turn {
  id: number;
  request: string;
  status: 'working' | 'done' | 'failed';
  /** Spoken in a live conversation. */
  live?: boolean;
  before: Scene;
  after?: Scene;
  mode?: Composition['mode'];
  changes: Change[];
  /** What the model said, or what the player did. */
  reply?: string;
  notes: string[];
  ignored: string[];
  problem?: string;
  /** The problem can be solved in the settings. */
  needsSetup?: boolean;
}

const KEPT_TURNS = 60;
let turns: Turn[] = [];
let nextId = 1;
let working: AbortController | undefined;
const listeners = new Set<() => void>();

function set(next: Turn[]): void {
  turns = next.slice(-KEPT_TURNS);
  for (const listener of listeners) listener();
}
const edit = (id: number, change: Partial<Turn>) =>
  set(turns.map((turn) => (turn.id === id ? { ...turn, ...change } : turn)));

export function useConversation(): Turn[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => turns,
  );
}

export function clearConversation(): void {
  cancel();
  set([]);
}

export function cancel(): void {
  working?.abort();
  working = undefined;
  set(turns.filter((turn) => turn.status !== 'working'));
}

/** Requests about the player instead of the scene. Matched whole, so "stop after 20 minutes" is not one. */
const COMMANDS: readonly (readonly [RegExp, () => string])[] = [
  [
    /^(?:undo|go back|take (?:that|it) back|put (?:that|it) back|never ?mind)(?: that| it)?$/,
    () => {
      if (studio.getState().past.length === 0) return 'There is nothing to undo.';
      studio.undo();
      return 'Undone.';
    },
  ],
  [
    /^(?:i )?(?:(?:don't|do not|dont|didn't) like (?:it|that|this)|hate (?:it|that|this))$|^(?:no|nope|nah|not (?:that|like that)|that's (?:worse|bad|awful|terrible|not it|wrong)|worse)$/,
    () => {
      if (studio.getState().past.length === 0) return 'What should be different?';
      studio.undo();
      return 'Undone. What should be different?';
    },
  ],
  [
    /^(?:start (?:over|again|fresh)|clear (?:it|this|everything|all)|new scene|reset(?: it| everything)?|from scratch)$/,
    () => {
      studio.open(Scene.parse({}));
      return 'Everything is cleared. Name a place, a mood, a sound or a kind of music.';
    },
  ],
  [
    /^(?:help|what can (?:you do|i say|i ask(?: for)?)|how does this work|what do i (?:do|say|type))$/,
    () =>
      'Name a place, a mood or a kind of music, such as “rainy cafe” or “ii-V-I in Bb”. Then say what bothers you or what to change: “too boomy”, “add owls”, “up a fifth”, “drums -3 dB”.',
  ],
  [
    /^redo(?: that| it)?$/,
    () => {
      if (studio.getState().future.length === 0) return 'There is nothing to redo.';
      studio.redo();
      return 'Done again.';
    },
  ],
  [
    /^(?:play|start|go|resume|unpause)(?: it| playing)?$/,
    () => {
      void studio.player.play();
      return 'Playing.';
    },
  ],
  [
    /^(?:stop|pause|quiet|silence|shush)(?: it| playing)?$/,
    () => {
      void studio.player.pause();
      return 'Paused.';
    },
  ],
  [
    /^save(?: it| this| that)?(?: scene)?$/,
    () => {
      studio.saveScene();
      return 'Saved in this browser.';
    },
  ],
  [
    /^(?:new take|another take|play it differently)$/,
    () => {
      studio.newTake();
      return 'The same scene, played another way.';
    },
  ],
];

const plain = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/^(?:please|ok|okay|now)[, ]+/, '')
    .replace(/[\s.!?]+$/, '');

/** Fills in what "more of that" and "them" mean, which the built-in composer cannot know. */
function withContext(text: string): string {
  const last = turns.findLast((turn) => turn.status === 'done' && turn.after);
  if (!last) return text;
  if (
    /^(?:a (?:bit|little|lot) |even )?more(?: of (?:that|the same))?$|^(?:and )?again$|^keep going$/.test(
      plain(text),
    )
  )
    return last.request;
  const about = last.changes.filter(({ kind, what }) => kind !== 'removed' && what !== 'Overall tone');
  if (about.length === 0 || last.mode === 'new') return text;
  const names = about.map(({ what }) => `the ${what.toLowerCase()}`).join(' and ');
  return text.replace(/\b(?:them|those|that one|that sound)\b/i, names);
}

/** Changes the scene, or makes one, from what someone typed or said. */
export async function say(text: string, options: { keepScene?: Scene } = {}): Promise<void> {
  const request = text.trim().slice(0, 600);
  if (!request) return;
  cancel();
  const id = nextId++;
  const before = options.keepScene ?? studio.getState().scene;
  const turn: Turn = { id, request, status: 'working', before, changes: [], notes: [], ignored: [] };

  const command = COMMANDS.find(([pattern]) => pattern.test(plain(request)));
  if (command) {
    set([...turns, { ...turn, status: 'done', reply: command[1]() }]);
    return;
  }

  // Must start inside the click or key press that sent this, or the browser refuses.
  if (studio.player.getState().status === 'idle') void studio.player.play();
  const controller = new AbortController();
  working = controller;
  const { signal } = controller;
  const earlier = turns.filter((other) => other.after).map((other) => other.request);
  set([...turns, turn]);
  try {
    const usesModel = getAi().mode !== 'off' && !options.keepScene;
    const result = usesModel
      ? { ignored: [], ...(await composeWithAi(request, before, { earlier: earlier.slice(-8), signal })) }
      : {
          reply: undefined,
          ...compose(options.keepScene ? `add ${request}` : withContext(request), before),
        };
    // An edit keeps the level the person chose; a new scene gets one measured for it.
    const after = result.mode === 'new' ? await levelInWorker(result.scene, { signal }) : result.scene;
    if (signal.aborted) return;
    const notes = [...result.notes];
    if (!options.keepScene && studio.getState().scene !== before)
      notes.push('This replaced the changes you made while waiting. Undo brings them back.');
    if (result.mode === 'new') studio.open(after);
    else studio.change(after);
    edit(id, {
      status: 'done',
      after,
      mode: result.mode,
      changes: changesBetween(before, after),
      notes,
      ignored: result.ignored,
      ...(result.reply && { reply: result.reply }),
    });
  } catch (error) {
    if (signal.aborted) return;
    edit(id, {
      status: 'failed',
      problem: error instanceof Error ? error.message : 'This could not be composed.',
      needsSetup: error instanceof NotReadyError || getAi().mode === 'model',
    });
  } finally {
    if (working === controller) working = undefined;
  }
}

/** Notes a change that a live conversation made. */
export function record(
  request: string,
  before: Scene,
  after: Scene,
  mode: Composition['mode'],
  changes: Change[],
) {
  set([
    ...turns,
    {
      id: nextId++,
      request,
      status: 'done',
      live: true,
      before,
      after,
      mode,
      changes,
      notes: [],
      ignored: [],
    },
  ]);
}

/** Goes to one side of a turn: how the scene was before it, or after. */
export function goTo(scene: Scene): void {
  const { past, future } = studio.getState();
  if (past.at(-1) === scene) studio.undo();
  else if (future[0] === scene) studio.redo();
  else studio.change(scene);
}

export const soundsOf = (scene: Scene) => scene.layers.map(layerLabel).join(', ');
