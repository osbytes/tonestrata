import { trace } from '@opentelemetry/api';
import { destination, type Logger, pino } from 'pino';

/**
 * One line of JSON for each event. The message is a fixed phrase and what varies goes in fields. A link holds its whole
 * scene and a prompt is somebody's own words, so neither is ever logged, and nor is a visitor's address.
 */
export type Log = Logger;

export const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Libraries hang whole requests on their errors, prompts and keys included, so only these parts are kept. */
export function describeError(error: unknown): object {
  if (!(error instanceof Error)) return { type: typeof error };
  const { name, message, stack, cause } = error;
  const code = (error as NodeJS.ErrnoException).code;
  return {
    type: name,
    message,
    stack,
    ...(code !== undefined && { code }),
    ...(cause instanceof Error && { cause: describeError(cause) }),
  };
}

/** Commands and MCP answer on standard output, so their log goes to standard error. */
export function createLog(level: LogLevel, stream: 'stdout' | 'stderr' = 'stdout'): Log {
  return pino(
    {
      level,
      base: null,
      serializers: { err: describeError },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      mixin: () => {
        const span = trace.getActiveSpan()?.spanContext();
        return span ? { trace_id: span.traceId, span_id: span.spanId } : {};
      },
    },
    destination({ dest: stream === 'stdout' ? 1 : 2, sync: true }),
  );
}
