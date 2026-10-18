/** Error with an HTTP status and a stable, client-safe code. */
export class AppError extends Error {
  constructor(code, status, message, { cause } = {}) {
    super(message, { cause });
    this.name = 'AppError';
    this.code = code;
    this.status = status;
  }
}

export const badRequest = (message) => new AppError('BAD_REQUEST', 400, message);

/**
 * Maps a raw Snowflake SDK error to an AppError. The raw message is kept as
 * `cause` for server-side logging and is never sent to the client.
 */
export function mapSnowflakeError(err) {
  if (err instanceof AppError) return err;
  const msg = String(err?.message ?? '').toLowerCase();
  const code = String(err?.code ?? '');

  if (/timeout|timed out|statement reached its statement or warehouse timeout|canceled/.test(msg) || ['000630', '000604'].includes(code)) {
    return new AppError('DB_TIMEOUT', 504, 'The database query timed out.', { cause: err });
  }
  if (/econnrefused|enotfound|etimedout|econnreset|network|connect|jwt|authenticat|token|incorrect username/.test(msg)) {
    return new AppError('DB_UNAVAILABLE', 503, 'The database is currently unavailable.', { cause: err });
  }
  return new AppError('DB_QUERY_ERROR', 500, 'The database query failed.', { cause: err });
}
