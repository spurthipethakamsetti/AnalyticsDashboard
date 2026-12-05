import { Router } from 'express';

const PING_TTL_MS = 30_000;

export function healthRouter({ db, cache, now = Date.now }) {
  const router = Router();
  // Remember the last database check briefly so a public URL cannot wake the warehouse on every request.
  let last = { at: -Infinity, up: true };

  router.get('/', async (_req, res) => {
    if (now() - last.at >= PING_TTL_MS) {
      let up = true;
      try {
        await db.ping();
      } catch {
        up = false;
      }
      last = { at: now(), up };
    }
    const snowflakeUp = last.up;
    // The cache is optional: if Redis is down the API still works, just uncached.
    const redis = await cache.status();
    res.status(snowflakeUp ? 200 : 503).json({
      status: snowflakeUp ? 'ok' : 'degraded',
      snowflake: snowflakeUp ? 'up' : 'down',
      redis,
    });
  });

  return router;
}
