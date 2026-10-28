import { describe, it, expect, vi } from 'vitest';
import { createCache } from '../../backend/data/redis.js';
import { buildKey, KEY_PREFIX } from '../../backend/data/cacheKeys.js';

const quietLog = { warn: vi.fn() };

function fakeRedis({ failing = false } = {}) {
  const store = new Map();
  const state = { failing };
  const guard = () => {
    if (state.failing) throw new Error('Stream isn\'t writeable');
  };
  return {
    state,
    store,
    on: () => {},
    get: vi.fn(async (k) => (guard(), store.get(k) ?? null)),
    set: vi.fn(async (k, v) => (guard(), store.set(k, v), 'OK')),
    ping: vi.fn(async () => (guard(), 'PONG')),
    scan: vi.fn(async (_c, _m, pattern) => {
      const prefix = pattern.replace('*', '');
      return ['0', [...store.keys()].filter((k) => k.startsWith(prefix))];
    }),
    unlink: vi.fn(async (...keys) => keys.reduce((n, k) => n + Number(store.delete(k)), 0)),
    quit: vi.fn(async () => {}),
  };
}

describe('buildKey', () => {
  it('is deterministic regardless of key and list order', () => {
    const a = buildKey('kpis', { from: '2026-10-01', platform: ['Mobile', 'Tablet'], to: '2026-10-07' });
    const b = buildKey('kpis', { to: '2026-10-07', platform: ['Tablet', 'Mobile'], from: '2026-10-01' });
    expect(a).toBe(b);
  });
  it('differs when any parameter differs, and is versioned and namespaced', () => {
    const base = { from: '2026-10-01', to: '2026-10-07' };
    expect(buildKey('kpis', base)).not.toBe(buildKey('kpis', { ...base, to: '2026-10-08' }));
    expect(buildKey('kpis', base)).not.toBe(buildKey('timeseries', base));
    expect(buildKey('kpis', base).startsWith(KEY_PREFIX)).toBe(true);
  });
  it('ignores undefined values', () => {
    expect(buildKey('x', { a: 1, b: undefined })).toBe(buildKey('x', { a: 1 }));
  });
});

describe('cache.wrap', () => {
  it('MISS computes and stores, then HIT skips compute', async () => {
    const cache = createCache({ client: fakeRedis(), log: quietLog });
    const compute = vi.fn(async () => ({ n: 1 }));
    expect(await cache.wrap('k', 60, compute)).toEqual({ value: { n: 1 }, status: 'MISS' });
    expect(await cache.wrap('k', 60, compute)).toEqual({ value: { n: 1 }, status: 'HIT' });
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('stores with the requested TTL', async () => {
    const client = fakeRedis();
    await createCache({ client, log: quietLog }).wrap('k', 123, async () => 1);
    expect(client.set).toHaveBeenCalledWith('k', '1', 'EX', 123);
  });

  it('collapses concurrent identical misses into one compute', async () => {
    const cache = createCache({ client: fakeRedis(), log: quietLog });
    const compute = vi.fn(async () => { await new Promise((r) => setTimeout(r, 20)); return 'v'; });
    const results = await Promise.all([cache.wrap('k', 60, compute), cache.wrap('k', 60, compute), cache.wrap('k', 60, compute)]);
    expect(compute).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r.value === 'v')).toBe(true);
  });

  it('does not cache errors', async () => {
    const client = fakeRedis();
    const cache = createCache({ client, log: quietLog });
    await expect(cache.wrap('k', 60, async () => { throw new Error('db down'); })).rejects.toThrow('db down');
    expect(client.store.size).toBe(0);
    expect((await cache.wrap('k', 60, async () => 'ok')).status).toBe('MISS');
  });

  it('fails open: Redis errors yield BYPASS and the computed value', async () => {
    const cache = createCache({ client: fakeRedis({ failing: true }), log: quietLog });
    expect(await cache.wrap('k', 60, async () => 'fresh')).toEqual({ value: 'fresh', status: 'BYPASS' });
  });

  it('breaker skips Redis for 30 s after a failure, then retries', async () => {
    let t = 1_000;
    const client = fakeRedis({ failing: true });
    const cache = createCache({ client, now: () => t, log: quietLog });
    await cache.wrap('k', 60, async () => 1); // trips the breaker
    const callsAfterTrip = client.get.mock.calls.length;
    client.state.failing = false;

    t += 10_000;
    expect((await cache.wrap('k', 60, async () => 1)).status).toBe('BYPASS');
    expect(client.get.mock.calls.length).toBe(callsAfterTrip); // Redis not even contacted

    t += 25_000; // > 30 s since the failure
    expect((await cache.wrap('k', 60, async () => 1)).status).toBe('MISS');
  });

  it('logs an outage once, not on every request', async () => {
    const log = { warn: vi.fn() };
    let t = 0;
    const cache = createCache({ client: fakeRedis({ failing: true }), now: () => t, log });
    for (let i = 0; i < 5; i++) { await cache.wrap('k', 60, async () => 1); t += 40_000; }
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('serves the value even if storing it fails', async () => {
    const client = fakeRedis();
    client.set.mockRejectedValueOnce(new Error('boom'));
    const r = await createCache({ client, log: quietLog }).wrap('k', 60, async () => 'v');
    expect(r).toEqual({ value: 'v', status: 'MISS' });
  });
});

describe('cache.status and flush', () => {
  it('reports up / down', async () => {
    expect(await createCache({ client: fakeRedis(), log: quietLog }).status()).toBe('up');
    expect(await createCache({ client: fakeRedis({ failing: true }), log: quietLog }).status()).toBe('down');
  });

  it('flush removes only keys with this version prefix', async () => {
    const client = fakeRedis();
    client.store.set(`${KEY_PREFIX}a`, '1');
    client.store.set(`${KEY_PREFIX}b`, '2');
    client.store.set('other:key', '3');
    expect(await createCache({ client, log: quietLog }).flush()).toBe(2);
    expect([...client.store.keys()]).toEqual(['other:key']);
  });
});
