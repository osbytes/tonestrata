import { KEPT_PICTURE, layerLabel, Picture, type Scene } from './scene.ts';

export class PictureError extends Error {}

const VIDEO_FILE = /\.(mp4|m4v|webm|mov|ogv)$/i;

/** The scene with a picture from the web. What kind it is goes by the end of the address, unless told. */
export function withPicture(
  scene: Scene,
  address: string,
  { kind, description = '', credit = '', page = '' }: Partial<Omit<Picture, 'source'>> = {},
): Scene {
  const source = address.trim();
  const parsed = Picture.safeParse({
    kind: kind ?? (URL.canParse(source) && VIDEO_FILE.test(new URL(source).pathname) ? 'video' : 'image'),
    source,
    description: description.trim().slice(0, 300),
    credit: credit.trim().slice(0, 300),
    page,
  });
  if (!source || !parsed.success || KEPT_PICTURE.test(source))
    throw new PictureError('Give the address of an image or video, starting with https://.');
  return { ...scene, picture: parsed.data };
}

export function withoutPicture(scene: Scene): Scene {
  return { ...scene, picture: Picture.parse({}) };
}

/** Whether only the browser it was added in can show it. */
export function isKept({ source }: Picture): boolean {
  return KEPT_PICTURE.test(source);
}

/** A first request for a picture model, to be changed by hand. */
export function pictureIdea(scene: Scene): string {
  const sounds = scene.layers
    .filter((layer) => !layer.mute && layer.kind !== 'pattern' && layer.kind !== 'beat')
    .map((layer) => layerLabel(layer).toLowerCase());
  const about = scene.description || (sounds.length > 0 ? `A place with ${sounds.join(', ')}.` : '');
  return [`${scene.title}.`, about, 'Calm and atmospheric, with no text.'].filter(Boolean).join(' ');
}
