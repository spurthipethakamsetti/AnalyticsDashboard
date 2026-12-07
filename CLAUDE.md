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
- The API and Redis bind to loopback locally. `HOST=0.0.0.0` is only for the public host (`render.yaml`), together with `TRUST_PROXY`, `API_RATE_PER_MIN`, `ASK_DAILY_CAP`, `ASK_EXPOSE_SQL=false` and the read-only `DASH_NL_RO` role. There is still no login; do not widen what the role can read.
- The Snowflake data is disposable mock data; editing it is allowed, backups are not needed.

## Commands
- `npm run dev:backend`, `npm run dev:frontend`. `npm run llm:check -w backend` tries the configured model.
- Before committing: scan the staged diff for secrets and abort on any match (see git history for the pattern used).

## Resume state (update when it changes)
- Branch `master` (PRs target `main`), single checkout, no worktrees. Redesign merged.
- OTT redesign done (on `master`): Overview / Content / Audience tabs (Instagram-Insights style: KPI cards, poster rails, content list, subscriber growth), Advanced mode (`adv=`), Ask drawer (no SQL shown), dark default theme. New endpoints `/api/trending`, `/api/audience`, `/api/audience/series`, `/api/audience/titles`; URL param `growth=overall|new|cancelled`. `/api/ask` still returns `sql`, the client just doesn't show it.
- Owner/management update (on `master`): "What changed" strip on Overview (3 biggest moves vs previous period, always incl. the worst decline; `WhatChanged` in `KpiTabs.jsx`), Content tab "Top performers" poster rail (follows the sort pills), new Revenue tab (`tab=revenue`), a "Revenue per viewer" card derived client-side from the kpis, and `churnPct` + `start` in `/api/audience` (shown on the Audience summary). Revenue is ad revenue only; subscription fees are not in the data.
- Problem statement (README top + `AboutPanel` in the top bar): owners/managers learn about drops and churn too late and need an analyst for questions. Keep README and `AboutPanel` consistent; the demo data is simulated and the docs must say so.
- Snowflake moved to a NEW trial account (admin user `DURGA2005`; the first trial ended). Admin SQL: `snow sql -c analytics2 -f <file>` (role ACCOUNTADMIN, key `~/.snowflake/keys/snowflake_rsa_key.p8`). The old `analytics` and `app_svc` connections point at the dead account; do not use them. `snow` also reads `SNOWFLAKE_*` env vars, so a shell with `.env` loaded overrides the role/user. 05a, 05b, 01, 02, 04 have been run there (1,212,654 sessions through 2026-10-27, 06 checks clean) and `/api/health` is up.
- Live feed: `database-setup/07_live_feed.sql` has been run on the new account (role DASH_FEED, warehouse FEED_WH, `SP_FEED_VIEWING()`, `TASK_FEED_VIEWING`) and the backfill was called once (2026-10-28 to 2026-12-05, 461k sessions; `07_verify_feed.sql` clean). The task is SUSPENDED on purpose: resuming it (`ALTER TASK ANALYTICS_DB.PUBLIC.TASK_FEED_VIEWING RESUME`, as ACCOUNTADMIN via `-c analytics2`) costs about 6 trial credits/day at 5 minutes, so consider `SET SCHEDULE = '15 MINUTE'` first. Known limit: sign-ups and cancellations come out at exactly 150 and 40 per full day, and weekday volume is flat, so the data looks smooth. Public deploy: code and `render.yaml` are done and tested locally (`npm test`, one-origin production run); the user still creates the GitHub repo and the Render service and pastes the secrets (never do that for them). `.env` has the LLM key as `API_KEY`; the backend reads `LLM_API_KEY`, so Ask returns LLM_BAD_REQUEST/LLM_UNAVAILABLE until it is renamed and the provider answers.
- Real-time design: every API answer is looked up Redis first, then Snowflake on a miss (in-process cache stands in if Redis is down). Cache keys include a data version (`getDataVersion` in `queries.js`: row count, newest session, cancellations), re-checked at most every `TTL.version` = 15 s, so new rows show within seconds with no flush; if the check fails the last version is kept. The browser re-polls every 30 s while visible (`frontend/helpers/useApi.js`). The top-bar "Data: <range>" label was removed on request (the date filter stays). `render.yaml` now also declares a Key Value service `media-cache` (REDIS_URL via fromService, CACHE_DRIVER=redis); the user must Sync the Blueprint on Render after pushing, and that part is untested until then. Tests: `npm test` (19, `backend/test/`).
- Client entry: `frontend/App.jsx`; state/URL in `frontend/helpers/filters.js`; per-tab metrics in `frontend/helpers/dims.js`.
- File structure simplified (merged into `master`; the old `server/client` layout is gone). Behavior unchanged.

## Gotchas
- `npm run dev:backend` leaves a `node --watch` parent that respawns the server on file changes even after you kill the listener. Kill the whole tree (the `npm run dev` / `--watch` processes), not just the port owner.
- Run only one API process; a stale one silently keeps serving old code. `Get-NetTCPConnection -LocalPort 3001` shows the listener.
- After changing queries, `npm run cache:flush -w backend` (or bump `CACHE_VERSION`).
- `String.replace` treats `$'` in replacement text specially; use the Edit tool for code containing `$`.
- Vitest 5 / Vite 8 broke the jsdom tests; stay on vitest 2 / vite 5 until that is resolved.
