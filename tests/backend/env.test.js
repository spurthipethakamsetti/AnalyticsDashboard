import { describe, it, expect } from 'vitest';
import { loadConfig } from '../../backend/config.js';

const valid = {
  SNOWFLAKE_ACCOUNT: 'acct',
  SNOWFLAKE_USER: 'user',
  SNOWFLAKE_PRIVATE_KEY_PATH: '/k.p8',
  SNOWFLAKE_WAREHOUSE: 'WH',
  SNOWFLAKE_DATABASE: 'DB',
  SNOWFLAKE_SCHEMA: 'PUBLIC',
};

describe('loadConfig', () => {
  it('returns a typed config with defaults', () => {
    const c = loadConfig(valid);
    expect(c.port).toBe(3001);
    expect(c.host).toBe('127.0.0.1'); // loopback unless explicitly overridden
    expect(c.snowflake.username).toBe('user');
    expect(c.snowflake.role).toBeUndefined();
  });

  it('names missing variables without leaking values', () => {
    const { SNOWFLAKE_ACCOUNT, ...rest } = { ...valid, SNOWFLAKE_USER: 'secret-user-value' };
    expect(() => loadConfig(rest)).toThrow(/SNOWFLAKE_ACCOUNT/);
    try {
      loadConfig(rest);
    } catch (e) {
      expect(e.message).not.toContain('secret-user-value');
    }
  });
});
