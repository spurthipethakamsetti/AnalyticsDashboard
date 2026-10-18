# Analytics_Dashboard
React (Vite) -> Express -> Redis cache -> Snowflake, plus LLM text-to-SQL ("Ask"). See README.md and SECURITY.md.

## Rules
- Never read or print `.env`; credentials come from env only. Check variable *names* with `cut -d= -f1`.
- Dashboard SQL lives only in `server/src/db/queries.js`, with bind variables; identifiers come from allowlists in `metrics.js`.
- NL-generated SQL runs only via `server/src/semantic/askService.js`, after `sqlValidator.js`. Never relax the validator without adding tests.
- The app connects as `DASH_APP_SVC` (role `DASH_NL_RO`, SELECT on `V_STREAM_EVENTS` only). Do not give it more.
- The API and Redis bind to loopback. Keep it that way unless authentication is added.
- The Snowflake data is disposable mock data; editing it is allowed, backups are not needed.

## Commands
- `npm test` unit + integration (server and client). `npm run test:e2e` builds, then runs browser + security suites.
- `npm run dev:server`, `npm run dev:client`. `npm run llm:check -w server` tries the configured model.
- Before committing: scan the staged diff for secrets and abort on any match (see git history for the pattern used).

## Gotchas
- Run only one API process; a stale one silently keeps serving old code. `Get-NetTCPConnection -LocalPort 3001` shows the listener.
- After changing queries, `npm run cache:flush -w server` (or bump `CACHE_VERSION`).
- `String.replace` treats `$'` in replacement text specially; use the Edit tool for code containing `$`.
- Vitest 5 / Vite 8 broke the jsdom tests; stay on vitest 2 / vite 5 until that is resolved.
