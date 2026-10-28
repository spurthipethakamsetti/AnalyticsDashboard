import { AppError } from '../errors.js';

export function notFound(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.', requestId: req.id } });
}

const CLIENT_ERRORS = {
  400: ['BAD_REQUEST', 'Malformed request.'],
  413: ['PAYLOAD_TOO_LARGE', 'The request body is too large.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Send JSON with Content-Type: application/json.'],
};

/** Central error contract: { error: { code, message, requestId } }. Never leaks internals. */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong.';
  if (err instanceof AppError) {
    ({ status, code, message } = err);
  } else if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
    // Errors raised by middleware such as the JSON body parser.
    status = CLIENT_ERRORS[err.status] ? err.status : 400;
    [code, message] = CLIENT_ERRORS[status];
  }
  console.error(JSON.stringify({ requestId: req.id, code, status, detail: String(err?.cause?.message ?? err?.message ?? err) }));
  res.status(status).json({ error: { code, message, requestId: req.id } });
}
