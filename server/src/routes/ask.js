import { Router } from 'express';
import { z } from 'zod';
import { AppError, badRequest } from '../errors.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { MAX_QUESTION_LENGTH } from '../semantic/promptBuilder.js';

const body = z.object({ question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH) });

/** POST /api/ask { question } -> { sql, columns, rows, rowCount, truncated, ... }. No endpoint accepts raw SQL. */
export function askRouter({ ask, limit = {} }) {
  const router = Router();
  router.post('/', rateLimit({ windowMs: 60_000, max: 10, ...limit }), async (req, res) => {
    if (!ask) throw new AppError('LLM_NOT_CONFIGURED', 503, 'Natural-language questions are not configured on this server.');
    const parsed = body.safeParse(req.body);
    if (!parsed.success) throw badRequest(`Send JSON like {"question": "..."} with 1 to ${MAX_QUESTION_LENGTH} characters.`);
    res.set('Cache-Control', 'no-store').json(await ask.ask(parsed.data.question, { requestId: req.id }));
  });
  return router;
}
