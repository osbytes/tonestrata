import { createHash } from 'node:crypto';
import type { Log } from '../observe/log.ts';
import type { Meters } from '../observe/meters.ts';
import type { FileStore } from './file-store.ts';

/** Makes each file once: from the store when it is there, and two requests at the same time share one render. */
export class RenderCache {
  private readonly pending = new Map<string, Promise<Uint8Array>>();
  private readonly store: FileStore;
  private readonly log: Log;
  private readonly meters: Meters;

  constructor(store: FileStore, log: Log, meters: Meters) {
    this.store = store;
    this.log = log;
    this.meters = meters;
  }

  /** `kind` and `parts` together name the file. */
  get(
    kind: string,
    parts: readonly (string | number)[],
    make: () => Promise<Uint8Array>,
  ): Promise<Uint8Array> {
    const key = createHash('sha256')
      .update(JSON.stringify([kind, ...parts]))
      .digest('hex');
    const running = this.pending.get(key);
    if (running) {
      this.meters.cacheReads.add(1, { kind, result: 'shared' });
      return running;
    }
    const result = this.readOrMake(kind, key, make).finally(() => this.pending.delete(key));
    this.pending.set(key, result);
    return result;
  }

  private async readOrMake(kind: string, key: string, make: () => Promise<Uint8Array>): Promise<Uint8Array> {
    // A full, slow or missing store should not stop the file from being served.
    const kept = await this.store.read(key).catch((err) => {
      this.log.warn({ err, kind }, 'cache read failed');
      return undefined;
    });
    this.meters.cacheReads.add(1, { kind, result: kept ? 'hit' : 'miss' });
    if (kept) return kept;
    const bytes = await make();
    await this.store.write(key, bytes).catch((err) => this.log.warn({ err, kind }, 'cache write failed'));
    return bytes;
  }
}
