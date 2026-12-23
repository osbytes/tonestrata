import { RateLimiterMemory, RateLimiterRedis } from 'rate-limiter-flexible';
import { createClient } from 'redis';
import type { Log } from '../observe/log.ts';
import { limiterFrom } from './memory-limiters.ts';
import type { RateLimiter, RateLimiters } from './rate-limiter.ts';

/** Counts in Redis, so that several servers share one limit. While Redis is away each server counts for itself. */
export class RedisLimiters implements RateLimiters {
  private readonly client: ReturnType<typeof createClient>;

  constructor(url: string, log: Log) {
    // Without a queue a command fails at once when Redis is away, and the count in memory takes over.
    this.client = createClient({ url, disableOfflineQueue: true });
    // It tries again every few seconds, which is worth one line and not one for each try.
    let away = false;
    this.client.on('error', (err) => {
      if (!away) log.warn({ err }, 'redis is unreachable, counting in memory');
      away = true;
    });
    this.client.on('ready', () => {
      away = false;
      log.info('redis is connected');
    });
    // It keeps trying by itself, and each failure arrives in the handler above.
    void this.client.connect().catch(() => undefined);
  }

  perMinute(name: string, requests: number): RateLimiter {
    const limit = { keyPrefix: `tonestrata:${name}`, points: requests, duration: 60 };
    return limiterFrom(
      new RateLimiterRedis({
        ...limit,
        storeClient: this.client,
        useRedisPackage: true,
        rejectIfRedisNotReady: true,
        insuranceLimiter: new RateLimiterMemory(limit),
      }),
    );
  }

  async close(): Promise<void> {
    this.client.destroy();
  }
}
