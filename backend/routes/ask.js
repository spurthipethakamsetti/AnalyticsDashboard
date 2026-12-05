import { Router } from 'express';
import { z } from 'zod';
import { AppError, badRequest } from '../errors.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { MAX_QUESTION_LENGTH } from '../ask/promptBuilder.js';

const body = z.object({ question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH) });

/**
 * POST /api/ask { question } -> { sql?, columns, rows, rowCount, truncated, ... }. No endpoint accepts raw SQL.
 * Limits: per client (default 10 a minute) and, when `dailyCap` is set, a cap across all clients per 24 h,
 * so a public deployment cannot run up model and warehouse costs. `exposeSql: false` leaves the SQL out of the response.
 */
export function askRouter({ ask, limit = {}, dailyCap = null, exposeSql = true }) {
  const router = Router();
  const perDay = dailyCap
    ? rateLimit({ windowMs: 24 * 60 * 60_000, max: dailyCap, key: () => 'all', message: 'The daily question limit has been reached. Please try again tomorrow.' })
    : (_req, _res, next) => next();
  router.post('/', rateLimit({ windowMs: 60_000, max: 10, ...limit }), perDay, async (req, res) => {
    if (!ask) throw new AppError('LLM_NOT_CONFIGURED', 503, 'Natural-language questions are not configured on this server.');
    const parsed = body.safeParse(req.body);
    if (!parsed.success) throw badRequest(`Send JSON like {"question": "..."} with 1 to ${MAX_QUESTION_LENGTH} characters.`);
    const { sql, ...rest } = await ask.ask(parsed.data.question, { requestId: req.id });
    res.set('Cache-Control', 'no-store').json(exposeSql ? { sql, ...rest } : rest);
  });
  return router;
}
