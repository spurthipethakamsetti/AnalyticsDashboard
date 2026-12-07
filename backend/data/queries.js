import { VIEW, METRICS, METRIC_KEYS, DIMENSIONS, GRAINS, TITLE_SORTS, AUDIENCE_KINDS } from './metrics.js';
import { buildFilters, buildWhere } from './where.js';
import { addDays, bucketEnd, eachDay, previousPeriod } from './dates.js';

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

/**
 * A cheap fingerprint of the data: it changes whenever sessions are added or a viewer cancels, so cached
 * answers can be refreshed the moment new data lands instead of waiting for a timer.
 */
export async function getDataVersion(db) {
  const [row] = await db.executeQuery(
    `SELECT COUNT(*) AS N, TO_VARCHAR(MAX(START_UTC_TIME), 'YYYYMMDDHH24MISS') AS LAST_AT, COUNT_IF(VIEWER_CANCEL_DATE IS NOT NULL) AS CANCELLED FROM ${VIEW}`,
  );
  return `${row?.N ?? 0}-${row?.LAST_AT ?? 'none'}-${row?.CANCELLED ?? 0}`;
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
      distinct('genres', 'GENRE'),
      distinct('networks', 'NETWORK_NAME'),
    ].join(' UNION ALL ') + ' ORDER BY K, L',
  );
  const out = { dateBounds: bounds, platforms: [], countries: [], mediaTypes: [], streamingTypes: [], accessTypes: [], genres: [], networks: [] };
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

/** Titles watched in the range, ordered by a metric (or newest first when metric = 'latest'). */
export async function getTopTitles(db, f, { metric, limit }) {
  const where = buildWhere(f);
  const select = METRIC_KEYS.map((k) => `${METRICS[k].agg} AS ${k.toUpperCase()}`).join(', ');
  const rows = await db.executeQuery(
    `SELECT MEDIA_ID, MEDIA_TITLE, MEDIA_TYPE, GENRE, NETWORK_NAME, THUMBNAIL, TO_VARCHAR(PUBLISHED_DATE, 'YYYY-MM-DD') AS PUBLISHED, ${select} FROM ${VIEW} WHERE ${where.sql} GROUP BY MEDIA_ID, MEDIA_TITLE, MEDIA_TYPE, GENRE, NETWORK_NAME, THUMBNAIL, PUBLISHED_DATE ORDER BY ${TITLE_SORTS[metric]}, MEDIA_ID LIMIT ${Number(limit)}`,
    where.binds,
  );
  return {
    metric,
    range: { from: f.from, to: f.to },
    items: rows.map((r) => ({
      mediaId: r.MEDIA_ID,
      title: r.MEDIA_TITLE,
      mediaType: r.MEDIA_TYPE,
      genre: r.GENRE,
      network: r.NETWORK_NAME,
      thumbnail: r.THUMBNAIL,
      published: r.PUBLISHED,
      ...Object.fromEntries(METRIC_KEYS.map((k) => [k, num(r[k.toUpperCase()])])),
    })),
  };
}

// ---- Audience: subscribers are viewers; "new" = signed up in the range, "cancelled" = cancelled in it. ----
// Date filters here use the viewer's signup/cancel dates, so only the list filters (no event date) apply.

const pctChange = (value, previous) => (previous === 0 ? null : Number((((value - previous) / Math.abs(previous)) * 100).toFixed(2)));

/** Subscriber totals for the range, compared with the previous period. */
export async function getAudience(db, f) {
  const prev = previousPeriod(f.from, f.to);
  const before = addDays(f.from, -1);
  const filters = buildFilters(f);
  const inRange = (col) => `COUNT(DISTINCT IFF(${col} BETWEEN TO_DATE(?) AND TO_DATE(?), VIEWER_ID, NULL))`;
  const active = 'COUNT(DISTINCT IFF(VIEWER_SIGNUP_DATE <= TO_DATE(?) AND (VIEWER_CANCEL_DATE IS NULL OR VIEWER_CANCEL_DATE > TO_DATE(?)), VIEWER_ID, NULL))';
  const [row] = await db.executeQuery(
    `SELECT ${inRange('VIEWER_SIGNUP_DATE')} AS NEW_CUR, ${inRange('VIEWER_CANCEL_DATE')} AS CAN_CUR, ${inRange('VIEWER_SIGNUP_DATE')} AS NEW_PREV, ${inRange('VIEWER_CANCEL_DATE')} AS CAN_PREV, ${active} AS ACTIVE_END, ${active} AS ACTIVE_START FROM ${VIEW}${filters.clauses.length ? ` WHERE ${filters.clauses.join(' AND ')}` : ''}`,
    [f.from, f.to, f.from, f.to, prev.from, prev.to, prev.from, prev.to, f.to, f.to, before, before, ...filters.binds],
  );
  const { min } = await boundsOf(db);
  const previousComplete = Boolean(min) && prev.from >= min;
  const added = num(row?.NEW_CUR);
  const cancelled = num(row?.CAN_CUR);
  const net = added - cancelled;
  const previousNet = num(row?.NEW_PREV) - num(row?.CAN_PREV);
  const total = num(row?.ACTIVE_END);
  const start = num(row?.ACTIVE_START);
  return {
    range: { from: f.from, to: f.to },
    previousRange: { from: prev.from, to: prev.to },
    previousComplete,
    subscribers: {
      total,
      new: added,
      cancelled,
      net,
      previousNet,
      start,
      churnPct: start === 0 ? null : Number(((cancelled / start) * 100).toFixed(2)),
      growthPct: start === 0 ? null : Number((((total - start) / start) * 100).toFixed(2)),
      netChangePct: previousComplete ? pctChange(net, previousNet) : null,
    },
  };
}

/** New / cancelled / net subscribers per day, week or month. */
export async function getSubscriberSeries(db, f, { kind, grain }) {
  const kinds = kind === 'overall' ? ['new', 'cancelled'] : [kind];
  const filters = buildFilters(f);
  const results = await Promise.all(
    kinds.map((k) => {
      const col = AUDIENCE_KINDS[k];
      return db.executeQuery(
        `SELECT TO_VARCHAR(DATE_TRUNC('${GRAINS[grain]}', ${col}), 'YYYY-MM-DD') AS D, COUNT(DISTINCT VIEWER_ID) AS V FROM ${VIEW} WHERE ${[`${col} BETWEEN TO_DATE(?) AND TO_DATE(?)`, ...filters.clauses].join(' AND ')} GROUP BY 1 ORDER BY 1`,
        [f.from, f.to, ...filters.binds],
      );
    }),
  );
  const sign = { new: 1, cancelled: kind === 'overall' ? -1 : 1 };
  const byDate = new Map();
  results.forEach((rows, i) => {
    for (const r of rows) byDate.set(r.D, (byDate.get(r.D) ?? 0) + sign[kinds[i]] * num(r.V));
  });
  const dates = grain === 'day' ? eachDay(f.from, f.to) : [...byDate.keys()].sort();
  return {
    kind,
    grain,
    range: { from: f.from, to: f.to },
    points: dates.map((date) => ({
      date,
      value: byDate.get(date) ?? 0,
      ...(grain !== 'day' && (date < f.from || bucketEnd(date, grain) > f.to) && { partial: true }),
    })),
  };
}

// A "show" is a series (all its episodes and trailers together) or a standalone movie / live channel, so a
// poster row lists each poster once.
const SHOW_ID = 'COALESCE(SERIES_ID, MEDIA_ID)';
const SHOW_TITLE = "COALESCE(NULLIF(SERIES_TITLE, 'No series'), MEDIA_TITLE)";
const SHOW_KIND = "IFF(SERIES_ID IS NULL, MEDIA_TYPE, 'Series')";

/** Shows (series, movies, live channels) ranked by a metric: the "Trending now" poster row. */
export async function getTrending(db, f, { metric, limit }) {
  const where = buildWhere(f);
  const select = METRIC_KEYS.map((k) => `${METRICS[k].agg} AS ${k.toUpperCase()}`).join(', ');
  const rows = await db.executeQuery(
    `SELECT ${SHOW_ID} AS SHOW_ID, ${SHOW_TITLE} AS SHOW_TITLE, ${SHOW_KIND} AS KIND, GENRE, THUMBNAIL, ${select} FROM ${VIEW} WHERE ${where.sql} GROUP BY 1, 2, 3, 4, 5 ORDER BY ${metric.toUpperCase()} DESC, SHOW_ID LIMIT ${Number(limit)}`,
    where.binds,
  );
  return {
    metric,
    range: { from: f.from, to: f.to },
    items: rows.map((r) => ({
      id: r.SHOW_ID,
      title: r.SHOW_TITLE,
      kind: r.KIND,
      genre: r.GENRE,
      thumbnail: r.THUMBNAIL,
      ...Object.fromEntries(METRIC_KEYS.map((k) => [k, num(r[k.toUpperCase()])])),
    })),
  };
}

/** Shows that new subscribers watched first (each new subscriber counts once, for their first session). */
export async function getTopTitlesByNewSubscribers(db, f, { limit }) {
  const filters = buildFilters(f);
  const where = ['VIEWER_SIGNUP_DATE BETWEEN TO_DATE(?) AND TO_DATE(?)', ...filters.clauses].join(' AND ');
  const rows = await db.executeQuery(
    `SELECT SHOW_ID, SHOW_TITLE, KIND, GENRE, THUMBNAIL, COUNT(*) AS N FROM (SELECT ${SHOW_ID} AS SHOW_ID, ${SHOW_TITLE} AS SHOW_TITLE, ${SHOW_KIND} AS KIND, GENRE, THUMBNAIL, ROW_NUMBER() OVER (PARTITION BY VIEWER_ID ORDER BY START_UTC_TIME, EVENT_ID) AS RN FROM ${VIEW} WHERE ${where}) WHERE RN = 1 GROUP BY 1, 2, 3, 4, 5 ORDER BY N DESC, SHOW_ID LIMIT ${Number(limit)}`,
    [f.from, f.to, ...filters.binds],
  );
  return {
    range: { from: f.from, to: f.to },
    items: rows.map((r) => ({ id: r.SHOW_ID, title: r.SHOW_TITLE, kind: r.KIND, genre: r.GENRE, thumbnail: r.THUMBNAIL, newSubscribers: num(r.N) })),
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
