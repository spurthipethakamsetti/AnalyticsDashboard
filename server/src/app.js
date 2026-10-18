import { randomUUID } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { healthRouter } from './routes/health.js';
import { dashboardRouter } from './routes/dashboard.js';
import { createNoopCache } from './cache/redis.js';
import { askRouter } from './routes/ask.js';
import { createAskService } from './semantic/askService.js';
import { getDateBounds } from './db/queries.js';
import { buildKey, TTL } from './cache/cacheKeys.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

/** Builds the Express app. Dependencies are injected so tests can fake them. */
export function createApp({ db, cache = createNoopCache(), llm = null, askLimit, clientOrigin }) {
  const app = express();
  app.disable('x-powered-by');
  // First, so every response (including body-parser errors) carries a request id.
  app.use((req, res, next) => {
    req.id = randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });
  app.use(helmet());
  app.use(cors({ origin: clientOrigin }));
  app.use(express.json({ limit: '10kb' }));

  app.use('/api/health', healthRouter({ db, cache }));
  app.use('/api', dashboardRouter({ db, cache }));

  // Natural-language questions: only mounted behaviour differs when no LLM is configured.
  const getBounds = async () => (await cache.wrap(buildKey('bounds'), TTL.bounds, () => getDateBounds(db))).value;
  const ask = llm ? createAskService({ db, llm, getBounds }) : null;
  app.use('/api/ask', askRouter({ ask, limit: askLimit }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
