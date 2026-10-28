-- Builds a realistic replacement for FACT_STREAM_CONSUMPTION as FACT_STREAM_CONSUMPTION_NEW.
-- The original table is NOT touched here; db/07_swap_and_view.sql swaps them after validation.
-- Deterministic: all randomness is HASH-derived, so re-running gives identical data.
--
-- Modelled behaviour
--   * 180 days (2026-04-21 .. 2026-10-17), ~28k events/day growing 0.4%/day, weekend lift, noise, occasional spikes
--   * Title popularity is heavy-tailed; titles are only viewed on/after their publish date
--   * Episodes and clips belong to one series per title; movies are standalone (SERIES_ID NULL)
--   * Country, plan (access) and primary device are fixed per viewer; 20% of events use another device
--   * Evening viewing peak in each country's local time; minutes follow completion behaviour
--   * Ads only for Ad-supported plans; revenue = impressions x country CPM x device multiplier
CREATE OR REPLACE TABLE ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW
    LIKE ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION;

INSERT INTO ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW
WITH
days AS (
    SELECT g.d,
           DATEADD('day', g.d, DATE '2026-04-21') AS dt,
           ROUND(
               28000 * (1 + 0.004 * g.d)
               * CASE DAYOFWEEKISO(DATEADD('day', g.d, DATE '2026-04-21')) WHEN 5 THEN 1.08 WHEN 6 THEN 1.18 WHEN 7 THEN 1.25 ELSE 1.0 END
               * (0.95 + 0.10 * (ABS(HASH(g.d, 'noise')) % 1000003) / 1000003.0)
               * IFF(ABS(HASH(g.d, 'spike')) % 29 = 0, 1.4, 1.0)
           ) AS n
    FROM (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1 AS d FROM TABLE(GENERATOR(ROWCOUNT => 180))) g
),
slots AS (
    SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) AS k FROM TABLE(GENERATOR(ROWCOUNT => 95000))
),
raw AS (
    SELECT ROW_NUMBER() OVER (ORDER BY d.d, s.k) AS i, d.dt AS raw_dt
    FROM days d JOIN slots s ON s.k <= d.n
),
r AS (
    SELECT i, raw_dt,
           (ABS(HASH(i, 'media'))  % 1000003) / 1000003.0 AS u_media,
           (ABS(HASH(i, 'viewer')) % 1000003) / 1000003.0 AS u_viewer,
           (ABS(HASH(i, 'dev'))    % 1000003) / 1000003.0 AS u_dev,
           (ABS(HASH(i, 'os'))     % 1000003) / 1000003.0 AS u_os,
           (ABS(HASH(i, 'hour'))   % 1000003) / 1000003.0 AS u_hr,
           (ABS(HASH(i, 'sec'))    % 1000003) / 1000003.0 AS u_sec,
           (ABS(HASH(i, 'frac'))   % 1000003) / 1000003.0 AS u_frac,
           (ABS(HASH(i, 'ad'))     % 1000003) / 1000003.0 AS u_ad,
           (ABS(HASH(i, 'rev'))    % 1000003) / 1000003.0 AS u_rev,
           (ABS(HASH(i, 'bytes'))  % 1000003) / 1000003.0 AS u_bytes,
           (ABS(HASH(i, 'ref'))    % 1000003) / 1000003.0 AS u_ref
    FROM raw
),
rm AS (
    SELECT MEDIA_ID, MEDIA_TYPE, STREAMING_TYPE, MEDIA_DURATION_MIN AS dur, PUBLISHED_DATE::DATE AS pub,
           ROW_NUMBER() OVER (ORDER BY HASH(MEDIA_ID, 'rank')) - 1 AS rnk
    FROM ANALYTICS_DB.PUBLIC.DIM_MEDIA
),
e1 AS (
    SELECT r.*,
           FLOOR(10000 * POWER(u_media, 2.7))   AS rnk,   -- heavy-tailed title popularity
           FLOOR(450000 * POWER(u_viewer, 1.3)) AS vidx   -- heavy users watch more
    FROM r
),
e2 AS (
    SELECT e1.*, rm.MEDIA_ID, rm.MEDIA_TYPE, rm.STREAMING_TYPE, rm.dur,
           IFF(rm.MEDIA_TYPE <> 'Movie', 'SER' || LPAD((ABS(HASH(rm.MEDIA_ID, 'series')) % 1000)::TEXT, 6, '0'), NULL) AS series_id,
           LEAST(GREATEST(e1.raw_dt, DATEADD('day', ABS(HASH(e1.i, 'pub')) % 10, rm.pub)), DATE '2026-10-17') AS ev_dt
    FROM e1 JOIN rm ON rm.rnk = e1.rnk
),
e3 AS (
    SELECT e2.*,
           (ABS(HASH(vidx, 'country')) % 1000003) / 1000003.0 AS uc,
           (ABS(HASH(vidx, 'access'))  % 1000003) / 1000003.0 AS ua,
           (ABS(HASH(vidx, 'pdev'))    % 1000003) / 1000003.0 AS ud
    FROM e2
),
e4 AS (
    SELECT e3.*,
           CASE WHEN uc < 0.40 THEN 'US' WHEN uc < 0.58 THEN 'GB' WHEN uc < 0.70 THEN 'CA' ELSE 'IN' END AS country,
           IFF(ua < 0.62, 'Ad-supported', 'Subscription') AS access,
           CASE WHEN ud < 0.45 THEN 'Mobile' WHEN ud < 0.70 THEN 'Smart TV' WHEN ud < 0.88 THEN 'Desktop' ELSE 'Tablet' END AS pdev
    FROM e3
),
e5 AS (
    SELECT e4.*,
           IFF(u_dev < 0.8, pdev,
               CASE WHEN (u_dev - 0.8) / 0.2 < 0.40 THEN 'Mobile'
                    WHEN (u_dev - 0.8) / 0.2 < 0.65 THEN 'Smart TV'
                    WHEN (u_dev - 0.8) / 0.2 < 0.85 THEN 'Desktop' ELSE 'Tablet' END) AS device
    FROM e4
),
e6 AS (
    SELECT e5.*,
           CASE device
               WHEN 'Mobile'   THEN IFF(u_os < 0.55, 'iOS', 'Android')
               WHEN 'Tablet'   THEN IFF(u_os < 0.65, 'iOS', 'Android')
               WHEN 'Desktop'  THEN CASE WHEN u_os < 0.65 THEN 'Windows' WHEN u_os < 0.95 THEN 'macOS' ELSE 'Linux' END
               ELSE                 CASE WHEN u_os < 0.40 THEN 'Android TV' WHEN u_os < 0.70 THEN 'Tizen' WHEN u_os < 0.90 THEN 'webOS' ELSE 'Roku OS' END
           END AS os
    FROM e5
),
hrs AS (   -- local-time viewing curve, peak 18:00-22:00
    SELECT h, SUM(w) OVER (ORDER BY h) - w AS lo, SUM(w) OVER (ORDER BY h) AS hi, SUM(w) OVER () AS tot
    FROM (VALUES (0,2.0),(1,1.0),(2,1.0),(3,0.5),(4,0.5),(5,1.0),(6,2.0),(7,3.0),(8,3.0),(9,3.0),(10,3.0),(11,3.5),
                 (12,4.0),(13,4.0),(14,4.0),(15,4.5),(16,5.0),(17,6.0),(18,8.0),(19,10.0),(20,11.0),(21,10.0),(22,7.0),(23,4.0)) v(h, w)
),
e7 AS (
    SELECT e6.*, hrs.h AS local_hour,
           MOD(hrs.h - CASE country WHEN 'US' THEN -5 WHEN 'CA' THEN -5 WHEN 'GB' THEN 0 ELSE 5 END + 24, 24) AS utc_hour
    FROM e6 JOIN hrs ON e6.u_hr * hrs.tot >= hrs.lo AND e6.u_hr * hrs.tot < hrs.hi
),
core AS (
    SELECT e7.*,
           DATEADD('second', utc_hour * 3600 + FLOOR(u_sec * 3600), ev_dt::TIMESTAMP_NTZ) AS start_ts,
           GREATEST(1.0, ROUND(dur * CASE WHEN u_frac < 0.30 THEN 0.03 + 0.27 * u_frac / 0.30     -- early drop-off
                                          WHEN u_frac < 0.75 THEN 0.30 + 0.60 * (u_frac - 0.30) / 0.45  -- partial
                                          ELSE 1.0 END, 1)) AS mins                                  -- completed
    FROM e7
),
priced AS (
    SELECT core.*,
           IFF(access = 'Ad-supported', GREATEST(1, ROUND((1 + mins / 8.0) * (0.75 + 0.5 * u_ad))), 0) AS imps,
           CASE country WHEN 'US' THEN 24.0 WHEN 'GB' THEN 18.0 WHEN 'CA' THEN 17.0 ELSE 3.5 END AS cpm,
           CASE device WHEN 'Smart TV' THEN 1.3 WHEN 'Desktop' THEN 1.0 WHEN 'Tablet' THEN 0.9 ELSE 0.75 END AS dev_mult
    FROM core
),
fin AS (
    SELECT p.*, ROUND(imps * cpm / 1000.0 * dev_mult * (0.8 + 0.4 * u_rev), 2) AS rev,
           ds.CHANNEL_ID AS s_channel, ds.NETWORK_ID AS s_network
    FROM priced p LEFT JOIN ANALYTICS_DB.PUBLIC.DIM_SERIES ds ON ds.SERIES_ID = p.series_id
)
SELECT
    'EVT' || LPAD((i - 1)::TEXT, 10, '0')                                   AS STREAM_EVENT_ID,
    MEDIA_ID,
    series_id                                                               AS SERIES_ID,
    'USR' || LPAD(vidx::TEXT, 8, '0')                                       AS USER_ID,
    'VWR' || LPAD(vidx::TEXT, 8, '0')                                       AS VIEWER_ID,
    'PRF' || LPAD((FLOOR(vidx * 1.5) + ABS(HASH(vidx, 'profile')) % 2)::TEXT, 6, '0') AS PROFILE_ID,
    'SITE' || (ABS(HASH(vidx, 'site')) % 10)                                AS SITE_ID,
    COALESCE(s_channel, 'CH' || LPAD((ABS(HASH(MEDIA_ID, 'ch')) % 1000)::TEXT, 4, '0')) AS CHANNEL_ID,
    COALESCE(s_network, 'NET' || LPAD((ABS(HASH(MEDIA_ID, 'net')) % 10)::TEXT, 3, '0')) AS NETWORK_ID,
    start_ts                                                                AS START_UTC_TIME,
    DATEADD('second', ROUND(mins * 60), start_ts)                           AS END_UTC_TIME,
    CONVERT_TIMEZONE('UTC', 'America/New_York', start_ts::TIMESTAMP_NTZ)::TIMESTAMP_NTZ AS START_EST_TIME,
    CONVERT_TIMEZONE('UTC', 'America/New_York', DATEADD('second', ROUND(mins * 60), start_ts)::TIMESTAMP_NTZ)::TIMESTAMP_NTZ AS END_EST_TIME,
    start_ts::DATE                                                          AS UTC_DATE,
    mins                                                                    AS MINUTES_DELIVERED,
    mins                                                                    AS UNIQUE_MINUTES_DELIVERED,
    IFF(STREAMING_TYPE = 'LIVE', mins, 0)                                   AS LIVE_MINS_DELIVERED,
    IFF(STREAMING_TYPE = 'VOD',  mins, 0)                                   AS VOD_MIN_DELIVERED,
    mins                                                                    AS TOTAL_MINS,
    LEAST(100, ROUND(100 * mins / dur))                                     AS PERCENTAGE_DELIVERED,
    ROUND(mins * CASE device WHEN 'Smart TV' THEN 17 WHEN 'Desktop' THEN 11 WHEN 'Tablet' THEN 8 ELSE 5 END * 1000000 * (0.8 + 0.4 * u_bytes)) AS BYTES_STREAMED,
    TRUE                                                                    AS HAS_MANIFEST,
    imps                                                                    AS AD_IMPRESSIONS,
    rev                                                                     AS GROSS_REVENUE,
    -- running ad revenue of the title up to and including this event
    SUM(rev) OVER (PARTITION BY MEDIA_ID ORDER BY start_ts, i ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS MEDIA_CUMMILATIVE_ADREVENUE,
    -- rank of this event's revenue within its day
    RANK() OVER (PARTITION BY start_ts::DATE ORDER BY rev DESC)             AS RANKED_AD_REVENUE,
    access                                                                  AS ACCESS,
    os                                                                      AS OPERATING_SYSTEM,
    device                                                                  AS DEVICE_TYPE,
    CASE device
        WHEN 'Smart TV' THEN 'Native App'
        WHEN 'Desktop'  THEN CASE WHEN u_ref < 0.62 THEN 'Chrome' WHEN u_ref < 0.77 THEN 'Safari' WHEN u_ref < 0.89 THEN 'Firefox' ELSE 'Edge' END
        ELSE                 IFF(os = 'iOS', IFF(u_ref < 0.70, 'Safari', 'Chrome'), IFF(u_ref < 0.85, 'Chrome', 'Firefox'))
    END                                                                     AS BROWSER,
    'Synthetic/' || os || '/' || device                                     AS USER_AGENT,
    CASE WHEN u_bytes < 0.45 THEN 'direct.example' WHEN u_bytes < 0.75 THEN 'search.example' ELSE 'social.example' END AS REFERER_HOST,
    CASE country WHEN 'IN' THEN 'AS' WHEN 'GB' THEN 'EU' ELSE 'NA' END      AS CONTINENT_CODE,
    country                                                                 AS COUNTRY_CODE,
    CASE country WHEN 'US' THEN 'United States' WHEN 'GB' THEN 'United Kingdom' WHEN 'CA' THEN 'Canada' ELSE 'India' END AS COUNTRY_NAME,
    CASE country WHEN 'IN' THEN 'APAC' WHEN 'GB' THEN 'EMEA' ELSE 'AMER' END AS REGION,
    CASE country WHEN 'IN' THEN 'Region A' WHEN 'GB' THEN 'Region B' WHEN 'CA' THEN 'Region C' ELSE 'Region D' END AS REGION_NAME
FROM fin;
