/** Breakdowns the dashboard can show: `by` is the API dimension, `filterKey` the filter it toggles. */
export const DIMS = [
  { id: 'platform', label: 'Platform', filterKey: 'platform' },
  { id: 'country', label: 'Country', filterKey: 'country' },
  { id: 'media_type', label: 'Media type', filterKey: 'mediaType' },
  { id: 'streaming_type', label: 'Live / VOD', filterKey: 'streamingType' },
  { id: 'access_type', label: 'Plan', filterKey: 'accessType' },
  { id: 'series', label: 'Series', filterKey: 'series' },
  { id: 'title', label: 'Title', filterKey: 'title' },
];
export const dimById = (id) => DIMS.find((d) => d.id === id) ?? DIMS[0];

/** Metrics shown on each tab; the main chart's metric is limited to these. */
export const TAB_METRICS = {
  overview: ['views', 'minutes', 'viewers'],
  content: ['views', 'minutes', 'viewers', 'impressions', 'revenue'],
  audience: ['views', 'minutes', 'viewers', 'impressions', 'revenue'],
  revenue: ['impressions', 'revenue'],
};

/** "Your content got 2,952 views in the last 28 days" */
export function headline(metric, value, formatFull, when) {
  const v = formatFull(metric, value);
  const what = {
    views: `${v} views`,
    minutes: `${v} hours of watch time`,
    viewers: `${v} unique viewers`,
    impressions: `${v} ad impressions`,
    revenue: `${v} in ad revenue`,
  }[metric];
  return `Your content got ${what} ${when}`;
}
