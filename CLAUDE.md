# Analytics_Dashboard
React (Vite) -> Express -> Redis cache -> Snowflake, plus LLM text-to-SQL ("Ask"). See README.md.

## Layout
- `frontend/{components,helpers}` React + Recharts, URL-synced filter state. `backend/{routes,data,ask,middleware,scripts}`. Each folder has a README.md saying what it holds.
- `backend/ask/*.json` (schema, metrics, examples) is what the LLM is told. Never put row data in it.
- `database-setup/*.sql`: run as admin in order 05a + 05b (mock OTT data), 01 (view), 02 (role), 04 (service user); 03 and 06 verify. Run SQL with `snow sql -c analytics -f <file>` (admin) and `-c app_svc` (limited user). `build-titles.mjs` regenerates `05a_titles.sql` and the posters.
- Snowflake tables: `DIM_TITLE`, `DIM_VIEWER`, `FACT_VIEWING`, view `V_STREAM_EVENTS` (26 columns incl. GENRE, NETWORK_NAME, THUMBNAIL, COMPLETION_PCT, VIEWER_SIGNUP_DATE/CANCEL_DATE). The old mock tables were dropped on purpose.
- npm workspaces (`backend`, `frontend`); Node 20+. API `127.0.0.1:3001`, UI `localhost:5173`.
  Redis: `docker compose -f backend/docker-compose.yml up -d redis` (optional, the API fails open without it). Server loads `../.env` via `--env-file`.

## Env variable names (values are in `.env`, never read it)
`SNOWFLAKE_{ACCOUNT,USER,PRIVATE_KEY_PATH,WAREHOUSE,DATABASE,SCHEMA,ROLE}`, `LLM_{BASE_URL,MODEL,API_KEY,MAX_TOKENS,TIMEOUT_MS,TOKEN_PARAM}`,
`PORT`, `HOST`, `REDIS_URL`, `CLIENT_ORIGIN`. Use a fast, non-"thinking" LLM model; thinking models take 20 s+.

## Rules
- Never read or print `.env`; credentials come from env only. Check variable *names* with `cut -d= -f1`.
- Dashboard SQL lives only in `backend/data/queries.js`, with bind variables; identifiers come from allowlists in `metrics.js`.
- NL-generated SQL runs only via `backend/ask/askService.js`, after `sqlValidator.js`. Never relax the validator without adding tests.
- The app connects as `DASH_APP_SVC` (role `DASH_NL_RO`, SELECT on `V_STREAM_EVENTS` only). Do not give it more.
- The API and Redis bind to loopback. Keep it that way unless authentication is added.
- The Snowflake data is disposable mock data; editing it is allowed, backups are not needed.

## Commands
- `npm run dev:backend`, `npm run dev:frontend`. `npm run llm:check -w backend` tries the configured model.
- Before committing: scan the staged diff for secrets and abort on any match (see git history for the pattern used).

## Resume state (update when it changes)
- Branch `master` (PRs target `main`), single checkout, no worktrees. Redesign merged.
- OTT redesign done (on `master`): Overview / Content / Audience tabs (Instagram-Insights style: KPI cards, poster rails, content list, subscriber growth), Advanced mode (`adv=`), Ask drawer (no SQL shown), dark default theme. New endpoints `/api/trending`, `/api/audience`, `/api/audience/series`, `/api/audience/titles`; URL param `growth=overall|new|cancelled`. `/api/ask` still returns `sql`, the client just doesn't show it.
- Owner/management update (on `master`): "What changed" strip on Overview (3 biggest moves vs previous period, always incl. the worst decline; `WhatChanged` in `KpiTabs.jsx`), Content tab "Top performers" poster rail (follows the sort pills), new Revenue tab (`tab=revenue`), a "Revenue per viewer" card derived client-side from the kpis, and `churnPct` + `start` in `/api/audience` (shown on the Audience summary). Revenue is ad revenue only; subscription fees are not in the data.
- Problem statement (README top + `AboutPanel` in the top bar): owners/managers learn about drops and churn too late and need an analyst for questions. Keep README and `AboutPanel` consistent; the demo data is simulated and the docs must say so.
- Live feed: `database-setup/07_live_feed.sql` + `07_verify_feed.sql` are written but NOT run (Snowflake trial ended; billing needed first). Phase 2 (public deploy) comes after.
- Client entry: `frontend/App.jsx`; state/URL in `frontend/helpers/filters.js`; per-tab metrics in `frontend/helpers/dims.js`.
- File structure simplified (merged into `master`; the old `server/client` layout is gone). Behavior unchanged.

## Gotchas
- Run only one API process; a stale one silently keeps serving old code. `Get-NetTCPConnection -LocalPort 3001` shows the listener.
- After changing queries, `npm run cache:flush -w backend` (or bump `CACHE_VERSION`).
- `String.replace` treats `$'` in replacement text specially; use the Edit tool for code containing `$`.
- Vitest 5 / Vite 8 broke the jsdom tests; stay on vitest 2 / vite 5 until that is resolved.
