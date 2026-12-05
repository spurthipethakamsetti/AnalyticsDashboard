/**
 * In-process cache with the same interface as the Redis cache. Used on a host that has no Redis, so public
 * traffic does not turn into one warehouse query per page view. It lives in one process and is cleared on
 * restart (a redeploy therefore also serves fresh query results). Values are stored as JSON, as Redis would,
 * so callers can never mutate a cached object.
 */
export function createMemoryCache({ now = Date.now, maxEntries = 1000 } = {}) {
  const store = new Map(); // key -> { json, expires }
  const inflight = new Map();

  async function wrap(key, ttlSeconds, compute) {
    const hit = store.get(key);
    if (hit && hit.expires > now()) return { value: JSON.parse(hit.json), status: 'HIT' };

    let pending = inflight.get(key);
    if (!pending) {
      pending = compute()
        .then((value) => {
          if (store.size >= maxEntries) store.delete(store.keys().next().value); // drop the oldest entry
          store.set(key, { json: JSON.stringify(value), expires: now() + ttlSeconds * 1000 });
          return value;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    return { value: await pending, status: 'MISS' };
  }

  return {
    wrap,
    status: async () => 'memory',
    flush: async () => {
      const n = store.size;
      store.clear();
      return n;
    },
    close: async () => {},
  };
}
