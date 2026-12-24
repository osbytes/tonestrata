import type { Drift } from '@tonestrata/core/scene';
import { useEffect } from 'react';
import { studio, usePlayer, useStudio } from './store.ts';
import { shuffleScene } from './Transport.tsx';

const EDITABLE = 'input:not([type=range]):not([type=radio]), textarea, select, [contenteditable]';

/** `onHelp` shows the list of shortcuts, `onCommands` the command menu. */
export function useShortcuts(onHelp: () => void, onCommands: () => void): void {
  useEffect(() => {
    let driftMode: Drift['mode'] = 'soft';
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : undefined;
      // Works while typing too, as people expect of it, but not on top of another dialog.
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'k' &&
        !document.querySelector('[role=dialog]')
      ) {
        event.preventDefault();
        onCommands();
        return;
      }
      if (
        target?.matches(EDITABLE) ||
        event.altKey ||
        document.querySelector('[role=dialog], [role=listbox], [role=menu]')
      )
        return;
      const { scene, selected, volume, letterKeys, view } = studio.getState();
      const key = event.key.toLowerCase();
      const focused = target?.getAttribute('data-sound');
      const active = focused ? Number(focused) : selected;
      if (event.ctrlKey || event.metaKey) {
        if (key === 'z') event.shiftKey ? studio.redo() : studio.undo();
        else if (key === 'y') studio.redo();
        else if (key === 's') studio.saveScene();
        else if (key === 'd' && active !== undefined) studio.duplicateLayer(active);
        else return;
        event.preventDefault();
        return;
      }
      const layer = selected === undefined ? undefined : scene.layers[selected];
      if (event.key === 'F2') {
        if (active === undefined) return;
        studio.renameLayer(active);
      } else if (event.key === ' ') {
        // Space on a focused button should press that button.
        if (target?.closest('button, a')) return;
        void studio.player.toggle();
      } else if (!letterKeys) return;
      else if (key === '/') document.getElementById('prompt')?.focus();
      else if (key === '?') onHelp();
      else if (key === 'r') shuffleScene();
      else if (key === 'j') studio.setVolume(volume - 0.05);
      else if (key === 'k') studio.setVolume(volume + 0.05);
      else if (key === 'v') studio.setView(view === 'picture' ? 'layers' : 'picture');
      else if (key === 'd') {
        const { mode } = scene.drift;
        studio.editScene({ drift: { ...scene.drift, mode: mode === 'off' ? driftMode : 'off' } });
        // Pressing it again brings back the kind of drift there was.
        if (mode !== 'off') driftMode = mode;
      } else if (key === 'm' && layer) studio.editLayer(selected!, { mute: !layer.mute });
      else if (key === 's' && layer) studio.toggleSolo(selected!);
      else if (/^[1-9]$/.test(event.key) && scene.layers[Number(event.key) - 1])
        studio.select(Number(event.key) - 1);
      else return;
      event.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onHelp, onCommands]);
}

/** Lock-screen and headphone controls. */
export function useMediaSession(): void {
  const { scene } = useStudio();
  const { status } = usePlayer();
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: scene.title,
      artist: 'Tonestrata',
      artwork: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
    });
  }, [scene.title]);
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = status === 'playing' ? 'playing' : 'paused';
    navigator.mediaSession.setActionHandler('play', () => void studio.player.play());
    navigator.mediaSession.setActionHandler('pause', () => void studio.player.pause());
  }, [status]);
}
