import { randomUUID } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { healthRouter } from './routes/health.js';
import { dashboardRouter } from './routes/dashboard.js';
import { createNoopCache } from './cache/redis.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

/** Builds the Express app. Dependencies are injected so tests can fake them. */
export function createApp({ db, cache = createNoopCache(), clientOrigin }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: clientOrigin }));
  app.use(express.json({ limit: '10kb' }));
  app.use((req, res, next) => {
    req.id = randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });

  app.use('/api/health', healthRouter({ db, cache }));
  app.use('/api', dashboardRouter({ db, cache }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
