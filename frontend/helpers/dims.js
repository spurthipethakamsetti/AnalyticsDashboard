/** Breakdowns the dashboard can show: `by` is the API dimension, `filterKey` the filter it toggles. */
export const DIMS = [
  { id: 'platform', label: 'Platform', filterKey: 'platform' },
  { id: 'country', label: 'Country', filterKey: 'country' },
  { id: 'genre', label: 'Genre', filterKey: 'genre' },
  { id: 'network', label: 'Network', filterKey: 'network' },
  { id: 'media_type', label: 'Media type', filterKey: 'mediaType' },
  { id: 'streaming_type', label: 'Live / VOD', filterKey: 'streamingType' },
  { id: 'access_type', label: 'Plan', filterKey: 'accessType' },
  { id: 'series', label: 'Series', filterKey: 'series' },
  { id: 'title', label: 'Title', filterKey: 'title' },
];
export const dimById = (id) => DIMS.find((d) => d.id === id) ?? DIMS[0];

/**
 * What each tab lets you pick. Overview: the KPI cards (`subscribers` comes from the audience API, not the metrics API).
 * Content: the sort pills (`latest` = newest first). Audience has a single subscriber chart.
 */
export const TAB_METRICS = {
  overview: ['views', 'minutes', 'viewers', 'subscribers', 'revenue', 'completion'],
  content: ['latest', 'views', 'viewers', 'minutes', 'completion', 'revenue'],
  audience: ['subscribers'],
  revenue: ['revenue', 'impressions', 'revenuePerViewer'],
};

export const KPI_LABELS = { views: 'Views', minutes: 'Watch time', viewers: 'Viewers', subscribers: 'Net subscribers', impressions: 'Ad impressions', revenue: 'Ad revenue', completion: 'Completion', revenuePerViewer: 'Revenue per viewer' };
export const PILL_LABELS = { latest: 'Latest', views: 'Views', viewers: 'Viewers', minutes: 'Watch time', completion: 'Completion', revenue: 'Revenue' };

/** Metrics the breakdown / trending APIs understand (anything else falls back to views). */
export const apiMetric = (metric) => (metric === 'revenuePerViewer' ? 'revenue' : ['views', 'minutes', 'viewers', 'impressions', 'revenue', 'completion'].includes(metric) ? metric : 'views');
