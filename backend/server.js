import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { createSnowflakeClient } from './data/snowflake.js';
import { createCache } from './data/redis.js';
import { createMemoryCache } from './data/memoryCache.js';
import { createLlmClient } from './ask/llmClient.js';
import { createApp } from './app.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const db = createSnowflakeClient(config.snowflake);
// Redis first, then Snowflake. If Redis is unreachable the in-process cache stands in, so Snowflake is still shielded.
const cache = config.cacheDriver === 'memory' ? createMemoryCache() : createCache({ url: config.redisUrl, fallback: createMemoryCache() });
const llm = createLlmClient(config.llm);

// Serve the built website too when it exists (production: `npm run build` first). In dev, Vite serves it.
const distDir = fileURLToPath(new URL('../frontend/dist', import.meta.url));
const staticDir = existsSync(`${distDir}/index.html`) ? distDir : null;

const app = createApp({
  db,
  cache,
  llm,
  clientOrigin: config.clientOrigin,
  staticDir,
  trustProxy: config.trustProxy,
  exposeSql: config.exposeSql,
  askDailyCap: config.askDailyCap,
  apiLimit: config.host === '127.0.0.1' ? null : config.apiRatePerMin, // limits matter once the API is reachable by others
});

const server = app.listen(config.port, config.host, () => {
  console.log(`API listening on http://${config.host}:${config.port}${staticDir ? ' (serving the built website)' : ''}`);
});

async function shutdown() {
  server.close();
  await Promise.all([db.close(), cache.close()]);
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
