/** Keeps finished files under a key, up to a size. It may forget any of them: everything here can be made again. */
export interface FileStore {
  read(key: string): Promise<Uint8Array | undefined>;
  write(key: string, bytes: Uint8Array): Promise<void>;
}
