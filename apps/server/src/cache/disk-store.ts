import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FileStore } from './file-store.ts';

export class DiskStore implements FileStore {
  private readonly folder: string;
  private readonly limit: number;
  private written = 0;

  /** `limit` is in bytes, and may be passed by a tenth between clean-ups. */
  constructor(folder: string, limit: number) {
    this.folder = folder;
    this.limit = limit;
  }

  async read(key: string): Promise<Uint8Array | undefined> {
    const path = join(this.folder, key);
    let bytes: Uint8Array;
    try {
      bytes = await readFile(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    const now = new Date();
    // Only decides what is removed first, so failing to note the time does no harm.
    await utimes(path, now, now).catch(() => undefined);
    return bytes;
  }

  async write(key: string, bytes: Uint8Array): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    const path = join(this.folder, key);
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, path);
    this.written += bytes.length;
    if (this.written > this.limit / 10) {
      this.written = 0;
      await this.trim();
    }
  }

  /** Removes the least recently used files until the rest fit. Only touches files this store named. */
  private async trim(): Promise<void> {
    const names = (await readdir(this.folder)).filter((name) => /^[0-9a-f]{64}$/.test(name));
    const files = await Promise.all(
      names.map(async (name) => {
        const path = join(this.folder, name);
        const { size, mtimeMs } = await stat(path);
        return { path, size, mtimeMs };
      }),
    );
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    let total = 0;
    for (const file of files) {
      total += file.size;
      if (total > this.limit) await rm(file.path, { force: true });
    }
  }
}
