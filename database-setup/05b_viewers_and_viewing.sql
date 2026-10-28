-- Builds DIM_VIEWER (60k subscribers) and FACT_VIEWING (one row per viewing session) for the invented catalog in DIM_TITLE.
-- Run 05a_titles.sql first. Deterministic: all randomness is HASH-derived, so re-running gives identical data.
--
-- Modelled behaviour
--   * 120 days: 2026-06-30 .. 2026-10-27 (UTC). ~10k sessions/day, weekend lift, noise, occasional spikes
--   * Title popularity is heavy-tailed; a title is only watched on/after its publish date (launch-day surge,
--     so the finale of the hit series on 2026-10-26 produces a big spike at the end)
--   * 70% of viewers signed up before the window, 30% during it; ~8% cancel during it. A viewer only watches
--     between sign-up and cancellation, and every new viewer gets a first session, every canceller a last one
--   * Country, plan and primary device are fixed per viewer; 20% of sessions use another device
--   * Evening peak in each country's local time; minutes follow completion behaviour (many drop-offs, many finishers)
--   * Ads only for Ad-supported plans; revenue = impressions x country CPM x device multiplier
USE ROLE ACCOUNTADMIN;

CREATE OR REPLACE TABLE ANALYTICS_DB.PUBLIC.DIM_VIEWER AS
WITH base AS (
    SELECT n,
           (ABS(HASH(n, 'country')) % 1000003) / 1000003.0 AS uc,
           (ABS(HASH(n, 'access'))  % 1000003) / 1000003.0 AS ua,
           (ABS(HASH(n, 'device'))  % 1000003) / 1000003.0 AS ud,
           (ABS(HASH(n, 'pre'))     % 1000003) / 1000003.0 AS up,
           (ABS(HASH(n, 'sign'))    % 1000003) / 1000003.0 AS us,
           (ABS(HASH(n, 'canc'))    % 1000003) / 1000003.0 AS ucn,
           (ABS(HASH(n, 'cday'))    % 1000003) / 1000003.0 AS ucd
    FROM (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1 AS n FROM TABLE(GENERATOR(ROWCOUNT => 60000)))
),
s AS (
    SELECT base.*,
           IFF(up < 0.70, DATEADD('day', FLOOR(us * 545), DATE '2025-01-01'),        -- before the window
                          DATEADD('day', FLOOR(us * 120), DATE '2026-06-30')) AS signup,
           DATEADD('day', 1 + FLOOR(ucd * 119), DATE '2026-06-30') AS cancel_cand
    FROM base
)
SELECT 'V' || LPAD(n::TEXT, 6, '0') AS VIEWER_ID,
       CASE WHEN uc < 0.35 THEN 'US' WHEN uc < 0.47 THEN 'GB' WHEN uc < 0.56 THEN 'CA' WHEN uc < 0.76 THEN 'IN'
            WHEN uc < 0.82 THEN 'AU' WHEN uc < 0.89 THEN 'DE' WHEN uc < 0.95 THEN 'BR' ELSE 'JP' END AS COUNTRY_CODE,
       CASE WHEN uc < 0.35 THEN 'United States' WHEN uc < 0.47 THEN 'United Kingdom' WHEN uc < 0.56 THEN 'Canada' WHEN uc < 0.76 THEN 'India'
            WHEN uc < 0.82 THEN 'Australia' WHEN uc < 0.89 THEN 'Germany' WHEN uc < 0.95 THEN 'Brazil' ELSE 'Japan' END AS COUNTRY_NAME,
       IFF(ua < 0.60, 'Ad-supported', 'Subscription') AS ACCESS,
       CASE WHEN ud < 0.40 THEN 'Mobile' WHEN ud < 0.68 THEN 'Smart TV' WHEN ud < 0.85 THEN 'Desktop' WHEN ud < 0.93 THEN 'Tablet' ELSE 'Game Console' END AS PRIMARY_DEVICE,
       signup AS SIGNUP_DATE,
       IFF(ucn < 0.08 AND cancel_cand > signup, cancel_cand, NULL) AS CANCEL_DATE
FROM s;

CREATE OR REPLACE TABLE ANALYTICS_DB.PUBLIC.FACT_VIEWING (
    EVENT_ID             VARCHAR       NOT NULL,
    UTC_DATE             DATE          NOT NULL,
    START_UTC_TIME       TIMESTAMP_NTZ NOT NULL,
    MEDIA_ID             VARCHAR       NOT NULL,
    VIEWER_ID            VARCHAR       NOT NULL,
    DEVICE_TYPE          VARCHAR       NOT NULL,
    OPERATING_SYSTEM     VARCHAR       NOT NULL,
    MINUTES_DELIVERED    FLOAT         NOT NULL,
    PERCENTAGE_DELIVERED FLOAT         NOT NULL,   -- minutes / title duration, capped at 100
    AD_IMPRESSIONS       NUMBER        NOT NULL,
    GROSS_REVENUE        NUMBER(38,4)  NOT NULL
);

INSERT INTO ANALYTICS_DB.PUBLIC.FACT_VIEWING
WITH
d0 AS (
    SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1 AS d FROM TABLE(GENERATOR(ROWCOUNT => 120))
),
days AS (
    SELECT d, DATEADD('day', d, DATE '2026-06-30') AS dt,
           ROUND(
               11000
               * CASE DAYOFWEEKISO(DATEADD('day', d, DATE '2026-06-30')) WHEN 5 THEN 1.08 WHEN 6 THEN 1.18 WHEN 7 THEN 1.25 ELSE 1.0 END
               * CASE DATEADD('day', d, DATE '2026-06-30') WHEN DATE '2026-10-26' THEN 1.5 WHEN DATE '2026-10-27' THEN 2.2 ELSE 1.0 END   -- finale buzz
               * (0.95 + 0.10 * (ABS(HASH(d, 'noise')) % 1000003) / 1000003.0)
               * IFF(ABS(HASH(d, 'spike')) % 23 = 0, 1.35, 1.0)
           ) AS n
    FROM d0
),
slots AS (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) AS k FROM TABLE(GENERATOR(ROWCOUNT => 40000))),
ev0 AS (
    SELECT i AS k, raw_dt, FLOOR(60000 * POWER((ABS(HASH(i, 'viewer')) % 1000003) / 1000003.0, 1.3)) AS vidx, 'rand' AS src
    FROM (SELECT ROW_NUMBER() OVER (ORDER BY d.d, s.k) AS i, d.dt AS raw_dt FROM days d JOIN slots s ON s.k <= d.n)
    UNION ALL   -- first session of every viewer who signed up during the window
    SELECT 10000000 + TO_NUMBER(SUBSTR(VIEWER_ID, 2)), SIGNUP_DATE, TO_NUMBER(SUBSTR(VIEWER_ID, 2)), 'first'
    FROM ANALYTICS_DB.PUBLIC.DIM_VIEWER WHERE SIGNUP_DATE >= DATE '2026-06-30'
    UNION ALL   -- last session of every viewer who cancelled
    SELECT 20000000 + TO_NUMBER(SUBSTR(VIEWER_ID, 2)), DATEADD('day', -1, CANCEL_DATE), TO_NUMBER(SUBSTR(VIEWER_ID, 2)), 'last'
    FROM ANALYTICS_DB.PUBLIC.DIM_VIEWER WHERE CANCEL_DATE IS NOT NULL
),
w AS (
    SELECT t.MEDIA_ID, t.MEDIA_TYPE, t.STREAMING_TYPE, t.MEDIA_DURATION_MIN AS dur, t.PUBLISHED_DATE AS pub, x.WEIGHT
    FROM ANALYTICS_DB.PUBLIC.DIM_TITLE t JOIN ANALYTICS_DB.PUBLIC.TMP_TITLE_WEIGHT x ON x.MEDIA_ID = t.MEDIA_ID
),
cw AS (   -- what is on offer each day: only titles already published, boosted in their launch week (the hit finale most of all)
    SELECT dd.dt, w.MEDIA_ID, w.MEDIA_TYPE, w.STREAMING_TYPE, w.dur,
           w.WEIGHT * (1 + IFF(w.MEDIA_ID = 'MED0008', 9, 4) * EXP(-DATEDIFF('day', w.pub, dd.dt) / 5.0)) AS ew
    FROM days dd JOIN w ON w.pub <= dd.dt
),
cum1 AS (
    SELECT cw.*, SUM(ew) OVER (PARTITION BY dt ORDER BY MEDIA_ID ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) / SUM(ew) OVER (PARTITION BY dt) AS hi FROM cw
),
cum_day AS (SELECT cum1.*, COALESCE(LAG(hi) OVER (PARTITION BY dt ORDER BY MEDIA_ID), 0) AS lo FROM cum1),
ev1 AS (
    SELECT ev0.*, (ABS(HASH(k, 'media')) % 1000003) / 1000003.0 AS u_media FROM ev0
),
ev2 AS (
    SELECT e.k, e.raw_dt AS ev_dt, e.vidx, e.src, c.MEDIA_ID, c.MEDIA_TYPE, c.STREAMING_TYPE, c.dur
    FROM ev1 e JOIN cum_day c ON c.dt = e.raw_dt AND e.u_media >= c.lo AND e.u_media < c.hi
),
ev4 AS (   -- keep only sessions inside the viewer's active period
    SELECT e.*, v.VIEWER_ID, v.COUNTRY_CODE, v.ACCESS, v.PRIMARY_DEVICE
    FROM ev2 e
    JOIN ANALYTICS_DB.PUBLIC.DIM_VIEWER v ON v.VIEWER_ID = 'V' || LPAD(e.vidx::TEXT, 6, '0')
    WHERE e.ev_dt >= v.SIGNUP_DATE AND (v.CANCEL_DATE IS NULL OR e.ev_dt < v.CANCEL_DATE)
),
ev5 AS (
    SELECT ev4.*,
           (ABS(HASH(k, 'dev'))  % 1000003) / 1000003.0 AS u_dev,
           (ABS(HASH(k, 'alt'))  % 1000003) / 1000003.0 AS u_alt,
           (ABS(HASH(k, 'os'))   % 1000003) / 1000003.0 AS u_os,
           (ABS(HASH(k, 'hour')) % 1000003) / 1000003.0 AS u_hr,
           (ABS(HASH(k, 'min'))  % 1000003) / 1000003.0 AS u_mn,
           (ABS(HASH(k, 'sec'))  % 1000003) / 1000003.0 AS u_sc,
           (ABS(HASH(k, 'f1'))   % 1000003) / 1000003.0 AS u_f1,
           (ABS(HASH(k, 'f2'))   % 1000003) / 1000003.0 AS u_f2,
           (ABS(HASH(k, 'ad'))   % 1000003) / 1000003.0 AS u_ad,
           (ABS(HASH(k, 'rev'))  % 1000003) / 1000003.0 AS u_rev
    FROM ev4
),
ev6 AS (
    SELECT ev5.*,
           IFF(u_dev < 0.80, PRIMARY_DEVICE,
               CASE FLOOR(u_alt * 5) WHEN 0 THEN 'Mobile' WHEN 1 THEN 'Smart TV' WHEN 2 THEN 'Desktop' WHEN 3 THEN 'Tablet' ELSE 'Game Console' END) AS device,
           CASE COUNTRY_CODE WHEN 'US' THEN -300 WHEN 'GB' THEN 60 WHEN 'CA' THEN -300 WHEN 'IN' THEN 330
                             WHEN 'AU' THEN 600 WHEN 'DE' THEN 120 WHEN 'BR' THEN -180 ELSE 540 END AS off_min,
           -- local time of day: 7% morning, 21% afternoon, 57% prime time, 15% late night
           CASE WHEN u_hr < 0.07 THEN 360 WHEN u_hr < 0.28 THEN 720 WHEN u_hr < 0.85 THEN 1080 ELSE 0 END + FLOOR(u_mn * 360) AS local_min,
           -- completion behaviour: 25% bail early, 30% watch part, 45% (nearly) finish
           CASE WHEN u_f1 < 0.25 THEN 0.05 + 0.20 * u_f2 WHEN u_f1 < 0.55 THEN 0.25 + 0.55 * u_f2 ELSE 0.90 + 0.10 * u_f2 END AS frac
    FROM ev5
),
ev7 AS (
    SELECT ev6.*,
           MOD(local_min - off_min + 2880, 1440) AS utc_min,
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
    FROM ev6
),
ev8 AS (
    SELECT ev7.*, IFF(ACCESS = 'Ad-supported', GREATEST(1, ROUND(mins / 7.0 * (0.7 + 0.6 * u_ad))), 0) AS imps FROM ev7
)
SELECT 'E' || LPAD(ROW_NUMBER() OVER (ORDER BY ev_dt, k)::TEXT, 9, '0') AS EVENT_ID,
       ev_dt AS UTC_DATE,
       DATEADD('second', utc_min * 60 + FLOOR(u_sc * 60), ev_dt::TIMESTAMP_NTZ) AS START_UTC_TIME,
       MEDIA_ID, VIEWER_ID, device AS DEVICE_TYPE, os AS OPERATING_SYSTEM,
       mins AS MINUTES_DELIVERED,
       LEAST(ROUND(mins / dur * 100, 1), 100) AS PERCENTAGE_DELIVERED,
       imps AS AD_IMPRESSIONS,
       ROUND(imps * cpm / 1000.0
             * CASE device WHEN 'Smart TV' THEN 1.3 WHEN 'Game Console' THEN 1.1 WHEN 'Desktop' THEN 1.0 WHEN 'Tablet' THEN 0.9 ELSE 0.8 END
             * (0.85 + 0.30 * u_rev), 4) AS GROSS_REVENUE
FROM ev8;

DROP TABLE ANALYTICS_DB.PUBLIC.TMP_TITLE_WEIGHT;
