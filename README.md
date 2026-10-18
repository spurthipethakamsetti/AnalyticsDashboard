# Analytics_Dashboard
Media analytics dashboard on synthetic Snowflake data. See CLAUDE.md for rules.

## Local setup
1. `cp .env.example .env` and fill in values.
2. `docker compose up -d redis`
3. `npm install`, then `npm test`

## API (all read-only, backed by `V_STREAM_EVENTS`)
Common filters: `from`, `to` (YYYY-MM-DD, default last 14 days of data), and comma-separated
`platform`, `country` (code), `title`, `series`, `mediaType`, `streamingType`, `accessType`.
Metrics: `views | minutes | viewers | impressions | revenue`.

| Endpoint | Returns |
|---|---|
| `GET /api/health` | Snowflake status |
| `GET /api/filters` | Filter options and data date bounds |
| `GET /api/kpis` | 5 KPIs, previous period, % change (`null` if previous period is outside the data) |
| `GET /api/timeseries?metric=&grain=day\|week\|month&compare=1` | Points, optional previous-period series |
| `GET /api/breakdown?by=platform\|country\|media_type\|streaming_type\|access_type\|series&metric=&limit=` | Ranked items |
| `GET /api/top-titles?metric=&limit=` | Titles with all five metrics |
| `GET /api/search/titles?q=` / `GET /api/search/series?q=` | Typeahead for filters |

Known data quirk: in the synthetic data, platform is fixed per country (US=Desktop, GB=Smart TV,
IN=Mobile, CA=Tablet) and access type per platform, so some filter combinations are legitimately empty.

## Caching (Redis)
Responses are cached by route + normalised parameters (`ad:v1:<route>:<hash>`): filters 1 h, top titles
and search 10 min, everything else 5 min. `X-Cache` is `HIT`, `MISS` or `BYPASS`. If Redis is down the
API keeps working uncached (breaker retries after 30 s). Clear the cache with `npm run cache:flush -w server`;
bump `CACHE_VERSION` in `server/src/cache/cacheKeys.js` to invalidate everything after a query change.

## Running the dashboard
```
docker compose up -d redis      # optional: the API works uncached without it
npm run dev:server              # API on http://localhost:3001
npm run dev:client              # UI  on http://localhost:5173 (proxies /api)
npm test                        # server + client tests
```
The UI is a YouTube Studio-style view: KPI tiles act as tabs for the main chart, date presets are anchored
to the last day of data, every chart and the top-content table filter the whole dashboard on click, and the
URL holds the current view so it can be shared. Screenshots for review: `npm run shot -- <url> e2e/shots/x.png [--dark] [--width=390]`
(needs Chrome; set `CHROME_PATH` if it is not in the default location).

## Natural-language questions (`POST /api/ask`)
`{ "question": "Which 3 countries earn the most ad revenue?" }` -> `{ sql, columns, rows, rowCount, truncated, model, elapsedMs }`.
Flow: prompt built from `semantic/*.json` (schema, metric definitions, examples; never row data) -> LLM -> SQL extracted ->
**validated** (`server/src/semantic/sqlValidator.js`: one SELECT, only `V_STREAM_EVENTS`, allowlisted functions, no comments,
LIMIT <= 1000 forced) -> executed as the SELECT-only service user with a 20 s timeout. One automatic correction retry; the
endpoint is rate limited (10 per minute per client) and never accepts raw SQL.

Provider: any OpenAI-compatible API via `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` in `.env` (see `.env.example`).
Check a provider without touching Snowflake: `npm run llm:check -w server`.
Errors: `CANNOT_ANSWER` / `QUERY_FAILED` (422), `RATE_LIMITED` (429), `LLM_UNAVAILABLE` (503), `LLM_TIMEOUT` (504).
