import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),
  SNOWFLAKE_ACCOUNT: z.string().min(1),
  SNOWFLAKE_USER: z.string().min(1),
  SNOWFLAKE_PRIVATE_KEY_PATH: z.string().min(1),
  SNOWFLAKE_WAREHOUSE: z.string().min(1),
  SNOWFLAKE_DATABASE: z.string().min(1),
  SNOWFLAKE_SCHEMA: z.string().min(1),
  SNOWFLAKE_ROLE: z.string().min(1).optional(),
});

/**
 * Validates environment variables and returns a typed config.
 * Error messages list variable names only, never values.
 */
export function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))];
    throw new Error(`Invalid or missing environment variables: ${names.join(', ')}`);
  }
  const e = parsed.data;
  return {
    port: e.PORT,
    clientOrigin: e.CLIENT_ORIGIN,
    redisUrl: e.REDIS_URL,
    snowflake: {
      account: e.SNOWFLAKE_ACCOUNT,
      username: e.SNOWFLAKE_USER,
      privateKeyPath: e.SNOWFLAKE_PRIVATE_KEY_PATH,
      warehouse: e.SNOWFLAKE_WAREHOUSE,
      database: e.SNOWFLAKE_DATABASE,
      schema: e.SNOWFLAKE_SCHEMA,
      role: e.SNOWFLAKE_ROLE,
    },
  };
}
