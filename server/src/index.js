import { loadConfig } from './config/env.js';
import { createSnowflakeClient } from './db/snowflake.js';
import { createCache } from './cache/redis.js';
import { createApp } from './app.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const db = createSnowflakeClient(config.snowflake);
const cache = createCache({ url: config.redisUrl });
const app = createApp({ db, cache, clientOrigin: config.clientOrigin });

const server = app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}`);
});

async function shutdown() {
  server.close();
  await Promise.all([db.close(), cache.close()]);
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
