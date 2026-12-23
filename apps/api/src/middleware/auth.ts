import type { NextFunction, Request, Response } from 'express';
import { AppError, hashToken } from '@twiggy/core';
import type { AppContext } from '../context.js';

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    token: string;
    tokenHash: string;
    kind: 'session' | 'eval';
  };
}

export function extractBearerToken(req: Request, allowQueryToken = false): string | null {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  if (allowQueryToken && typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export function createAuthMiddleware(ctx: AppContext, options?: { allowQueryToken?: boolean }) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const token = extractBearerToken(req, options?.allowQueryToken ?? false);
      if (!token) {
        throw new AppError(
          'UNAUTHORIZED',
          'Missing Bearer authorization token.',
          'Provide Authorization: Bearer <token> from /api/auth/login or /api/eval/token.',
          401,
        );
      }
      const tokenHash = hashToken(token);
      const record = await ctx.repo.findValidAuthToken(tokenHash, ctx.clock.now());
      if (!record) {
        throw new AppError(
          'UNAUTHORIZED',
          'Authorization token is invalid, expired, or revoked.',
          'Log in again or request a fresh token from /api/eval/token.',
          401,
        );
      }
      req.auth = {
        userId: record.userId,
        token,
        tokenHash,
        kind: record.kind,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
