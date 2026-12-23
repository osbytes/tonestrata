import { composeWithModel, type ModelComposition } from '@tonestrata/core/llm';
import type { ModelSettings } from '@tonestrata/core/models';
import type { Scene } from '@tonestrata/core/scene';

/** A language model that writes scenes. */
export interface SceneModel {
  readonly provider: string;
  readonly name: string;
  compose(
    text: string,
    options: { current?: Scene; earlier?: string[]; signal?: AbortSignal },
  ): Promise<ModelComposition & { ignored?: string[] }>;
}

export function sceneModelFrom(settings: ModelSettings): SceneModel {
  return {
    provider: settings.provider,
    name: settings.model,
    compose: (text, options) => composeWithModel(text, settings, options),
  };
}
