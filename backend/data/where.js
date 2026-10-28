import { LIST_FILTERS } from './metrics.js';

/**
 * Builds the list-filter part of a WHERE clause (no date). Column names come from the
 * LIST_FILTERS allowlist; every value is a bind variable. Used on its own for audience
 * queries, where the dates are signup/cancel dates rather than the event date.
 * @param {object} f validated filters: { <listFilter>: string[] }
 * @returns {{ clauses: string[], binds: string[] }}
 */
export function buildFilters(f) {
  const clauses = [];
  const binds = [];
  for (const [param, column] of Object.entries(LIST_FILTERS)) {
    const values = f[param];
    if (values?.length) {
      clauses.push(`${column} IN (${values.map(() => '?').join(', ')})`);
      binds.push(...values);
    }
  }
  return { clauses, binds };
}

/**
 * Builds a parameterised WHERE clause: the event date range plus the list filters.
 * @param {object} f validated filters: { from, to, <listFilter>: string[] }
 * @param {{ from?: string, to?: string }} [dates] overrides the date range
 */
export function buildWhere(f, dates = {}) {
  const filters = buildFilters(f);
  return {
    sql: ['EVENT_DATE BETWEEN TO_DATE(?) AND TO_DATE(?)', ...filters.clauses].join(' AND '),
    binds: [dates.from ?? f.from, dates.to ?? f.to, ...filters.binds],
  };
}
