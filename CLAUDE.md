# Analytics_Dashboard
React (Vite) -> Express -> Redis cache -> Snowflake, plus LLM text-to-SQL.
Plan: C:\Users\Spurthi\.claude\plans\pasted-content-id-00bb-we-need-swift-wigderson.md

## Rules
- Never read or print `.env`; credentials come from env only.
- Dashboard SQL lives only in `server/src/db/queries.js`, with bind variables.
- NL-generated SQL runs only via `server/src/semantic/askService.js`, after validation.
- Tests: `npm test`. Anything touching Snowflake or an LLM is user-run.
