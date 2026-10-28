# database-setup
SQL to run once in Snowflake as an admin, in this order: 05a (titles), 05b (viewers and viewing sessions), 01 (view), 02 (role), 04 (service user).
03 and 06 only check that things are set up correctly.
`build-titles.mjs` generates `05a_titles.sql` and the poster images in `frontend/public/posters/`.
Tables: `DIM_TITLE` (what can be watched), `DIM_VIEWER` (subscribers), `FACT_VIEWING` (one row per viewing session).
