import type { RequestHandler } from 'express';

export function createRateLimiter(options: { maxRequests: number; windowMs: number }): RequestHandler {
  const hits = new Map<string, number[]>();

  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const prev = (hits.get(ip) ?? []).filter((ts) => ts > cutoff);

    if (prev.length >= options.maxRequests) {
      res.status(429).json({
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please slow down.',
        suggestion: `Retry after ${Math.ceil(options.windowMs / 1000)} seconds.`,
      });
      return;
    }

    prev.push(now);
    hits.set(ip, prev);
    next();
  };
}
