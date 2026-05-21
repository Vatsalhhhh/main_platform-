/**
 * Lightweight in-memory token-bucket rate limiter.
 *
 * NOTE: This is process-local. In a multi-instance deployment you must swap
 * the implementation for Upstash Redis or Vercel KV. The interface is kept
 * narrow (`limit(key)`) so the call sites don't change.
 */

import { rateLimited } from "./errors";

type Bucket = {
  tokens: number;
  lastRefillMs: number;
};

const buckets = new Map<string, Bucket>();

type LimiterConfig = {
  /** Maximum tokens in the bucket. */
  capacity: number;
  /** Tokens added per second. */
  refillPerSec: number;
};

export type Limiter = {
  limit: (key: string) => Promise<void>;
};

export function createLimiter(name: string, config: LimiterConfig): Limiter {
  return {
    async limit(key: string) {
      const bucketKey = `${name}:${key}`;
      const now = Date.now();
      const existing = buckets.get(bucketKey);
      const bucket: Bucket = existing ?? {
        tokens: config.capacity,
        lastRefillMs: now,
      };
      const elapsedSec = (now - bucket.lastRefillMs) / 1000;
      const refill = elapsedSec * config.refillPerSec;
      bucket.tokens = Math.min(config.capacity, bucket.tokens + refill);
      bucket.lastRefillMs = now;
      if (bucket.tokens < 1) {
        buckets.set(bucketKey, bucket);
        throw rateLimited();
      }
      bucket.tokens -= 1;
      buckets.set(bucketKey, bucket);
    },
  };
}

// Sensible defaults — endpoints can pick whichever fits their risk profile.
export const authLimiter = createLimiter("auth", {
  capacity: 5,
  refillPerSec: 5 / 60, // 5 per minute
});

export const writeLimiter = createLimiter("write", {
  capacity: 30,
  refillPerSec: 30 / 60, // 30 per minute
});

export const readLimiter = createLimiter("read", {
  capacity: 120,
  refillPerSec: 120 / 60, // 120 per minute
});

/**
 * Derive a rate-limit key from a Next request. Prefers customer email or
 * customer token if available; otherwise falls back to the forwarded IP.
 */
export function keyFromRequest(req: Request, suffix?: string): string {
  const fwd = req.headers.get("x-forwarded-for") || "";
  const ip = fwd.split(",")[0]?.trim() || "unknown";
  return suffix ? `${ip}:${suffix}` : ip;
}
