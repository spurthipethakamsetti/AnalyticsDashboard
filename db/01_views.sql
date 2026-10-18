-- Curated, denormalised event-grain view. The dashboard and the text-to-SQL
-- layer read from this view only; base tables are never queried directly.
-- LEFT JOINs keep standalone titles (movies have no series -> 'No series') and any events whose
-- key is missing from the dimensions (-> 'Unknown'). COPY GRANTS preserves DASH_NL_RO's SELECT.
CREATE OR REPLACE VIEW ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS COPY GRANTS AS
SELECT
    f.STREAM_EVENT_ID                       AS EVENT_ID,
    f.UTC_DATE                              AS EVENT_DATE,
    f.MEDIA_ID                              AS MEDIA_ID,
    COALESCE(m.TITLE, 'Unknown')            AS MEDIA_TITLE,
    COALESCE(m.MEDIA_TYPE, 'Unknown')       AS MEDIA_TYPE,
    COALESCE(m.STREAMING_TYPE, 'Unknown')   AS STREAMING_TYPE,
    f.SERIES_ID                             AS SERIES_ID,
    CASE WHEN f.SERIES_ID IS NULL THEN 'No series' ELSE COALESCE(s.SERIES_TITLE, 'Unknown') END AS SERIES_TITLE,
    f.DEVICE_TYPE                           AS PLATFORM,
    f.OPERATING_SYSTEM                      AS OPERATING_SYSTEM,
    f.COUNTRY_CODE                          AS COUNTRY_CODE,
    f.COUNTRY_NAME                          AS COUNTRY_NAME,
    f.ACCESS                                AS ACCESS_TYPE,
    f.VIEWER_ID                             AS VIEWER_ID,
    f.MINUTES_DELIVERED                     AS VIEWING_MINUTES,
    f.AD_IMPRESSIONS                        AS AD_IMPRESSIONS,
    f.GROSS_REVENUE                         AS GROSS_AD_REVENUE
FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION f
LEFT JOIN ANALYTICS_DB.PUBLIC.DIM_MEDIA  m ON f.MEDIA_ID  = m.MEDIA_ID
LEFT JOIN ANALYTICS_DB.PUBLIC.DIM_SERIES s ON f.SERIES_ID = s.SERIES_ID;
