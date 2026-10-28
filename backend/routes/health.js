import { Router } from 'express';

export function healthRouter({ db, cache }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    let snowflakeUp = true;
    try {
      await db.ping();
    } catch {
      snowflakeUp = false;
    }
    // Redis is optional: if it is down the API still works, just uncached.
    const redis = await cache.status();
    res.status(snowflakeUp ? 200 : 503).json({
      status: snowflakeUp ? 'ok' : 'degraded',
      snowflake: snowflakeUp ? 'up' : 'down',
      redis,
    });
  });

  return router;
}
