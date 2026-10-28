import { describe, it, expect } from 'vitest';
import { buildWhere } from '../../backend/data/where.js';
import { parseQuery } from '../../backend/middleware/params.js';
import { previousPeriod, daySpan, addDays, isValidIsoDate } from '../../backend/data/dates.js';

describe('dates', () => {
  it('computes the equally long previous period', () => {
    expect(previousPeriod('2026-10-01', '2026-10-07')).toEqual({ from: '2026-09-24', to: '2026-09-30', days: 7 });
  });
  it('counts inclusive spans and crosses month boundaries', () => {
    expect(daySpan('2026-09-15', '2026-10-15')).toBe(31);
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('rejects impossible dates', () => {
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2026-2-3')).toBe(false);
  });
});

describe('buildWhere', () => {
  it('uses only placeholders for values', () => {
    const w = buildWhere({ from: '2026-10-01', to: '2026-10-07', platform: ['Mobile', "x' OR 1=1 --"], country: ['US'] });
    expect(w.sql).toBe('EVENT_DATE BETWEEN TO_DATE(?) AND TO_DATE(?) AND PLATFORM IN (?, ?) AND COUNTRY_CODE IN (?)');
    expect(w.sql).not.toContain('OR 1=1');
    expect(w.binds).toEqual(['2026-10-01', '2026-10-07', 'Mobile', "x' OR 1=1 --", 'US']);
  });
  it('skips empty lists and honours a date override', () => {
    const w = buildWhere({ from: 'a', to: 'b', platform: [] }, { from: 'z' });
    expect(w.sql).toBe('EVENT_DATE BETWEEN TO_DATE(?) AND TO_DATE(?)');
    expect(w.binds).toEqual(['z', 'b']);
  });
});

describe('parseQuery', () => {
  it('parses comma lists and repeated params, de-duplicated', () => {
    const p = parseQuery('kpis', { platform: 'Mobile,Tablet', country: ['US', 'US', 'GB'] });
    expect(p.platform).toEqual(['Mobile', 'Tablet']);
    expect(p.country).toEqual(['US', 'GB']);
  });
  it('applies defaults', () => {
    expect(parseQuery('timeseries', {})).toMatchObject({ metric: 'views', grain: 'day', compare: false });
  });
  it.each([
    ['unknown metric', 'timeseries', { metric: 'views; DROP TABLE x' }],
    ['unknown dimension', 'breakdown', { by: 'PLATFORM; --' }],
    ['missing dimension', 'breakdown', {}],
    ['bad date', 'kpis', { from: '2026-13-01' }],
    ['inverted range', 'kpis', { from: '2026-10-10', to: '2026-10-01' }],
    ['range too long', 'kpis', { from: '2024-01-01', to: '2026-01-01' }],
    ['limit too big', 'topTitles', { limit: '5000' }],
    ['too many list items', 'kpis', { platform: Array.from({ length: 60 }, (_, i) => `p${i}`).join(',') }],
  ])('rejects %s with a 400', (_n, schema, query) => {
    expect(() => parseQuery(schema, query)).toThrowError(expect.objectContaining({ status: 400, code: 'BAD_REQUEST' }));
  });
});
