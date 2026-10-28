# Media analytics dashboard

A YouTube Studio-style analytics dashboard over media streaming data in Snowflake, with a natural-language
"Ask" box that turns plain questions into validated, read-only SQL.

```
Browser (React + Recharts)  ──►  Express API  ──►  Redis (response cache, optional)
        │                           │   │
        │                           │   └──►  Snowflake  (read-only service user, one curated view)
        └── "Ask a question" ───────┘            ▲
                                    └──► LLM ────┘  (any OpenAI-compatible API; sees schema, never rows)
                                          └─ SQL is validated before it can run
```

| Layer | Tech | Where |
|---|---|---|
| UI | React 18, Vite, Recharts | `frontend/` |
| API | Node 20+, Express 5 | `backend/` |
| Cache | Redis 7 (fails open) | `backend/data/` |
| Data | Snowflake: tables, one curated view, a SELECT-only role | `database-setup/` |
| Natural language | OpenAI-compatible chat API + a strict SQL validator | `backend/ask/` |

## Quick start

**Prerequisites:** Node 20+, Docker (for Redis), a Snowflake account, and optionally an LLM API key (for "Ask").

1. **Snowflake.** The dashboard reads `ANALYTICS_DB.PUBLIC` tables `FACT_STREAM_CONSUMPTION`, `DIM_MEDIA`, `DIM_SERIES`.
   Run the scripts in `database-setup/` in order as an admin: `05_rebuild_fact.sql` (optional: regenerates realistic mock data),
   `01_views.sql` (curated view), `02_readonly_role.sql`, then `04_service_user.sql` (key-pair service user).
   `03_verify.sql` and `06_validate_rebuild.sql` check the results.
2. **Key pair** for the service user: generate with `openssl` (see comments in `database-setup/04_service_user.sql`); keep the private key outside the repo.
3. **Configure:** `cp .env.example .env` and fill it in (account, service user, key path; optionally `LLM_*`). Never commit `.env`.
4. **Install and run:**
   ```
   npm install
   docker compose -f backend/docker-compose.yml up -d redis     # optional: the API works uncached without it
   npm run dev:server             # API  http://127.0.0.1:3001
   npm run dev:client             # UI   http://localhost:5173
   ```

## Using it
- **Tabs:** Overview (the simple view: headline, 3 KPIs, chart, platform donut, top content), Content, Audience, Revenue.
- **KPI tiles are tabs.** Click one to switch the main chart. **Click any bar, donut row or table row to filter**; chips show and remove filters.
  The URL holds the whole view, so you can share or reload it. Date presets count back from the last day of data.
- **See more** opens **Advanced mode**: pick a breakdown and metrics, use every filter, switch chart type, tick rows to filter, download CSV.
- **Ask** (floating button, bottom right) opens a side drawer. It is closed by default and never shows the SQL.
- Dark theme by default; the sun/moon button in the top bar switches to light.

## Tests
| Command | What it covers |
|---|---|
| `npm test` | ~290 unit and integration tests: server logic, SQL validator attack corpus, cache, API contracts, React components |
| `npm run test:e2e` | 55 browser and HTTP tests: real Chrome + real server code with a fake database and model (hermetic, free, deterministic) |
| `npm run llm:check -w server` | Live: asks your configured model a few questions and shows what the validator would allow (no database) |
| `npm run shot -- <url> tests/e2e/shots/x.png [--dark] [--width=390] [--ask="..."]` | Screenshot helper for visual review |

## API
All read-only, backed by `V_STREAM_EVENTS`. Common filters: `from`, `to` (YYYY-MM-DD; default last 14 days of data) and comma-separated
`platform`, `country` (code), `title`, `series`, `mediaType`, `streamingType`, `accessType`.
Metrics: `views | minutes | viewers | impressions | revenue`.

| Endpoint | Returns |
|---|---|
| `GET /api/health` | Snowflake and Redis status |
| `GET /api/filters` | Filter options and the data's date bounds |
| `GET /api/kpis` | 5 KPIs with previous period and % change (`null` if the previous period is outside the data) |
| `GET /api/timeseries?metric=&grain=day\|week\|month&compare=1` | Points, optional previous-period series, partial-bucket flags |
| `GET /api/breakdown?by=platform\|country\|media_type\|streaming_type\|access_type\|series&metric=&limit=` | Ranked `{key, label, value}` |
| `GET /api/top-titles?metric=&limit=` | Titles with all five metrics |
| `GET /api/search/titles?q=` / `GET /api/search/series?q=` | Typeahead for filters |
| `POST /api/ask` `{question}` | `{sql, columns, rows, rowCount, truncated, model, elapsedMs}` |

Errors always look like `{ "error": { "code", "message", "requestId" } }`; internals are never returned.

### Natural-language questions
Prompt (built from `backend/ask/*.json`: schema, metric definitions, examples; never row data) → model → SQL extracted →
**validated** (`backend/ask/sqlValidator.js`: one `SELECT`, only `V_STREAM_EVENTS`, allowlisted functions, no comments,
`LIMIT ≤ 1000` forced) → executed as the SELECT-only service user with a 20 s timeout. One automatic correction retry.
Rate limited to 10 per minute per client. No endpoint accepts raw SQL.

Choose a provider with `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` (any OpenAI-compatible API: Gemini, OpenAI, Groq, OpenRouter, local Ollama).
Pick a **fast, non-"thinking" model** (e.g. `gemini-flash-lite-latest`): thinking models take 20 s or more even for simple questions.

### Caching
Responses are cached by route + normalised parameters (`ad:v1:<route>:<hash>`): filters 1 h, top titles and search 10 min, the rest 5 min.
`X-Cache` is `HIT`, `MISS` or `BYPASS`. If Redis is down the API keeps working uncached (a breaker retries after 30 s).
Clear with `npm run cache:flush -w server`; bump `CACHE_VERSION` in `backend/data/cacheKeys.js` after changing queries.

## Project layout
```
backend/           the API server (Express)
  routes/            the URLs the API answers (dashboard, ask, health)
  data/              Snowflake queries, allowed metrics, Redis cache
  ask/               the Ask feature: LLM client, SQL validator, and the .json files the model is told
  middleware/        rate limit, error handling, input validation
  scripts/           small tools: flush the cache, check the LLM
frontend/          the website (React): components/ for the screen, helpers/ for API calls and filter state
database-setup/    SQL to run once in Snowflake, in numbered order
tests/             backend/, frontend/ and e2e/ (full-stack browser and security tests, screenshot tool)
docs/              SECURITY.md and the beginner guide
```

## Security
See [SECURITY.md](docs/SECURITY.md) for the threat model, controls, the review results and known limitations.
The short version: the app is **local-only with no login** (it binds to 127.0.0.1); the database user can only `SELECT` from
one view; model output is untrusted and validated before execution.

## Troubleshooting
- **`/api/health` shows `snowflake: down`:** check the `SNOWFLAKE_*` values, that the public key is registered on the service user, and the key path.
- **Ask returns `LLM_UNAVAILABLE`:** the provider is rate limiting or down (free tiers have quotas); try again or switch `LLM_MODEL`.
- **Ask is very slow:** the model is probably a "thinking" model, or a local model on CPU. Use a fast hosted model.
- **Empty charts for a filter combination:** that combination has no data. Clear a filter chip.
