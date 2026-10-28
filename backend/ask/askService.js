import { AppError, badRequest } from '../errors.js';
import { buildMessages, loadSemantic, MAX_QUESTION_LENGTH } from './promptBuilder.js';
import { extractSql, validateSql } from './sqlValidator.js';

const MAX_ATTEMPTS = 2; // one initial try plus one correction
const QUERY_TIMEOUT_SEC = 20;

const CANNOT_ANSWER_MESSAGE =
  "I can't answer that from the available data. Try asking about views, watch time, viewers, ad impressions or revenue.";
const FAILED_MESSAGE = "I couldn't turn that into a query that runs. Try rephrasing the question.";

/** Keeps database error text short and single-line before it is shown to the model. */
const brief = (s) => String(s ?? '').replace(/\s+/g, ' ').slice(0, 300);

/**
 * Natural-language question -> validated read-only SQL -> rows.
 * The model never touches the database: its output is validated, then executed here
 * under the SELECT-only role. `log` receives one JSON line per outcome.
 */
export function createAskService({ db, llm, getBounds, semantic = loadSemantic(), log = console }) {
  async function generate(question, bounds, feedback) {
    const { system, user } = buildMessages({ question, bounds, semantic });
    const followUp = feedback
      ? `${user}\n\nYour previous attempt did not work.\nPrevious SQL: ${feedback.sql}\nProblem: ${feedback.problem}\nReturn one corrected SELECT query only.`
      : user;
    return llm.complete({ system, user: followUp });
  }

  async function ask(question, { requestId } = {}) {
    const q = String(question ?? '').trim();
    if (!q) throw badRequest('Please enter a question.');
    if (q.length > MAX_QUESTION_LENGTH) throw badRequest(`Questions can be at most ${MAX_QUESTION_LENGTH} characters.`);

    const started = Date.now();
    const bounds = await getBounds();
    let feedback = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const { text, model } = await generate(q, bounds, feedback);
      if (/^\s*CANNOT_ANSWER\b/i.test(text)) {
        log.info(JSON.stringify({ event: 'nl_cannot_answer', requestId, question: q }));
        throw new AppError('CANNOT_ANSWER', 422, CANNOT_ANSWER_MESSAGE);
      }

      const sql = extractSql(text);
      const verdict = validateSql(sql);
      if (!verdict.ok) {
        log.warn(JSON.stringify({ event: 'nl_sql_rejected', requestId, attempt, code: verdict.code, question: q, sql: sql.slice(0, 500) }));
        feedback = { sql: sql.slice(0, 500), problem: verdict.message };
        continue;
      }

      let rows;
      try {
        rows = await db.executeQuery(verdict.sql, [], { timeoutSec: QUERY_TIMEOUT_SEC, queryTag: 'nl-sql', fetchAsString: ['Date'] });
      } catch (err) {
        if (err.code === 'DB_QUERY_ERROR') {
          log.warn(JSON.stringify({ event: 'nl_sql_failed', requestId, attempt, question: q, sql: verdict.sql, detail: brief(err.cause?.message) }));
          feedback = { sql: verdict.sql, problem: brief(err.cause?.message) || 'The query failed to run.' };
          continue;
        }
        throw err; // timeout or unavailable: not something the model can fix
      }

      const columns = Object.keys(rows[0] ?? {});
      const result = {
        question: q,
        sql: verdict.sql,
        columns,
        rows: rows.map((r) => columns.map((c) => r[c])),
        rowCount: rows.length,
        truncated: rows.length >= verdict.limit,
        model,
        elapsedMs: Date.now() - started,
      };
      log.info(JSON.stringify({ event: 'nl_sql_ok', requestId, attempt, question: q, sql: verdict.sql, rowCount: result.rowCount, elapsedMs: result.elapsedMs }));
      return result;
    }

    throw new AppError('QUERY_FAILED', 422, FAILED_MESSAGE);
  }

  return { ask };
}
