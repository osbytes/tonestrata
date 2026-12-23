import { type RateLimiterAbstract, RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';
import type { RateLimiter, RateLimiters } from './rate-limiter.ts';

/** Counts in this process: right for one server, and for tests. */
export class MemoryLimiters implements RateLimiters {
  perMinute(name: string, requests: number): RateLimiter {
    return limiterFrom(new RateLimiterMemory({ keyPrefix: name, points: requests, duration: 60 }));
  }

  async close(): Promise<void> {}
}

/** The library rejects with a result when the limit is reached, and with an error when something broke. */
export function limiterFrom(limiter: Pick<RateLimiterAbstract, 'consume'>): RateLimiter {
  return {
    async take(visitor) {
      try {
        await limiter.consume(visitor);
        return { allowed: true, retryAfterSeconds: 0 };
      } catch (refusal) {
        if (!(refusal instanceof RateLimiterRes)) throw refusal;
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(refusal.msBeforeNext / 1000)) };
      }
    },
  };
}
