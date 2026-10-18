// Allowlists mapping API names to SQL. User input only ever selects a key from
// these maps; it is never interpolated into SQL text.
const VIEW = 'ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS';
export { VIEW };

/**
 * Each metric: `agg` is the plain aggregate; `cond(flag)` is the same aggregate
 * restricted to rows where boolean column `flag` is true (used for period comparison).
 */
export const METRICS = {
  views: { label: 'Views', agg: 'COUNT(*)', cond: (f) => `COUNT_IF(${f})` },
  minutes: { label: 'Viewing minutes', agg: 'SUM(VIEWING_MINUTES)', cond: (f) => `SUM(IFF(${f}, VIEWING_MINUTES, 0))` },
  viewers: { label: 'Unique viewers', agg: 'COUNT(DISTINCT VIEWER_ID)', cond: (f) => `COUNT(DISTINCT IFF(${f}, VIEWER_ID, NULL))` },
  impressions: { label: 'Ad impressions', agg: 'SUM(AD_IMPRESSIONS)', cond: (f) => `SUM(IFF(${f}, AD_IMPRESSIONS, 0))` },
  revenue: { label: 'Gross ad revenue', agg: 'SUM(GROSS_AD_REVENUE)', cond: (f) => `SUM(IFF(${f}, GROSS_AD_REVENUE, 0))` },
};
export const METRIC_KEYS = Object.keys(METRICS);

/** Breakdown dimensions: API name -> { value: filter column, label: display column }. */
export const DIMENSIONS = {
  platform: { value: 'PLATFORM', label: 'PLATFORM' },
  country: { value: 'COUNTRY_CODE', label: 'COUNTRY_NAME' },
  media_type: { value: 'MEDIA_TYPE', label: 'MEDIA_TYPE' },
  streaming_type: { value: 'STREAMING_TYPE', label: 'STREAMING_TYPE' },
  access_type: { value: 'ACCESS_TYPE', label: 'ACCESS_TYPE' },
  series: { value: 'SERIES_TITLE', label: 'SERIES_TITLE' },
};
export const DIMENSION_KEYS = Object.keys(DIMENSIONS);

export const GRAINS = { day: 'DAY', week: 'WEEK', month: 'MONTH' };
export const GRAIN_KEYS = Object.keys(GRAINS);

/** Filter query parameters: API name -> column compared with IN (...). */
export const LIST_FILTERS = {
  platform: 'PLATFORM',
  country: 'COUNTRY_CODE',
  title: 'MEDIA_TITLE',
  series: 'SERIES_TITLE',
  mediaType: 'MEDIA_TYPE',
  streamingType: 'STREAMING_TYPE',
  accessType: 'ACCESS_TYPE',
};
