import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import {
  ATTR_HTTP_REQUEST_METHOD,
  ATTR_HTTP_RESPONSE_STATUS_CODE,
  ATTR_HTTP_ROUTE,
} from '@opentelemetry/semantic-conventions';
import type { Context, MiddlewareHandler } from 'hono';
import { createMiddleware } from 'hono/factory';
import { requestId } from 'hono/request-id';
import { matchedRoutes } from 'hono/route';
import type { Log } from './log.ts';
import type { Meters } from './meters.ts';

/** Asked every few seconds by whatever runs the server, so they would drown everything else. */
const CHECKS = ['/health', '/ready'];

/**
 * A line in the log, a span and a time for every request. They hold the pattern of the address (`/s/:payload`) and
 * never the address, because that is somebody's scene.
 */
export function observeRequests(log: Log, meters: Meters): MiddlewareHandler {
  const giveId = requestId();
  return createMiddleware(async (context, next) =>
    giveId(context, async () => {
      const started = performance.now();
      const { method } = context.req;
      await trace.getTracer('tonestrata').startActiveSpan(method, { kind: SpanKind.SERVER }, async (span) => {
        try {
          await next();
        } finally {
          const route = routeOf(context);
          const { status } = context.res;
          const milliseconds = performance.now() - started;
          const attributes = {
            [ATTR_HTTP_REQUEST_METHOD]: method,
            [ATTR_HTTP_ROUTE]: route,
            [ATTR_HTTP_RESPONSE_STATUS_CODE]: status,
          };
          const id = context.get('requestId');
          span.updateName(`${method} ${route}`);
          span.setAttributes({ ...attributes, 'tonestrata.request_id': id });
          if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
          meters.requests.record(milliseconds / 1000, attributes);
          log[CHECKS.includes(route) ? 'debug' : 'info'](
            { requestId: id, method, route, status, ms: Math.round(milliseconds) },
            'request',
          );
          span.end();
        }
      });
    }),
  );
}

/** Middleware for many addresses matches too. Files, and addresses with nothing there, share the last pattern. */
function routeOf(context: Context): string {
  const path = matchedRoutes(context).find((route) => !route.path.endsWith('*'))?.path ?? '/*';
  // `/audio/:file{…}` says which files match, which only clutters a chart.
  return path.replace(/\{.*\}$/, '');
}
