import { zipSync } from 'fflate';

/** Several files as one download. Stored, not squeezed: audio and archives barely shrink. */
export function toZip(files: readonly { name: string; bytes: Uint8Array }[]): Uint8Array {
  return zipSync(Object.fromEntries(files.map(({ name, bytes }) => [name, bytes])), { level: 0 });
}
