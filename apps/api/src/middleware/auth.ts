import type { NextFunction, Request, Response } from 'express';
import { AppError, hashToken } from '@twiggy/core';
import type { AppContext } from '../context.js';

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    tokenHash: string;
    kind: 'session' | 'eval';
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (header) {
    const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
    if (match?.[1]) return match[1];
  }
  return null;
}

export function extractBearerOrQueryToken(req: Request): string | null {
  const headerToken = extractBearerToken(req);
  if (headerToken) return headerToken;
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.trim().length > 0) {
    return queryToken.trim();
  }
  return null;
}

export function requireAuthOrQueryToken(ctx: AppContext) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerOrQueryToken(req);
      if (!token) {
        throw new AppError(
          'UNAUTHORIZED',
          'Missing Authorization Bearer token.',
          'Sign in or call POST /api/eval/token to get a valid bearer token.',
          401,
        );
      }
      const tokenHash = hashToken(token);
      const record = await ctx.repo.getActiveAuthTokenByHash(tokenHash, ctx.clock.now());
      if (!record) {
        throw new AppError(
          'UNAUTHORIZED',
          'Invalid or expired bearer token.',
          'Sign in again or request a fresh token.',
          401,
        );
      }
      req.auth = {
        userId: record.userId,
        tokenHash,
        kind: record.kind,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(ctx: AppContext) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        throw new AppError(
          'UNAUTHORIZED',
          'Missing Authorization Bearer token.',
          'Sign in or call POST /api/eval/token to get a valid bearer token.',
          401,
        );
      }
      const tokenHash = hashToken(token);
      const record = await ctx.repo.getActiveAuthTokenByHash(tokenHash, ctx.clock.now());
      if (!record) {
        throw new AppError(
          'UNAUTHORIZED',
          'Invalid or expired bearer token.',
          'Sign in again or request a fresh token.',
          401,
        );
      }
      req.auth = {
        userId: record.userId,
        tokenHash,
        kind: record.kind,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
