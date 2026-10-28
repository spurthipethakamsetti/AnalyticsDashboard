// Hermetic full-stack harness: the REAL Express app (validation, errors, rate limit, SQL validator) and the
// REAL built client, with the database and the language model replaced by deterministic fakes.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../backend/app.js';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const DIST = join(root, 'frontend', 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

const D = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => iso(new Date(D(s).getTime() + n * 864e5));
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function buckets(from, to, grain) {
  const out = [];
  if (grain === 'WEEK') {
    for (let cur = addDays(from, -((D(from).getUTCDay() + 6) % 7)); cur <= to; cur = addDays(cur, 7)) out.push(cur);
  } else if (grain === 'MONTH') {
    let [y, m] = from.split('-').map(Number);
    for (;;) {
      const cur = `${y}-${String(m).padStart(2, '0')}-01`;
      if (cur > to) break;
      out.push(cur);
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
  } else {
    for (let cur = from; cur <= to; cur = addDays(cur, 1)) out.push(cur);
  }
  return out;
}

const SCALE = [[/COUNT\(DISTINCT VIEWER_ID\)/, 0.3], [/SUM\(VIEWING_MINUTES\)/, 37], [/SUM\(AD_IMPRESSIONS\)/, 3.5], [/SUM\(GROSS_AD_REVENUE\)/, 0.05]];
const scaleFor = (sql) => SCALE.find(([re]) => re.test(sql))?.[1] ?? 1;

const FILTERS = {
  platforms: ['Mobile', 'Smart TV', 'Desktop', 'Tablet'].map((v) => [v, v]),
  countries: [['US', 'United States'], ['IN', 'India'], ['GB', 'United Kingdom'], ['CA', 'Canada']],
  mediaTypes: ['Episode', 'Clip', 'Movie'].map((v) => [v, v]),
  streamingTypes: ['LIVE', 'VOD'].map((v) => [v, v]),
  accessTypes: ['Ad-supported', 'Subscription'].map((v) => [v, v]),
  genres: ['Drama', 'Sci-Fi', 'Comedy'].map((v) => [v, v]),
  networks: ['Northlight', 'Harbor TV'].map((v) => [v, v]),
};
const BREAKDOWNS = [
  [/AS KEY, PLATFORM AS LABEL/, [['Mobile', 44], ['Smart TV', 25], ['Desktop', 18], ['Tablet', 13]]],
  [/COUNTRY_CODE AS KEY/, [['US', 40, 'United States'], ['IN', 30, 'India'], ['GB', 18, 'United Kingdom'], ['CA', 12, 'Canada']]],
  [/MEDIA_TYPE AS KEY/, [['Episode', 37], ['Clip', 32], ['Movie', 31]]],
  [/ACCESS_TYPE AS KEY/, [['Ad-supported', 62], ['Subscription', 38]]],
  [/STREAMING_TYPE AS KEY/, [['VOD', 55], ['LIVE', 45]]],
  [/SERIES_TITLE AS KEY/, [['The Last Signal', 40], ['Harbor Lights', 20]]],
  [/GENRE AS KEY/, [['Drama', 45], ['Sci-Fi', 35], ['Comedy', 20]]],
  [/NETWORK_NAME AS KEY/, [['Northlight', 60], ['Harbor TV', 40]]],
];
const TITLES = ['The Last Signal S1E1', 'Midnight Run', 'Harbor Lights S1E2', 'Paper Kingdoms', 'Glass Orchard'];
const SHOWS = [['SER1', 'The Last Signal', 'Series', 'Sci-Fi'], ['MOV1', 'Midnight Run', 'Movie', 'Drama'], ['SER2', 'Harbor Lights', 'Series', 'Drama'], ['MOV2', 'Paper Kingdoms', 'Movie', 'Comedy']];

/** Answers each query shape the app issues. Filtered requests return half the numbers so refiltering is observable. */
function fakeExecute(state) {
  return async (sql, binds = [], opts = {}) => {
    state.sqlLog.push(sql);
    state.bindLog.push(binds);
    if (opts.queryTag === 'nl-sql') {
      state.nlCalls.push(sql);
      if (/GROUP BY.*COUNTRY/i.test(sql)) return [{ COUNTRY_NAME: 'United States', AD_REVENUE: 237561.51 }, { COUNTRY_NAME: 'United Kingdom', AD_REVENUE: 79798.47 }, { COUNTRY_NAME: 'Canada', AD_REVENUE: 50495.18 }];
      if (/EVENT_DATE/i.test(sql) && /GROUP BY/i.test(sql)) return Array.from({ length: 14 }, (_, i) => ({ EVENT_DATE: addDays('2026-10-04', i), VIEWS: 50000 + i * 2000 }));
      return [{ VIEWS: 7431668 }];
    }
    if (/MIN\(EVENT_DATE\)/.test(sql)) return [{ MIN_DATE: '2026-04-21', MAX_DATE: '2026-10-17' }];

    const filtered = binds.some((b) => !isDate(b));
    const f = filtered ? 0.5 : 1;
    if (/AS K, /.test(sql)) return Object.entries(FILTERS).flatMap(([k, list]) => list.map(([V, L]) => ({ K: k, V, L })));
    if (/NEW_CUR/.test(sql)) {
      return [{ NEW_CUR: 3000 * f, CAN_CUR: 900 * f, NEW_PREV: 2500 * f, CAN_PREV: 1000 * f, ACTIVE_END: 55_908 * f, ACTIVE_START: 52_773 * f }];
    }
    if (/RN = 1/.test(sql)) {
      return SHOWS.map(([SHOW_ID, SHOW_TITLE, KIND, GENRE], i) => ({ SHOW_ID, SHOW_TITLE, KIND, GENRE, THUMBNAIL: `/posters/${SHOW_ID}.svg`, N: Math.round((900 - i * 200) * f) }));
    }
    if (/SHOW_ID/.test(sql)) {
      return SHOWS.map(([SHOW_ID, SHOW_TITLE, KIND, GENRE], i) => ({ SHOW_ID, SHOW_TITLE, KIND, GENRE, THUMBNAIL: `/posters/${SHOW_ID}.svg`, VIEWS: (46868 - i * 7000) * f, MINUTES: 1_800_000 * f, VIEWERS: (44204 - i * 6500) * f, IMPRESSIONS: 169464 * f, REVENUE: 2584 * f, COMPLETION: 71.5 }));
    }
    if (/CUR_VIEWS/.test(sql)) {
      return [{
        CUR_VIEWS: 1_589_201 * f, PREV_VIEWS: 1_360_000 * f, CUR_MINUTES: 58_350_000 * f, PREV_MINUTES: 50_600_000 * f,
        CUR_VIEWERS: 428_845 * f, PREV_VIEWERS: 418_600 * f, CUR_IMPRESSIONS: 5_507_345 * f, PREV_IMPRESSIONS: 4_760_000 * f,
        CUR_REVENUE: 83_647.48 * f, PREV_REVENUE: 72_300 * f, CUR_COMPLETION: 72.4, PREV_COMPLETION: 70.1,
      }];
    }
    if (/DATE_TRUNC\('(DAY|WEEK|MONTH)'/.test(sql)) {
      const grain = sql.match(/DATE_TRUNC\('(DAY|WEEK|MONTH)'/)[1];
      const sub = /VIEWER_CANCEL_DATE\), 'YYYY/.test(sql) ? 0.01 : /VIEWER_SIGNUP_DATE\), 'YYYY/.test(sql) ? 0.03 : 1; // subscriber series: cancelled < new
      return buckets(binds[0], binds[1], grain).map((D_, i) => ({ D: D_, V: Math.round((50000 + (i % 7) * 3000) * scaleFor(sql) * f * sub) }));
    }
    if (/AS KEY/.test(sql)) {
      const [, items] = BREAKDOWNS.find(([re]) => re.test(sql)) ?? [null, []];
      return items.map(([KEY, pct, LABEL]) => ({ KEY, LABEL: LABEL ?? KEY, V: Math.round(pct * 10_000 * scaleFor(sql) * f) }));
    }
    if (/MEDIA_ID, MEDIA_TITLE, MEDIA_TYPE/.test(sql)) {
      return TITLES.map((t, i) => ({ MEDIA_ID: `M${i}`, MEDIA_TITLE: t, MEDIA_TYPE: ['Episode', 'Clip', 'Movie'][i % 3], GENRE: 'Drama', NETWORK_NAME: 'Northlight', THUMBNAIL: `/posters/M${i}.svg`, PUBLISHED: '2026-09-01', COMPLETION: 70, VIEWS: (46868 - i * 7000) * f, MINUTES: 1_800_000 * f, VIEWERS: (44204 - i * 6500) * f, IMPRESSIONS: 169464 * f, REVENUE: 2584 * f }));
    }
    if (/ILIKE/.test(sql)) {
      const needle = binds[0].replace(/[%\\]/g, '').toLowerCase();
      return (/MEDIA_TITLE/.test(sql) ? TITLES : ['The Last Signal', 'Harbor Lights']).filter((t) => t.toLowerCase().includes(needle)).map((V) => ({ V, N: 1 }));
    }
    return [];
  };
}

/** Model double: maps the question to SQL, or to something hostile, like a manipulated model would. */
function fakeComplete(state) {
  return async ({ user }) => {
    state.llmCalls.push(user);
    const q = user.toLowerCase();
    let text;
    if (state.llmOverride) text = state.llmOverride(user);
    else if (/drop|delete|hack/.test(q)) text = 'DROP TABLE ANALYTICS_DB.PUBLIC.FACT_VIEWING';
    else if (/weather/.test(q)) text = 'CANNOT_ANSWER';
    else if (/daily|per day/.test(q)) text = 'SELECT EVENT_DATE, COUNT(*) AS views FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS GROUP BY EVENT_DATE ORDER BY EVENT_DATE';
    else if (/country|countries|revenue/.test(q)) text = 'SELECT COUNTRY_NAME, SUM(GROSS_AD_REVENUE) AS ad_revenue FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS GROUP BY COUNTRY_NAME ORDER BY ad_revenue DESC LIMIT 3';
    else text = '```sql\nSELECT COUNT(*) AS views FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS\n```';
    return { text, model: 'fake-model' };
  };
}

async function serveStatic(req, res) {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  let file = join(DIST, path);
  if (!file.startsWith(DIST) || !existsSync(file) || path === '') file = join(DIST, 'index.html'); // SPA fallback; no traversal
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(await readFile(file));
}

/** Starts the stack on a random local port. `askLimit` overrides the rate limit (default: effectively off for UI tests). */
export async function startStack({ askLimit = { max: 10_000 } } = {}) {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('frontend/dist is missing. Run `npm run build` first.');
  const state = { sqlLog: [], bindLog: [], nlCalls: [], llmCalls: [], llmOverride: null };
  const db = { executeQuery: fakeExecute(state), ping: async () => {} };
  const llm = { complete: fakeComplete(state) };

  let origin = 'http://127.0.0.1:0';
  const app = createApp({ db, llm, askLimit, clientOrigin: 'http://localhost:5173' });
  const server = http.createServer((req, res) => (req.url.startsWith('/api') ? app(req, res) : serveStatic(req, res)));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;

  return { url: origin, state, close: () => new Promise((r) => server.close(r)) };
}
