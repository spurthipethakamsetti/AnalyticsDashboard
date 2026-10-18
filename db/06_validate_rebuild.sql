-- Read-only validation of FACT_STREAM_CONSUMPTION_NEW before it replaces the original.
-- 1. Integrity: rows, unique events, nulls, FK matches, time ordering, completion bounds
SELECT COUNT(*) AS rows_total,
       COUNT(DISTINCT STREAM_EVENT_ID) AS unique_events,
       MIN(UTC_DATE) AS first_day, MAX(UTC_DATE) AS last_day, COUNT(DISTINCT UTC_DATE) AS days,
       COUNT_IF(MEDIA_ID IS NULL OR VIEWER_ID IS NULL OR COUNTRY_CODE IS NULL OR DEVICE_TYPE IS NULL OR MINUTES_DELIVERED IS NULL) AS null_key_rows,
       COUNT_IF(END_UTC_TIME <= START_UTC_TIME) AS bad_time_order,
       COUNT_IF(PERCENTAGE_DELIVERED > 100 OR PERCENTAGE_DELIVERED < 0) AS bad_pct,
       COUNT_IF(LIVE_MINS_DELIVERED + VOD_MIN_DELIVERED <> MINUTES_DELIVERED) AS live_vod_mismatch
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW;

-- 2. Foreign keys resolve in the dimensions (expect 0 orphans)
SELECT COUNT_IF(m.MEDIA_ID IS NULL) AS orphan_media,
       COUNT_IF(f.SERIES_ID IS NOT NULL AND s.SERIES_ID IS NULL) AS orphan_series,
       COUNT_IF(f.SERIES_ID IS NULL) AS standalone_events
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW f
LEFT JOIN ANALYTICS_DB.PUBLIC.DIM_MEDIA m ON m.MEDIA_ID = f.MEDIA_ID
LEFT JOIN ANALYTICS_DB.PUBLIC.DIM_SERIES s ON s.SERIES_ID = f.SERIES_ID;

-- 3. Events never precede the title's publish date (expect 0)
SELECT COUNT(*) AS events_before_publish
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW f
JOIN ANALYTICS_DB.PUBLIC.DIM_MEDIA m ON m.MEDIA_ID = f.MEDIA_ID
WHERE f.UTC_DATE < m.PUBLISHED_DATE::DATE;

-- 4. Country x device x plan are now independent (expect all combinations present)
SELECT COUNT(DISTINCT COUNTRY_CODE || DEVICE_TYPE) AS country_device_combos,
       COUNT(DISTINCT DEVICE_TYPE || ACCESS) AS device_plan_combos,
       COUNT(DISTINCT COUNTRY_CODE || ACCESS) AS country_plan_combos
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW;

-- 5. Ads only on Ad-supported; revenue sanity
SELECT ACCESS, COUNT(*) AS events,
       SUM(AD_IMPRESSIONS) AS impressions, ROUND(SUM(GROSS_REVENUE), 2) AS revenue,
       ROUND(SUM(GROSS_REVENUE) / NULLIF(SUM(AD_IMPRESSIONS), 0) * 1000, 2) AS effective_cpm
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW GROUP BY ACCESS ORDER BY ACCESS;

-- 6. Mix by country (events share, avg revenue per ad impression x1000)
SELECT COUNTRY_CODE, ROUND(100 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS pct_events,
       ROUND(SUM(GROSS_REVENUE) / NULLIF(SUM(AD_IMPRESSIONS), 0) * 1000, 2) AS cpm
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW GROUP BY 1 ORDER BY 2 DESC;

-- 7. Device mix and OS consistency (e.g. no iOS on Desktop)
SELECT DEVICE_TYPE, ROUND(100 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS pct_events,
       LISTAGG(DISTINCT OPERATING_SYSTEM, ', ') WITHIN GROUP (ORDER BY OPERATING_SYSTEM) AS operating_systems
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW GROUP BY 1 ORDER BY 2 DESC;

-- 8. Weekly rhythm: average events per weekday (weekend should be higher)
SELECT DAYNAME(UTC_DATE) AS weekday, ROUND(COUNT(*) / COUNT(DISTINCT UTC_DATE)) AS avg_events_per_day
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW GROUP BY 1, DAYOFWEEKISO(UTC_DATE) ORDER BY DAYOFWEEKISO(UTC_DATE);

-- 9. Growth: events per month
SELECT TO_CHAR(DATE_TRUNC('month', UTC_DATE), 'YYYY-MM') AS month, COUNT(*) AS events
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW GROUP BY 1 ORDER BY 1;

-- 10. Concentration: share of views going to the top 1% / 10% of titles
WITH t AS (
    SELECT MEDIA_ID, COUNT(*) AS v, ROW_NUMBER() OVER (ORDER BY COUNT(*) DESC) AS rk FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW GROUP BY 1
)
SELECT ROUND(100 * SUM(IFF(rk <= 100, v, 0)) / SUM(v), 1) AS pct_views_top_1pct_titles,
       ROUND(100 * SUM(IFF(rk <= 1000, v, 0)) / SUM(v), 1) AS pct_views_top_10pct_titles,
       MAX(v) AS top_title_views, MEDIAN(v) AS median_title_views, COUNT(*) AS titles_with_views
FROM t;

-- 11. Viewers: distinct count and events-per-viewer spread
WITH v AS (SELECT VIEWER_ID, COUNT(*) AS c FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW GROUP BY 1)
SELECT COUNT(*) AS viewers, ROUND(AVG(c), 1) AS avg_events, MEDIAN(c) AS median_events, MAX(c) AS max_events FROM v;

-- 12. Engagement: completion behaviour and minutes
SELECT ROUND(AVG(PERCENTAGE_DELIVERED), 1) AS avg_pct_watched,
       ROUND(100 * COUNT_IF(PERCENTAGE_DELIVERED >= 99) / COUNT(*), 1) AS pct_completed,
       ROUND(100 * COUNT_IF(PERCENTAGE_DELIVERED < 30) / COUNT(*), 1) AS pct_early_dropoff,
       ROUND(AVG(MINUTES_DELIVERED), 1) AS avg_minutes
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW;

-- 13. Evening peak in local time: UTC hour of US/GB/IN events (peaks should differ by country)
SELECT COUNTRY_CODE, MODE(HOUR(START_UTC_TIME)) AS peak_utc_hour
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_NEW GROUP BY 1 ORDER BY 1;
