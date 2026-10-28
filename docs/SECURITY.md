# Security notes

Scope: a **local-only** analytics app over mock data. Review date: 2026-10-18.

## Threat model
| Threat | Control |
|---|---|
| Browser user tries SQL injection through filters | Every value is a bind variable; metrics, dimensions and grains map through allowlists; unknown names return 400 before the database is touched. |
| User, or a manipulated model, tries to run arbitrary or destructive SQL through "Ask" | The model's output is untrusted. `sqlValidator.js` allows exactly one `SELECT` on `V_STREAM_EVENTS`, with allowlisted functions only; no comments, `;`, backslashes, non-ASCII whitespace, system functions or other relations; `LIMIT ≤ 1000` forced. No endpoint accepts raw SQL. |
| Validator bypass | Second, independent layer: the query runs as `DASH_APP_SVC` with role `DASH_NL_RO` (SELECT on the view only, no secondary roles, 30 s statement timeout). Snowflake query history shows only `SELECT` statements from this user. |
| Prompt injection | The question goes in the user turn only. The model is told to answer `CANNOT_ANSWER` when it can't help. Whatever it returns is validated, so injection can change the *question asked of the database*, never what the database allows. |
| Data leakage to the model provider | The provider receives the schema, metric definitions, examples and the user's question, plus, on a retry, the previous SQL and a database error message. **It never receives result rows.** |
| Credential exposure | Credentials come only from `.env` (git-ignored) and a key file outside the repo. Verified: no key, account id or private key in any commit or log. Provider error text is scrubbed of the API key before logging. Errors returned to clients never include internals. |
| Network exposure | The API and Redis bind to loopback only (`127.0.0.1`). Verified unreachable from this machine's LAN address. |
| Abuse and cost | `/api/ask` is rate limited (10/min per client); request bodies are capped at 10 KB; question length ≤ 500; Snowflake statement timeouts; LLM timeout. |
| Transport | `helmet` headers (CSP, nosniff, frame options, HSTS); CORS limited to the configured UI origin; no cookies. TLS certificate validation plus fail-open revocation (OCSP) checking is enabled for Snowflake. |

## What the tests prove
- `tests/backend/sqlValidator.test.js`: 107 accept/reject cases, including obfuscation by case, whitespace, comments, Unicode spaces and backslash-escaped quotes.
- `tests/backend/askService.test.js` (13 hostile statements) and `tests/e2e/security.e2e.mjs` (17 more, over HTTP): dangerous SQL is fed to the ask service *as if the model had been fooled*; none reaches the database.
- `tests/e2e/security.e2e.mjs`: hostile values in every filter parameter appear only as bind variables; CORS, headers, 413/400 handling, method restrictions, no stack traces or file paths in errors, real rate limiter, no path traversal.

## Review findings (all fixed)
1. **Oversized body returned 500** instead of 413, and errors from the body parser carried no request id. Fixed with regression tests.
2. **Redis (no password) and the API were listening on all interfaces.** Now loopback only; verified unreachable on the LAN address.
3. **Backslash handling in the SQL validator** could let the validator and Snowflake disagree about where a string ends. Backslashes are now rejected everywhere, and only ASCII whitespace is accepted.
4. **Provider errors could echo the API key into logs.** Now scrubbed.
5. **Certificate revocation checking was off** (SDK default). Now on, fail-open.

## Known limitations and accepted risks
- **No authentication.** Anyone who can reach the API can read the dashboard data and spend model/warehouse credits. This is acceptable only because it binds to loopback. **Before exposing it on a network:** add login, TLS, per-user rate limits, and a spend cap on the LLM key.
- **Admin credentials on this machine.** `~/.snowflake/connections.toml` holds an `ACCOUNTADMIN` connection (outside the repo) used during setup. The app itself uses only `DASH_APP_SVC`. Remove or rotate the admin key when setup work is done.
- **Rate limiting is in-memory and per process** (keyed by IP). Use a shared limiter if the API is ever run as multiple instances.
- **Dev-tooling advisories.** `npm audit` reports 6 issues, all in test/build tooling (vitest and esbuild); production dependencies have 0. Upgrading to vitest 5 and vite 8 was tried and broke the jsdom test workers, so it was rolled back. Revisit when those tools stabilise; the esbuild advisory only affects the Vite dev server.
- **Logs contain the question text and generated SQL** (never result rows) for audit. Treat logs as sensitive if questions might contain personal data.
- **Mock data.** The old mock tables (including the 2026-10-18 backup) were dropped when the OTT mock data was rebuilt. Only `DIM_TITLE`, `DIM_VIEWER`, `FACT_VIEWING` and the view `V_STREAM_EVENTS` remain; the service user can read the view only.
- **Keys shared in chat.** Any API key pasted into a chat or ticket should be rotated afterwards.
