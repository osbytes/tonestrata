import { metrics } from '@opentelemetry/api';
import { METRIC_HTTP_SERVER_REQUEST_DURATION } from '@opentelemetry/semantic-conventions';

const SECONDS = [0.005, 0.025, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120];

/** Everything the server counts. Costs nothing until telemetry is on. Made after it starts, or it would count nowhere. */
export function createMeters() {
  const meter = metrics.getMeter('tonestrata');
  const duration = (name: string, description: string) =>
    meter.createHistogram(name, {
      description,
      unit: 's',
      advice: { explicitBucketBoundaries: SECONDS },
    });
  return {
    requests: duration(METRIC_HTTP_SERVER_REQUEST_DURATION, 'Time to answer a request'),
    work: duration('tonestrata.work.duration', 'Time to render, encode or ask a model, by kind and result'),
    waiting: meter.createObservableGauge('tonestrata.render.waiting', {
      description: 'Render jobs waiting for a thread',
      unit: '{job}',
    }),
    cacheReads: meter.createCounter('tonestrata.cache.reads', {
      description: 'Files asked of the cache: hit, miss, or shared with a render under way',
      unit: '{read}',
    }),
    refusals: meter.createCounter('tonestrata.rate_limit.refusals', {
      description: 'Requests refused for coming too often',
      unit: '{request}',
    }),
    messages: meter.createCounter('tonestrata.bot.messages', {
      description: 'Messages handled for each chat app, by result',
      unit: '{message}',
    }),
  };
}
export type Meters = ReturnType<typeof createMeters>;
