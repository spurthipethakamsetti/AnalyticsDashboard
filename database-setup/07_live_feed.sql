-- Live data feed: keeps adding simulated viewing sessions, sign-ups and cancellations so the dashboard keeps moving.
-- Run as admin AFTER 05a, 05b, 01, 02, 04. Re-running is safe (it never resets the feed position).
-- If you re-run 05b (CREATE OR REPLACE TABLE drops grants), run this file again to restore the grants.
--
-- What it creates
--   * role DASH_FEED     INSERT/UPDATE on the two tables it feeds; nothing else. DASH_NL_RO / DASH_APP_SVC are untouched.
--   * warehouse FEED_WH  X-Small, suspends after 60 s, so the app's warehouse is not kept awake
--   * FEED_STATE         one row: the time up to which data has been generated (the "watermark")
--   * SP_FEED_VIEWING()  generates events from the watermark up to now, in chunks of at most one UTC day
--   * TASK_FEED_VIEWING  calls the procedure every 5 minutes. Created SUSPENDED: resume it yourself (end of file)
--
-- Same rules as 05b: weekend lift, evening peak in each viewer's local time, a title is only watched on or after its
-- publish date, viewers only watch between sign-up and cancellation, ads only for Ad-supported viewers.
-- Unlike 05b it uses RANDOM(), so live rows differ on every run (05b rows are deterministic).
-- Cost: about 1 credit per hour the warehouse is awake. A 5-minute schedule is roughly 6 credits/day; change the
-- schedule (ALTER TASK ... SET SCHEDULE) or SUSPEND the task when you do not need live data.
USE ROLE ACCOUNTADMIN;

CREATE ROLE IF NOT EXISTS DASH_FEED;
GRANT ROLE DASH_FEED TO ROLE ACCOUNTADMIN;   -- so an admin can USE ROLE DASH_FEED to test

CREATE WAREHOUSE IF NOT EXISTS FEED_WH
    WAREHOUSE_SIZE = 'XSMALL' AUTO_SUSPEND = 60 AUTO_RESUME = TRUE INITIALLY_SUSPENDED = TRUE;

-- Cost guard: notify at 80%, suspend the warehouse at 100% of the monthly quota.
CREATE RESOURCE MONITOR IF NOT EXISTS FEED_RM WITH CREDIT_QUOTA = 150 FREQUENCY = MONTHLY START_TIMESTAMP = IMMEDIATELY
    TRIGGERS ON 80 PERCENT DO NOTIFY ON 100 PERCENT DO SUSPEND;
ALTER WAREHOUSE FEED_WH SET RESOURCE_MONITOR = FEED_RM;

GRANT USAGE, OPERATE ON WAREHOUSE FEED_WH TO ROLE DASH_FEED;
GRANT USAGE ON DATABASE ANALYTICS_DB TO ROLE DASH_FEED;
GRANT USAGE ON SCHEMA ANALYTICS_DB.PUBLIC TO ROLE DASH_FEED;
GRANT CREATE TABLE, CREATE PROCEDURE, CREATE TASK ON SCHEMA ANALYTICS_DB.PUBLIC TO ROLE DASH_FEED;
GRANT SELECT, INSERT         ON TABLE ANALYTICS_DB.PUBLIC.FACT_VIEWING TO ROLE DASH_FEED;
GRANT SELECT, INSERT, UPDATE ON TABLE ANALYTICS_DB.PUBLIC.DIM_VIEWER   TO ROLE DASH_FEED;
GRANT SELECT                 ON TABLE ANALYTICS_DB.PUBLIC.DIM_TITLE    TO ROLE DASH_FEED;
GRANT EXECUTE TASK ON ACCOUNT TO ROLE DASH_FEED;

USE ROLE DASH_FEED;
USE WAREHOUSE FEED_WH;
USE SCHEMA ANALYTICS_DB.PUBLIC;

-- Watermark. First start: the day after the last seeded day (05b ends 2026-10-27, so 2026-10-28 00:00).
CREATE TABLE IF NOT EXISTS FEED_STATE (LAST_TS TIMESTAMP_NTZ NOT NULL);
INSERT INTO FEED_STATE
SELECT DATEADD('day', 1, MAX(UTC_DATE))::TIMESTAMP_NTZ FROM FACT_VIEWING
WHERE NOT EXISTS (SELECT 1 FROM FEED_STATE);

CREATE OR REPLACE PROCEDURE SP_FEED_VIEWING()
RETURNS VARCHAR
LANGUAGE SQL
EXECUTE AS OWNER
AS
$$
DECLARE
  now_ts TIMESTAMP_NTZ;
  t0 TIMESTAMP_NTZ;
  t1 TIMESTAMP_NTZ;
  dt DATE;
  mins FLOAT;
  wk FLOAT;
  n_new NUMBER;
  n_cancel NUMBER;
  next_id NUMBER;
  chunks NUMBER DEFAULT 0;
  rows_total NUMBER DEFAULT 0;
  signups_total NUMBER DEFAULT 0;
BEGIN
  now_ts := SYSDATE();   -- UTC
  SELECT LAST_TS INTO :t0 FROM FEED_STATE LIMIT 1;

  -- Title popularity = each title's share of the last 14 days of sessions (small floor so no title is impossible).
  CREATE OR REPLACE TEMPORARY TABLE TMP_FEED_TW AS
  SELECT t.MEDIA_ID,
         GREATEST(COALESCE(h.n, 0)::FLOAT / NULLIF(tot.n, 0), 0.0005) AS W
  FROM DIM_TITLE t
  LEFT JOIN (SELECT MEDIA_ID, COUNT(*) AS n FROM FACT_VIEWING
             WHERE UTC_DATE >= DATEADD('day', -14, :t0::DATE) GROUP BY MEDIA_ID) h ON h.MEDIA_ID = t.MEDIA_ID
  CROSS JOIN (SELECT COUNT(*) AS n FROM FACT_VIEWING WHERE UTC_DATE >= DATEADD('day', -14, :t0::DATE)) tot;

  -- One chunk per UTC day (the last one ends at "now"). Windows under a minute are skipped.
  WHILE (DATEDIFF('second', t0, now_ts) >= 60) DO
    t1 := LEAST(now_ts, DATEADD('day', 1, DATE_TRUNC('day', t0)));
    dt := t0::DATE;
    mins := DATEDIFF('second', t0, t1) / 60.0;
    wk := CASE DAYOFWEEKISO(dt) WHEN 5 THEN 1.08 WHEN 6 THEN 1.18 WHEN 7 THEN 1.25 ELSE 1.0 END;

    -- 1) New subscribers (about 150 a day), each with a first session below.
    SELECT FLOOR(150.0 * :mins / 1440 + UNIFORM(0::FLOAT, 1::FLOAT, RANDOM())) INTO :n_new;
    SELECT COALESCE(MAX(TO_NUMBER(SUBSTR(VIEWER_ID, 2))), -1) + 1 INTO :next_id FROM DIM_VIEWER;
    CREATE OR REPLACE TEMPORARY TABLE TMP_FEED_NEW AS
    SELECT 'V' || LPAD((:next_id + i - 1)::TEXT, 6, '0') AS VIEWER_ID,
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS uc,
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS ua,
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS ud
    FROM (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) AS i FROM TABLE(GENERATOR(ROWCOUNT => 400)))
    WHERE i <= :n_new;
    INSERT INTO DIM_VIEWER (VIEWER_ID, COUNTRY_CODE, COUNTRY_NAME, ACCESS, PRIMARY_DEVICE, SIGNUP_DATE, CANCEL_DATE)
    SELECT VIEWER_ID,
           CASE WHEN uc < 0.35 THEN 'US' WHEN uc < 0.47 THEN 'GB' WHEN uc < 0.56 THEN 'CA' WHEN uc < 0.76 THEN 'IN'
                WHEN uc < 0.82 THEN 'AU' WHEN uc < 0.89 THEN 'DE' WHEN uc < 0.95 THEN 'BR' ELSE 'JP' END,
           CASE WHEN uc < 0.35 THEN 'United States' WHEN uc < 0.47 THEN 'United Kingdom' WHEN uc < 0.56 THEN 'Canada' WHEN uc < 0.76 THEN 'India'
                WHEN uc < 0.82 THEN 'Australia' WHEN uc < 0.89 THEN 'Germany' WHEN uc < 0.95 THEN 'Brazil' ELSE 'Japan' END,
           IFF(ua < 0.60, 'Ad-supported', 'Subscription'),
           CASE WHEN ud < 0.40 THEN 'Mobile' WHEN ud < 0.68 THEN 'Smart TV' WHEN ud < 0.85 THEN 'Desktop' WHEN ud < 0.93 THEN 'Tablet' ELSE 'Game Console' END,
           :dt, NULL
    FROM TMP_FEED_NEW;
    signups_total := signups_total + n_new;

    -- 2) Cancellations (about 40 a day): only viewers who have no session yet today, so nobody is seen after cancelling.
    SELECT FLOOR(40.0 * :mins / 1440 + UNIFORM(0::FLOAT, 1::FLOAT, RANDOM())) INTO :n_cancel;
    UPDATE DIM_VIEWER SET CANCEL_DATE = :dt
    WHERE VIEWER_ID IN (
      SELECT VIEWER_ID FROM (
        SELECT v.VIEWER_ID, ROW_NUMBER() OVER (ORDER BY RANDOM()) AS rk
        FROM DIM_VIEWER v
        WHERE v.CANCEL_DATE IS NULL AND v.SIGNUP_DATE < :dt
          AND NOT EXISTS (SELECT 1 FROM FACT_VIEWING f WHERE f.VIEWER_ID = v.VIEWER_ID AND f.UTC_DATE >= :dt)
      ) WHERE rk <= :n_cancel
    );

    -- 3) Who can watch today, and what is on offer today.
    CREATE OR REPLACE TEMPORARY TABLE TMP_FEED_POOL AS
    SELECT VIEWER_ID, COUNTRY_CODE,
           ROW_NUMBER() OVER (PARTITION BY COUNTRY_CODE ORDER BY VIEWER_ID) AS rn,
           COUNT(*) OVER (PARTITION BY COUNTRY_CODE) AS cnt
    FROM DIM_VIEWER
    WHERE SIGNUP_DATE <= :dt AND (CANCEL_DATE IS NULL OR CANCEL_DATE > :dt);

    CREATE OR REPLACE TEMPORARY TABLE TMP_FEED_CUM AS
    WITH base AS (
      SELECT t.MEDIA_ID, t.MEDIA_TYPE, t.STREAMING_TYPE, t.MEDIA_DURATION_MIN AS dur, w.W
      FROM DIM_TITLE t JOIN TMP_FEED_TW w ON w.MEDIA_ID = t.MEDIA_ID
      WHERE t.PUBLISHED_DATE <= :dt
    ),
    c1 AS (
      SELECT base.*, SUM(W) OVER (ORDER BY MEDIA_ID ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) / SUM(W) OVER () AS hi0 FROM base
    )
    SELECT MEDIA_ID, MEDIA_TYPE, STREAMING_TYPE, dur,
           COALESCE(LAG(hi0) OVER (ORDER BY MEDIA_ID), 0) AS lo,
           IFF(LEAD(hi0) OVER (ORDER BY MEDIA_ID) IS NULL, 2.0, hi0) AS hi
    FROM c1;

    -- 4) How many sessions start in each 30-minute slot, per country (stochastic rounding of the expected count).
    CREATE OR REPLACE TEMPORARY TABLE TMP_FEED_SC AS
    WITH slots AS (
      SELECT k, DATEADD('second', k * 1800, :t0) AS s0,
             LEAST(30.0, DATEDIFF('second', DATEADD('second', k * 1800, :t0), :t1) / 60.0) AS len
      FROM (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1 AS k FROM TABLE(GENERATOR(ROWCOUNT => 48)))
      WHERE k * 1800 < DATEDIFF('second', :t0, :t1)
    ),
    c AS (
      SELECT column1 AS code, column2 AS shr, column3 AS off_min
      FROM VALUES ('US', 0.35, -300), ('GB', 0.12, 60), ('CA', 0.09, -300), ('IN', 0.20, 330),
                  ('AU', 0.06, 600), ('DE', 0.07, 120), ('BR', 0.06, -180), ('JP', 0.05, 540)
    ),
    sc AS (
      SELECT s.s0, s.len, c.code, c.shr, c.off_min,
             MOD(HOUR(DATEADD('second', s.len * 30, s.s0)) * 60 + MINUTE(DATEADD('second', s.len * 30, s.s0)) + c.off_min + 1440, 1440) AS local_min
      FROM slots s CROSS JOIN c
    )
    SELECT s0, len, code,
           LEAST(1500, FLOOR(
             11000 * :wk * shr * s.len
             * CASE WHEN local_min < 360 THEN 0.15 WHEN local_min < 720 THEN 0.07 WHEN local_min < 1080 THEN 0.21 ELSE 0.57 END / 360.0
             * (0.95 + 0.10 * UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()))
             + UNIFORM(0::FLOAT, 1::FLOAT, RANDOM())
           )) AS n
    FROM sc s;

    -- 5) One row per session with its random draws, frozen so later steps see the same values.
    CREATE OR REPLACE TEMPORARY TABLE TMP_FEED_EV AS
    SELECT sc.s0, sc.len, sc.code AS country, NULL::VARCHAR AS forced_vid,
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_vw,  UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_media,
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_dev, UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_alt,
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_os,  UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_t,
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_f1,  UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_f2,
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_ad,  UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS u_rev
    FROM TMP_FEED_SC sc
    JOIN (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) AS i FROM TABLE(GENERATOR(ROWCOUNT => 1500))) g ON g.i <= sc.n
    UNION ALL
    SELECT :t0, :mins, NULL, VIEWER_ID,
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()), UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()),
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()), UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()),
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()), UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()),
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()), UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()),
           UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()), UNIFORM(0::FLOAT, 1::FLOAT, RANDOM())
    FROM TMP_FEED_NEW;

    -- 6) Turn draws into sessions (same formulas as 05b).
    INSERT INTO FACT_VIEWING (EVENT_ID, UTC_DATE, START_UTC_TIME, MEDIA_ID, VIEWER_ID, DEVICE_TYPE, OPERATING_SYSTEM,
                              MINUTES_DELIVERED, PERCENTAGE_DELIVERED, AD_IMPRESSIONS, GROSS_REVENUE)
    WITH ev AS (
      SELECT e.*, COALESCE(e.forced_vid, p.VIEWER_ID) AS vid
      FROM TMP_FEED_EV e
      LEFT JOIN (SELECT COUNTRY_CODE, MAX(cnt) AS cnt FROM TMP_FEED_POOL GROUP BY COUNTRY_CODE) pc ON pc.COUNTRY_CODE = e.country
      LEFT JOIN TMP_FEED_POOL p ON p.COUNTRY_CODE = e.country AND p.rn = LEAST(pc.cnt, 1 + FLOOR(pc.cnt * POWER(e.u_vw, 1.3)))
    ),
    ev2 AS (
      SELECT e.*, v.COUNTRY_CODE, v.ACCESS, v.PRIMARY_DEVICE, c.MEDIA_ID, c.STREAMING_TYPE, c.dur,
             IFF(e.u_dev < 0.80, v.PRIMARY_DEVICE,
                 CASE FLOOR(e.u_alt * 5) WHEN 0 THEN 'Mobile' WHEN 1 THEN 'Smart TV' WHEN 2 THEN 'Desktop' WHEN 3 THEN 'Tablet' ELSE 'Game Console' END) AS device,
             CASE WHEN e.u_f1 < 0.25 THEN 0.05 + 0.20 * e.u_f2 WHEN e.u_f1 < 0.55 THEN 0.25 + 0.55 * e.u_f2 ELSE 0.90 + 0.10 * e.u_f2 END AS frac
      FROM ev e
      JOIN DIM_VIEWER v ON v.VIEWER_ID = e.vid
      JOIN TMP_FEED_CUM c ON e.u_media >= c.lo AND e.u_media < c.hi
    ),
    ev3 AS (
      SELECT ev2.*,
             ROUND(IFF(STREAMING_TYPE = 'LIVE', 10 + 110 * POWER(u_f2, 1.5), dur * frac), 2) AS mins,
             CASE device
               WHEN 'Mobile' THEN IFF(u_os < 0.55, 'iOS', 'Android')
               WHEN 'Tablet' THEN IFF(u_os < 0.60, 'iOS', 'Android')
               WHEN 'Smart TV' THEN CASE WHEN u_os < 0.35 THEN 'Android TV' WHEN u_os < 0.65 THEN 'Tizen' WHEN u_os < 0.85 THEN 'webOS' ELSE 'Roku OS' END
               WHEN 'Desktop' THEN CASE WHEN u_os < 0.55 THEN 'Windows' WHEN u_os < 0.90 THEN 'macOS' ELSE 'Linux' END
               ELSE IFF(u_os < 0.60, 'PlayStation OS', 'Xbox OS')
             END AS os,
             CASE COUNTRY_CODE WHEN 'US' THEN 22.0 WHEN 'GB' THEN 17.0 WHEN 'CA' THEN 16.0 WHEN 'IN' THEN 3.5
                               WHEN 'AU' THEN 17.0 WHEN 'DE' THEN 15.0 WHEN 'BR' THEN 7.0 ELSE 14.0 END AS cpm
      FROM ev2
    ),
    ev4 AS (
      SELECT ev3.*, IFF(ACCESS = 'Ad-supported', GREATEST(1, ROUND(mins / 7.0 * (0.7 + 0.6 * u_ad))), 0) AS imps,
             DATEADD('second', FLOOR(u_t * len * 60), s0) AS ts
      FROM ev3
    )
    SELECT 'L' || TO_CHAR(:t0, 'YYMMDDHH24MISS') || LPAD(ROW_NUMBER() OVER (ORDER BY ts, vid)::TEXT, 6, '0') AS EVENT_ID,
           ts::DATE AS UTC_DATE, ts AS START_UTC_TIME, MEDIA_ID, vid AS VIEWER_ID, device AS DEVICE_TYPE, os AS OPERATING_SYSTEM,
           mins AS MINUTES_DELIVERED,
           LEAST(ROUND(mins / dur * 100, 1), 100) AS PERCENTAGE_DELIVERED,
           imps AS AD_IMPRESSIONS,
           ROUND(imps * cpm / 1000.0
                 * CASE device WHEN 'Smart TV' THEN 1.3 WHEN 'Game Console' THEN 1.1 WHEN 'Desktop' THEN 1.0 WHEN 'Tablet' THEN 0.9 ELSE 0.8 END
                 * (0.85 + 0.30 * u_rev), 4) AS GROSS_REVENUE
    FROM ev4;
    rows_total := rows_total + SQLROWCOUNT;

    -- Advance the watermark last: a failed chunk is simply retried by the next run.
    UPDATE FEED_STATE SET LAST_TS = :t1;
    t0 := t1;
    chunks := chunks + 1;
  END WHILE;

  RETURN 'chunks=' || chunks || ' sessions=' || rows_total || ' signups=' || signups_total || ' up_to=' || TO_VARCHAR(t0);
END;
$$;

-- Created suspended. Check it by hand first (CALL SP_FEED_VIEWING(); the first call also fills the gap up to now),
-- then start it with:   ALTER TASK ANALYTICS_DB.PUBLIC.TASK_FEED_VIEWING RESUME;
-- Pause it with:        ALTER TASK ANALYTICS_DB.PUBLIC.TASK_FEED_VIEWING SUSPEND;
CREATE OR REPLACE TASK TASK_FEED_VIEWING
    WAREHOUSE = FEED_WH
    SCHEDULE = '5 MINUTE'
    USER_TASK_TIMEOUT_MS = 1800000
AS
    CALL SP_FEED_VIEWING();
