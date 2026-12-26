import { findPreset } from '@tonestrata/core/presets';
import { type Layer, layerLabel, Scene } from '@tonestrata/core/scene';
import { decodeScene, encodeScene, MAX_PAYLOAD_CHARS, ShareError } from '@tonestrata/core/share';
import { useMemo, useSyncExternalStore } from 'react';
import * as z from 'zod';
import { ScenePlayer } from '../audio/player.ts';
import { freeTitle, replaceSaved, SavedLinks, sameScene } from './savedLinks.ts';
import { load, save } from './storage.ts';

const LAST_KEY = 'tonestrata.last';
const SAVED_KEY = 'tonestrata.saved';
/** Which saved scene the last one belongs to. */
const LAST_SAVED_KEY = 'tonestrata.lastSaved';
const SOUNDS_KEY = 'tonestrata.savedSounds';
const LETTER_KEYS_KEY = 'tonestrata.letterKeys';
const VOLUME_KEY = 'tonestrata.volume';
const CALIBRATION_KEY = 'tonestrata.calibration';
const HISTORY_LIMIT = 100;
/** Changes to one control within this time undo as one step. */
const MERGE_MS = 900;
const FLAT = Array<number>(10).fill(0);

export interface Notice {
  id: number;
  text: string;
  /** Offers to undo what the notice reports: the last scene change, or whatever this does. */
  undo?: boolean | (() => void);
}

interface StudioState {
  scene: Scene;
  past: Scene[];
  future: Scene[];
  /** Index of the layer being edited. */
  selected: number | undefined;
  solo: number[];
  volume: number;
  calibration: number[];
  saved: string[];
  /** Single sounds people kept, each a scene of one, so they use the same versioned format too. */
  savedSounds: string[];
  /** The scene came by a link and nobody has touched it yet. */
  guest: boolean;
  notice: Notice | undefined;
  /** Goes up when another scene arrives, so notes about the one before can go. */
  arrival: number;
  /** Goes up when another sound is opened, but not when the open one moves. */
  opening: number;
  /** What fills the middle. Not kept in the scene or on disk: a picture on another site loads only when asked for. */
  view: 'layers' | 'picture';
  /** Whether single letters work as shortcuts. */
  letterKeys: boolean;
}

const Saved = z.array(z.string());
const LastSaved = z.object({ scene: z.string(), saved: z.string() }).nullable();

/** How the open scene stands: not saved, saved and changed since, or saved as it is. */
export type SaveState = 'new' | 'changed' | 'saved';

class Studio {
  private listeners = new Set<() => void>();
  private lastKey = '';
  private lastChange = 0;
  private hashTimer: ReturnType<typeof setTimeout> | undefined;
  private noticeId = 0;
  private tooBig = false;
  private links = new SavedLinks();
  private state: StudioState;
  readonly player: ScenePlayer;

  constructor() {
    const { scene, notice, before, guest = false } = initialScene();
    this.state = {
      scene,
      // One step back from a scene that came by a link is the scene there was.
      past: before ? [before] : [],
      future: [],
      selected: undefined,
      solo: [],
      volume: load(VOLUME_KEY, z.coerce.number().min(0).max(1), 0.8),
      calibration: load(CALIBRATION_KEY, z.array(z.number()).length(10), FLAT),
      saved: load(SAVED_KEY, Saved, []),
      savedSounds: load(SOUNDS_KEY, Saved, []),
      guest,
      notice: notice ? { id: 0, text: notice } : undefined,
      arrival: 0,
      opening: 0,
      view: 'layers',
      letterKeys: load(LETTER_KEYS_KEY, z.boolean(), true),
    };
    for (const item of before ? [scene, before] : [scene])
      this.links.set(item, savedAs(item, this.state.saved));
    this.player = new ScenePlayer(scene);
    this.player.setListener({ volume: this.state.volume, calibration: this.state.calibration, solo: [] });
    addEventListener('hashchange', () => this.openHash());
    // Another tab saved or deleted a scene.
    addEventListener('storage', (event) => {
      if (event.key === SAVED_KEY) this.set({ saved: load(SAVED_KEY, Saved, []) });
      if (event.key === SOUNDS_KEY) this.set({ savedSounds: load(SOUNDS_KEY, Saved, []) });
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getState = (): StudioState => this.state;

  /** Changes the scene. Pass a `key` for controls that change continuously, so a drag is one undo step. */
  change(scene: Scene, key = ''): void {
    if (scene === this.state.scene) return;
    this.links.carry(this.state.scene, scene);
    const now = performance.now();
    const merge = key !== '' && key === this.lastKey && now - this.lastChange < MERGE_MS;
    this.lastKey = key;
    this.lastChange = now;
    const past = merge ? this.state.past : [...this.state.past, this.state.scene].slice(-HISTORY_LIMIT);
    this.show({ scene, past, future: [] });
    // Its Undo button would now undo this change instead.
    if (this.state.notice?.undo === true) this.set({ notice: undefined });
  }

  /** Another performance of the same scene. */
  newTake(): void {
    this.editScene({
      seed: Math.floor(Math.random() * 0xffffffff),
      take: 1 + Math.floor(Math.random() * 9999),
    });
  }

  /** Swaps in a different scene and says so, with a way back. `payload` is its own when it is a saved one. */
  open(scene: Scene, text?: string, payload?: string): void {
    this.lastKey = '';
    // A copy, because the same preset may be in the history as something that was saved.
    const opened = { ...scene };
    this.links.set(opened, payload);
    this.change(opened);
    this.set({ selected: undefined, arrival: this.state.arrival + 1, view: 'layers' });
    this.setSolo([]);
    this.player.restartSession();
    if (text) this.notify(text, true);
  }

  editScene(change: Partial<Scene>, key?: string): void {
    this.change({ ...this.state.scene, ...change }, key);
  }

  editLayer(index: number, change: Partial<Layer>, key?: string): void {
    const layers = this.state.scene.layers.map((layer, position) =>
      position === index ? ({ ...layer, ...change } as Layer) : layer,
    );
    this.editScene({ layers }, key && `${index}.${key}`);
  }

  /** `from` names the scene they came from, when several arrive at once. `at` is where the first goes: last if left out. */
  addLayers(added: readonly Layer[], from?: string, at = this.state.scene.layers.length): void {
    const room = 16 - this.state.scene.layers.length;
    if (room <= 0) {
      this.notify('A scene holds 16 sounds. Remove one to add another.');
      return;
    }
    const fitting = added.slice(0, room);
    this.editScene({ layers: this.state.scene.layers.toSpliced(at, 0, ...fitting) });
    // Not select(): the new sound may take the position of the open one, and is still another sound.
    this.set({ selected: at + fitting.length - 1, opening: this.state.opening + 1 });
    if (added.length > room) this.notify(`Added ${room} of ${added.length} sounds. A scene holds 16.`, true);
    else if (from) this.notify(`Added the sounds of ${from}`, true);
  }

  /** A copy of a part gets a number, because two parts of one name evolve as one. */
  duplicateLayer(index: number): void {
    const { layers } = this.state.scene;
    const layer = layers[index];
    if (!layer) return;
    const name = layer.name && freeName(layer.name.replace(/ \d+$/, ''), layers);
    this.addLayers([{ ...layer, name }], undefined, index + 1);
  }

  /** Opens a sound with its name ready to type over. */
  renameLayer(index: number): void {
    this.select(index);
    // The name is on the page only once the sound is open, in the panel or in a sheet that takes the focus first.
    setTimeout(() => {
      const field = document.querySelector<HTMLInputElement>('[data-layer-name]');
      field?.focus();
      field?.select();
    }, 80);
  }

  removeLayer(index: number): void {
    const { solo } = this.state;
    const { layers } = this.state.scene;
    this.editScene({ layers: layers.filter((_, position) => position !== index) });
    this.set({ selected: undefined });
    this.setSolo(solo.flatMap((at) => (at === index ? [] : [at > index ? at - 1 : at])));
    this.notify('Sound removed', true);
  }

  moveLayer(index: number, by: number): void {
    const layers = [...this.state.scene.layers];
    const target = index + by;
    const [layer] = layers.splice(index, 1);
    if (!layer || target < 0 || target > layers.length) return;
    layers.splice(target, 0, layer);
    const { solo } = this.state;
    this.editScene({ layers });
    this.setSolo(solo.map((at) => (at === index ? target : at === target ? index : at)));
    // Not select(): the same sound stays open, and so does the button that moved it.
    this.set({ selected: target });
  }

  select(selected: number | undefined): void {
    if (selected !== this.state.selected) this.set({ selected, opening: this.state.opening + 1 });
  }

  setView(view: StudioState['view']): void {
    this.set({ view });
  }

  setLetterKeys(letterKeys: boolean): void {
    this.set({ letterKeys });
    save(LETTER_KEYS_KEY, letterKeys);
  }

  /** Sets the sleep timer, counting from now. */
  setTimer(minutes: number): void {
    this.editScene({ session: { ...this.state.scene.session, minutes } }, 'minutes');
    if (minutes > 0) this.player.restartTimer();
  }

  setSolo(solo: number[]): void {
    this.set({ solo });
    this.player.setListener({ solo });
  }

  toggleSolo(index: number): void {
    const { solo } = this.state;
    this.setSolo(solo.includes(index) ? solo.filter((item) => item !== index) : [...solo, index]);
  }

  setVolume(volume: number): void {
    const value = Math.min(1, Math.max(0, volume));
    this.set({ volume: value });
    this.player.setListener({ volume: value });
    save(VOLUME_KEY, value);
  }

  setCalibration(calibration: number[]): void {
    this.set({ calibration });
    this.player.setListener({ calibration });
    save(CALIBRATION_KEY, calibration);
  }

  undo(): void {
    const past = [...this.state.past];
    const scene = past.pop();
    if (!scene) return;
    this.lastKey = '';
    this.show({ scene, past, future: [this.state.scene, ...this.state.future] });
    this.set({ notice: undefined, arrival: this.state.arrival + 1 });
  }

  redo(): void {
    const [scene, ...future] = this.state.future;
    if (!scene) return;
    this.lastKey = '';
    this.show({ scene, past: [...this.state.past, this.state.scene], future });
  }

  /** Saved scenes are share payloads, so they use the same versioned format as links. */
  saveScene(): void {
    const { scene } = this.state;
    // Read again: another tab may have saved since.
    const before = load(SAVED_KEY, Saved, []);
    const from = this.links.get(scene);
    if (from === undefined || !before.includes(from)) {
      this.addSaved(scene);
      return;
    }
    if (this.saveState() === 'saved') {
      this.notify(`${titleOf(scene)} is saved already`);
      return;
    }
    if (this.swapSaved(from, scene))
      this.notify(`Updated ${titleOf(scene)}`, this.undoSwap(from, scene, before));
  }

  /** Keeps the saved scene as it is, and saves the open one beside it. */
  saveCopy(): void {
    const taken = new Set(load(SAVED_KEY, Saved, []).flatMap((payload) => readSaved(payload)?.title ?? []));
    const title = freeTitle(this.state.scene.title, taken);
    // Its own object, so that the steps before still belong to the first one.
    const copy = { ...this.state.scene, title };
    this.links.set(copy, undefined);
    if (!this.addSaved(copy)) return;
    this.lastKey = '';
    this.change(copy);
  }

  /** Renames a saved scene, and the open one when it is the same. */
  renameSaved(payload: string, name: string): void {
    const title = name.trim();
    const scene = readSaved(payload);
    if (!scene || !title || title === scene.title) return;
    const before = load(SAVED_KEY, Saved, []);
    const isOpen = this.links.get(this.state.scene) === payload;
    const renamed = { ...scene, title };
    if (!this.swapSaved(payload, renamed)) return;
    if (isOpen) this.editScene({ title });
    this.notify(`Renamed to ${title}`, () => {
      this.undoSwap(payload, renamed, before)();
      if (isOpen && this.links.get(this.state.scene) === payload) this.editScene({ title: scene.title });
    });
  }

  saveState(): SaveState {
    const { scene, saved } = this.state;
    const payload = this.links.get(scene);
    if (payload === undefined || !saved.includes(payload)) return 'new';
    const kept = readSaved(payload);
    return kept && sameScene(kept, scene) ? 'saved' : 'changed';
  }

  /** The saved scene that is open, if one is. */
  openSaved(): string | undefined {
    return this.links.get(this.state.scene);
  }

  private addSaved(scene: Scene): boolean {
    const payload = this.payloadToSave(scene);
    if (!payload) return false;
    const saved = [payload, ...load(SAVED_KEY, Saved, []).filter((item) => item !== payload)];
    if (!this.putSaved(saved, () => this.links.assign(scene, payload))) return false;
    this.notify(`Saved ${titleOf(scene)} in this browser`);
    return true;
  }

  private swapSaved(from: string, scene: Scene): boolean {
    const to = this.payloadToSave(scene);
    if (!to) return false;
    const saved = replaceSaved(load(SAVED_KEY, Saved, []), from, to);
    return this.putSaved(saved, () => this.links.moved(from, to));
  }

  private undoSwap(from: string, scene: Scene, before: string[]): () => void {
    return () => {
      this.putSaved(before, () => this.links.moved(encodeScene(scene), from));
    };
  }

  private payloadToSave(scene: Scene): string | undefined {
    const payload = encodeScene(scene);
    if (payload.length <= MAX_PAYLOAD_CHARS) return payload;
    this.notify('This scene is too big to save here. Export it as a scene file instead.');
    return undefined;
  }

  /** `relink` runs once the browser has taken the list, and before anyone sees it. */
  private putSaved(saved: string[], relink?: () => void): boolean {
    if (!save(SAVED_KEY, saved)) {
      this.notify('This browser refused to save. Copy the link instead.');
      return false;
    }
    relink?.();
    this.set({ saved });
    this.rememberSaved(encodeScene(this.state.scene));
    return true;
  }

  /** So that the scene still belongs to its saved one after the page is loaded again. */
  private rememberSaved(scene: string): void {
    const saved = this.links.get(this.state.scene);
    save(LAST_SAVED_KEY, saved === undefined ? null : { scene, saved });
  }

  keepSound(layer: Layer): void {
    const payload = encodeScene(sceneOfSound(layer, this.state.scene));
    const savedSounds = [payload, ...load(SOUNDS_KEY, Saved, []).filter((item) => item !== payload)];
    if (payload.length > MAX_PAYLOAD_CHARS || !save(SOUNDS_KEY, savedSounds)) {
      this.notify('This browser refused to save. Copy the sound instead.');
      return;
    }
    this.set({ savedSounds });
    this.notify(`${layerLabel(layer)} is now with your saved sounds`);
  }

  removeKeptSound(payload: string): void {
    const before = load(SOUNDS_KEY, Saved, []);
    const put = (savedSounds: string[]) => {
      save(SOUNDS_KEY, savedSounds);
      this.set({ savedSounds });
    };
    put(before.filter((item) => item !== payload));
    this.notify('Deleted from this browser', () => put(before));
  }

  welcome(): void {
    if (this.state.guest) this.set({ guest: false });
  }

  removeSaved(payload: string): void {
    // Read again: another tab may have saved since.
    const before = load(SAVED_KEY, Saved, []);
    if (!this.putSaved(before.filter((item) => item !== payload))) return;
    this.notify('Deleted from this browser', () => this.putSaved(before));
  }

  notify(text: string, undo: Notice['undo'] = false): void {
    this.set({ notice: { id: ++this.noticeId, text, undo } });
  }

  dismissNotice(id: number): void {
    if (this.state.notice?.id === id) this.set({ notice: undefined });
  }

  private show(change: Pick<StudioState, 'scene' | 'past' | 'future'>): void {
    const count = change.scene.layers.length;
    const { selected, solo } = this.state;
    // Solo is kept by position, which undoing an added or removed sound would shift.
    if (count !== this.state.scene.layers.length && solo.length > 0) this.setSolo([]);
    this.set({
      ...change,
      guest: false,
      selected: selected !== undefined && selected < count ? selected : undefined,
    });
    this.player.setScene(change.scene);
    // Safari allows about 100 address changes in 30 seconds, so a drag waits until it settles.
    clearTimeout(this.hashTimer);
    this.hashTimer = setTimeout(() => {
      const payload = encodeScene(this.state.scene);
      const tooBig = payload.length > MAX_PAYLOAD_CHARS;
      if (tooBig && !this.tooBig)
        this.notify(
          'This scene is now too big for a link. Shorten its patterns, or export it as a scene file.',
        );
      this.tooBig = tooBig;
      // A link that will not open is worse than the last one that did.
      if (tooBig) return;
      const hash = `#s=${payload}`;
      history.replaceState(
        null,
        '',
        location.pathname.startsWith('/s/') || location.pathname.startsWith('/p/') ? `/${hash}` : hash,
      );
      save(LAST_KEY, payload);
      this.rememberSaved(payload);
    }, 400);
  }

  private openHash(): void {
    try {
      const scene = sceneFromHash(location.hash);
      if (scene) this.open(scene, `Opened ${scene.title}`);
    } catch (error) {
      this.notify(error instanceof ShareError ? error.message : 'This link could not be opened.');
    }
  }

  private set(change: Partial<StudioState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}

const titleOf = (scene: Scene) => scene.title || 'this scene';

/** One saved by a newer version cannot be read, and is left alone. */
export function readSaved(payload: string): Scene | undefined {
  try {
    return decodeScene(payload);
  } catch {
    return undefined;
  }
}

/** Which saved scene this one belonged to when the page was last open. */
function savedAs(scene: Scene, saved: readonly string[]): string | undefined {
  const payload = encodeScene(scene);
  const last = load(LAST_SAVED_KEY, LastSaved, null);
  if (last?.scene === payload) return last.saved;
  return saved.includes(payload) ? payload : undefined;
}

/** A name no other sound has: "Pattern", then "Pattern 2". */
export function freeName(name: string, layers: readonly Layer[]): string {
  const taken = new Set(layers.map(layerLabel));
  let free = name;
  for (let count = 2; taken.has(free); count++) free = `${name.slice(0, 56)} ${count}`;
  return free;
}

/** One sound as a scene of its own, in the key and tempo it was written for. */
export function sceneOfSound(layer: Layer, { root, scale, bpm }: Pick<Scene, 'root' | 'scale' | 'bpm'>) {
  return Scene.parse({
    title: layerLabel(layer),
    root,
    scale,
    bpm,
    layers: [{ ...layer, mute: false, rests: [] }],
  });
}

export function sceneFromHash(hash: string): Scene | undefined {
  const values = new URLSearchParams(hash.replace(/^#/, ''));
  const payload = values.get('s');
  if (payload) return decodeScene(payload);
  const preset = values.get('p');
  return preset ? sceneOfPreset(preset) : undefined;
}

function sceneOfPreset(id: string): Scene {
  const preset = findPreset(id);
  if (!preset) throw new ShareError('This link names a scene that does not exist.');
  return preset.scene;
}

interface Start {
  scene: Scene;
  notice?: string;
  /** What was open here before a link brought another scene. */
  before?: Scene;
  guest?: boolean;
}

function initialScene(): Start {
  const first = findPreset('winter-cabin')!.scene;
  let notice: string | undefined;
  try {
    const linked = sceneFromHash(location.hash) ?? sceneFromPath() ?? sceneFromLauncher();
    if (linked) {
      const last = lastScene();
      // Reloading the page is not another visit.
      const same = last && encodeScene(last) === encodeScene(linked);
      return same ? { scene: linked } : { scene: linked, before: last, guest: true };
    }
  } catch (error) {
    notice = error instanceof ShareError ? error.message : 'This link could not be opened.';
  }
  return { scene: lastScene() ?? first, notice };
}

function lastScene(): Scene | undefined {
  try {
    const last = load(LAST_KEY, z.string(), '');
    return last ? decodeScene(last) : undefined;
  } catch {
    // A scene saved by a newer version cannot be read; start fresh.
    return undefined;
  }
}

function sceneFromPath(): Scene | undefined {
  const [, kind, value = ''] = location.pathname.split('/');
  if (kind === 's') return decodeScene(value);
  return kind === 'p' ? sceneOfPreset(value) : undefined;
}

/** Telegram passes its `startapp` value here: a preset id, or a payload when it is short enough. */
function sceneFromLauncher(): Scene | undefined {
  const value =
    new URLSearchParams(location.search).get('tgWebAppStartParam') ??
    new URLSearchParams(location.hash.slice(1)).get('tgWebAppStartParam');
  if (!value) return undefined;
  return findPreset(value)?.scene ?? decodeScene(value);
}

export const studio = new Studio();

export function useStudio(): StudioState {
  return useSyncExternalStore(studio.subscribe, studio.getState);
}

export function useSaveState(): SaveState {
  const { scene, saved } = useStudio();
  return useMemo(() => studio.saveState(), [scene, saved]);
}

export function usePlayer() {
  return useSyncExternalStore(studio.player.subscribe, studio.player.getState);
}
