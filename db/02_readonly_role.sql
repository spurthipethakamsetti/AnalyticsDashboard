-- Executed 2026-10-18 with the owner's approval.
-- SELECT-only role for the text-to-SQL feature. Reads the curated view only.
-- CAVEAT: a human user who also holds ACCOUNTADMIN has secondary roles ALL by
-- default, so the role is NOT isolating for that user. Isolation holds only
-- with `USE SECONDARY ROLES NONE`, or for a dedicated service user that holds
-- this role alone (planned for the app's Phase 2).
USE ROLE ACCOUNTADMIN;

CREATE ROLE IF NOT EXISTS DASH_NL_RO;
GRANT USAGE ON WAREHOUSE COMPUTE_WH TO ROLE DASH_NL_RO;
GRANT USAGE ON DATABASE ANALYTICS_DB TO ROLE DASH_NL_RO;
GRANT USAGE ON SCHEMA ANALYTICS_DB.PUBLIC TO ROLE DASH_NL_RO;
GRANT SELECT ON VIEW ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS TO ROLE DASH_NL_RO;

-- Let the current user switch to the role for testing / Cortex Code sessions.
GRANT ROLE DASH_NL_RO TO USER SPURTHI2005;

-- Verification (run after granting):
--   SHOW GRANTS TO ROLE DASH_NL_RO;                      -- expect only the grants above
--   USE ROLE DASH_NL_RO;
--   USE SECONDARY ROLES NONE;
--   SELECT COUNT(*) FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS;          -- succeeds
--   SELECT COUNT(*) FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION;  -- must FAIL
--   DELETE FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS;                   -- must FAIL
