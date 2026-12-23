import type { FileStore } from './file-store.ts';

/** For tests, and for a server without a disk to write to. */
export class MemoryStore implements FileStore {
  private readonly files = new Map<string, Uint8Array>();
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  async read(key: string): Promise<Uint8Array | undefined> {
    const bytes = this.files.get(key);
    if (!bytes) return undefined;
    // A map keeps the order of insertion, so the first is always the one unused for longest.
    this.files.delete(key);
    this.files.set(key, bytes);
    return bytes;
  }

  async write(key: string, bytes: Uint8Array): Promise<void> {
    this.files.delete(key);
    this.files.set(key, bytes);
    let total = [...this.files.values()].reduce((sum, file) => sum + file.length, 0);
    for (const [oldest, file] of this.files) {
      if (total <= this.limit) break;
      this.files.delete(oldest);
      total -= file.length;
    }
  }
}
