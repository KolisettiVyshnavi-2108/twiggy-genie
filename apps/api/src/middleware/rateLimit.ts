import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@twiggy/core';

export function createRateLimiter(options: {
  maxRequests: number;
  windowMs: number;
  now?: () => number;
}) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const getNow = options.now ?? (() => Date.now());

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const current = getNow();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= current) {
      buckets.set(key, { count: 1, resetAt: current + options.windowMs });
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - 1)));
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - current) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Remaining', '0');
      next(
        new AppError(
          'RATE_LIMITED',
          'Too many token requests. Please slow down.',
          `Retry after ${retryAfterSec} second(s).`,
          429,
        ),
      );
      return;
    }

    existing.count += 1;
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - existing.count)));
    next();
  };
}
