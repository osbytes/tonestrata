import { type FoundPicture, findPictures } from '@tonestrata/core/find-pictures';
import { withoutPicture, withPicture } from '@tonestrata/core/picture';
import type { PictureKind } from '@tonestrata/core/scene';
import { useSyncExternalStore } from 'react';
import { imagineWithAi } from './ai.ts';
import { type KeptPicture, keepPicture } from './pictures.ts';
import { studio } from './store.ts';

const MAX_BYTES = 200 * 1024 * 1024;

export function showPicture({ id, kind, description }: KeptPicture): void {
  studio.editScene({ picture: { kind, source: id, description, credit: '', page: '' } });
  studio.setView('picture');
}

const PROBE_MS = 20_000;

/** Whether an address holds something this browser can show as an image or as a video. */
function loads(kind: PictureKind, address: string): Promise<boolean> {
  return new Promise((resolve) => {
    const element = kind === 'video' ? document.createElement('video') : new Image();
    const timer = setTimeout(() => finish(false), PROBE_MS);
    const finish = (loaded: boolean) => {
      clearTimeout(timer);
      element.onerror = null;
      element.removeAttribute('src');
      resolve(loaded);
    };
    element.addEventListener(kind === 'video' ? 'loadedmetadata' : 'load', () => finish(true), {
      once: true,
    });
    element.onerror = () => finish(false);
    if (element instanceof HTMLImageElement) element.referrerPolicy = 'no-referrer';
    element.src = address;
  });
}

/** Shows a picture from the web, after checking that it loads and what it is. */
export async function showPictureAt(address: string): Promise<void> {
  const { source, kind } = withPicture(studio.getState().scene, address).picture;
  const other: PictureKind = kind === 'image' ? 'video' : 'image';
  const found = (await loads(kind, source)) ? kind : (await loads(other, source)) ? other : undefined;
  if (!found) throw new Error('No image or video loaded from this address. Its site may not allow it.');
  studio.change(withPicture(studio.getState().scene, source, { kind: found }));
  studio.setView('picture');
}

/** Shows one that was found, with its credit. */
export function showFound(found: FoundPicture): void {
  studio.change(withPicture(studio.getState().scene, found.source, found));
  studio.setView('picture');
}

const searches = new Map<string, Promise<FoundPicture[]>>();

/** Asks once for each search while the page is open: the libraries answer for free, and not endlessly. */
export function findOnce(kind: PictureKind, search: string): Promise<FoundPicture[]> {
  const name = `${kind}:${search}`;
  const earlier = searches.get(name);
  if (earlier) return earlier;
  const asked = findPictures(kind, search);
  searches.set(name, asked);
  asked.catch(() => searches.delete(name));
  return asked;
}

export function removePicture(): void {
  studio.change(withoutPicture(studio.getState().scene));
  studio.notify('Picture removed', true);
}

export function isPictureFile(file: Blob): boolean {
  return /^(image|video)\//.test(file.type);
}

async function keep(file: Blob, description: string): Promise<KeptPicture> {
  try {
    return await keepPicture(file, file.type.startsWith('video/') ? 'video' : 'image', description);
  } catch (cause) {
    throw new Error('This browser refused to keep the file. It may be out of space.', { cause });
  }
}

export async function addPictureFile(file: File): Promise<void> {
  if (!isPictureFile(file)) throw new Error('Choose an image or a video.');
  if (file.size > MAX_BYTES) throw new Error('This file is over 200 MB. Choose a smaller one.');
  showPicture(await keep(file, file.name.replace(/\.\w+$/, '').slice(0, 300)));
}

/** What a model is making. Outside the dialog, so closing that does not lose something already paid for. */
export type Making =
  { status: 'idle' } | { status: 'working'; kind: PictureKind } | { status: 'failed'; problem: string };

let making: Making = { status: 'idle' };
let working: AbortController | undefined;
const listeners = new Set<() => void>();

function set(next: Making): void {
  making = next;
  for (const listener of listeners) listener();
}

export function useMaking(): Making {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => making,
  );
}

export function stopMaking(): void {
  working?.abort();
  working = undefined;
  set({ status: 'idle' });
}

/** True once the picture is made and in view. */
export async function makePicture(kind: PictureKind, prompt: string): Promise<boolean> {
  stopMaking();
  const controller = new AbortController();
  working = controller;
  const { arrival } = studio.getState();
  set({ status: 'working', kind });
  try {
    const { bytes, mime } = await imagineWithAi(kind, prompt, controller.signal);
    if (controller.signal.aborted) return false;
    const kept = await keep(new Blob([Uint8Array.from(bytes)], { type: mime }), prompt.slice(0, 300));
    if (controller.signal.aborted) return false;
    set({ status: 'idle' });
    // A video takes minutes, and by then another scene may be open.
    if (studio.getState().arrival !== arrival) {
      studio.notify(`Your ${kind} is ready. It is with the pictures kept in this browser.`);
      return false;
    }
    showPicture(kept);
    return true;
  } catch (error) {
    if (controller.signal.aborted) return false;
    const problem = error instanceof Error ? error.message : 'The model did not answer.';
    set({ status: 'failed', problem });
    studio.notify(problem);
    return false;
  }
}
