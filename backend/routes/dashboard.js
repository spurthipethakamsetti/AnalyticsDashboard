import { Router } from 'express';
import { parseQuery } from '../middleware/params.js';
import { buildKey, TTL } from '../data/cacheKeys.js';
import {
  getDateBounds,
  getFilterOptions,
  getKpis,
  getTimeseries,
  getBreakdown,
  getTopTitles,
  getTrending,
  getAudience,
  getSubscriberSeries,
  getTopTitlesByNewSubscribers,
  searchValues,
  resolveRange,
} from '../data/queries.js';

export function dashboardRouter({ db, cache }) {
  const router = Router();

  // Query functions read the data's date bounds through the cache.
  const qdb = {
    executeQuery: (...args) => db.executeQuery(...args),
    getBounds: async () => (await cache.wrap(buildKey('bounds'), TTL.bounds, () => getDateBounds(db))).value,
  };

  /** Read-through cache keyed by the normalised (validated, range-resolved) parameters. */
  async function respond(res, name, ttl, params, compute) {
    const { value, status } = await cache.wrap(buildKey(name, params), ttl, compute);
    res.set('X-Cache', status).json(value);
  }

  router.get('/filters', async (req, res) => {
    parseQuery('filters', req.query);
    await respond(res, 'filters', TTL.filters, {}, () => getFilterOptions(qdb));
  });

  router.get('/kpis', async (req, res) => {
    const f = await resolveRange(qdb, parseQuery('kpis', req.query));
    await respond(res, 'kpis', TTL.kpis, f, () => getKpis(qdb, f));
  });

  router.get('/timeseries', async (req, res) => {
    const { metric, grain, compare, ...filters } = parseQuery('timeseries', req.query);
    const f = await resolveRange(qdb, filters);
    await respond(res, 'timeseries', TTL.timeseries, { ...f, metric, grain, compare }, () =>
      getTimeseries(qdb, f, { metric, grain, compare }),
    );
  });

  router.get('/breakdown', async (req, res) => {
    const { metric, by, limit, ...filters } = parseQuery('breakdown', req.query);
    const f = await resolveRange(qdb, filters);
    await respond(res, 'breakdown', TTL.breakdown, { ...f, metric, by, limit }, () => getBreakdown(qdb, f, { metric, by, limit }));
  });

  router.get('/top-titles', async (req, res) => {
    const { metric, limit, ...filters } = parseQuery('topTitles', req.query);
    const f = await resolveRange(qdb, filters);
    await respond(res, 'top-titles', TTL.topTitles, { ...f, metric, limit }, () => getTopTitles(qdb, f, { metric, limit }));
  });

  router.get('/trending', async (req, res) => {
    const { metric, limit, ...filters } = parseQuery('trending', req.query);
    const f = await resolveRange(qdb, filters);
    await respond(res, 'trending', TTL.topTitles, { ...f, metric, limit }, () => getTrending(qdb, f, { metric, limit }));
  });

  router.get('/audience', async (req, res) => {
    const f = await resolveRange(qdb, parseQuery('audience', req.query));
    await respond(res, 'audience', TTL.audience, f, () => getAudience(qdb, f));
  });

  router.get('/audience/series', async (req, res) => {
    const { kind, grain, ...filters } = parseQuery('audienceSeries', req.query);
    const f = await resolveRange(qdb, filters);
    await respond(res, 'audience-series', TTL.audience, { ...f, kind, grain }, () => getSubscriberSeries(qdb, f, { kind, grain }));
  });

  router.get('/audience/titles', async (req, res) => {
    const { limit, ...filters } = parseQuery('audienceTitles', req.query);
    const f = await resolveRange(qdb, filters);
    await respond(res, 'audience-titles', TTL.audience, { ...f, limit }, () => getTopTitlesByNewSubscribers(qdb, f, { limit }));
  });

  for (const kind of ['titles', 'series']) {
    router.get(`/search/${kind}`, async (req, res) => {
      const p = parseQuery('search', req.query);
      // ILIKE is case-insensitive, so normalise the key.
      await respond(res, `search-${kind}`, TTL.search, { q: p.q.toLowerCase(), limit: p.limit }, () => searchValues(qdb, kind, p));
    });
  }

  return router;
}
