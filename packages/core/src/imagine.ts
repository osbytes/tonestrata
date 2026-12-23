import type { experimental_generateVideo, ImageModel } from 'ai';
import { addressOf, explain, ModelError, type ModelSettings, PROVIDERS, quietFetch } from './models.ts';
import type { PictureKind } from './scene.ts';

export interface MadePicture {
  bytes: Uint8Array;
  /** Such as `image/png`. */
  mime: string;
}

type VideoModel = Parameters<typeof experimental_generateVideo>[0]['model'];

const SHAPE = '16:9';

async function imageModel(settings: ModelSettings): Promise<ImageModel> {
  const { provider, model } = settings;
  const options = { baseURL: addressOf(settings), apiKey: settings.apiKey, fetch: quietFetch };
  switch (provider) {
    case 'openai':
      return (await import('@ai-sdk/openai')).createOpenAI(options).image(model);
    case 'google':
      return (await import('@ai-sdk/google')).createGoogle(options).image(model);
    case 'xai':
      return (await import('@ai-sdk/xai')).createXai(options).image(model);
    case 'openrouter':
      return (await import('@openrouter/ai-sdk-provider')).createOpenRouter(options).imageModel(model);
    case 'gateway':
      return (await import('ai'))
        .createGateway({ apiKey: settings.apiKey, fetch: quietFetch })
        .imageModel(model);
    case 'together':
    case 'compatible':
      if (!options.baseURL) throw new ModelError('Set the address of your model server first.');
      return (await import('@ai-sdk/openai-compatible'))
        .createOpenAICompatible({ ...options, name: provider })
        .imageModel(model);
    default:
      throw new ModelError(`${PROVIDERS[provider].title} does not make images.`);
  }
}

async function videoModel(settings: ModelSettings): Promise<VideoModel> {
  const { provider, model } = settings;
  const options = { baseURL: addressOf(settings), apiKey: settings.apiKey, fetch: quietFetch };
  switch (provider) {
    case 'google':
      return (await import('@ai-sdk/google')).createGoogle(options).video(model);
    case 'xai':
      return (await import('@ai-sdk/xai')).createXai(options).video(model);
    case 'openrouter':
      return (await import('@openrouter/ai-sdk-provider')).createOpenRouter(options).videoModel(model);
    case 'gateway':
      return (await import('ai'))
        .createGateway({ apiKey: settings.apiKey, fetch: quietFetch })
        .videoModel(model);
    default:
      throw new ModelError(`${PROVIDERS[provider].title} does not make videos.`);
  }
}

/** Asks a model for one picture, wide like a screen. A video can take minutes. */
export async function imagine(
  kind: PictureKind,
  prompt: string,
  settings: ModelSettings,
  { signal }: { signal?: AbortSignal } = {},
): Promise<MadePicture> {
  const { title, local } = PROVIDERS[settings.provider];
  const ai = await import('ai');
  try {
    if (kind === 'video') {
      const { video } = await ai.experimental_generateVideo({
        model: await videoModel(settings),
        prompt,
        aspectRatio: SHAPE,
        abortSignal: signal,
        // Each try may be charged for.
        maxRetries: 0,
      });
      return { bytes: video.uint8Array, mime: video.mediaType };
    }
    const { image } = await ai.generateImage({
      model: await imageModel(settings),
      prompt,
      // OpenAI takes a size and no shape. Other servers disagree on sizes, so they choose for themselves.
      ...(settings.provider === 'openai'
        ? { size: '1536x1024' as const }
        : ['together', 'compatible'].includes(settings.provider)
          ? {}
          : { aspectRatio: SHAPE }),
      abortSignal: signal,
      maxRetries: 0,
    });
    return { bytes: image.uint8Array, mime: image.mediaType };
  } catch (error) {
    if (error instanceof ModelError || signal?.aborted) throw error;
    if (ai.NoImageGeneratedError.isInstance(error) || ai.NoVideoGeneratedError.isInstance(error))
      throw new ModelError(`${title} made nothing. It may have refused the request: try other words.`, {
        cause: error,
      });
    if (ai.DownloadError.isInstance(error))
      throw new ModelError(`${title} made the ${kind}, but it could not be fetched from here.`, {
        cause: error,
      });
    throw explain(error, settings.model, title, local);
  }
}
