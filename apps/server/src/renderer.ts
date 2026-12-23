import type { ExportedFile, Format } from '@tonestrata/core/exporters/index';
import type { Imported } from '@tonestrata/core/importers/types';
import type { Scene } from '@tonestrata/core/scene';

export interface Jobs {
  export: {
    input: {
      scene: Scene;
      format: Format;
      seconds?: number;
      sampleRate: number;
      kbps?: number;
      loop?: boolean;
    };
    output: ExportedFile;
  };
  level: { input: { scene: Scene }; output: Scene };
  importText: { input: { text: string }; output: Imported };
  importFile: { input: { name: string; bytes: Uint8Array }; output: Imported };
}
export type JobName = keyof Jobs;

/**
 * Does the heavy work on scenes. Rejects with a `RequestError` when the scene is at fault, and a `BusyError` when
 * asking again later would help.
 */
export interface Renderer {
  run<Name extends JobName>(name: Name, input: Jobs[Name]['input']): Promise<Jobs[Name]['output']>;
  /** How many jobs wait for their turn. */
  waiting(): number;
  close(): Promise<void>;
}
