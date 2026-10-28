import { describe, it, expect, vi } from 'vitest';
import { createSnowflakeClient } from '../../backend/data/snowflake.js';
import { mapSnowflakeError } from '../../backend/errors.js';

const config = { account: 'a', username: 'u', privateKeyPath: '/k', warehouse: 'w', database: 'd', schema: 's' };

function fakeSdk({ connectErr = null, execErr = null, rows = [{ OK: 1 }] } = {}) {
  const execute = vi.fn(({ complete }) => complete(execErr, {}, rows));
  const conn = { execute, destroy: (cb) => cb() };
  const createConnection = vi.fn(() => ({ connect: (cb) => cb(connectErr, conn) }));
  return { sdk: { createConnection }, execute, createConnection };
}

describe('mapSnowflakeError', () => {
  it('maps timeouts to 504', () => {
    expect(mapSnowflakeError(new Error('Statement reached its statement or warehouse timeout')).status).toBe(504);
  });
  it('maps connection/auth failures to 503', () => {
    expect(mapSnowflakeError(new Error('JWT token is invalid')).status).toBe(503);
  });
  it('maps other errors to 500 and never exposes the raw message', () => {
    const e = mapSnowflakeError(new Error('SQL compilation error: secret table'));
    expect(e.status).toBe(500);
    expect(e.message).not.toMatch(/secret table/);
  });
});

describe('createSnowflakeClient', () => {
  it('connects lazily once and returns rows', async () => {
    const { sdk, createConnection } = fakeSdk();
    const db = createSnowflakeClient(config, { sdk });
    expect(createConnection).not.toHaveBeenCalled();
    expect(await db.executeQuery('SELECT 1')).toEqual([{ OK: 1 }]);
    await db.executeQuery('SELECT 1');
    expect(createConnection).toHaveBeenCalledTimes(1);
  });

  it('passes binds and a statement timeout', async () => {
    const { sdk, execute } = fakeSdk();
    const db = createSnowflakeClient(config, { sdk });
    await db.executeQuery('SELECT ?', [42], { timeoutSec: 7 });
    const arg = execute.mock.calls[0][0];
    expect(arg.binds).toEqual([42]);
    expect(arg.parameters.STATEMENT_TIMEOUT_IN_SECONDS).toBe(7);
  });

  it('rejects with DB_UNAVAILABLE when connecting fails', async () => {
    const { sdk } = fakeSdk({ connectErr: new Error('connect ECONNREFUSED') });
    const db = createSnowflakeClient(config, { sdk });
    await expect(db.executeQuery('SELECT 1')).rejects.toMatchObject({ code: 'DB_UNAVAILABLE', status: 503 });
  });

  it('rejects with DB_QUERY_ERROR on a SQL error', async () => {
    const { sdk } = fakeSdk({ execErr: new Error('SQL compilation error') });
    const db = createSnowflakeClient(config, { sdk });
    await expect(db.executeQuery('SELEC')).rejects.toMatchObject({ code: 'DB_QUERY_ERROR', status: 500 });
  });
});
