import { linksFor } from '@tonestrata/core/exporters/embeds';
import type { Layer } from '@tonestrata/core/scene';
import { useEffect } from 'react';
import { freeName, sceneOfSound, studio } from './store.ts';

const TYPING = 'input:not([type=range]), textarea, select, [contenteditable]';
/** What pasting on the board takes: a link, a scene as JSON, or something that looks like Strudel code. */
const READABLE = /^\s*(?:https?:\/\/\S+\s*$|\{|\$\w*:|(?:s|n|note|sound|stack|chord|freq|cat)\()/;

/** A copied sound is a link that opens it on its own, so it can go to a friend as well as to another scene. */
export const linkToSound = (layer: Layer) =>
  linksFor(sceneOfSound(layer, studio.getState().scene), location.origin).studio;

export async function copySound(layer: Layer): Promise<void> {
  try {
    await navigator.clipboard.writeText(linkToSound(layer));
    studio.notify('Sound copied. Paste it into another scene, or send it to someone.');
  } catch {
    studio.notify('This browser refused to copy. Select the sound and press Ctrl+C.');
  }
}

/** One sound is added to the scene. A whole scene opens, and Undo goes back. */
export async function pasteText(text: string): Promise<void> {
  try {
    const { importText } = await import('@tonestrata/core/importers/index');
    const { scene, notes } = importText(text);
    if (scene.layers.length === 1) {
      const [layer] = scene.layers;
      const name = layer!.name && freeName(layer!.name, studio.getState().scene.layers);
      studio.addLayers([{ ...layer!, name }], scene.title);
    } else studio.open(scene, [`Opened ${scene.title}.`, ...notes].join(' '));
  } catch (error) {
    studio.notify(error instanceof Error ? error.message : 'This could not be pasted.');
  }
}

/** Ctrl+C copies the focused or open sound, and Ctrl+V takes what was copied, from this scene or any other. */
export function useSoundClipboard(): void {
  useEffect(() => {
    const busy = () =>
      document.activeElement?.matches(TYPING) ||
      document.querySelector('[role=dialog], [role=menu]') !== null;
    const copy = (event: ClipboardEvent) => {
      if (busy() || String(getSelection()) !== '') return;
      const { scene, selected } = studio.getState();
      const focused = document.activeElement?.getAttribute('data-sound');
      const layer = scene.layers[focused ? Number(focused) : (selected ?? -1)];
      if (!layer) return;
      event.clipboardData?.setData('text/plain', linkToSound(layer));
      event.preventDefault();
      studio.notify('Sound copied. Paste it into another scene, or send it to someone.');
    };
    const paste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (busy() || !READABLE.test(text)) return;
      event.preventDefault();
      void pasteText(text);
    };
    document.addEventListener('copy', copy);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('copy', copy);
      document.removeEventListener('paste', paste);
    };
  }, []);
}
