-- Curated, denormalised event-grain view (one row per viewing session). The dashboard and the text-to-SQL
-- layer read from this view only; base tables are never queried directly.
-- Movies and live channels have no series -> SERIES_TITLE is 'No series'.
-- COPY GRANTS preserves DASH_NL_RO's SELECT.
CREATE OR REPLACE VIEW ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS COPY GRANTS AS
SELECT
    f.EVENT_ID                              AS EVENT_ID,
    f.UTC_DATE                              AS EVENT_DATE,
    f.START_UTC_TIME                        AS START_UTC_TIME,
    f.MEDIA_ID                              AS MEDIA_ID,
    t.TITLE                                 AS MEDIA_TITLE,
    t.MEDIA_TYPE                            AS MEDIA_TYPE,
    t.STREAMING_TYPE                        AS STREAMING_TYPE,
    t.GENRE                                 AS GENRE,
    t.NETWORK_NAME                          AS NETWORK_NAME,
    t.THUMBNAIL                             AS THUMBNAIL,
    t.MEDIA_DURATION_MIN                    AS MEDIA_DURATION_MIN,
    t.PUBLISHED_DATE                        AS PUBLISHED_DATE,
    t.SERIES_ID                             AS SERIES_ID,
    CASE WHEN t.SERIES_ID IS NULL THEN 'No series' ELSE t.SERIES_TITLE END AS SERIES_TITLE,
    f.DEVICE_TYPE                           AS PLATFORM,
    f.OPERATING_SYSTEM                      AS OPERATING_SYSTEM,
    v.COUNTRY_CODE                          AS COUNTRY_CODE,
    v.COUNTRY_NAME                          AS COUNTRY_NAME,
    v.ACCESS                                AS ACCESS_TYPE,
    f.VIEWER_ID                             AS VIEWER_ID,
    v.SIGNUP_DATE                           AS VIEWER_SIGNUP_DATE,
    v.CANCEL_DATE                           AS VIEWER_CANCEL_DATE,
    f.MINUTES_DELIVERED                     AS VIEWING_MINUTES,
    f.PERCENTAGE_DELIVERED                  AS COMPLETION_PCT,
    f.AD_IMPRESSIONS                        AS AD_IMPRESSIONS,
    f.GROSS_REVENUE                         AS GROSS_AD_REVENUE
FROM ANALYTICS_DB.PUBLIC.FACT_VIEWING f
JOIN ANALYTICS_DB.PUBLIC.DIM_TITLE  t ON f.MEDIA_ID  = t.MEDIA_ID
JOIN ANALYTICS_DB.PUBLIC.DIM_VIEWER v ON f.VIEWER_ID = v.VIEWER_ID;
