import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../backend/app.js';
import { AppError } from '../../backend/errors.js';

const clientOrigin = 'http://localhost:5173';
const BOUNDS = [{ MIN_DATE: '2026-09-15', MAX_DATE: '2026-10-15' }];

/** Fake db: records every statement; answers by matching SQL text. */
function makeDb(handler = () => []) {
  const calls = [];
  const db = {
    calls,
    ping: async () => {},
    executeQuery: vi.fn(async (sql, binds = []) => {
      calls.push({ sql, binds });
      if (/MIN\(EVENT_DATE\)/.test(sql)) return BOUNDS;
      return handler(sql, binds);
    }),
  };
  return db;
}
const get = (db, url) => request(createApp({ db, clientOrigin })).get(url);

describe('GET /api/kpis', () => {
  const kpiRow = {
    CUR_VIEWS: 200, PREV_VIEWS: 100, CUR_MINUTES: 50, PREV_MINUTES: 0,
    CUR_VIEWERS: 10, PREV_VIEWERS: 10, CUR_IMPRESSIONS: 5, PREV_IMPRESSIONS: 10, CUR_REVENUE: '12.5', PREV_REVENUE: '25',
  };

  it('returns current, previous and % change', async () => {
    const db = makeDb(() => [kpiRow]);
    const res = await get(db, '/api/kpis?from=2026-10-01&to=2026-10-07');
    expect(res.status).toBe(200);
    expect(res.body.previousRange).toEqual({ from: '2026-09-24', to: '2026-09-30' });
    expect(res.body.kpis.views).toMatchObject({ value: 200, previous: 100, changePct: 100 });
    expect(res.body.kpis.minutes.changePct).toBeNull();
    expect(res.body.kpis.revenue).toMatchObject({ value: 12.5, changePct: -50 });
    expect(res.body.previousComplete).toBe(true);
  });

  it('returns no % change when the previous period is not fully inside the data', async () => {
    const db = makeDb(() => [kpiRow]);
    const res = await get(db, '/api/kpis?from=2026-09-20&to=2026-10-15');
    expect(res.body.previousComplete).toBe(false);
    expect(res.body.kpis.views).toMatchObject({ value: 200, changePct: null });
  });

  it('defaults to the last 14 days of data', async () => {
    const db = makeDb(() => [kpiRow]);
    const res = await get(db, '/api/kpis');
    expect(res.body.range).toEqual({ from: '2026-10-02', to: '2026-10-15' });
  });
});

describe('GET /api/timeseries', () => {
  it('zero-fills missing days and aligns the comparison series', async () => {
    const db = makeDb((sql, binds) => (binds[0] === '2026-10-01' ? [{ D: '2026-10-02', V: 7 }] : [{ D: '2026-09-25', V: 3 }]));
    const res = await get(db, '/api/timeseries?from=2026-10-01&to=2026-10-03&metric=minutes&compare=1');
    expect(res.status).toBe(200);
    expect(res.body.points).toEqual([
      { date: '2026-10-01', value: 0 },
      { date: '2026-10-02', value: 7 },
      { date: '2026-10-03', value: 0 },
    ]);
    expect(res.body.previous).toHaveLength(3);
    expect(res.body.previousRange).toEqual({ from: '2026-09-28', to: '2026-09-30' });
  });
});

describe('GET /api/timeseries partial buckets', () => {
  it('flags week buckets that stick out of the range, and only those', async () => {
    const db = makeDb(() => [{ D: '2026-09-14', V: 1 }, { D: '2026-09-21', V: 2 }, { D: '2026-10-12', V: 3 }]);
    const res = await get(db, '/api/timeseries?grain=week&from=2026-09-20&to=2026-10-14');
    expect(res.body.points.map((p) => !!p.partial)).toEqual([true, false, true]);
  });

  it('flags a partial month, never a day', async () => {
    const month = await get(makeDb(() => [{ D: '2026-09-01', V: 1 }, { D: '2026-10-01', V: 2 }]), '/api/timeseries?grain=month&from=2026-09-15&to=2026-10-31');
    expect(month.body.points.map((p) => !!p.partial)).toEqual([true, false]);
    const day = await get(makeDb(() => [{ D: '2026-10-01', V: 1 }]), '/api/timeseries?grain=day&from=2026-10-01&to=2026-10-01');
    expect(day.body.points.every((p) => !p.partial)).toBe(true);
  });
});

describe('GET /api/breakdown and /api/top-titles', () => {
  it('maps rows to items', async () => {
    const db = makeDb(() => [{ KEY: 'Mobile', LABEL: 'Mobile', V: '5' }]);
    const res = await get(db, '/api/breakdown?by=platform&metric=revenue');
    expect(res.body.items).toEqual([{ key: 'Mobile', label: 'Mobile', value: 5 }]);
  });

  it('returns all metrics per title', async () => {
    const db = makeDb(() => [{ MEDIA_ID: 'M1', MEDIA_TITLE: 'T', MEDIA_TYPE: 'Movie', VIEWS: 3, MINUTES: 9, VIEWERS: 2, IMPRESSIONS: 1, REVENUE: '4.5' }]);
    const res = await get(db, '/api/top-titles?limit=5');
    expect(res.body.items[0]).toEqual({ mediaId: 'M1', title: 'T', mediaType: 'Movie', views: 3, minutes: 9, viewers: 2, impressions: 1, revenue: 4.5 });
    expect(db.calls.at(-1).sql).toMatch(/GROUP BY MEDIA_ID, MEDIA_TITLE, MEDIA_TYPE ORDER BY/);
  });
});

describe('GET /api/filters and search', () => {
  it('groups distinct values by key', async () => {
    const db = makeDb(() => [
      { K: 'countries', V: 'US', L: 'United States' },
      { K: 'platforms', V: 'Mobile', L: 'Mobile' },
    ]);
    const res = await get(db, '/api/filters');
    expect(res.body.dateBounds).toEqual({ min: '2026-09-15', max: '2026-10-15' });
    expect(res.body.countries).toEqual([{ value: 'US', label: 'United States' }]);
    expect(res.body.platforms).toEqual([{ value: 'Mobile', label: 'Mobile' }]);
  });

  it('escapes LIKE wildcards in search', async () => {
    const db = makeDb(() => [{ V: 'Title', N: 1 }]);
    const res = await get(db, '/api/search/titles?q=50%25_off');
    expect(res.body.items).toEqual(['Title']);
    expect(db.calls.at(-1).binds).toEqual(['%50\\%\\_off%']);
  });
});

describe('security', () => {
  const attacks = ["x' OR '1'='1", "'; DROP TABLE FACT_STREAM_CONSUMPTION; --", '" UNION SELECT * FROM DIM_MEDIA --', '${process.env.HOME}'];

  it.each(attacks)('never places filter value %s into SQL text', async (attack) => {
    const db = makeDb(() => []);
    const qs = new URLSearchParams({ platform: attack, title: attack, series: attack, from: '2026-10-01', to: '2026-10-07' });
    await get(db, `/api/kpis?${qs}`);
    await get(db, `/api/top-titles?${qs}`);
    await get(db, `/api/breakdown?by=country&${qs}`);
    for (const c of db.calls) {
      expect(c.sql).not.toContain(attack);
      expect(c.sql).not.toMatch(/DROP|UNION SELECT/i);
    }
    expect(db.calls.some((c) => c.binds.includes(attack))).toBe(true);
  });

  it.each([
    '/api/timeseries?metric=views;DROP',
    '/api/breakdown?by=PLATFORM%20FROM%20DIM_MEDIA--',
    '/api/timeseries?grain=day;--',
    '/api/kpis?from=2026-10-01%27--',
    '/api/top-titles?limit=1;DROP',
  ])('rejects %s before touching the database', async (url) => {
    const db = makeDb(() => []);
    const res = await get(db, url);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(db.executeQuery).not.toHaveBeenCalled();
  });

  it('queries only the curated view', async () => {
    const db = makeDb(() => []);
    for (const u of ['/api/filters', '/api/kpis', '/api/timeseries', '/api/breakdown?by=series', '/api/top-titles', '/api/search/titles?q=a']) await get(db, u);
    for (const c of db.calls) {
      expect(c.sql).toContain('V_STREAM_EVENTS');
      expect(c.sql).not.toMatch(/FACT_STREAM_CONSUMPTION|DIM_MEDIA|DIM_SERIES/);
    }
  });
});

describe('database failures', () => {
  it.each([
    [new AppError('DB_UNAVAILABLE', 503, 'The database is currently unavailable.'), 503],
    [new AppError('DB_TIMEOUT', 504, 'The database query timed out.'), 504],
    [new AppError('DB_QUERY_ERROR', 500, 'The database query failed.', { cause: new Error('SQL compilation error: internal detail') }), 500],
  ])('maps %s to %i without leaking details', async (err, status) => {
    const db = { executeQuery: async () => { throw err; } };
    const res = await get(db, '/api/kpis?from=2026-10-01&to=2026-10-07');
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(err.code);
    expect(JSON.stringify(res.body)).not.toContain('internal detail');
  });
});
