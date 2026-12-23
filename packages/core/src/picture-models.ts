import type { ProviderId } from './models.ts';
import type { PictureKind } from './scene.ts';

/** Who can make pictures with the person's own key, and a model to start with where one is known. */
export const PICTURE_MODELS = {
  image: {
    openai: 'gpt-image-2.6-flare',
    google: 'gemini-3.1-flash-image-preview',
    xai: 'grok-imagine-image',
    openrouter: '',
    gateway: '',
    together: '',
    compatible: '',
  },
  video: {
    google: 'veo-3.1-fast-generate-preview',
    xai: 'grok-imagine-video',
    openrouter: '',
    gateway: '',
  },
} as const satisfies Record<PictureKind, Partial<Record<ProviderId, string>>>;

export const PICTURE_PROVIDERS: Record<PictureKind, readonly ProviderId[]> = {
  image: Object.keys(PICTURE_MODELS.image) as ProviderId[],
  video: Object.keys(PICTURE_MODELS.video) as ProviderId[],
};

export function usualPictureModel(kind: PictureKind, provider: ProviderId): string {
  return (PICTURE_MODELS[kind] as Partial<Record<ProviderId, string>>)[provider] ?? '';
}
