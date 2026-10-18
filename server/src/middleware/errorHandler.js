import { AppError } from '../errors.js';

export function notFound(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.', requestId: req.id } });
}

/** Central error contract: { error: { code, message, requestId } }. Never leaks internals. */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  const known = err instanceof AppError;
  const status = known ? err.status : err?.status === 400 ? 400 : 500;
  const code = known ? err.code : status === 400 ? 'BAD_REQUEST' : 'INTERNAL_ERROR';
  const message = known ? err.message : status === 400 ? 'Malformed request.' : 'Something went wrong.';
  console.error(JSON.stringify({ requestId: req.id, code, status, detail: String(err?.cause?.message ?? err?.message ?? err) }));
  res.status(status).json({ error: { code, message, requestId: req.id } });
}
