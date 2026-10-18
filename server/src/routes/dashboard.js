import { Router } from 'express';
import { parseQuery } from '../validation/params.js';
import {
  getFilterOptions,
  getKpis,
  getTimeseries,
  getBreakdown,
  getTopTitles,
  searchValues,
  resolveRange,
} from '../db/queries.js';

export function dashboardRouter({ db }) {
  const router = Router();

  router.get('/filters', async (req, res) => {
    parseQuery('filters', req.query);
    res.json(await getFilterOptions(db));
  });

  router.get('/kpis', async (req, res) => {
    const f = await resolveRange(db, parseQuery('kpis', req.query));
    res.json(await getKpis(db, f));
  });

  router.get('/timeseries', async (req, res) => {
    const { metric, grain, compare, ...filters } = parseQuery('timeseries', req.query);
    const f = await resolveRange(db, filters);
    res.json(await getTimeseries(db, f, { metric, grain, compare }));
  });

  router.get('/breakdown', async (req, res) => {
    const { metric, by, limit, ...filters } = parseQuery('breakdown', req.query);
    const f = await resolveRange(db, filters);
    res.json(await getBreakdown(db, f, { metric, by, limit }));
  });

  router.get('/top-titles', async (req, res) => {
    const { metric, limit, ...filters } = parseQuery('topTitles', req.query);
    const f = await resolveRange(db, filters);
    res.json(await getTopTitles(db, f, { metric, limit }));
  });

  router.get('/search/titles', async (req, res) => {
    res.json(await searchValues(db, 'titles', parseQuery('search', req.query)));
  });

  router.get('/search/series', async (req, res) => {
    res.json(await searchValues(db, 'series', parseQuery('search', req.query)));
  });

  return router;
}
