// Validates LLM-generated SQL before it may reach Snowflake. Deny by default:
// one read-only statement, only the curated view, only allowlisted functions,
// no comments, and a forced row cap. This is one of two layers; the other is
// the SELECT-only Snowflake role the query runs under.

export const MAX_ROWS = 1000;
const MAX_LENGTH = 4000;
const MAX_TOKENS = 1500;
const MAX_DEPTH = 6;
const MAX_JOINS = 4;

export const ALLOWED_RELATIONS = new Set(['V_STREAM_EVENTS', 'PUBLIC.V_STREAM_EVENTS', 'ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS']);

// Whole-word keywords that are never needed for a read-only analytics query.
const FORBIDDEN = new Set([
  'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'DROP', 'CREATE', 'ALTER', 'TRUNCATE', 'REPLACE', 'UNDROP', 'RENAME',
  'GRANT', 'REVOKE', 'CALL', 'EXECUTE', 'EXEC', 'COPY', 'PUT', 'GET', 'REMOVE', 'LIST', 'USE', 'SET', 'UNSET', 'SHOW',
  'DESCRIBE', 'EXPLAIN', 'COMMENT', 'INTO', 'VALUES', 'RECURSIVE', 'LATERAL', 'TABLE', 'FLATTEN', 'GENERATOR', 'IDENTIFIER',
  'FETCH', 'FOR', 'BEGIN', 'COMMIT', 'ROLLBACK', 'DECLARE', 'LET', 'RETURN', 'TRANSIENT', 'TEMP', 'TEMPORARY',
  'INFORMATION_SCHEMA', 'ACCOUNT_USAGE', 'SNOWFLAKE', 'STAGE', 'STREAM', 'TASK', 'PIPE', 'FUNCTION', 'PROCEDURE',
  'INTEGRATION', 'WAREHOUSE', 'DATABASE', 'SCHEMA', 'ROLE', 'USER', 'SEQUENCE', 'RESULT_SCAN', 'LAST_QUERY_ID',
  'SAMPLE', 'TABLESAMPLE', 'MATCH_RECOGNIZE', 'CONNECT', 'START',
]);

const ALLOWED_FUNCTIONS = new Set([
  // aggregates & statistics
  'COUNT', 'COUNT_IF', 'SUM', 'AVG', 'MIN', 'MAX', 'MEDIAN', 'ANY_VALUE', 'STDDEV', 'VARIANCE', 'APPROX_COUNT_DISTINCT',
  'APPROX_PERCENTILE', 'PERCENTILE_CONT', 'PERCENTILE_DISC', 'MODE',
  // window
  'RANK', 'DENSE_RANK', 'ROW_NUMBER', 'LAG', 'LEAD', 'FIRST_VALUE', 'LAST_VALUE', 'NTILE', 'RATIO_TO_REPORT',
  // numeric & conditional
  'ROUND', 'FLOOR', 'CEIL', 'ABS', 'GREATEST', 'LEAST', 'COALESCE', 'NULLIF', 'IFF', 'ZEROIFNULL', 'NULLIFZERO', 'DIV0', 'DIV0NULL', 'SQRT', 'POWER', 'MOD', 'LN', 'LOG',
  // dates
  'DATE_TRUNC', 'DATEADD', 'DATEDIFF', 'TO_DATE', 'DATE', 'YEAR', 'MONTH', 'DAY', 'DAYOFWEEK', 'DAYOFWEEKISO', 'DAYNAME', 'MONTHNAME',
  'WEEK', 'WEEKISO', 'QUARTER', 'EXTRACT', 'DATE_PART', 'LAST_DAY', 'TIMESTAMPADD', 'TIMESTAMPDIFF',
  // text & casts
  'TO_CHAR', 'TO_VARCHAR', 'TO_NUMBER', 'TO_DECIMAL', 'TO_DOUBLE', 'CAST', 'TRY_CAST', 'UPPER', 'LOWER', 'INITCAP', 'LENGTH', 'TRIM', 'LTRIM', 'RTRIM',
  'SUBSTR', 'SUBSTRING', 'CONCAT', 'LEFT', 'RIGHT', 'SPLIT_PART', 'NUMBER', 'DECIMAL', 'NUMERIC', 'VARCHAR', 'CHAR', 'FLOAT',
]);

// Keywords that may legitimately be followed by "(" without being function calls.
const NOT_FUNCTIONS = new Set([
  'IN', 'AND', 'OR', 'NOT', 'AS', 'ON', 'USING', 'EXISTS', 'OVER', 'WITH', 'FROM', 'JOIN', 'WHERE', 'SELECT', 'UNION', 'ALL', 'ANY', 'SOME',
  'BY', 'THEN', 'ELSE', 'WHEN', 'CASE', 'BETWEEN', 'LIKE', 'ILIKE', 'IS', 'HAVING', 'QUALIFY', 'LIMIT', 'OFFSET', 'EXCEPT', 'MINUS',
  'INTERSECT', 'DISTINCT', 'ASC', 'DESC', 'GROUP', 'ORDER', 'PARTITION', 'ROWS', 'RANGE', 'INNER', 'OUTER', 'CROSS', 'NATURAL', 'WITHIN',
]);

// Words after which the next token is not a relation (they end a FROM list).
const CLAUSE_ENDERS = new Set(['SELECT', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'QUALIFY', 'ON', 'USING', 'UNION', 'INTERSECT', 'EXCEPT', 'MINUS', 'OFFSET', 'WINDOW']);

class Reject extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const isWordStart = (c) => /[A-Za-z_]/.test(c);
const isWordChar = (c) => /[A-Za-z0-9_]/.test(c);
const isDigit = (c) => /[0-9]/.test(c);

/** Splits SQL into tokens, rejecting anything outside the supported subset. */
function tokenize(sql) {
  // Backslash escapes inside strings are parsed differently by different SQL parsers; a mismatch
  // would let text hide from this validator, so they are refused everywhere.
  if (sql.includes('\\')) throw new Reject('BAD_CHARACTER', 'Backslashes are not allowed.');
  const tokens = [];
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const next = sql[i + 1];
    // ASCII whitespace only: other Unicode spaces are parsed differently by different engines.
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i += 1; continue; }
    if (c === '-' && next === '-') throw new Reject('COMMENT', 'Comments are not allowed.');
    if (c === '/' && (next === '*' || next === '/')) throw new Reject('COMMENT', 'Comments are not allowed.');
    if (c === "'") {
      let j = i + 1;
      for (;;) {
        if (j >= sql.length) throw new Reject('UNBALANCED', 'Unterminated string literal.');
        if (sql[j] === "'") { if (sql[j + 1] === "'") { j += 2; continue; } break; }
        j += 1;
      }
      tokens.push({ t: 'string', v: sql.slice(i + 1, j), start: i, end: j + 1 });
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      for (;;) {
        if (j >= sql.length) throw new Reject('UNBALANCED', 'Unterminated quoted identifier.');
        if (sql[j] === '"') { if (sql[j + 1] === '"') { j += 2; continue; } break; }
        j += 1;
      }
      const v = sql.slice(i + 1, j).replace(/""/g, '"');
      if (!v) throw new Reject('BAD_CHARACTER', 'Empty quoted identifier.');
      tokens.push({ t: 'qword', v, start: i, end: j + 1 });
      i = j + 1;
      continue;
    }
    if (isWordStart(c)) {
      let j = i + 1;
      while (j < sql.length && isWordChar(sql[j])) j += 1;
      tokens.push({ t: 'word', v: sql.slice(i, j), start: i, end: j });
      i = j;
      continue;
    }
    if (isDigit(c)) {
      let j = i + 1;
      while (j < sql.length && (isDigit(sql[j]) || sql[j] === '.')) j += 1;
      if (/[eE]/.test(sql[j] ?? '') && /[0-9+-]/.test(sql[j + 1] ?? '')) { j += 2; while (isDigit(sql[j] ?? '')) j += 1; }
      tokens.push({ t: 'number', v: sql.slice(i, j), start: i, end: j });
      i = j;
      continue;
    }
    const two = c + (next ?? '');
    if (['::', '<>', '<=', '>=', '!=', '||'].includes(two)) { tokens.push({ t: 'punct', v: two, start: i, end: i + 2 }); i += 2; continue; }
    if ('(),.*+-/%=<>'.includes(c)) { tokens.push({ t: 'punct', v: c, start: i, end: i + 1 }); i += 1; continue; }
    if (c === ';') throw new Reject('MULTI_STATEMENT', 'Only a single statement is allowed.');
    throw new Reject('BAD_CHARACTER', `Character "${c}" is not allowed.`);
  }
  return tokens;
}

const up = (tok) => (tok?.t === 'word' ? tok.v.toUpperCase() : null);
const isPunct = (tok, v) => tok?.t === 'punct' && tok.v === v;

/** Reads `a.b.c` starting at tokens[i]; returns { name, next }. */
function readQualifiedName(tokens, i) {
  const parts = [];
  let j = i;
  for (;;) {
    const tok = tokens[j];
    if (tok?.t !== 'word' && tok?.t !== 'qword') break;
    parts.push(tok.v.toUpperCase());
    j += 1;
    if (isPunct(tokens[j], '.') && (tokens[j + 1]?.t === 'word' || tokens[j + 1]?.t === 'qword')) j += 1;
    else break;
  }
  return { name: parts.join('.'), next: j };
}

/**
 * Validates SQL text. On success returns { ok: true, sql, limit } where `sql` is
 * the statement to execute (with the row cap enforced); otherwise { ok: false, code, message }.
 */
export function validateSql(input, { maxRows = MAX_ROWS } = {}) {
  try {
    return { ok: true, ...check(input, maxRows) };
  } catch (err) {
    if (err instanceof Reject) return { ok: false, code: err.code, message: err.message };
    throw err;
  }
}

function check(input, maxRows) {
  if (typeof input !== 'string') throw new Reject('EMPTY', 'No SQL was provided.');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(input)) throw new Reject('BAD_CHARACTER', 'Control characters are not allowed.');
  let sql = input.trim();
  if (sql.endsWith(';')) sql = sql.slice(0, -1).trimEnd(); // a single trailing semicolon is harmless
  if (!sql) throw new Reject('EMPTY', 'No SQL was provided.');
  if (sql.length > MAX_LENGTH) throw new Reject('TOO_LONG', 'The query is too long.');

  const tokens = tokenize(sql); // rejects comments, extra statements, odd characters
  if (tokens.length > MAX_TOKENS) throw new Reject('TOO_COMPLEX', 'The query is too complex.');

  const first = up(tokens[0]);
  if (first !== 'SELECT' && first !== 'WITH') throw new Reject('NOT_SELECT', 'Only SELECT queries are allowed.');

  // Forbidden keywords and function allowlist.
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const word = up(tok);
    if (word && FORBIDDEN.has(word)) throw new Reject('FORBIDDEN_KEYWORD', `"${word}" is not allowed.`);
    if ((tok.t === 'word' || tok.t === 'qword') && isPunct(tokens[i + 1], '(')) {
      const name = tok.v.toUpperCase();
      if (!(tok.t === 'word' && NOT_FUNCTIONS.has(name)) && !ALLOWED_FUNCTIONS.has(name)) {
        throw new Reject('UNKNOWN_FUNCTION', `Function "${name}" is not allowed.`);
      }
    }
  }

  // Parentheses, nesting depth, and relation allowlist.
  const cteNames = new Set();
  for (let i = 1; i < tokens.length - 2; i += 1) {
    const afterWithOrComma = up(tokens[i - 1]) === 'WITH' || isPunct(tokens[i - 1], ',');
    if (afterWithOrComma && (tokens[i].t === 'word' || tokens[i].t === 'qword') && up(tokens[i + 1]) === 'AS' && isPunct(tokens[i + 2], '(') && ['SELECT', 'WITH'].includes(up(tokens[i + 3]))) {
      cteNames.add(tokens[i].v.toUpperCase());
    }
  }

  const stack = []; // per open paren: { kind: 'subquery' | 'expr', clause }
  let top = { kind: 'top', clause: 'other' };
  let expectRelation = false;
  let joins = 0;
  const relations = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const word = up(tok);

    if (isPunct(tok, '(')) {
      stack.push(top);
      if (stack.length > MAX_DEPTH) throw new Reject('TOO_COMPLEX', 'Subqueries are nested too deeply.');
      const isSub = ['SELECT', 'WITH'].includes(up(tokens[i + 1]));
      if (expectRelation && !isSub) throw new Reject('UNSUPPORTED_SYNTAX', 'Only plain tables and subqueries are allowed in FROM.');
      expectRelation = false;
      top = { kind: isSub ? 'subquery' : 'expr', clause: 'other' };
      continue;
    }
    if (isPunct(tok, ')')) {
      if (!stack.length) throw new Reject('UNBALANCED', 'Unbalanced parentheses.');
      top = stack.pop();
      continue;
    }

    if (expectRelation) {
      if (tok.t !== 'word' && tok.t !== 'qword') throw new Reject('DISALLOWED_RELATION', 'Only the curated view may be queried.');
      const { name, next } = readQualifiedName(tokens, i);
      if (!ALLOWED_RELATIONS.has(name) && !(cteNames.has(name) && !name.includes('.'))) {
        throw new Reject('DISALLOWED_RELATION', `Relation "${name}" is not allowed.`);
      }
      relations.push(name);
      expectRelation = false;
      i = next - 1;
      continue;
    }

    if (word === 'FROM' && top.kind !== 'expr') { top.clause = 'from'; expectRelation = true; continue; } // inside EXTRACT(.. FROM ..) etc. FROM is syntax
    if (word === 'JOIN') {
      joins += 1;
      if (joins > MAX_JOINS) throw new Reject('TOO_COMPLEX', 'Too many joins.');
      top.clause = 'from';
      expectRelation = true;
      continue;
    }
    if (isPunct(tok, ',') && top.clause === 'from' && top.kind !== 'expr') { expectRelation = true; continue; } // comma join
    if (word && CLAUSE_ENDERS.has(word)) top.clause = 'other';
  }
  if (stack.length) throw new Reject('UNBALANCED', 'Unbalanced parentheses.');
  if (expectRelation) throw new Reject('UNSUPPORTED_SYNTAX', 'Incomplete FROM clause.');
  if (relations.length === 0) throw new Reject('DISALLOWED_RELATION', 'The query must read from the curated view.');

  // Row cap: clamp an existing top-level LIMIT, or append one.
  let depth = 0;
  let limitIdx = -1;
  for (let i = 0; i < tokens.length; i += 1) {
    if (isPunct(tokens[i], '(')) depth += 1;
    else if (isPunct(tokens[i], ')')) depth -= 1;
    else if (depth === 0 && up(tokens[i]) === 'LIMIT') limitIdx = i;
  }
  let out = sql;
  let limit = maxRows;
  if (limitIdx === -1) {
    out = `${sql} LIMIT ${maxRows}`;
  } else {
    const n = tokens[limitIdx + 1];
    if (n?.t !== 'number' || !/^\d+$/.test(n.v)) throw new Reject('BAD_LIMIT', 'LIMIT must be a whole number.');
    limit = Math.min(Number(n.v), maxRows);
    if (Number(n.v) > maxRows) out = `${sql.slice(0, n.start)}${maxRows}${sql.slice(n.end)}`;
  }
  return { sql: out, limit, relations: [...new Set(relations)] };
}

/** Pulls SQL out of a model reply: prefers a ```sql fence, else the raw text. */
export function extractSql(text) {
  if (typeof text !== 'string') return '';
  const fenced = text.match(/```(?:sql)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : text).trim();
}
