---
name: analytics-dashboard
description: Use when changing, debugging, testing or running the Analytics_Dashboard project (React/Vite client, Express API, Redis cache, Snowflake, LLM "Ask" text-to-SQL). Triggers - adding a metric, dimension, filter, endpoint or tab; editing queries.js, sqlValidator.js, askService.js, styles.css or backend/ask/*.json; stale or wrong data after a query change; Ask returns LLM_UNAVAILABLE or is slow; snowflake down in /api/health; jsdom/vitest failures; before committing.
---

# Analytics Dashboard

A YouTube Studio style dashboard on top of fake streaming data in Snowflake. It also has an "Ask" box where you type a question and an LLM writes the SQL.

Flow: React client -> Express API -> Redis cache (optional) -> Snowflake view `V_STREAM_EVENTS`.
Ask flow: `backend/ask/*.json` -> LLM -> `sqlValidator.js` -> run as a read-only user.

The main idea: never trust user input or LLM output. Only allowlists, bind variables and the validator protect the database.

## Rules that must not break

- All dashboard SQL goes in `backend/data/queries.js` and uses bind variables. Column names, metrics, dimensions and grains come from the allowlists in `backend/data/metrics.js`. User input only picks a key from those maps. It never goes into the SQL text.
- SQL written by the LLM runs only through `backend/ask/askService.js`, after `sqlValidator.js` checks it. If you loosen the validator, add tests for it in `tests/backend/sqlValidator.test.js`.
- The app logs in as `DASH_APP_SVC` (role `DASH_NL_RO`), which can only SELECT from `V_STREAM_EVENTS`. Don't give it more.
- The API and Redis listen on `127.0.0.1` only. There is no login, so don't change this.
- `backend/ask/*.json` is what the LLM reads. Put schema, metric definitions and examples there, never real rows.
- Don't open or print `.env`. To check variable names, use `cut -d= -f1 .env`.
- The Snowflake data is mock data. Editing it is fine and it doesn't need a backup.

## Where things are

- Allowlists (metrics, dimensions, grains, filters): `backend/data/metrics.js`
- SQL and WHERE building: `backend/data/queries.js`, `where.js`
- Query param checks: `backend/middleware/params.js`
- Routes: `backend/routes/` (`dashboard.js`, `ask.js`, `health.js`)
- Cache keys and `CACHE_VERSION`: `backend/data/cacheKeys.js`
- Ask code: `backend/ask/` (`promptBuilder`, `llmClient`, `sqlValidator`, `askService`)
- Client entry: `frontend/App.jsx`
- Filter state and URL: `frontend/helpers/filters.js`
- Tabs, breakdown list, metrics per tab: `frontend/helpers/dims.js`
- Colors and theme: `frontend/styles.css`
- DB scripts: `database-setup/*.sql`. Run as admin in this order: 05a + 05b (mock OTT data), 01 (view), 02 (role), 04 (service user). 03 and 06 are checks (run SQL with `snow sql -c analytics -f <file>`).

## Commands

- `npm run dev:backend` (API on 127.0.0.1:3001) and `npm run dev:frontend` (UI on localhost:5173)
- `docker compose -f backend/docker-compose.yml up -d redis` is optional. The API still works without Redis, just uncached.
- `npm test` runs unit and integration tests for server and client.
- `npm run test:e2e` builds the client, then runs the browser and security tests. They use a fake DB and a fake model, so they need no credentials.
- `npm run llm:check -w backend` tries the real model (no database).
- `npm run cache:flush -w backend` clears Redis.
- `npm run shot -- <url> tests/e2e/shots/x.png [--dark] [--width=390] [--ask="..."]` takes a screenshot.

## Common changes

**New metric**
1. Add it to `METRICS` in `metrics.js` (`agg` and `cond`).
2. Add it to `TAB_METRICS`, `KPI_LABELS` (and `PILL_LABELS` for the Content tab) in `frontend/helpers/dims.js`, and to `METRICS` in `frontend/helpers/format.js`.
3. Add it to `METRIC_KEYS` in `frontend/helpers/filters.js` (the URL ignores metrics not in that list).
4. Describe it in `backend/ask/metrics.json` with synonyms, so Ask knows the words people use.
5. Add a test in `tests/backend/queryBuilding.test.js`.

**New dimension or filter**
1. Add it to `DIMENSIONS` or `LIST_FILTERS` in `metrics.js`.
2. Update `backend/middleware/params.js`.
3. Add it to `DIMS` in `dims.js`, and to `LIST_KEYS` / `ADV_KEYS` in `frontend/helpers/filters.js`.
4. Make sure the column is in the view (`database-setup/01_views.sql`) and in `backend/ask/schema.json`.

**New endpoint**: add the route in `routes/dashboard.js`, the SQL in `queries.js`, a cache time, a call in `frontend/helpers/client.js`, and an integration test in `tests/backend/`.

**Change what Ask knows**: edit `backend/ask/*.json`, then run `llm:check` and `npm test`. If a question keeps failing, add it to `examples.json`.

## UI rules

- Reuse what exists. Before making a new component, check `frontend/components/` (`Panel`, `Popover`, `Tabs`, `KpiTabs`...).
- Use the CSS variables in `styles.css` (`--surface`, `--text`, `--series-1`, `--border`, ...). Don't hard-code colors in components. Both the dark and light theme define every variable, so a new variable needs both.
- Dark is the default theme. After a visual change, look at both dark and light, and at a narrow width (`--width=390` in the screenshot tool).
- The URL holds the whole view (range, metric, tab, filters, `adv=`). If you add new view state, put it in `frontend/helpers/filters.js` so reload and sharing still work.
- Ask lives in the drawer and never shows the SQL. `/api/ask` still returns `sql` on purpose, the client just doesn't display it.

## Things that bit me before

- **Old data after changing a query**: run `npm run cache:flush -w backend`, or bump `CACHE_VERSION`. The `X-Cache` header (HIT / MISS / BYPASS) tells you if you got a cached answer.
- **Old code still running**: only run one API process. A stale one keeps serving the old code. Check with `Get-NetTCPConnection -LocalPort 3001`.
- **vitest / vite upgrades**: vitest 5 and vite 8 broke the jsdom tests. Stay on vitest 2 and vite 5 for now.
- **`$'` in replacements**: `String.replace` treats it specially. Use the Edit tool for code that has `$`.
- **Ask is slow (20s or more)**: the model is probably a "thinking" model. Use a fast one.
- **Ask gives `LLM_UNAVAILABLE`**: the provider is rate limiting or down. Try again or change `LLM_MODEL`. Ask is also limited to 10 questions per minute.
- **`/api/health` says snowflake is down**: check the `SNOWFLAKE_*` names, that the public key is on the service user, and the key path.
- **Charts are empty**: that filter combination has no data. Remove a filter chip. Date presets count back from the last day of data, not from today.
- **`docs/`** is untracked. Never commit `docs/~$*.pptx` (that is an Office lock file).

## Before committing

1. Run `npm test`. Also run `npm run test:e2e` if you touched the server, the validator or the UI.
2. Check the staged diff for secrets (keys, account ids, API keys, `-----BEGIN`). If you find any, stop. Git history shows the pattern used before.
3. Add files by name. Don't use `git add -A`, it would pick up `docs/`.
4. Work on `master`. PRs go to `main`. If the project state changed, update "Resume state" in `CLAUDE.md`.

## Stop and rethink if you are about to

- Build SQL with a template string from request data.
- Run LLM output anywhere except `askService.js`.
- Open `.env`.
- Bind the API or Redis to `0.0.0.0`.
- Put row data in a prompt or in `backend/ask/*.json`.
