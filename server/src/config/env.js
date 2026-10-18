import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  // Loopback by default: the API has no login, and /api/ask spends model and warehouse credits.
  HOST: z.string().min(1).default('127.0.0.1'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),
  SNOWFLAKE_ACCOUNT: z.string().min(1),
  SNOWFLAKE_USER: z.string().min(1),
  SNOWFLAKE_PRIVATE_KEY_PATH: z.string().min(1),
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
    host: e.HOST,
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
