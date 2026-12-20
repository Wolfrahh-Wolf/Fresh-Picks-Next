/**
 * Redis-backed CacheService for the catalog module.
 *
 * Provides TTL-based caching with write-through invalidation.
 * Redis-only (D4 approved — no in-proc fallback).
 *
 * Redis connection errors:
 *   GET  → log error, return null (graceful degradation)
 *   SET  → log error, no-op (cache miss on next request)
 *   DEL  → log error, no-op (key will eventually expire)
 *
 * Key naming convention: `cat:<resource>:<scope>`
 *   e.g. cat:products:public, cat:inventory:admin, cat:products:V1001
 */

import redis, { ensureConnected } from "@/lib/redis";

// ── TTL configuration ──────────────────────────────────────────

export const CACHE_TTL = {
  products: 60,
  inventory: 60,
  product_detail: 30,
  promo_items: 120,
} as const;

// ── Service ─────────────────────────────────────────────────────

export class CacheService {
  // ── Get cached value ─────────────────────────────────────

  async get<T>(key: string): Promise<T | null> {
    try {
      await ensureConnected();
      const raw = await redis.get(key);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    } catch (err) {
      console.error(`CacheService GET ${key}:`, err instanceof Error ? err.message : String(err));
      return null;
    }
  }

  // ── Set cached value with TTL ────────────────────────────

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await ensureConnected();
      const serialized = JSON.stringify(value);
      await redis.setex(key, ttlSeconds, serialized);
    } catch (err) {
      console.error(`CacheService SET ${key}:`, err instanceof Error ? err.message : String(err));
      // No-op on failure — next request will be a cache miss
    }
  }

  // ── Invalidate keys matching a pattern ───────────────────

  async invalidate(pattern: string): Promise<void> {
    try {
      await ensureConnected();
      // Use SCAN instead of KEYS to avoid blocking the server
      const keys: string[] = [];
      let cursor = 0;

      do {
        const result = await redis.scan(cursor, "MATCH", pattern, "COUNT", 100);
        const nextCursor = parseInt(result[0], 10);
        const matchedKeys = result[1] as string[];
        keys.push(...matchedKeys);
        cursor = nextCursor;
      } while (cursor !== 0);

      if (keys.length > 0) {
        await redis.del(keys);
      }
    } catch (err) {
      console.error(`CacheService INVALIDATE ${pattern}:`, err instanceof Error ? err.message : String(err));
      // No-op on failure — keys will eventually expire via TTL
    }
  }

  // ── Invalidate all catalog keys ──────────────────────────

  async invalidateAll(): Promise<void> {
    await this.invalidate("cat:*");
  }

  // ── Health check ─────────────────────────────────────────

  async health(): Promise<boolean> {
    try {
      await ensureConnected();
      const result = await redis.ping();
      return result === "PONG";
    } catch {
      return false;
    }
  }
}

// ── Singleton instance ──────────────────────────────────────────

export const cache = new CacheService();
export default cache;
