import type { FoundPicture } from '@tonestrata/core/find-pictures';
import { PictureError } from '@tonestrata/core/picture';
import type { PictureKind } from '@tonestrata/core/scene';
import type { PictureFinder } from './picture-finder.ts';

/** Finds one picture for each subject, and remembers what it was asked. */
export class FakePictures implements PictureFinder {
  readonly searches: string[] = [];

  async find(kind: PictureKind, search: string): Promise<FoundPicture[]> {
    this.searches.push(search);
    const subjects = search.split(',').filter((subject) => subject.trim());
    if (subjects.length === 0) throw new PictureError('Say what to look for.');
    return subjects.map((subject, index) => ({
      kind,
      source: `https://pictures.test/${index}.${kind === 'video' ? 'webm' : 'jpg'}`,
      preview: `https://pictures.test/${index}-small.jpg`,
      description: subject.trim(),
      credit: 'Somebody, CC BY 4.0',
      page: `https://pictures.test/${index}`,
    }));
  }
}
