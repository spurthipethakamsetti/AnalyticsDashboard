import { LIST_FILTERS } from './metrics.js';

/**
 * Builds a parameterised WHERE clause. Column names come from the LIST_FILTERS
 * allowlist; every value is a bind variable.
 * @param {object} f validated filters: { from, to, <listFilter>: string[] }
 * @param {{ from?: string, to?: string }} [dates] overrides the date range
 */
export function buildWhere(f, dates = {}) {
  const clauses = ['EVENT_DATE BETWEEN TO_DATE(?) AND TO_DATE(?)'];
  const binds = [dates.from ?? f.from, dates.to ?? f.to];
  for (const [param, column] of Object.entries(LIST_FILTERS)) {
    const values = f[param];
    if (values?.length) {
      clauses.push(`${column} IN (${values.map(() => '?').join(', ')})`);
      binds.push(...values);
    }
  }
  return { sql: clauses.join(' AND '), binds };
}
