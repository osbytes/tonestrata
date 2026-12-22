import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Files made from links, kept on disk up to a size. Two requests for the same file share one render. */
export class FileCache {
  private readonly pending = new Map<string, Promise<Uint8Array>>();
  private written = 0;
  private readonly folder: string;
  private readonly limit: number;

  constructor(folder: string, limit: number) {
    this.folder = folder;
    this.limit = limit;
  }

  get(parts: readonly (string | number)[], make: () => Promise<Uint8Array>): Promise<Uint8Array> {
    const key = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
    const running = this.pending.get(key);
    if (running) return running;
    const result = this.readOrMake(join(this.folder, key), make).finally(() => this.pending.delete(key));
    this.pending.set(key, result);
    return result;
  }

  private async readOrMake(path: string, make: () => Promise<Uint8Array>): Promise<Uint8Array> {
    try {
      const bytes = await readFile(path);
      const now = new Date();
      await utimes(path, now, now).catch(() => undefined);
      return bytes;
    } catch {
      const bytes = await make();
      // A full or read-only disk should not stop the file from being served.
      await this.write(path, bytes).catch((error) => console.error('cache write failed:', error));
      return bytes;
    }
  }

  private async write(path: string, bytes: Uint8Array): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, path);
    this.written += bytes.length;
    if (this.written > this.limit / 10) {
      this.written = 0;
      await this.trim();
    }
  }

  /** Removes the least recently used files until the rest fit. Only touches files this cache named. */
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
