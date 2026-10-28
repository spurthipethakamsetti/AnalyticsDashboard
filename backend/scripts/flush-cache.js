// Usage: npm run cache:flush -w server   (removes only keys of the current cache version)
import { loadConfig } from '../config.js';
import { createCache } from '../data/redis.js';
import { KEY_PREFIX } from '../data/cacheKeys.js';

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
