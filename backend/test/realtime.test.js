import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { createCache } from '../data/redis.js';
import { createMemoryCache } from '../data/memoryCache.js';
import { getDataVersion } from '../data/queries.js';

/** Fake Snowflake: counts real queries and lets a test change the data version. */
function fakeDb() {
  const state = { version: { N: 100, LAST_AT: '20261205120000', CANCELLED: 5 }, searches: 0, versionChecks: 0, versionDown: false };
  return {
    state,
    ping: async () => {},
    executeQuery: async (sql) => {
      if (sql.includes('COUNT_IF')) {
        state.versionChecks += 1;
        if (state.versionDown) throw new Error('snowflake down');
        return [state.version];
      }
      if (sql.includes('MEDIA_TITLE')) {
        state.searches += 1;
        return [{ V: 'The Last Signal', N: 3 }];
      }
      return [];
    },
  };
}

const search = (app) => request(app).get('/api/search/titles?q=sig');

test('getDataVersion builds a fingerprint from count, newest session and cancellations', async () => {
  assert.equal(await getDataVersion(fakeDb()), '100-20261205120000-5');
  assert.equal(await getDataVersion({ executeQuery: async () => [] }), '0-none-0');
});

test('unchanged data is served from the cache; new data refreshes answers once the version check runs again', async () => {
  let t = 1_000_000;
  const db = fakeDb();
  const app = createApp({ db, cache: createMemoryCache({ now: () => t }) });

  assert.equal((await search(app)).headers['x-cache'], 'MISS');
  assert.equal((await search(app)).headers['x-cache'], 'HIT');
  assert.equal(db.state.searches, 1);

  // Time passes and the version is re-checked, but nothing changed: still no new warehouse query for the answer.
  t += 16_000;
  assert.equal((await search(app)).headers['x-cache'], 'HIT');
  assert.equal(db.state.searches, 1);
  assert.equal(db.state.versionChecks, 2);

  // New sessions land. Within the next version check the answer is recomputed.
  db.state.version = { N: 160, LAST_AT: '20261205121500', CANCELLED: 5 };
  t += 16_000;
  assert.equal((await search(app)).headers['x-cache'], 'MISS');
  assert.equal(db.state.searches, 2);
});

test('a cancellation alone also refreshes the answers', async () => {
  let t = 1_000_000;
  const db = fakeDb();
  const app = createApp({ db, cache: createMemoryCache({ now: () => t }) });
  await search(app);
  db.state.version = { ...db.state.version, CANCELLED: 6 };
  t += 16_000;
  assert.equal((await search(app)).headers['x-cache'], 'MISS');
});

test('the version check is not repeated on every request', async () => {
  const db = fakeDb();
  const app = createApp({ db, cache: createMemoryCache() });
  await search(app);
  await search(app);
  await search(app);
  assert.equal(db.state.versionChecks, 1);
});

test('if the version check fails, cached answers are still served', async () => {
  let t = 1_000_000;
  const db = fakeDb();
  const app = createApp({ db, cache: createMemoryCache({ now: () => t }) });
  await search(app);
  db.state.versionDown = true;
  t += 16_000;
  const res = await search(app);
  assert.equal(res.status, 200);
  assert.equal(res.headers['x-cache'], 'HIT');
});

/** Minimal in-memory stand-in for an ioredis client. */
function fakeRedis({ down = false } = {}) {
  const store = new Map();
  const fail = async () => {
    throw new Error('redis down');
  };
  return {
    store,
    on() {},
    connect: async () => {},
    get: down ? fail : async (k) => store.get(k) ?? null,
    set: down ? fail : async (k, v) => store.set(k, v),
    ping: down ? fail : async () => 'PONG',
    quit: async () => {},
  };
}

test('Redis is checked first; Snowflake is only asked on a miss', async () => {
  const client = fakeRedis();
  const cache = createCache({ client, fallback: createMemoryCache(), log: { warn() {} } });
  let calls = 0;
  const compute = async () => ({ n: ++calls });
  assert.deepEqual(await cache.wrap('k', 60, compute), { value: { n: 1 }, status: 'MISS' });
  assert.deepEqual(await cache.wrap('k', 60, compute), { value: { n: 1 }, status: 'HIT' });
  assert.equal(calls, 1);
  assert.ok(client.store.has('k')); // the answer really is in Redis
});

test('when Redis is down the in-process cache stands in, so Snowflake is still shielded', async () => {
  const cache = createCache({ client: fakeRedis({ down: true }), fallback: createMemoryCache(), log: { warn() {} } });
  let calls = 0;
  const compute = async () => ({ n: ++calls });
  assert.equal((await cache.wrap('k', 60, compute)).status, 'MISS');
  assert.equal((await cache.wrap('k', 60, compute)).status, 'HIT');
  assert.equal(calls, 1);
  assert.equal(await cache.status(), 'down');
});

test('without a fallback a Redis outage still works, just uncached', async () => {
  const cache = createCache({ client: fakeRedis({ down: true }), log: { warn() {} } });
  let calls = 0;
  const compute = async () => ({ n: ++calls });
  assert.equal((await cache.wrap('k', 60, compute)).status, 'BYPASS');
  assert.equal((await cache.wrap('k', 60, compute)).status, 'BYPASS');
  assert.equal(calls, 2);
});
