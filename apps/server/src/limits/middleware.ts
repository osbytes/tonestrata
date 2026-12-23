import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';
import type { Meters } from '../observe/meters.ts';
import type { RateLimiters } from './rate-limiter.ts';

/** Refuses a visitor who asks more than `requests` times a minute. */
export function limitTo(
  name: string,
  requests: number,
  { limiters, meters, trustProxy }: { limiters: RateLimiters; meters: Meters; trustProxy: boolean },
): MiddlewareHandler {
  const limiter = limiters.perMinute(name, requests);
  return async (context, next) => {
    const { allowed, retryAfterSeconds } = await limiter.take(addressOf(context, trustProxy));
    if (allowed) return next();
    meters.refusals.add(1, { limit: name });
    context.header('Retry-After', String(retryAfterSeconds));
    return context.json({ error: 'Too many requests. Wait a minute and try again.' }, 429);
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
