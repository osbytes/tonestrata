import { setTimeout as wait } from 'node:timers/promises';
import { DiagLogLevel, diag } from '@opentelemetry/api';
import about from '../../package.json' with { type: 'json' };
import type { Log } from './log.ts';

/** A collector that is away must not keep a stopping server past the time its host allows. */
const LAST_SEND_MS = 3000;

/**
 * Sends traces and metrics to the collector that the standard OTEL_ variables name. The SDK is large, so it is loaded
 * only when it is wanted. Returns what sends the rest before the process ends.
 *
 * Nothing is instrumented automatically: that would record whole addresses, and here an address holds a person's scene
 * or, for Telegram, the bot's token.
 */
export async function startTelemetry(enabled: boolean, log: Log): Promise<() => Promise<void>> {
  if (!enabled) return async () => undefined;
  const { startNodeSdk } = await import('@opentelemetry/sdk-node');
  const sdk = startNodeSdk({
    resourceAttributes: { 'service.name': 'tonestrata', 'service.version': about.version },
    // The log goes to standard output, for the host to collect.
    logRecordProcessors: [],
  });
  // Starting sets a logger that writes plain text, so this one has to come after.
  const say = (level: 'debug' | 'warn') => (detail: string) => log[level]({ detail }, 'telemetry');
  diag.setLogger(
    { error: say('warn'), warn: say('warn'), info: say('debug'), debug: say('debug'), verbose: say('debug') },
    { logLevel: DiagLogLevel.WARN, suppressOverrideMessage: true },
  );
  return () => Promise.race([sdk.shutdown(), wait(LAST_SEND_MS, undefined, { ref: false })]);
}
