export const METRICS = [
  { key: 'views', label: 'Views', unit: '' },
  { key: 'minutes', label: 'Watch time (hours)', unit: 'h' },
  { key: 'viewers', label: 'Unique viewers', unit: '' },
  { key: 'impressions', label: 'Ad impressions', unit: '' },
  { key: 'revenue', label: 'Ad revenue', unit: '$' },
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
  return compact.format(n);
}

/** Exact form for tooltips and tables. */
export function formatFull(metric, v) {
  const n = toDisplay(metric, v);
  return metric === 'revenue' ? money.format(n) : whole.format(n);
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
