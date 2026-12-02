/**
 * Basic in-memory sliding-window rate limiting.
 *
 * Per process, so on Vercel each serverless instance keeps its own counters.
 * That is enough to stop a script hammering the API from one machine, which is
 * the threat for an internal weekly quiz. A shared limiter (Vercel KV, Upstash)
 * is the upgrade if this ever goes outside Accenture.
 */

type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, b] of buckets) {
    if (!b.hits.length || now - b.hits[b.hits.length - 1] > 600_000) buckets.delete(key);
  }
}

export interface Limit {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Maximum requests allowed inside the window. */
  max: number;
}

export const LIMITS = {
  startRun: { windowMs: 10 * 60_000, max: 12 } satisfies Limit,
  answer: { windowMs: 60_000, max: 120 } satisfies Limit,
  read: { windowMs: 60_000, max: 180 } satisfies Limit,
};

export function rateLimit(key: string, limit: Limit): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  sweep(now);
  const bucket = buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((t) => now - t < limit.windowMs);
  if (bucket.hits.length >= limit.max) {
    buckets.set(key, bucket);
    const oldest = bucket.hits[0];
    return { ok: false, retryAfterSec: Math.ceil((limit.windowMs - (now - oldest)) / 1000) };
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
  return { ok: true, retryAfterSec: 0 };
}

/** Best-effort client identity for limiting. Falls back to a constant behind a proxy that strips headers. */
export function clientKey(req: Request, scope: string): string {
  const fwd = req.headers.get('x-forwarded-for');
  const ip = fwd?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';
  return `${scope}:${ip}`;
}
