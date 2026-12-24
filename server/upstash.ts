import { Redis } from '@upstash/redis';

let cachedRedis: Redis | null = null;

export function isUpstashConfigured(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

export function getUpstashRedis(): Redis | null {
  if (!isUpstashConfigured()) return null;
  if (!cachedRedis) {
    cachedRedis = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL!,
      token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    });
  }
  return cachedRedis;
}

// Local in-memory fallback when Upstash env vars are not provided
const memoryBuckets = new Map<string, number[]>();

export async function checkRateLimit(
  identifier: string,
  limitCount = 30,
  windowSeconds = 60,
): Promise<{ allowed: boolean; remaining: number; resetInSeconds: number; backend: 'upstash' | 'memory' }> {
  const redis = getUpstashRedis();
  const safeId = identifier.slice(0, 128).replace(/[^a-zA-Z0-9.:_-]/g, '_');

  if (redis) {
    try {
      const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
      const key = `cloudvault:rl:${safeId}:${bucket}`;
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, windowSeconds + 2);
      }
      const allowed = count <= limitCount;
      const remaining = Math.max(0, limitCount - count);
      const resetInSeconds = windowSeconds - (Math.floor(Date.now() / 1000) % windowSeconds);
      return { allowed, remaining, resetInSeconds, backend: 'upstash' };
    } catch (error) {
      console.warn('Upstash rate limit fallback to memory:', error);
    }
  }

  // Graceful in-memory sliding window fallback
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const recent = (memoryBuckets.get(safeId) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limitCount) {
    memoryBuckets.set(safeId, recent);
    const oldest = recent[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      resetInSeconds: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)),
      backend: 'memory',
    };
  }
  recent.push(now);
  memoryBuckets.set(safeId, recent);
  return {
    allowed: true,
    remaining: Math.max(0, limitCount - recent.length),
    resetInSeconds: windowSeconds,
    backend: 'memory',
  };
}
