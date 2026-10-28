import { z } from 'zod';
import { badRequest } from '../errors.js';
import { isValidIsoDate, daySpan } from '../data/dates.js';
import { METRIC_KEYS, DIMENSION_KEYS, GRAIN_KEYS, LIST_FILTERS, TITLE_SORT_KEYS, AUDIENCE_KINDS } from '../data/metrics.js';

const MAX_RANGE_DAYS = 366;

const isoDate = z.string().refine(isValidIsoDate, 'must be a valid YYYY-MM-DD date');

// Accepts "a,b" or repeated ?x=a&x=b; trims, drops empties, de-duplicates.
const list = z
  .preprocess((v) => {
    if (v === undefined) return undefined;
    const raw = Array.isArray(v) ? v : [v];
    return [...new Set(raw.flatMap((s) => String(s).split(',')).map((s) => s.trim()).filter(Boolean))];
  }, z.array(z.string().max(200)).max(50))
  .optional();

const flag = z
  .enum(['1', 'true', '0', 'false'])
  .optional()
  .transform((v) => v === '1' || v === 'true');

const filterShape = {
  from: isoDate.optional(),
  to: isoDate.optional(),
  ...Object.fromEntries(Object.keys(LIST_FILTERS).map((k) => [k, list])),
};

const limit = (max, def) =>
  z.coerce.number().int().min(1).max(max).default(def);

const schemas = {
  filters: z.object({}),
  kpis: z.object(filterShape),
  timeseries: z.object({
    ...filterShape,
    metric: z.enum(METRIC_KEYS).default('views'),
    grain: z.enum(GRAIN_KEYS).default('day'),
    compare: flag,
  }),
  breakdown: z.object({
    ...filterShape,
    metric: z.enum(METRIC_KEYS).default('views'),
    by: z.enum(DIMENSION_KEYS),
    limit: limit(50, 10),
  }),
  topTitles: z.object({
    ...filterShape,
    metric: z.enum(TITLE_SORT_KEYS).default('views'),
    limit: limit(50, 10),
  }),
  trending: z.object({
    ...filterShape,
    metric: z.enum(METRIC_KEYS).default('views'),
    limit: limit(20, 10),
  }),
  audience: z.object(filterShape),
  audienceSeries: z.object({
    ...filterShape,
    kind: z.enum(['overall', ...Object.keys(AUDIENCE_KINDS)]).default('overall'),
    grain: z.enum(GRAIN_KEYS).default('day'),
  }),
  audienceTitles: z.object({
    ...filterShape,
    limit: limit(50, 10),
  }),
  search: z.object({
    q: z.string().trim().max(100).default(''),
    limit: limit(50, 20),
  }),
};

/** Parses and validates query params; throws a client-safe 400 on failure. */
export function parseQuery(name, query) {
  const parsed = schemas[name].safeParse(query);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'query'}: ${i.message}`).join('; ');
    throw badRequest(`Invalid query parameters (${detail}).`);
  }
  const p = parsed.data;
  if (p.from && p.to) {
    if (p.from > p.to) throw badRequest('"from" must not be after "to".');
    if (daySpan(p.from, p.to) > MAX_RANGE_DAYS) throw badRequest(`Date range must not exceed ${MAX_RANGE_DAYS} days.`);
  }
  return p;
}
