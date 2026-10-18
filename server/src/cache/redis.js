import { Redis } from 'ioredis';
import { KEY_PREFIX } from './cacheKeys.js';

const BREAKER_MS = 30_000;

/**
 * Read-through cache that fails open: any Redis problem means "compute it
 * yourself" (status BYPASS), never an error for the caller. After a failure the
 * breaker skips Redis for 30 s so a dead Redis adds no latency.
 * `client` is injectable for tests.
 */
export function createCache({ url, client, now = Date.now, log = console } = {}) {
  const redis =
    client ??
    new Redis(url, {
      lazyConnect: true,
      enableOfflineQueue: false, // fail fast instead of queueing while disconnected
      maxRetriesPerRequest: 1,
      connectTimeout: 500,
      commandTimeout: 200,
      retryStrategy: (times) => Math.min(times * 200, 5000), // keep reconnecting in the background
    });

  let openUntil = 0;
  let loggedOutage = false;
  const inflight = new Map();

  const tripped = () => now() < openUntil;
  function fail(err) {
    openUntil = now() + BREAKER_MS;
    if (!loggedOutage) {
      loggedOutage = true;
      log.warn(`[cache] Redis unavailable, serving uncached for ${BREAKER_MS / 1000}s: ${err?.message ?? err}`);
    }
  }
  function ok() {
    if (loggedOutage) log.warn('[cache] Redis recovered.');
    loggedOutage = false;
  }

  redis.on?.('error', () => {}); // handled per call; avoids unhandled 'error' events
  redis.on?.('ready', () => {
    openUntil = 0;
  });
  const ready = (redis.connect?.() ?? Promise.resolve()).catch(fail);

  /** Returns { value, status: 'HIT' | 'MISS' | 'BYPASS' }. Errors from `compute` propagate and are never cached. */
  async function wrap(key, ttlSeconds, compute) {
    if (tripped()) return { value: await compute(), status: 'BYPASS' };

    try {
      const hit = await redis.get(key);
      ok();
      if (hit !== null) return { value: JSON.parse(hit), status: 'HIT' };
    } catch (err) {
      fail(err);
      return { value: await compute(), status: 'BYPASS' };
    }

    // Collapse concurrent identical misses into one computation.
    let pending = inflight.get(key);
    if (!pending) {
      pending = compute()
        .then(async (value) => {
          try {
            await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
          } catch (err) {
            fail(err);
          }
          return value;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    return { value: await pending, status: 'MISS' };
  }

  async function status() {
    if (tripped()) return 'down';
    try {
      await redis.ping();
      return 'up';
    } catch (err) {
      fail(err);
      return 'down';
    }
  }

  /** Deletes every key of the current cache version (SCAN + UNLINK; never FLUSHALL). */
  async function flush() {
    await ready; // the connection is lazy; commands fail fast until it is open
    let cursor = '0';
    let removed = 0;
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', `${KEY_PREFIX}*`, 'COUNT', 200);
      cursor = next;
      if (keys.length) removed += await redis.unlink(...keys);
    } while (cursor !== '0');
    return removed;
  }

  async function close() {
    try {
      await redis.quit();
    } catch {
      redis.disconnect?.();
    }
  }

  return { wrap, status, flush, close };
}

/** Cache that never caches; used when Redis is not configured and in tests. */
export function createNoopCache() {
  return {
    wrap: async (_key, _ttl, compute) => ({ value: await compute(), status: 'BYPASS' }),
    status: async () => 'n/a',
    flush: async () => 0,
    close: async () => {},
  };
}
