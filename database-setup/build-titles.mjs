// Builds the mock title catalog: writes 05a_titles.sql (DIM_TITLE + a helper weight table) and one SVG poster per
// series / movie / live channel into frontend/public/posters/. Run: node database-setup/build-titles.mjs
// Titles, networks and posters are all invented. No real artwork is used.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const postersDir = join(here, '..', 'frontend', 'public', 'posters');

// genre -> poster gradient [top, bottom]
const GENRES = {
  'Sci-Fi': ['#2b1b6b', '#0f9bd7'], Drama: ['#7a1f3d', '#e0674f'], Documentary: ['#14532d', '#d9a441'],
  Comedy: ['#b45309', '#f6c445'], Crime: ['#111827', '#7f1d1d'], Kids: ['#0e7490', '#f472b6'],
  Romance: ['#9d174d', '#fb923c'], Sports: ['#064e3b', '#22c55e'], Action: ['#7c2d12', '#f59e0b'],
  Thriller: ['#0f172a', '#4338ca'], Adventure: ['#065f46', '#38bdf8'], Mystery: ['#312e81', '#a78bfa'],
  Horror: ['#1c1917', '#b91c1c'], News: ['#1e3a8a', '#60a5fa'], Music: ['#6b21a8', '#f472b6'],
};

// weekly: one episode per week from `start`; otherwise every episode drops on `start` (binge release)
const SERIES = [
  { name: 'The Last Signal', genre: 'Sci-Fi', net: 'Orbit Originals', eps: 8, start: '2026-09-07', weekly: true, w: 10 },
  { name: 'Harbor Lights', genre: 'Drama', net: 'Northwind Studios', eps: 10, start: '2026-07-10', w: 6 },
  { name: 'Spice Route Kitchen', genre: 'Documentary', net: 'Meridian Docs', eps: 6, start: '2026-08-20', w: 2 },
  { name: 'Campus Chronicles', genre: 'Comedy', net: 'Brightside TV', eps: 10, start: '2026-02-01', w: 5 },
  { name: 'Shadow District', genre: 'Crime', net: 'Orbit Originals', eps: 8, start: '2026-08-04', weekly: true, w: 5 },
  { name: 'Little Comets', genre: 'Kids', net: 'Pixel Pals', eps: 12, start: '2026-01-15', w: 4 },
  { name: 'Monsoon Hearts', genre: 'Romance', net: 'Meridian Docs', eps: 8, start: '2026-06-12', w: 4 },
  { name: 'Iron Court', genre: 'Sports', net: 'Gridiron Network', eps: 6, start: '2026-09-01', weekly: true, w: 3 },
];
const MOVIES = [
  ['Midnight in Madras', 'Drama', 'Meridian Docs', '2026-03-14', 112, 8], ['Glass Skyline', 'Thriller', 'Orbit Originals', '2026-05-22', 104, 7],
  ['The Quiet Orchard', 'Drama', 'Northwind Studios', '2025-11-07', 98, 3], ['Turbo Pup', 'Kids', 'Pixel Pals', '2026-04-10', 88, 6],
  ['Dust & Thunder', 'Action', 'Gridiron Network', '2026-07-24', 126, 7], ['Seven Rivers', 'Adventure', 'Northwind Studios', '2025-12-19', 131, 4],
  ['Neon Ledger', 'Crime', 'Orbit Originals', '2026-08-14', 109, 5], ['Paper Moons', 'Romance', 'Brightside TV', '2026-02-13', 101, 3],
  ['Last Train to Lisbon', 'Mystery', 'Northwind Studios', '2026-09-18', 117, 5], ['Frostbite', 'Horror', 'Orbit Originals', '2026-10-09', 94, 6],
  ['Laugh Track', 'Comedy', 'Brightside TV', '2026-01-30', 96, 3], ['Born to Bowl', 'Comedy', 'Brightside TV', '2026-06-05', 92, 2],
  ['Starfall Protocol', 'Sci-Fi', 'Orbit Originals', '2026-05-01', 134, 6], ['Wild Coast', 'Documentary', 'Meridian Docs', '2026-03-27', 78, 2],
  ['Second Innings', 'Sports', 'Gridiron Network', '2026-10-16', 103, 4],
];
const LIVE = [
  ['Orbit News Live', 'News', 'Orbit Originals', 6], ['Premier Cricket Live', 'Sports', 'Gridiron Network', 8],
  ['Friday Night Football Live', 'Sports', 'Gridiron Network', 5], ['Music Fest Live', 'Music', 'Pixel Pals', 3],
];
const POOL = ['Static', 'Undertow', 'Afterglow', 'Fault Lines', 'The Long Night', 'Signal Lost', 'Homecoming', 'Crossfire', 'Quiet Hours',
  'Reckoning', 'Turning Point', 'Echoes', 'Aftershock', 'Daybreak', 'Low Tide', 'Wildfire', 'The Offer', 'Closing Time', 'Ghost Light',
  'Blind Spot', 'Second Chance', 'Clean Slate', 'Red Eye', 'Open Water'];

const q = (s) => (s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const pad = (n, w) => String(n).padStart(w, '0');

const rows = []; // { id, title, type, stream, dur, pub, thumb, genre, net, sid, stitle, w }
const posters = new Map(); // key -> { title, genre }
let m = 0;
const id = () => `MED${pad(++m, 4)}`;

SERIES.forEach((s, si) => {
  const sid = `SER${pad(si + 1, 3)}`;
  posters.set(sid, { title: s.name, genre: s.genre });
  for (let e = 1; e <= s.eps; e++) {
    const name = e === 1 ? 'Pilot' : e === s.eps ? 'Finale' : POOL[(si * 7 + e * 3) % POOL.length];
    rows.push({
      id: id(), title: `${s.name} - E${e}: ${name}`, type: 'Episode', stream: 'VOD', dur: 38 + ((si * 5 + e * 7) % 21),
      pub: s.weekly ? addDays(s.start, (e - 1) * 7) : s.start, thumb: `/posters/${sid}.svg`, genre: s.genre, net: s.net,
      sid, stitle: s.name, w: +(s.w * Math.pow(0.9, e - 1)).toFixed(3),
    });
  }
  rows.push({ id: id(), title: `${s.name} - Official Trailer`, type: 'Clip', stream: 'VOD', dur: 2, pub: addDays(s.start, -7),
    thumb: `/posters/${sid}.svg`, genre: s.genre, net: s.net, sid, stitle: s.name, w: 0.4 });
});
MOVIES.forEach(([title, genre, net, pub, dur, w]) => {
  const mid = id();
  posters.set(mid, { title, genre });
  rows.push({ id: mid, title, type: 'Movie', stream: 'VOD', dur, pub, thumb: `/posters/${mid}.svg`, genre, net, sid: null, stitle: null, w });
});
LIVE.forEach(([title, genre, net, w]) => {
  const mid = id();
  posters.set(mid, { title, genre });
  rows.push({ id: mid, title, type: 'Live', stream: 'LIVE', dur: 180, pub: '2025-06-01', thumb: `/posters/${mid}.svg`, genre, net, sid: null, stitle: null, w });
});

// ---------- SQL ----------
const sql = `-- GENERATED by database-setup/build-titles.mjs: do not edit by hand. ${rows.length} invented titles.
-- Creates the new title catalog (DIM_TITLE) and a helper table of popularity weights used by 05b and dropped there.
USE ROLE ACCOUNTADMIN;
CREATE OR REPLACE TABLE ANALYTICS_DB.PUBLIC.DIM_TITLE (
    MEDIA_ID           VARCHAR       NOT NULL,
    TITLE              VARCHAR       NOT NULL,
    MEDIA_TYPE         VARCHAR       NOT NULL,   -- Movie | Episode | Clip | Live
    STREAMING_TYPE     VARCHAR       NOT NULL,   -- VOD | LIVE
    MEDIA_DURATION_MIN NUMBER(10,1)  NOT NULL,
    PUBLISHED_DATE     DATE          NOT NULL,
    THUMBNAIL          VARCHAR       NOT NULL,   -- poster path, served by the frontend
    GENRE              VARCHAR       NOT NULL,
    NETWORK_NAME       VARCHAR       NOT NULL,
    SERIES_ID          VARCHAR,                  -- NULL for movies and live channels
    SERIES_TITLE       VARCHAR
);
INSERT INTO ANALYTICS_DB.PUBLIC.DIM_TITLE VALUES
${rows.map((r) => `(${[q(r.id), q(r.title), q(r.type), q(r.stream), r.dur, `DATE ${q(r.pub)}`, q(r.thumb), q(r.genre), q(r.net), q(r.sid), q(r.stitle)].join(', ')})`).join(',\n')};

CREATE OR REPLACE TABLE ANALYTICS_DB.PUBLIC.TMP_TITLE_WEIGHT (MEDIA_ID VARCHAR, WEIGHT FLOAT);
INSERT INTO ANALYTICS_DB.PUBLIC.TMP_TITLE_WEIGHT VALUES
${rows.map((r) => `(${q(r.id)}, ${r.w})`).join(',\n')};
`;
writeFileSync(join(here, '05a_titles.sql'), sql);

// ---------- posters ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function wrap(text, max) {
  const lines = []; let cur = '';
  for (const w of text.split(' ')) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}
mkdirSync(postersDir, { recursive: true });
let n = 0;
for (const [key, { title, genre }] of posters) {
  const [c1, c2] = GENRES[genre];
  const hash = [...key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const lines = wrap(title.toUpperCase(), 11);
  const startY = 330 - (lines.length - 1) * 28;
  const text = lines.map((l, i) => `<text x="200" y="${startY + i * 56}" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="46" fill="#fff" stroke="rgba(0,0,0,.25)" stroke-width="1">${esc(l)}</text>`).join('');
  const cx = 60 + (hash % 280), cy = 80 + ((hash >> 8) % 120);
  writeFileSync(join(postersDir, `${key}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600" role="img" aria-label="${esc(title)} poster">
<defs><linearGradient id="g" x1="0" y1="0" x2="0.5" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></linearGradient></defs>
<rect width="400" height="600" fill="url(#g)"/>
<circle cx="${cx}" cy="${cy}" r="150" fill="#fff" opacity=".10"/><circle cx="${400 - cx}" cy="${cy + 330}" r="190" fill="#000" opacity=".12"/>
<rect width="400" height="600" fill="url(#s)"/>
${text}
<rect x="120" y="520" width="160" height="34" rx="17" fill="rgba(0,0,0,.35)"/>
<text x="200" y="543" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="700" letter-spacing="2" fill="#fff">${esc(genre.toUpperCase())}</text>
</svg>
`);
  n++;
}
console.log(`${rows.length} titles, ${n} posters -> ${postersDir}`);
