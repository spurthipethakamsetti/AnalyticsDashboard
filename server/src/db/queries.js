import { VIEW, METRICS, METRIC_KEYS, DIMENSIONS, GRAINS } from './metrics.js';
import { buildWhere } from './where.js';
import { addDays, bucketEnd, eachDay, previousPeriod } from '../lib/dates.js';

// All dashboard SQL lives here. Every value is a bind variable; identifiers
// come only from the allowlists in metrics.js.

const num = (v) => (v === null || v === undefined ? 0 : Number(v));

/** Min/max event date in the data. */
export async function getDateBounds(db) {
  const [row] = await db.executeQuery(
    `SELECT TO_VARCHAR(MIN(EVENT_DATE), 'YYYY-MM-DD') AS MIN_DATE, TO_VARCHAR(MAX(EVENT_DATE), 'YYYY-MM-DD') AS MAX_DATE FROM ${VIEW}`,
  );
  return { min: row?.MIN_DATE ?? null, max: row?.MAX_DATE ?? null };
}

const DEFAULT_RANGE_DAYS = 14;

/** Uses the (cacheable) bounds provider when the caller supplies one. */
const boundsOf = (db) => (db.getBounds ? db.getBounds() : getDateBounds(db));

/** Fills missing from/to: the last 14 days of data. */
export async function resolveRange(db, f) {
  if (f.from && f.to) return { ...f };
  const { min, max } = await boundsOf(db);
  if (!max) return { ...f, from: f.from ?? '1970-01-01', to: f.to ?? '1970-01-01' };
  const to = f.to ?? max;
  let from = f.from ?? addDays(to, -(DEFAULT_RANGE_DAYS - 1));
  if (!f.from && min && from < min) from = min;
  return { ...f, from, to };
}

export async function getFilterOptions(db) {
  const bounds = await boundsOf(db);
  const distinct = (key, col, label = col) =>
    `SELECT '${key}' AS K, ${col} AS V, ${label} AS L FROM ${VIEW} GROUP BY ${col}, ${label}`;
  const rows = await db.executeQuery(
    [
      distinct('platforms', 'PLATFORM'),
      distinct('countries', 'COUNTRY_CODE', 'COUNTRY_NAME'),
      distinct('mediaTypes', 'MEDIA_TYPE'),
      distinct('streamingTypes', 'STREAMING_TYPE'),
      distinct('accessTypes', 'ACCESS_TYPE'),
    ].join(' UNION ALL ') + ' ORDER BY K, L',
  );
  const out = { dateBounds: bounds, platforms: [], countries: [], mediaTypes: [], streamingTypes: [], accessTypes: [] };
  for (const r of rows) out[r.K].push({ value: r.V, label: r.L });
  return out;
}

/** Current vs. previous period for every KPI, in one scan. */
export async function getKpis(db, f) {
  const prev = previousPeriod(f.from, f.to);
  const select = METRIC_KEYS.map((k) => `${METRICS[k].cond('IS_CUR')} AS CUR_${k.toUpperCase()}, ${METRICS[k].cond('NOT IS_CUR')} AS PREV_${k.toUpperCase()}`).join(', ');
  const where = buildWhere(f, { from: prev.from });
  const [row] = await db.executeQuery(
    `WITH E AS (SELECT *, EVENT_DATE >= TO_DATE(?) AS IS_CUR FROM ${VIEW} WHERE ${where.sql}) SELECT ${select} FROM E`,
    [f.from, ...where.binds],
  );
  // A % change is only meaningful when the whole previous period lies inside the data.
  const { min } = await boundsOf(db);
  const previousComplete = Boolean(min) && prev.from >= min;
  const kpis = {};
  for (const k of METRIC_KEYS) {
    const value = num(row?.[`CUR_${k.toUpperCase()}`]);
    const previous = num(row?.[`PREV_${k.toUpperCase()}`]);
    kpis[k] = {
      label: METRICS[k].label,
      value,
      previous,
      changePct: !previousComplete || previous === 0 ? null : Number((((value - previous) / previous) * 100).toFixed(2)),
    };
  }
  return { range: { from: f.from, to: f.to }, previousRange: { from: prev.from, to: prev.to }, previousComplete, kpis };
}

async function seriesFor(db, f, metric, grain, dates) {
  const where = buildWhere(f, dates);
  const rows = await db.executeQuery(
    `SELECT TO_VARCHAR(DATE_TRUNC('${GRAINS[grain]}', EVENT_DATE), 'YYYY-MM-DD') AS D, ${METRICS[metric].agg} AS V FROM ${VIEW} WHERE ${where.sql} GROUP BY 1 ORDER BY 1`,
    where.binds,
  );
  // A week/month bucket that sticks out of the selected range only covers part of it.
  const from = dates?.from ?? f.from;
  const to = dates?.to ?? f.to;
  return rows.map((r) => ({
    date: r.D,
    value: num(r.V),
    ...(grain !== 'day' && (r.D < from || bucketEnd(r.D, grain) > to) && { partial: true }),
  }));
}

function fillDays(points, from, to) {
  const byDate = new Map(points.map((p) => [p.date, p.value]));
  return eachDay(from, to).map((date) => ({ date, value: byDate.get(date) ?? 0 }));
}

export async function getTimeseries(db, f, { metric, grain, compare }) {
  const prev = previousPeriod(f.from, f.to);
  const [cur, previous] = await Promise.all([
    seriesFor(db, f, metric, grain),
    compare ? seriesFor(db, f, metric, grain, { from: prev.from, to: prev.to }) : null,
  ]);
  const dense = grain === 'day';
  return {
    metric,
    grain,
    range: { from: f.from, to: f.to },
    points: dense ? fillDays(cur, f.from, f.to) : cur,
    ...(compare && { previousRange: { from: prev.from, to: prev.to }, previous: dense ? fillDays(previous, prev.from, prev.to) : previous }),
  };
}

export async function getBreakdown(db, f, { metric, by, limit }) {
  const where = buildWhere(f);
  const { value: valueCol, label: labelCol } = DIMENSIONS[by];
  const rows = await db.executeQuery(
    `SELECT ${valueCol} AS KEY, ${labelCol} AS LABEL, ${METRICS[metric].agg} AS V FROM ${VIEW} WHERE ${where.sql} GROUP BY ${valueCol}, ${labelCol} ORDER BY V DESC, LABEL LIMIT ${Number(limit)}`,
    where.binds,
  );
  // key = the value to send back as a filter (e.g. country code); label = what to display.
  return { metric, by, range: { from: f.from, to: f.to }, items: rows.map((r) => ({ key: r.KEY, label: r.LABEL, value: num(r.V) })) };
}

export async function getTopTitles(db, f, { metric, limit }) {
  const where = buildWhere(f);
  const select = METRIC_KEYS.map((k) => `${METRICS[k].agg} AS ${k.toUpperCase()}`).join(', ');
  const rows = await db.executeQuery(
    `SELECT MEDIA_ID, MEDIA_TITLE, MEDIA_TYPE, ${select} FROM ${VIEW} WHERE ${where.sql} GROUP BY MEDIA_ID, MEDIA_TITLE, MEDIA_TYPE ORDER BY ${metric.toUpperCase()} DESC, MEDIA_ID LIMIT ${Number(limit)}`,
    where.binds,
  );
  return {
    metric,
    range: { from: f.from, to: f.to },
    items: rows.map((r) => ({
      mediaId: r.MEDIA_ID,
      title: r.MEDIA_TITLE,
      mediaType: r.MEDIA_TYPE,
      ...Object.fromEntries(METRIC_KEYS.map((k) => [k, num(r[k.toUpperCase()])])),
    })),
  };
}

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Typeahead for title / series filters. */
export async function searchValues(db, kind, { q, limit }) {
  const col = kind === 'titles' ? 'MEDIA_TITLE' : 'SERIES_TITLE';
  const rows = await db.executeQuery(
    `SELECT ${col} AS V, COUNT(*) AS N FROM ${VIEW} WHERE ${col} ILIKE ? ESCAPE '\\\\' GROUP BY ${col} ORDER BY N DESC, V LIMIT ${Number(limit)}`,
    [`%${escapeLike(q)}%`],
  );
  return { items: rows.map((r) => r.V) };
}
