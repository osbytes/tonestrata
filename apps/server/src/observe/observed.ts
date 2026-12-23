import { type Attributes, SpanStatusCode, trace } from '@opentelemetry/api';
import { problemFor } from '../errors.ts';
import type { SceneModel } from '../model.ts';
import type { PictureFinder } from '../pictures/picture-finder.ts';
import type { Renderer } from '../renderer.ts';
import type { VideoMaker } from '../video/video-maker.ts';
import type { Meters } from './meters.ts';

/** Runs some work inside a span, and records how long it took. */
export async function observe<T>(
  meters: Meters,
  kind: string,
  attributes: Attributes,
  work: () => Promise<T>,
): Promise<T> {
  const started = performance.now();
  return trace.getTracer('tonestrata').startActiveSpan(kind, { attributes }, async (span) => {
    let result = 'done';
    try {
      return await work();
    } catch (error) {
      // A scene that cannot be rendered is not a fault of the server.
      result = problemFor(error) ? 'refused' : 'failed';
      if (result === 'failed') {
        // The kind of error only: messages can quote what a person wrote.
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: error instanceof Error ? error.name : 'unknown',
        });
      }
      throw error;
    } finally {
      span.setAttribute('tonestrata.result', result);
      span.end();
      meters.work.record((performance.now() - started) / 1000, { ...attributes, kind, result });
    }
  });
}

export function observedRenderer(renderer: Renderer, meters: Meters): Renderer {
  meters.waiting.addCallback((gauge) => gauge.observe(renderer.waiting()));
  return {
    run: (name, input) =>
      observe(meters, `render ${name}`, 'format' in input ? { format: input.format } : {}, () =>
        renderer.run(name, input),
      ),
    waiting: () => renderer.waiting(),
    close: () => renderer.close(),
  };
}

export function observedVideoMaker(maker: VideoMaker, meters: Meters): VideoMaker {
  return {
    available: () => maker.available(),
    still: (picture, sound, seconds) =>
      observe(meters, 'make video', {}, () => maker.still(picture, sound, seconds)),
  };
}

export function observedPictures(pictures: PictureFinder, meters: Meters): PictureFinder {
  return {
    find: (kind, search) => observe(meters, 'find pictures', { kind }, () => pictures.find(kind, search)),
  };
}

export function observedModel(model: SceneModel, meters: Meters): SceneModel {
  const attributes = { 'gen_ai.provider.name': model.provider, 'gen_ai.request.model': model.name };
  return {
    ...model,
    compose: (text, options) => observe(meters, 'ask model', attributes, () => model.compose(text, options)),
  };
}
