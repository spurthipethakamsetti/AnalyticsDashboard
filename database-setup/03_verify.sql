-- Read-only reconciliation: view totals must equal base-table totals (view_* = base_*), and the view must lose no rows.
SELECT
    (SELECT COUNT(*) FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS)                   AS view_rows,
    (SELECT COUNT(*) FROM ANALYTICS_DB.PUBLIC.FACT_VIEWING)                      AS base_rows,
    (SELECT SUM(VIEWING_MINUTES)  FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS)      AS view_minutes,
    (SELECT SUM(MINUTES_DELIVERED) FROM ANALYTICS_DB.PUBLIC.FACT_VIEWING)        AS base_minutes,
    (SELECT SUM(GROSS_AD_REVENUE) FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS)      AS view_revenue,
    (SELECT SUM(GROSS_REVENUE)    FROM ANALYTICS_DB.PUBLIC.FACT_VIEWING)         AS base_revenue,
    (SELECT COUNT(DISTINCT VIEWER_ID) FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS)  AS view_viewers;
