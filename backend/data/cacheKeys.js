import { createHash } from 'node:crypto';

// Bump to invalidate every cached entry after a query or schema change.
export const CACHE_VERSION = 'v2';
export const KEY_PREFIX = `ad:${CACHE_VERSION}:`;

/** Time-to-live in seconds per cached resource. */
export const TTL = {
  // How long the "has the data changed?" check is trusted. This is the freshness delay for new data.
  version: 15,
  bounds: 300,
  filters: 3600,
  kpis: 300,
  timeseries: 300,
  breakdown: 300,
  topTitles: 600,
  audience: 300,
  search: 600,
};

/** Deterministic JSON: object keys sorted, arrays sorted (all array params are unordered sets). */
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .filter((k) => value[k] !== undefined)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  }
  return value;
}

/** `ad:v1:<name>:<sha1 of canonical params>` */
export function buildKey(name, params = {}) {
  const hash = createHash('sha1').update(JSON.stringify(canonical(params))).digest('hex').slice(0, 20);
  return `${KEY_PREFIX}${name}:${hash}`;
}
