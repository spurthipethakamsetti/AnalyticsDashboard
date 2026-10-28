export const METRICS = [
  { key: 'views', label: 'Views', unit: '' },
  { key: 'minutes', label: 'Watch time (hours)', unit: 'h' },
  { key: 'viewers', label: 'Unique viewers', unit: '' },
  { key: 'impressions', label: 'Ad impressions', unit: '' },
  { key: 'revenue', label: 'Ad revenue', unit: '$' },
  { key: 'completion', label: 'Completion rate', unit: '%' },
];
export const metricLabel = (key) => METRICS.find((m) => m.key === key)?.label ?? key;

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const money = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const moneyCents = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

/** Value as stored by the API -> display number (minutes become hours). */
export const toDisplay = (metric, v) => (metric === 'minutes' ? v / 60 : v);

/** Short form for tiles, axes and labels: 12.9K, $4.2K, 1.3M. */
export function formatCompact(metric, v) {
  const n = toDisplay(metric, v);
  if (metric === 'revenue') return n < 1000 ? moneyCents.format(n) : `$${compact.format(n)}`;
  if (metric === 'completion') return `${whole.format(n)}%`;
  return compact.format(n);
}

/** Exact form for tooltips and tables. */
export function formatFull(metric, v) {
  const n = toDisplay(metric, v);
  if (metric === 'completion') return `${n.toFixed(1)}%`;
  return metric === 'revenue' ? money.format(n) : whole.format(n);
}

/** Subscriber changes: +3,135 / −12 / 0. */
export function formatSigned(n, { compactForm = false } = {}) {
  const abs = Math.abs(n);
  const text = compactForm ? compact.format(abs) : whole.format(abs);
  return n > 0 ? `+${text}` : n < 0 ? `−${text}` : text;
}

/** How long ago a title was added, relative to the last day of data: Today, 5d, 3w, 2mo, 1y. */
export function ageLabel(iso, ref) {
  const days = Math.round((Date.parse(`${ref}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 864e5);
  if (days <= 0) return 'Today';
  if (days < 14) return `${days}d`;
  if (days < 60) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

export function formatDelta(pct) {
  if (pct === null || pct === undefined) return null;
  const abs = Math.abs(pct);
  return `${abs >= 100 ? whole.format(abs) : abs.toFixed(1)}%`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-10-04' -> 'Oct 4' (no Date parsing, so no timezone drift). */
export function formatDay(iso, { year = false } = {}) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}${year ? `, ${y}` : ''}`;
}
export const formatRange = (from, to) => `${formatDay(from, { year: false })} – ${formatDay(to, { year: true })}`;

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
