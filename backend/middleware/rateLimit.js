import { AppError } from '../errors.js';

/**
 * Fixed-window, in-memory limiter keyed by client IP. Enough for one server
 * process; swap for a Redis-backed limiter if the API is ever scaled out.
 */
export function rateLimit({ windowMs = 60_000, max = 10, now = Date.now, key = (req) => req.ip, message = 'Too many questions. Please wait a moment and try again.' } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const t = now();
    const id = key(req);
    let entry = hits.get(id);
    if (!entry || t >= entry.reset) {
      entry = { count: 0, reset: t + windowMs };
      hits.set(id, entry);
    }
    entry.count += 1;
    if (hits.size > 5000) for (const [key, e] of hits) if (t >= e.reset) hits.delete(key); // bound memory

    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - t) / 1000)));
      return next(new AppError('RATE_LIMITED', 429, message));
    }
    return next();
  };
}
