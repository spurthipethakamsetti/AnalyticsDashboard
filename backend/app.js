import { randomUUID } from 'node:crypto';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { healthRouter } from './routes/health.js';
import { dashboardRouter } from './routes/dashboard.js';
import { createNoopCache } from './data/redis.js';
import { askRouter } from './routes/ask.js';
import { createAskService } from './ask/askService.js';
import { getDateBounds } from './data/queries.js';
import { buildKey, TTL } from './data/cacheKeys.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { rateLimit } from './middleware/rateLimit.js';

/**
 * Builds the Express app. Dependencies are injected so tests can fake them.
 * `staticDir`: folder with the built front end; when set the app serves it too (one URL for the whole site).
 * `trustProxy`: behind a host's proxy, so rate limits see the visitor's IP.
 * `apiLimit` / `askDailyCap` / `exposeSql`: the limits that make a public deployment safe (see config.js).
 */
export function createApp({
  db,
  cache = createNoopCache(),
  llm = null,
  askLimit,
  askDailyCap = null,
  exposeSql = true,
  apiLimit = null,
  clientOrigin,
  staticDir = null,
  trustProxy = false,
}) {
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1);
  // First, so every response (including body-parser errors) carries a request id.
  app.use((req, res, next) => {
    req.id = randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });
  app.use(helmet());
  app.use(cors({ origin: clientOrigin }));
  app.use(express.json({ limit: '10kb' }));

  // Cheap liveness check for the host (does not touch the database).
  app.get('/healthz', (_req, res) => res.type('text/plain').send('ok'));

  if (apiLimit) {
    app.use('/api', rateLimit({ windowMs: 60_000, max: apiLimit, message: 'Too many requests. Please wait a moment and try again.' }));
  }
  app.use('/api/health', healthRouter({ db, cache }));
  app.use('/api', dashboardRouter({ db, cache }));

  // Natural-language questions: only mounted behaviour differs when no LLM is configured.
  const getBounds = async () => (await cache.wrap(buildKey('bounds'), TTL.bounds, () => getDateBounds(db))).value;
  const ask = llm ? createAskService({ db, llm, getBounds }) : null;
  app.use('/api/ask', askRouter({ ask, limit: askLimit, dailyCap: askDailyCap, exposeSql }));

  if (staticDir) {
    const index = path.join(staticDir, 'index.html');
    // Hashed files under /assets never change, so browsers may keep them; the page itself is always re-checked.
    app.use(
      express.static(staticDir, {
        index: false,
        setHeaders: (res, file) => {
          res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
        },
      }),
    );
    app.use('/api', notFound); // an unknown API path stays a JSON 404, not the web page
    app.get(/^\/(?!api(?:\/|$)).*/, (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(index));
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
