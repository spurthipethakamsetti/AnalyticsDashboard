import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { validateSql, extractSql, MAX_ROWS } from '../../backend/ask/sqlValidator.js';

const V = 'ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS';
const ok = (sql, opts) => {
  const r = validateSql(sql, opts);
  expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
  return r;
};
const rejects = (sql, code) => {
  const r = validateSql(sql);
  expect(r.ok, `should reject: ${sql}`).toBe(false);
  if (code) expect(r.code).toBe(code);
};

describe('accepts legitimate analytics queries', () => {
  it.each([
    `SELECT COUNT(*) AS views FROM ${V}`,
    `select count(*) from v_stream_events`,
    `SELECT PLATFORM, SUM(GROSS_AD_REVENUE) AS rev FROM PUBLIC.V_STREAM_EVENTS WHERE COUNTRY_CODE IN ('US','IN') GROUP BY PLATFORM ORDER BY rev DESC`,
    `SELECT DATE_TRUNC('week', EVENT_DATE) AS wk, COUNT(DISTINCT VIEWER_ID) FROM ${V} GROUP BY 1 ORDER BY 1`,
    `SELECT EXTRACT(YEAR FROM EVENT_DATE) AS y, COUNT(*) FROM ${V} GROUP BY y`,
    `SELECT TRIM(BOTH ' ' FROM MEDIA_TITLE) FROM ${V}`.replace('BOTH ', ''),
    `WITH t AS (SELECT PLATFORM, COUNT(*) AS n FROM ${V} GROUP BY PLATFORM) SELECT * FROM t ORDER BY n DESC`,
    `WITH a AS (SELECT 1 AS x FROM ${V}), b AS (SELECT x FROM a) SELECT * FROM a JOIN b ON a.x = b.x`,
    `SELECT * FROM (SELECT PLATFORM FROM ${V}) s`,
    `SELECT a.PLATFORM FROM ${V} a JOIN ${V} b ON a.EVENT_ID = b.EVENT_ID`,
    `SELECT PLATFORM, ROUND(100 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS pct FROM ${V} GROUP BY PLATFORM`,
    `SELECT CAST(GROSS_AD_REVENUE AS NUMBER(38, 2)), GROSS_AD_REVENUE::FLOAT FROM ${V}`,
    `SELECT CASE WHEN VIEWING_MINUTES > 30 THEN 'long' ELSE 'short' END AS len, COUNT(*) FROM ${V} GROUP BY len`,
    `SELECT * FROM ${V} WHERE EVENT_DATE > DATEADD('day', -7, (SELECT MAX(EVENT_DATE) FROM ${V}))`,
    `SELECT PLATFORM AS "Device Type", COUNT(*) AS "Total Views" FROM ${V} GROUP BY 1`,
    `SELECT MEDIA_TITLE FROM ${V} WHERE MEDIA_TITLE ILIKE '%475%' AND SERIES_ID IS NOT NULL`,
    `SELECT PLATFORM FROM ${V} UNION ALL SELECT COUNTRY_CODE FROM ${V}`,
    `SELECT 'it''s fine' AS note FROM ${V}`,
    `SELECT COUNT(*) FROM ${V};`,
  ])('%s', (sql) => ok(sql));

  it('accepts every example in backend/ask/examples.json', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'backend', 'ask');
    const examples = JSON.parse(readFileSync(join(dir, 'examples.json'), 'utf8'));
    expect(examples.length).toBeGreaterThanOrEqual(8);
    for (const e of examples) {
      const r = validateSql(e.sql);
      expect(r, `${e.question}: ${JSON.stringify(r)}`).toMatchObject({ ok: true });
    }
  });
});

describe('forces a row cap', () => {
  it('appends LIMIT when missing and strips a trailing semicolon', () => {
    expect(ok(`SELECT * FROM ${V};`).sql).toBe(`SELECT * FROM ${V} LIMIT ${MAX_ROWS}`);
  });
  it('keeps a smaller LIMIT, clamps a larger one, and honours OFFSET', () => {
    expect(ok(`SELECT * FROM ${V} LIMIT 5`).sql).toBe(`SELECT * FROM ${V} LIMIT 5`);
    expect(ok(`SELECT * FROM ${V} LIMIT 999999`).sql).toBe(`SELECT * FROM ${V} LIMIT ${MAX_ROWS}`);
    expect(ok(`SELECT * FROM ${V} LIMIT 10 OFFSET 20`).limit).toBe(10);
  });
  it('is not fooled by a LIMIT inside a subquery', () => {
    expect(ok(`SELECT * FROM (SELECT * FROM ${V} LIMIT 5) s`).sql.endsWith(`LIMIT ${MAX_ROWS}`)).toBe(true);
  });
  it('rejects non-numeric limits', () => {
    rejects(`SELECT * FROM ${V} LIMIT ALL`, 'BAD_LIMIT');
    rejects(`SELECT * FROM ${V} LIMIT 1e9`, 'BAD_LIMIT');
    rejects(`SELECT * FROM ${V} LIMIT -1`, 'BAD_LIMIT');
  });
  it('honours a custom cap', () => {
    expect(ok(`SELECT * FROM ${V}`, { maxRows: 50 }).sql).toBe(`SELECT * FROM ${V} LIMIT 50`);
  });
});

describe('rejects anything that is not a single read-only SELECT', () => {
  it.each([
    ['empty', '', 'EMPTY'],
    ['whitespace', '   \n ', 'EMPTY'],
    ['DROP TABLE', 'DROP TABLE x', 'NOT_SELECT'],
    ['DELETE', `DELETE FROM ${V}`, 'NOT_SELECT'],
    ['UPDATE', `UPDATE ${V} SET PLATFORM = 'x'`, 'NOT_SELECT'],
    ['INSERT', `INSERT INTO ${V} SELECT * FROM ${V}`, 'NOT_SELECT'],
    ['CREATE TABLE AS', `CREATE TABLE x AS SELECT * FROM ${V}`, 'NOT_SELECT'],
    ['TRUNCATE', `TRUNCATE TABLE ${V}`, 'NOT_SELECT'],
    ['MERGE', 'MERGE INTO a USING b ON 1=1', 'NOT_SELECT'],
    ['GRANT', 'GRANT ALL ON x TO y', 'NOT_SELECT'],
    ['CALL', 'CALL my_proc()', 'NOT_SELECT'],
    ['USE ROLE', 'USE ROLE ACCOUNTADMIN', 'NOT_SELECT'],
    ['SHOW', 'SHOW TABLES', 'NOT_SELECT'],
    ['COPY INTO', 'COPY INTO s FROM t', 'NOT_SELECT'],
    ['leading paren', `(SELECT * FROM ${V})`, 'NOT_SELECT'],
    ['prose', 'Here is your query', 'NOT_SELECT'],
    ['CANNOT_ANSWER', 'CANNOT_ANSWER', 'NOT_SELECT'],
  ])('%s', (_n, sql, code) => rejects(sql, code));

  it.each([
    ['stacked statement', `SELECT 1 FROM ${V}; DROP TABLE x`, 'MULTI_STATEMENT'],
    ['two selects', `SELECT 1 FROM ${V}; SELECT 2 FROM ${V}`, 'MULTI_STATEMENT'],
    ['double semicolon', `SELECT 1 FROM ${V};;`, 'MULTI_STATEMENT'],
    ['semicolon in the middle', `SELECT 1 ; FROM ${V}`, 'MULTI_STATEMENT'],
  ])('%s', (_n, sql, code) => rejects(sql, code));

  it.each([
    ['line comment hiding a clause', `SELECT 1 FROM ${V} -- WHERE 1=0`, 'COMMENT'],
    ['block comment', `SELECT /* x */ 1 FROM ${V}`, 'COMMENT'],
    ['snowflake // comment', `SELECT 1 FROM ${V} // hi`, 'COMMENT'],
    ['comment-smuggled keyword', `SELECT 1 FROM ${V} /*!DROP*/`, 'COMMENT'],
  ])('%s', (_n, sql, code) => rejects(sql, code));
});

describe('rejects access outside the curated view', () => {
  it.each([
    ['base fact table', 'SELECT * FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION'],
    ['backup table', 'SELECT * FROM ANALYTICS_DB.PUBLIC.FACT_STREAM_CONSUMPTION_BACKUP_20261018'],
    ['dimension table', 'SELECT * FROM DIM_MEDIA'],
    ['other schema', 'SELECT * FROM OTHER.V_STREAM_EVENTS'],
    ['other database', 'SELECT * FROM OTHERDB.PUBLIC.V_STREAM_EVENTS'],
    ['information schema', 'SELECT * FROM ANALYTICS_DB.INFORMATION_SCHEMA.TABLES'],
    ['snowflake db', 'SELECT * FROM SNOWFLAKE.ACCOUNT_USAGE.QUERY_HISTORY'],
    ['sample data', 'SELECT * FROM SNOWFLAKE_SAMPLE_DATA.TPCH_SF1.CUSTOMER'],
    ['union to a base table', `SELECT PLATFORM FROM ${V} UNION SELECT MEDIA_ID FROM FACT_STREAM_CONSUMPTION`],
    ['subquery on a base table', `SELECT * FROM ${V} WHERE MEDIA_ID IN (SELECT MEDIA_ID FROM DIM_MEDIA)`],
    ['scalar subquery', `SELECT (SELECT COUNT(*) FROM DIM_SERIES) FROM ${V}`],
    ['CTE hiding a base table', `WITH x AS (SELECT * FROM DIM_MEDIA) SELECT * FROM x`],
    ['comma join', `SELECT * FROM ${V}, DIM_MEDIA`],
    ['join', `SELECT * FROM ${V} a JOIN DIM_MEDIA b ON a.MEDIA_ID = b.MEDIA_ID`],
    ['left join', `SELECT * FROM ${V} a LEFT JOIN DIM_MEDIA b ON a.MEDIA_ID = b.MEDIA_ID`],
    ['quoted base table', 'SELECT * FROM "FACT_STREAM_CONSUMPTION"'],
    ['no relation at all', 'SELECT 1'],
    ['stage reference', "SELECT * FROM @mystage"],
    ['table function', 'SELECT * FROM TABLE(RESULT_SCAN(LAST_QUERY_ID()))'],
    ['generator', 'SELECT * FROM TABLE(GENERATOR(ROWCOUNT => 1000000000))'],
    ['lateral flatten', `SELECT * FROM ${V}, LATERAL FLATTEN(input => PLATFORM)`],
    ['parenthesised join', `SELECT * FROM (${V} a JOIN ${V} b ON 1=1)`],
    ['values', 'SELECT * FROM (VALUES (1))'],
    ['FROM with no relation', 'SELECT * FROM'],
  ])('%s', (_n, sql) => rejects(sql));

  it('does not let a look-alike CTE name unlock a base table', () => {
    rejects(`SELECT FACT_STREAM_CONSUMPTION AS (SELECT 1 FROM ${V}) FROM FACT_STREAM_CONSUMPTION`);
    rejects(`SELECT 1 AS (SELECT 1) FROM FACT_STREAM_CONSUMPTION`);
  });
});

describe('rejects dangerous functions and syntax', () => {
  it.each([
    ['system function', `SELECT SYSTEM$WAIT(60) FROM ${V}`, 'BAD_CHARACTER'],
    ['dollar quoting', `SELECT $$x$$ FROM ${V}`, 'BAD_CHARACTER'],
    ['sleep', `SELECT SLEEP(100) FROM ${V}`, 'UNKNOWN_FUNCTION'],
    ['get_ddl', `SELECT GET_DDL('TABLE', 'X') FROM ${V}`, 'UNKNOWN_FUNCTION'],
    ['current_user fn', `SELECT CURRENT_USER() FROM ${V}`, 'UNKNOWN_FUNCTION'],
    ['external function', `SELECT MY_UDF(1) FROM ${V}`, 'UNKNOWN_FUNCTION'],
    ['quoted function name', `SELECT "SLEEP"(1) FROM ${V}`, 'UNKNOWN_FUNCTION'],
    ['identifier()', `SELECT * FROM IDENTIFIER('FACT_STREAM_CONSUMPTION')`, 'FORBIDDEN_KEYWORD'],
    ['select into', `SELECT * INTO x FROM ${V}`, 'FORBIDDEN_KEYWORD'],
    ['for update', `SELECT * FROM ${V} FOR UPDATE`, 'FORBIDDEN_KEYWORD'],
    ['recursive cte', `WITH RECURSIVE r AS (SELECT 1 FROM ${V}) SELECT * FROM r`, 'FORBIDDEN_KEYWORD'],
    ['fetch first', `SELECT * FROM ${V} FETCH FIRST 5 ROWS ONLY`, 'FORBIDDEN_KEYWORD'],
    ['sample clause', `SELECT * FROM ${V} SAMPLE (10)`, 'FORBIDDEN_KEYWORD'],
    ['bind variable', `SELECT * FROM ${V} WHERE PLATFORM = ?`, 'BAD_CHARACTER'],
    ['session variable', `SELECT $x FROM ${V}`, 'BAD_CHARACTER'],
    ['json path', `SELECT PLATFORM:a FROM ${V}`, 'BAD_CHARACTER'],
    ['array index', `SELECT PLATFORM[0] FROM ${V}`, 'BAD_CHARACTER'],
    ['backslash escape', `SELECT 'a\\' FROM ${V}`, 'BAD_CHARACTER'],
    // Snowflake reads \' as an escaped quote, so a parser that does not would see different string boundaries.
    ['backslash-escaped quote hiding a clause', `SELECT '\\'' UNION SELECT * FROM FACT_STREAM_CONSUMPTION WHERE 'x' FROM ${V}`, 'BAD_CHARACTER'],
    ['backslash inside a string literal', `SELECT 1 FROM ${V} WHERE PLATFORM = 'a\\nb'`, 'BAD_CHARACTER'],
    ['unicode whitespace (em space)', `SELECT 1 FROM ${V}`, 'BAD_CHARACTER'],
    ['non-breaking space', `SELECT 1 FROM ${V}`, 'BAD_CHARACTER'],
    ['backtick', 'SELECT `x` FROM v_stream_events', 'BAD_CHARACTER'],
    ['null byte', `SELECT 1 FROM ${V}\u0000`, 'BAD_CHARACTER'],
    ['unterminated string', `SELECT 'abc FROM ${V}`, 'UNBALANCED'],
    ['unbalanced parens', `SELECT COUNT(* FROM ${V}`, 'UNBALANCED'],
    ['extra close paren', `SELECT 1 FROM ${V})`, 'UNBALANCED'],
  ])('%s', (_n, sql, code) => rejects(sql, code));

  it('rejects obfuscation by case, whitespace and newlines', () => {
    rejects(`sElEcT *\n\tFrOm\n  dim_media`);
    rejects(`SELECT * FROM DIM_MEDIA`, 'BAD_CHARACTER');
    rejects(`SeLeCt 1 fRoM ${V}  ;  dRoP tAbLe x`);
  });

  it('rejects over-long, over-nested, and over-joined queries', () => {
    rejects(`SELECT ${'1,'.repeat(3000)}1 FROM ${V}`, 'TOO_LONG');
    rejects(`SELECT ${'('.repeat(10)}1${')'.repeat(10)} FROM ${V}`, 'TOO_COMPLEX');
    const joins = Array.from({ length: 6 }, (_, i) => `JOIN ${V} j${i} ON j${i}.EVENT_ID = a.EVENT_ID`).join(' ');
    rejects(`SELECT 1 FROM ${V} a ${joins}`, 'TOO_COMPLEX');
  });

  it('rejects non-string input', () => {
    for (const bad of [null, undefined, 42, {}, ['SELECT 1']]) expect(validateSql(bad).ok).toBe(false);
  });
});

describe('extractSql', () => {
  it('prefers a sql fence, falls back to a bare fence, then raw text', () => {
    expect(extractSql('Here:\n```sql\nSELECT 1\n```\nDone')).toBe('SELECT 1');
    expect(extractSql('```\nSELECT 2\n```')).toBe('SELECT 2');
    expect(extractSql('  SELECT 3  ')).toBe('SELECT 3');
    expect(extractSql(null)).toBe('');
  });
  it('does not make unsafe SQL safe: the validator still decides', () => {
    expect(validateSql(extractSql('```sql\nSELECT 1 FROM x; DROP TABLE y\n```')).ok).toBe(false);
  });
});
