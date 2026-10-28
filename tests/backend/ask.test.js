import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../backend/app.js';
import { AppError } from '../../backend/errors.js';
import { rateLimit } from '../../backend/middleware/rateLimit.js';

const V = 'ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS';
const clientOrigin = 'http://localhost:5173';

function setup({ reply = `SELECT COUNT(*) AS views FROM ${V}`, rows = [{ VIEWS: 7 }], llm, askLimit } = {}) {
  const executeQuery = vi.fn(async (sql) => (/MIN\(EVENT_DATE\)/.test(sql) ? [{ MIN_DATE: '2026-04-21', MAX_DATE: '2026-10-17' }] : rows));
  const model = llm ?? { complete: vi.fn(async () => ({ text: reply, model: 'm' })) };
  const app = createApp({ db: { executeQuery, ping: async () => {} }, llm: model, askLimit, clientOrigin });
  const dataCalls = () => executeQuery.mock.calls.filter(([sql]) => !/MIN\(EVENT_DATE\)/.test(sql));
  return { app, model, dataCalls };
}
const post = (app, body) => request(app).post('/api/ask').send(body);

describe('POST /api/ask', () => {
  it('answers a question with SQL, columns and rows', async () => {
    const { app, dataCalls } = setup();
    const res = await post(app, { question: 'how many views?' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ columns: ['VIEWS'], rows: [[7]], rowCount: 1, truncated: false });
    expect(res.body.sql).toContain('V_STREAM_EVENTS');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(dataCalls()).toHaveLength(1);
  });

  it.each([
    ['missing body', undefined],
    ['no question', {}],
    ['empty question', { question: '   ' }],
    ['non-string question', { question: 42 }],
    ['over-long question', { question: 'x'.repeat(501) }],
  ])('rejects %s with 400 before calling the model', async (_n, body) => {
    const { app, model } = setup();
    const res = await post(app, body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(model.complete).not.toHaveBeenCalled();
  });

  it('ignores any "sql" the client tries to send: only the question is used', async () => {
    const { app, dataCalls } = setup();
    const res = await post(app, { question: 'views?', sql: 'DROP TABLE x', query: 'DROP TABLE y' });
    expect(res.status).toBe(200);
    for (const [sql] of dataCalls()) expect(sql).not.toMatch(/DROP/i);
  });

  it('returns 422 and never queries when the model returns unsafe SQL', async () => {
    const { app, dataCalls } = setup({ reply: 'DROP TABLE ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION' });
    const res = await post(app, { question: 'delete everything' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('QUERY_FAILED');
    expect(dataCalls()).toHaveLength(0);
  });

  it('returns a friendly 422 when the model declines', async () => {
    const { app } = setup({ reply: 'CANNOT_ANSWER' });
    const res = await post(app, { question: 'weather in Paris?' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CANNOT_ANSWER');
  });

  it.each([['LLM_TIMEOUT', 504], ['LLM_UNAVAILABLE', 503]])('maps %s to %i without leaking provider details', async (code, status) => {
    const llm = { complete: async () => { throw new AppError(code, status, 'The language model is unavailable.', { cause: new Error('key sk-secret rejected by provider') }); } };
    const res = await post(setup({ llm }).app, { question: 'views?' });
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
    expect(JSON.stringify(res.body)).not.toContain('sk-secret');
  });

  it('reports 503 LLM_NOT_CONFIGURED when no model is set up', async () => {
    const app = createApp({ db: { executeQuery: async () => [], ping: async () => {} }, clientOrigin });
    const res = await post(app, { question: 'views?' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('LLM_NOT_CONFIGURED');
  });

  it('only accepts POST', async () => {
    const res = await request(setup().app).get('/api/ask');
    expect(res.status).toBe(404);
  });
});

describe('rate limiting', () => {
  it('allows the quota, then returns 429 with Retry-After', async () => {
    const { app, model } = setup({ askLimit: { max: 3 } });
    const statuses = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await post(app, { question: 'views?' })).status);
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    expect(model.complete).toHaveBeenCalledTimes(3); // blocked requests never reach the model
    const blocked = await post(app, { question: 'views?' });
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('resets after the window', () => {
    let t = 0;
    const limiter = rateLimit({ windowMs: 1000, max: 1, now: () => t });
    const run = () => { const next = vi.fn(); limiter({ ip: '1.1.1.1' }, { set: () => {} }, next); return next.mock.calls[0][0]; };
    expect(run()).toBeUndefined();
    expect(run()).toMatchObject({ code: 'RATE_LIMITED' });
    t = 1500;
    expect(run()).toBeUndefined();
  });

  it('tracks clients separately', () => {
    const limiter = rateLimit({ max: 1, now: () => 0 });
    const run = (ip) => { const next = vi.fn(); limiter({ ip }, { set: () => {} }, next); return next.mock.calls[0][0]; };
    expect(run('a')).toBeUndefined();
    expect(run('b')).toBeUndefined();
    expect(run('a')).toMatchObject({ code: 'RATE_LIMITED' });
  });
});
