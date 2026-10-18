-- Executed 2026-10-18 with the owner's approval; verification below passed.
-- Dedicated key-pair service user for the Express backend. It holds DASH_NL_RO
-- only, with secondary roles disabled, so it can read V_STREAM_EVENTS and nothing else.
-- The matching private key lives outside the repo (~/.snowflake/keys/app_rsa_key.p8).
USE ROLE ACCOUNTADMIN;

CREATE USER IF NOT EXISTS DASH_APP_SVC
    TYPE = SERVICE                          -- key-pair only, no password
    DEFAULT_ROLE = DASH_NL_RO
    DEFAULT_WAREHOUSE = COMPUTE_WH
    DEFAULT_NAMESPACE = ANALYTICS_DB.PUBLIC
    DEFAULT_SECONDARY_ROLES = ()            -- no secondary roles
    STATEMENT_TIMEOUT_IN_SECONDS = 30       -- caps runaway queries
    RSA_PUBLIC_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAldaJQ1TP4CyGKxCX1ELUHK4xa1yOaef2PwJsNlfGr/SROxtme26Uezn/A/vCsSzp3yHN5KEpgwhGwOZjA9bkadD3o6UN5Xlw2ar9RE/gvhrb2h81j0zNj1QKioefmB9tXYkwjsTQb6zErRcOnrmmzy+EgpnwpwvxMwkVqt6lV4rXRM1oSZGKTPFJ8YKbiGLxQwDq+M62m+ZmM4D8edex+3VQjU8aDZuJnGI0DnWJtsElXcNfpgPr86yt6OhxAX/MYi/tD6M31DcIGv/bMUhS+V8F+vs52A8DJkesfvUGZB8VBixsMaGyV1UQ8BDrLn2rUEGksxCgVnxmBNeJISan8wIDAQAB';

GRANT ROLE DASH_NL_RO TO USER DASH_APP_SVC;

-- Verification (run after creating; connect as DASH_APP_SVC with its private key):
--   SHOW GRANTS TO USER DASH_APP_SVC;                                  -- expect DASH_NL_RO only
--   SELECT CURRENT_ROLE(), CURRENT_SECONDARY_ROLES();                  -- DASH_NL_RO, none
--   SELECT COUNT(*) FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS;          -- succeeds
--   SELECT COUNT(*) FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION;  -- must FAIL
