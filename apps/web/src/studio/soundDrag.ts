import type { Layer } from '@tonestrata/core/scene';
import { type DragEvent, type RefObject, useState } from 'react';
import { studio } from './store.ts';

export interface Carried {
  layers: readonly Layer[];
  /** The scene they come from, when they are a whole scene's. */
  from?: string;
}

/** Its own type, so that a text field does not take the drop as text. */
const TYPE = 'application/x-tonestrata-sounds';
/** Kept here because a browser hides what is dragged until it is dropped. */
let carried: Carried | undefined;

export const carriesSounds = () => carried !== undefined;

/** Makes a library item draggable onto the board. */
export function dragSource(sounds: Carried) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      carried = sounds;
      event.dataTransfer.effectAllowed = 'copy';
      // Firefox starts no drag without data.
      event.dataTransfer.setData(TYPE, '');
    },
    onDragEnd: () => {
      carried = undefined;
    },
  };
}

interface Gap {
  /** The position the sounds would take. */
  at: number;
  /** Where that is, in pixels from the top of the list. */
  top: number;
}

/** Takes library items dropped on the board. `list` holds one element per sound, top to bottom; an empty board has none. */
export function useSoundDrop(list?: RefObject<HTMLElement | null>) {
  const [gap, setGap] = useState<Gap>();
  const onDragOver = (event: DragEvent) => {
    if (!carried) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    const next = gapAt(list?.current, event.clientY);
    setGap((before) => (before?.at === next.at && before.top === next.top ? before : next));
  };
  const onDragLeave = (event: DragEvent) => {
    // Moving on to something inside the board is not leaving it.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setGap(undefined);
  };
  const onDrop = (event: DragEvent) => {
    setGap(undefined);
    if (!carried) return;
    event.preventDefault();
    studio.addLayers(carried.layers, carried.from, gapAt(list?.current, event.clientY).at);
    // The item may be gone from the page by now, and then its drag never ends.
    carried = undefined;
  };
  return { gap, handlers: { onDragOver, onDragLeave, onDrop } };
}

function gapAt(list: HTMLElement | null | undefined, y: number): Gap {
  const rows = [...(list?.children ?? [])] as HTMLElement[];
  const below = rows.findIndex((row) => {
    const { top, height } = row.getBoundingClientRect();
    return y < top + height / 2;
  });
  const at = below === -1 ? rows.length : below;
  return { at, top: rows[at]?.offsetTop ?? list?.offsetHeight ?? 0 };
}
