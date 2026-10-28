import { loadConfig } from './config.js';
import { createSnowflakeClient } from './data/snowflake.js';
import { createCache } from './data/redis.js';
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
const cache = createCache({ url: config.redisUrl });
const llm = createLlmClient(config.llm);
const app = createApp({ db, cache, llm, clientOrigin: config.clientOrigin });

const server = app.listen(config.port, config.host, () => {
  console.log(`API listening on http://${config.host}:${config.port}`);
});

async function shutdown() {
  server.close();
  await Promise.all([db.close(), cache.close()]);
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
