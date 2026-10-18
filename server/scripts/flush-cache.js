// Usage: npm run cache:flush -w server   (removes only keys of the current cache version)
import { loadConfig } from '../src/config/env.js';
import { createCache } from '../src/cache/redis.js';
import { KEY_PREFIX } from '../src/cache/cacheKeys.js';

const cache = createCache({ url: loadConfig().redisUrl });
try {
  const removed = await cache.flush();
  console.log(`Removed ${removed} keys matching ${KEY_PREFIX}*`);
} catch (err) {
  console.error(`Could not flush cache: ${err.message}`);
  process.exitCode = 1;
} finally {
  await cache.close();
}
