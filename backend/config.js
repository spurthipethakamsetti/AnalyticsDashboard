import { z } from 'zod';

const flag = (fallback) => z.string().default(fallback).transform((v) => ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase()));

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  // Loopback by default: the API has no login, and /api/ask spends model and warehouse credits.
  // A public host sets HOST=0.0.0.0 together with the limits below (per-IP and daily caps on Ask, a per-IP cap on /api).
  HOST: z.string().min(1).default('127.0.0.1'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  // 'memory' keeps the cache inside the process, for a host that has no Redis.
  CACHE_DRIVER: z.enum(['redis', 'memory']).default('redis'),
  // Behind a host's proxy, trust one hop so rate limits see the visitor's IP instead of the proxy's.
  TRUST_PROXY: flag('0'),
  // When false, /api/ask no longer returns the generated SQL (the UI never shows it anyway).
  ASK_EXPOSE_SQL: flag('1'),
  ASK_DAILY_CAP: z.coerce.number().int().positive().default(500),
  API_RATE_PER_MIN: z.coerce.number().int().positive().default(240),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),
  SNOWFLAKE_ACCOUNT: z.string().min(1),
  SNOWFLAKE_USER: z.string().min(1),
  // Either a key file (local) or the same PEM text, base64-encoded (a host that cannot hold files).
  SNOWFLAKE_PRIVATE_KEY_PATH: z.string().min(1).optional(),
  SNOWFLAKE_PRIVATE_KEY_B64: z.string().min(1).optional(),
  SNOWFLAKE_WAREHOUSE: z.string().min(1),
  SNOWFLAKE_DATABASE: z.string().min(1),
  SNOWFLAKE_SCHEMA: z.string().min(1),
  SNOWFLAKE_ROLE: z.string().min(1).optional(),
  // Any OpenAI-compatible endpoint. Defaults to a local Ollama server (free).
  LLM_BASE_URL: z.string().url().default('http://localhost:11434/v1'),
  LLM_MODEL: z.string().min(1).default('mistral'),
  LLM_API_KEY: z.string().optional(),
  LLM_MAX_TOKENS: z.coerce.number().int().min(64).max(8192).default(2048),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
  LLM_TOKEN_PARAM: z.enum(['max_tokens', 'max_completion_tokens']).default('max_tokens'),
}).superRefine((e, ctx) => {
  if (!e.SNOWFLAKE_PRIVATE_KEY_PATH && !e.SNOWFLAKE_PRIVATE_KEY_B64) {
    ctx.addIssue({ code: 'custom', path: ['SNOWFLAKE_PRIVATE_KEY_PATH'], message: 'required unless SNOWFLAKE_PRIVATE_KEY_B64 is set' });
  }
});

/** Decodes the base64 key to PEM text. Throws with the variable name only, never the value. */
function decodeKey(b64) {
  const pem = Buffer.from(b64, 'base64').toString('utf8');
  if (!pem.includes('-----BEGIN') || !pem.includes('PRIVATE KEY-----')) {
    throw new Error('Invalid or missing environment variables: SNOWFLAKE_PRIVATE_KEY_B64');
  }
  return pem;
}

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
    host: e.HOST,
    clientOrigin: e.CLIENT_ORIGIN,
    redisUrl: e.REDIS_URL,
    cacheDriver: e.CACHE_DRIVER,
    trustProxy: e.TRUST_PROXY,
    exposeSql: e.ASK_EXPOSE_SQL,
    askDailyCap: e.ASK_DAILY_CAP,
    apiRatePerMin: e.API_RATE_PER_MIN,
    snowflake: {
      account: e.SNOWFLAKE_ACCOUNT,
      username: e.SNOWFLAKE_USER,
      // The key text wins over a path when both are set (a host sets only the text).
      privateKey: e.SNOWFLAKE_PRIVATE_KEY_B64 ? decodeKey(e.SNOWFLAKE_PRIVATE_KEY_B64) : undefined,
      privateKeyPath: e.SNOWFLAKE_PRIVATE_KEY_PATH,
      warehouse: e.SNOWFLAKE_WAREHOUSE,
      database: e.SNOWFLAKE_DATABASE,
      schema: e.SNOWFLAKE_SCHEMA,
      role: e.SNOWFLAKE_ROLE,
    },
    llm: {
      baseUrl: e.LLM_BASE_URL,
      model: e.LLM_MODEL,
      apiKey: e.LLM_API_KEY || undefined,
      maxTokens: e.LLM_MAX_TOKENS,
      timeoutMs: e.LLM_TIMEOUT_MS,
      tokenParam: e.LLM_TOKEN_PARAM,
    },
  };
}
