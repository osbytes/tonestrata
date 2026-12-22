import type { Scene } from '../scene.ts';

export interface Imported {
  scene: Scene;
  /** What was approximated or left out, in plain words. */
  notes: string[];
}

export class ImportError extends Error {}
