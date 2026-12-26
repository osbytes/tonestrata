import type { Scene } from '@tonestrata/core/scene';
import { tidyScene } from '@tonestrata/core/share';

/**
 * Remembers which saved scene each scene was opened from or saved as. Saved scenes are known by their payload, which
 * changes when they are updated or renamed, and every step of the history has to follow.
 */
export class SavedLinks {
  private links = new WeakMap<Scene, { payload: string | undefined }>();
  private known = new Set<{ payload: string | undefined }>();

  set(scene: Scene, payload: string | undefined): void {
    const link = { payload };
    this.links.set(scene, link);
    if (payload) this.known.add(link);
  }

  /** An edited scene still belongs to what it was before the edit. */
  carry(from: Scene, to: Scene): void {
    const link = this.links.get(from);
    if (link && !this.links.has(to)) this.links.set(to, link);
  }

  /** The scene has been saved for the first time, and so have the steps that led to it. */
  assign(scene: Scene, payload: string): void {
    const link = this.links.get(scene);
    if (!link) {
      this.set(scene, payload);
      return;
    }
    link.payload = payload;
    this.known.add(link);
  }

  get(scene: Scene): string | undefined {
    return this.links.get(scene)?.payload;
  }

  moved(from: string, to: string): void {
    for (const link of this.known) if (link.payload === from) link.payload = to;
  }
}

/** Swaps one saved scene for another in its place. No payload may be in the list twice. */
export function replaceSaved(saved: readonly string[], from: string, to: string): string[] {
  return saved.flatMap((item) => (item === from ? [to] : item === to ? [] : [item]));
}

/** Whether two scenes would be saved as the same thing. */
export function sameScene(one: Scene, other: Scene): boolean {
  return one === other || JSON.stringify(tidyScene(one)) === JSON.stringify(tidyScene(other));
}

const MAX_TITLE_CHARS = 80;

/** The title, with a number when another saved scene has it already: "Attic", then "Attic 2". */
export function freeTitle(title: string, taken: ReadonlySet<string>): string {
  if (!taken.has(title)) return title;
  const base = title.replace(/ \d+$/, '');
  for (let count = 2; ; count++) {
    const free = `${base.slice(0, MAX_TITLE_CHARS - 1 - String(count).length)} ${count}`;
    if (!taken.has(free)) return free;
  }
}
