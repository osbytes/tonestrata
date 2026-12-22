import { studio } from './store.ts';

/** Removes a sound and keeps the keyboard's place: on the sound that takes its position, or on the button to add one. */
export function removeSound(index: number): void {
  studio.removeLayer(index);
  requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const sounds = document.querySelectorAll<HTMLElement>('[data-sound]');
    const next =
      sounds[Math.min(index, sounds.length - 1)] ?? document.querySelector<HTMLElement>('[data-add-sound]');
    next?.focus();
  });
}
