import { type FoundPicture, findPictures } from '@tonestrata/core/find-pictures';
import type { PictureKind } from '@tonestrata/core/scene';
import type { PictureFinder } from './picture-finder.ts';

/** Wikimedia Commons and Openverse, which need no account. */
export class OpenPictures implements PictureFinder {
  private readonly ask: typeof fetch;

  constructor(ask: typeof fetch = fetch) {
    this.ask = ask;
  }

  find(kind: PictureKind, search: string): Promise<FoundPicture[]> {
    return findPictures(kind, search, {
      // Wikimedia turns away programs that do not name themselves.
      ask: (address, init) =>
        this.ask(address, { ...init, headers: { 'user-agent': 'soundscape-picture-finder/1.0' } }),
    });
  }
}
