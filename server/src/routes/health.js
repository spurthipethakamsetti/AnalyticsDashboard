import { Router } from 'express';

export function healthRouter({ db }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    let snowflakeUp = true;
    try {
      await db.ping();
    } catch {
      snowflakeUp = false;
    }
    // Redis arrives in Phase 4; reported as "n/a" until then.
    res.status(snowflakeUp ? 200 : 503).json({
      status: snowflakeUp ? 'ok' : 'degraded',
      snowflake: snowflakeUp ? 'up' : 'down',
      redis: 'n/a',
    });
  });

  return router;
}
