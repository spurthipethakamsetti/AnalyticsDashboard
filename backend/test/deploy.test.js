import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { createApp } from '../app.js';
import { askRouter } from '../routes/ask.js';
import { createMemoryCache } from '../data/memoryCache.js';
import { loadConfig } from '../config.js';
import { errorHandler } from '../middleware/errorHandler.js';

const db = { ping: async () => {}, executeQuery: async () => [] };

function siteDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'site-'));
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Media Analytics</title>');
  writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  return dir;
}

test('serves the built site and falls back to index.html for app routes', async () => {
  const app = createApp({ db, staticDir: siteDir() });
  const home = await request(app).get('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /Media Analytics/);
  assert.equal(home.headers['cache-control'], 'no-cache');
  const deep = await request(app).get('/anything/else?tab=revenue');
  assert.equal(deep.status, 200);
  assert.match(deep.text, /Media Analytics/);
  const asset = await request(app).get('/assets/app-abc123.js');
  assert.equal(asset.status, 200);
  assert.match(asset.headers['cache-control'], /immutable/);
});

test('an unknown API path is a JSON 404, not the web page', async () => {
  const app = createApp({ db, staticDir: siteDir() });
  const res = await request(app).get('/api/nope');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test('without a static dir nothing changes: unknown paths are JSON 404', async () => {
  const res = await request(createApp({ db })).get('/');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test('/healthz answers without touching the database', async () => {
  let pings = 0;
  const app = createApp({ db: { ...db, ping: async () => { pings += 1; } } });
  const res = await request(app).get('/healthz');
  assert.equal(res.status, 200);
  assert.equal(pings, 0);
});

test('/api/health checks the database at most once per 30 seconds', async () => {
  let pings = 0;
  const app = createApp({ db: { ...db, ping: async () => { pings += 1; } } });
  await request(app).get('/api/health');
  await request(app).get('/api/health');
  assert.equal(pings, 1);
});

test('with trustProxy the per-visitor limit uses X-Forwarded-For', async () => {
  const app = createApp({ db, trustProxy: true, apiLimit: 1 });
  const a1 = await request(app).get('/api/health').set('X-Forwarded-For', '203.0.113.1');
  const b1 = await request(app).get('/api/health').set('X-Forwarded-For', '203.0.113.2');
  const a2 = await request(app).get('/api/health').set('X-Forwarded-For', '203.0.113.1');
  assert.equal(a1.status, 200);
  assert.equal(b1.status, 200); // a different visitor is not blocked
  assert.equal(a2.status, 429); // the same visitor is
  assert.equal(a2.body.error.code, 'RATE_LIMITED');
});

function askApp(opts) {
  const app = express();
  app.use(express.json());
  app.use('/api/ask', askRouter({ ask: { ask: async () => ({ sql: 'SELECT 1', columns: ['N'], rows: [[1]], rowCount: 1 }) }, ...opts }));
  app.use(errorHandler);
  return app;
}

test('exposeSql: false leaves the SQL out of /api/ask; true keeps it', async () => {
  const hidden = await request(askApp({ exposeSql: false })).post('/api/ask').send({ question: 'how many?' });
  assert.equal(hidden.status, 200);
  assert.equal('sql' in hidden.body, false);
  assert.equal(hidden.body.rowCount, 1);
  const shown = await request(askApp({ exposeSql: true })).post('/api/ask').send({ question: 'how many?' });
  assert.equal(shown.body.sql, 'SELECT 1');
});

test('the daily cap stops /api/ask for everyone once reached', async () => {
  const app = askApp({ dailyCap: 2, limit: { max: 100 } });
  const post = () => request(app).post('/api/ask').send({ question: 'how many?' });
  assert.equal((await post()).status, 200);
  assert.equal((await post()).status, 200);
  const third = await post();
  assert.equal(third.status, 429);
  assert.match(third.body.error.message, /daily/i);
});

test('memory cache: hit, expiry, collapsed misses, and errors are not cached', async () => {
  let t = 1_000;
  const cache = createMemoryCache({ now: () => t });
  let calls = 0;
  const compute = async () => ({ n: ++calls });
  assert.deepEqual(await cache.wrap('k', 10, compute), { value: { n: 1 }, status: 'MISS' });
  assert.deepEqual(await cache.wrap('k', 10, compute), { value: { n: 1 }, status: 'HIT' });
  t += 10_001;
  assert.deepEqual(await cache.wrap('k', 10, compute), { value: { n: 2 }, status: 'MISS' });

  const both = await Promise.all([cache.wrap('x', 10, compute), cache.wrap('x', 10, compute)]);
  assert.equal(both[0].value.n, both[1].value.n);

  await assert.rejects(cache.wrap('bad', 10, async () => { throw new Error('boom'); }));
  assert.equal((await cache.wrap('bad', 10, async () => 'ok')).status, 'MISS');

  const hit = (await cache.wrap('k', 10, compute)).value;
  hit.n = 999; // a caller changing its copy must not change the cache
  assert.notEqual((await cache.wrap('k', 10, compute)).value.n, 999);
});

const baseEnv = {
  SNOWFLAKE_ACCOUNT: 'org-acct', SNOWFLAKE_USER: 'U', SNOWFLAKE_WAREHOUSE: 'W', SNOWFLAKE_DATABASE: 'D', SNOWFLAKE_SCHEMA: 'S',
};

test('config: the key may come as base64 text instead of a path, and one of the two is required', () => {
  // A dummy PEM-shaped text, assembled in pieces so no key-looking literal sits in the repo.
  const pem = ['-----BEGIN ' + 'PRIVATE KEY-----', 'dummy', '-----END ' + 'PRIVATE KEY-----', ''].join('\n');
  const cfg = loadConfig({ ...baseEnv, SNOWFLAKE_PRIVATE_KEY_B64: Buffer.from(pem).toString('base64') });
  assert.equal(cfg.snowflake.privateKey, pem);
  assert.equal(loadConfig({ ...baseEnv, SNOWFLAKE_PRIVATE_KEY_PATH: '/k.p8' }).snowflake.privateKey, undefined);
  assert.throws(() => loadConfig(baseEnv), /SNOWFLAKE_PRIVATE_KEY_PATH/);
  assert.throws(() => loadConfig({ ...baseEnv, SNOWFLAKE_PRIVATE_KEY_B64: Buffer.from('not a key').toString('base64') }), /SNOWFLAKE_PRIVATE_KEY_B64/);
});

test('config: public-host settings parse, and defaults stay safe', () => {
  const safe = loadConfig({ ...baseEnv, SNOWFLAKE_PRIVATE_KEY_PATH: '/k.p8' });
  assert.equal(safe.host, '127.0.0.1');
  assert.equal(safe.trustProxy, false);
  assert.equal(safe.exposeSql, true);
  assert.equal(safe.cacheDriver, 'redis');
  const pub = loadConfig({ ...baseEnv, SNOWFLAKE_PRIVATE_KEY_PATH: '/k.p8', HOST: '0.0.0.0', TRUST_PROXY: '1', ASK_EXPOSE_SQL: 'false', CACHE_DRIVER: 'memory' });
  assert.equal(pub.trustProxy, true);
  assert.equal(pub.exposeSql, false);
  assert.equal(pub.cacheDriver, 'memory');
});
