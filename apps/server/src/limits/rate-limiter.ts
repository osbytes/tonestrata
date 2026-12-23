export interface Verdict {
  allowed: boolean;
  /** When a refused visitor may try again. */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  /** Counts one request by this visitor. */
  take(visitor: string): Promise<Verdict>;
}

/** Hands out limits. Two with different names count apart. */
export interface RateLimiters {
  perMinute(name: string, requests: number): RateLimiter;
  close(): Promise<void>;
}
