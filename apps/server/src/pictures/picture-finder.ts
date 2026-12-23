import type { FoundPicture } from '@tonestrata/core/find-pictures';
import type { PictureKind } from '@tonestrata/core/scene';

/** Finds pictures that anyone may show, as long as the credit goes with them. */
export interface PictureFinder {
  /** `search` is subjects with commas between. */
  find(kind: PictureKind, search: string): Promise<FoundPicture[]>;
}
