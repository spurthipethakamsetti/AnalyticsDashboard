import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../backend/app.js';
import { AppError } from '../../backend/errors.js';

const clientOrigin = 'http://localhost:5173';

describe('GET /api/health', () => {
  it('returns 200 when Snowflake is up', async () => {
    const app = createApp({ db: { ping: async () => {} }, clientOrigin });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', snowflake: 'up', redis: 'n/a' });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('returns 503 when Snowflake is down, without leaking details', async () => {
    const db = { ping: async () => { throw new AppError('DB_UNAVAILABLE', 503, 'x', { cause: new Error('secret detail') }); } };
    const res = await request(createApp({ db, clientOrigin })).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.snowflake).toBe('down');
    expect(JSON.stringify(res.body)).not.toContain('secret detail');
  });
});

describe('error contract', () => {
  it('returns the standard 404 shape', async () => {
    const res = await request(createApp({ db: {}, clientOrigin })).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND' });
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('rejects an oversized body with 413 and a request id', async () => {
    const res = await request(createApp({ db: {}, clientOrigin })).post('/api/health').set('Content-Type', 'application/json').send(JSON.stringify({ q: 'x'.repeat(20_000) }));
    expect(res.status).toBe(413);
    expect(res.body.error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    expect(res.body.error.requestId).toBeTruthy();
    expect(res.headers['x-request-id']).toBe(res.body.error.requestId);
  });

  it('gives body-parser errors a request id', async () => {
    const res = await request(createApp({ db: {}, clientOrigin })).post('/api/health').set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(createApp({ db: {}, clientOrigin })).post('/api/health').set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });
});
