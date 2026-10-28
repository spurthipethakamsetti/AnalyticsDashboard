const DATE = /^\d{4}-\d{2}-\d{2}/;
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const money = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

export const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
export const isDateLike = (v) => typeof v === 'string' && DATE.test(v);

/** AD_REVENUE -> "Ad revenue" */
export function prettyColumn(name) {
  const s = String(name).replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const isMoney = (column) => /REVENUE|CPM|RPM|EARN/i.test(column);

/** Display text for one cell, using the column name to pick currency vs. plain numbers. */
export function formatCell(column, value) {
  if (value === null || value === undefined) return '—';
  if (isNumber(value)) return isMoney(column) ? money.format(value) : Number.isInteger(value) ? whole.format(value) : decimal.format(value);
  if (isDateLike(value)) return value.slice(0, 10);
  return String(value);
}

/**
 * Picks the clearest presentation for a result:
 *  value  - one row, one numeric column  -> big number
 *  series - date column + numeric column -> line chart
 *  bars   - text column + numeric column -> ranked bars
 *  table  - anything else
 */
export function describeResult({ columns, rows }) {
  if (rows.length === 0) return { kind: 'empty' };
  if (columns.length === 1 && rows.length === 1 && isNumber(rows[0][0])) return { kind: 'value' };
  if (columns.length === 2 && rows.length >= 2 && rows.every((r) => isNumber(r[1]))) {
    if (rows.every((r) => isDateLike(r[0]))) return { kind: 'series' };
    if (rows.every((r) => typeof r[0] === 'string') && rows.length <= 25) return { kind: 'bars' };
  }
  return { kind: 'table' };
}
