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
