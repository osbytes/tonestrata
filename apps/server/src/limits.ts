import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';

/** Counts requests per visitor in fixed one-minute windows. Kept in memory: this server is one process. */
export function limitTo(perMinute: number, trustProxy: boolean): MiddlewareHandler {
  const counts = new Map<string, number>();
  let minute = 0;
  return async (context, next) => {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) {
      counts.clear();
      minute = now;
    }
    const visitor = addressOf(context, trustProxy);
    const count = (counts.get(visitor) ?? 0) + 1;
    counts.set(visitor, count);
    if (count > perMinute) {
      context.header('Retry-After', String(60 - (Math.floor(Date.now() / 1000) % 60)));
      return context.json({ error: 'Too many requests. Wait a minute and try again.' }, 429);
    }
    return next();
  };
}

function addressOf(context: Context, trustProxy: boolean): string {
  if (trustProxy) {
    // The last entry is the one our own proxy added; earlier ones can be made up by the visitor.
    const forwarded = context.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(context).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}
