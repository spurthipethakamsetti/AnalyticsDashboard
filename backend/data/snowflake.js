import snowflake from 'snowflake-sdk';
import { mapSnowflakeError } from '../errors.js';

const DEFAULT_TIMEOUT_SEC = 30;

// The SDK logs connection details at INFO by default; keep only warnings and errors.
// Also turn on certificate-revocation (OCSP) checking, which this SDK version leaves off by default.
// Fail-open: an unreachable OCSP responder does not block queries, but a revoked certificate is refused.
snowflake.configure({ logLevel: 'WARN', ocspFailOpen: true });

/**
 * Snowflake client using key-pair (JWT) auth. Connects lazily, reuses one
 * connection, and drops it after a failure so the next call reconnects.
 * `sdk` is injectable for tests.
 */
export function createSnowflakeClient(config, { sdk = snowflake } = {}) {
  let connection = null;
  let connecting = null;

  function connect() {
    if (connection) return Promise.resolve(connection);
    if (connecting) return connecting;
    connecting = new Promise((resolve, reject) => {
      const conn = sdk.createConnection({
        account: config.account,
        username: config.username,
        authenticator: 'SNOWFLAKE_JWT',
        // A host without files passes the PEM text itself; locally the key stays in a file outside the repo.
        ...(config.privateKey ? { privateKey: config.privateKey } : { privateKeyPath: config.privateKeyPath }),
        warehouse: config.warehouse,
        database: config.database,
        schema: config.schema,
        ...(config.role ? { role: config.role } : {}),
        application: 'analytics-dashboard',
      });
      conn.connect((err, c) => {
        connecting = null;
        if (err) return reject(mapSnowflakeError(err));
        connection = c;
        resolve(c);
      });
    });
    return connecting;
  }

  /** Runs one parameterised statement and resolves with its rows. */
  async function executeQuery(sqlText, binds = [], { timeoutSec = DEFAULT_TIMEOUT_SEC, queryTag = 'dashboard', fetchAsString } = {}) {
    const conn = await connect();
    return new Promise((resolve, reject) => {
      conn.execute({
        sqlText,
        binds,
        parameters: { STATEMENT_TIMEOUT_IN_SECONDS: timeoutSec, QUERY_TAG: queryTag },
        ...(fetchAsString ? { fetchAsString } : {}),
        complete: (err, _stmt, rows) => {
          if (err) {
            const mapped = mapSnowflakeError(err);
            if (mapped.code === 'DB_UNAVAILABLE') connection = null;
            return reject(mapped);
          }
          resolve(rows ?? []);
        },
      });
    });
  }

  async function ping() {
    await executeQuery('SELECT 1 AS ok', [], { timeoutSec: 5, queryTag: 'health' });
  }

  function close() {
    const conn = connection;
    connection = null;
    if (!conn) return Promise.resolve();
    return new Promise((resolve) => conn.destroy(() => resolve()));
  }

  return { executeQuery, ping, close };
}
