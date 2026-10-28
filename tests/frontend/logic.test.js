import { describe, it, expect } from 'vitest';
import { toQuery } from '../../frontend/helpers/client.js';
import { formatCompact, formatDelta, formatDay, formatFull, addDays } from '../../frontend/helpers/format.js';
import { initialState, parseSearch, reducer, resolveRange, toSearch } from '../../frontend/helpers/filters.js';
import { buildRows } from '../../frontend/components/TimeSeriesPanel.jsx';

describe('toQuery', () => {
  it('sorts keys, joins sorted arrays, and drops empty values', () => {
    expect(toQuery({ b: 2, a: ['y', 'x'], c: '', d: [], e: undefined, f: null, g: false })).toBe('a=x%2Cy&b=2');
  });
  it('encodes values and maps true to 1', () => {
    expect(toQuery({ q: 'a b&c', compare: true })).toBe('compare=1&q=a%20b%26c');
  });
});

describe('formatting', () => {
  it('compacts numbers, converting minutes to hours and formatting money', () => {
    expect(formatCompact('views', 1_589_201)).toBe('1.6M');
    expect(formatCompact('minutes', 58_350_000)).toBe('972.5K');
    expect(formatCompact('revenue', 83_647.48)).toBe('$83.6K');
    expect(formatCompact('revenue', 12.5)).toBe('$12.50');
    expect(formatFull('viewers', 428_845)).toBe('428,845');
    expect(formatFull('revenue', 2584.4)).toBe('$2,584');
  });
  it('formats deltas and dates without timezone drift', () => {
    expect(formatDelta(16.75)).toBe('16.8%');
    expect(formatDelta(-4.77)).toBe('4.8%');
    expect(formatDelta(null)).toBeNull();
    expect(formatDay('2026-10-04')).toBe('Oct 4');
    expect(formatDay('2026-10-04', { year: true })).toBe('Oct 4, 2026');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('filter state', () => {
  const bounds = { min: '2026-04-21', max: '2026-10-17' };

  it('anchors presets to the last day of data, not today', () => {
    expect(resolveRange({ ...initialState, preset: '7' }, bounds)).toEqual({ from: '2026-10-11', to: '2026-10-17' });
    expect(resolveRange({ ...initialState, preset: 'all' }, bounds)).toEqual({ from: '2026-04-21', to: '2026-10-17' });
    expect(resolveRange({ ...initialState, preset: '90' }, { min: '2026-09-01', max: '2026-10-17' }).from).toBe('2026-09-01');
  });
  it('waits for bounds, but custom ranges need none', () => {
    expect(resolveRange(initialState, undefined)).toBeNull();
    expect(resolveRange({ ...initialState, preset: 'custom', from: '2026-10-01', to: '2026-10-05' }, undefined)).toEqual({ from: '2026-10-01', to: '2026-10-05' });
  });
  it('round-trips through the URL and omits defaults', () => {
    expect(toSearch(initialState)).toBe('');
    let s = reducer(initialState, { type: 'toggle', key: 'country', value: 'US' });
    s = reducer(s, { type: 'toggle', key: 'platform', value: 'Smart TV' });
    s = reducer(s, { type: 'metric', metric: 'revenue' });
    s = reducer(s, { type: 'custom', from: '2026-10-01', to: '2026-10-07' });
    const back = parseSearch(toSearch(s));
    expect(back).toMatchObject({ preset: 'custom', from: '2026-10-01', to: '2026-10-07', metric: 'revenue' });
    expect(back.lists.country).toEqual(['US']);
    expect(back.lists.platform).toEqual(['Smart TV']);
  });
  it('ignores junk in the URL', () => {
    const s = parseSearch('?metric=hax&grain=year&range=3&from=nope&to=2026-10-01');
    expect(s).toMatchObject({ metric: 'views', grain: 'day', preset: '28' });
  });
  it('toggles a value on and off, and clears all lists', () => {
    const on = reducer(initialState, { type: 'toggle', key: 'title', value: 'A' });
    expect(on.lists.title).toEqual(['A']);
    expect(reducer(on, { type: 'toggle', key: 'title', value: 'A' }).lists.title).toEqual([]);
    expect(reducer(on, { type: 'clear' }).lists.title).toEqual([]);
  });
});

describe('buildRows', () => {
  it('joins the previous period by position and carries partial flags', () => {
    const rows = buildRows({
      points: [{ date: '2026-10-01', value: 5, partial: true }, { date: '2026-10-02', value: 7 }],
      previous: [{ date: '2026-09-24', value: 4 }],
    });
    expect(rows[0]).toMatchObject({ value: 5, previous: 4, previousDate: '2026-09-24', partial: true });
    expect(rows[1].previous).toBeUndefined();
  });
  it('is empty without data', () => expect(buildRows(null)).toEqual([]));
});
