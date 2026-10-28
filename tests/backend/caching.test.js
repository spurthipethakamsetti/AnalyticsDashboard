import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../backend/app.js';
import { createCache } from '../../backend/data/redis.js';

const clientOrigin = 'http://localhost:5173';
const BOUNDS = [{ MIN_DATE: '2026-09-15', MAX_DATE: '2026-10-15' }];

function memoryRedis({ failing = false } = {}) {
  const store = new Map();
  const state = { failing };
  const guard = () => { if (state.failing) throw new Error('down'); };
  return {
    state,
    on: () => {},
    get: async (k) => (guard(), store.get(k) ?? null),
    set: async (k, v) => (guard(), store.set(k, v), 'OK'),
    ping: async () => (guard(), 'PONG'),
    quit: async () => {},
  };
}

function setup({ failing = false } = {}) {
  const redis = memoryRedis({ failing });
  const cache = createCache({ client: redis, log: { warn: () => {} } });
  const executeQuery = vi.fn(async (sql) => {
    if (/MIN\(EVENT_DATE\)/.test(sql)) return BOUNDS;
    return [{ LABEL: 'Mobile', V: 5 }];
  });
  const app = createApp({ db: { executeQuery, ping: async () => {} }, cache, clientOrigin });
  const dataCalls = () => executeQuery.mock.calls.filter(([sql]) => !/MIN\(EVENT_DATE\)/.test(sql)).length;
  return { app, redis, executeQuery, dataCalls };
}

describe('response caching', () => {
  it('second identical request is a HIT and does not query Snowflake', async () => {
    const { app, dataCalls } = setup();
    const a = await request(app).get('/api/breakdown?by=platform&from=2026-10-01&to=2026-10-07');
    const b = await request(app).get('/api/breakdown?by=platform&from=2026-10-01&to=2026-10-07');
    expect(a.headers['x-cache']).toBe('MISS');
    expect(b.headers['x-cache']).toBe('HIT');
    expect(b.body).toEqual(a.body);
    expect(dataCalls()).toBe(1);
  });

  it('treats reordered filter lists as the same request', async () => {
    const { app, dataCalls } = setup();
    await request(app).get('/api/breakdown?by=country&platform=Mobile,Tablet&from=2026-10-01&to=2026-10-07');
    const r = await request(app).get('/api/breakdown?to=2026-10-07&from=2026-10-01&platform=Tablet&platform=Mobile&by=country');
    expect(r.headers['x-cache']).toBe('HIT');
    expect(dataCalls()).toBe(1);
  });

  it('different filters are different entries', async () => {
    const { app, dataCalls } = setup();
    await request(app).get('/api/breakdown?by=platform&from=2026-10-01&to=2026-10-07');
    const r = await request(app).get('/api/breakdown?by=platform&from=2026-10-01&to=2026-10-08');
    expect(r.headers['x-cache']).toBe('MISS');
    expect(dataCalls()).toBe(2);
  });

  it('caches the date bounds so default-range requests do not rescan', async () => {
    const { app, executeQuery } = setup();
    await request(app).get('/api/breakdown?by=platform');
    await request(app).get('/api/breakdown?by=country');
    const boundsCalls = executeQuery.mock.calls.filter(([sql]) => /MIN\(EVENT_DATE\)/.test(sql)).length;
    expect(boundsCalls).toBe(1);
  });

  it('does not cache failed requests', async () => {
    const { app, executeQuery } = setup();
    // Explicit dates mean no bounds lookup, so the first call is the data query.
    executeQuery.mockImplementationOnce(async () => { throw new Error('boom'); });
    const bad = await request(app).get('/api/breakdown?by=platform&from=2026-10-01&to=2026-10-07');
    expect(bad.status).toBe(500);
    const good = await request(app).get('/api/breakdown?by=platform&from=2026-10-01&to=2026-10-07');
    expect(good.status).toBe(200);
    expect(good.headers['x-cache']).toBe('MISS');
  });
});

describe('when Redis is unavailable', () => {
  it('still answers 200, uncached, with X-Cache: BYPASS', async () => {
    const { app, dataCalls } = setup({ failing: true });
    const a = await request(app).get('/api/breakdown?by=platform&from=2026-10-01&to=2026-10-07');
    const b = await request(app).get('/api/breakdown?by=platform&from=2026-10-01&to=2026-10-07');
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.headers['x-cache'], b.headers['x-cache']]).toEqual(['BYPASS', 'BYPASS']);
    expect(dataCalls()).toBe(2);
  });

  it('health reports redis down but the API stays ok', async () => {
    const { app } = setup({ failing: true });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', snowflake: 'up', redis: 'down' });
  });

  it('health reports redis up when healthy', async () => {
    const res = await request(setup().app).get('/api/health');
    expect(res.body.redis).toBe('up');
  });
});
