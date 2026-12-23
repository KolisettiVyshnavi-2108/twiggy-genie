import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import {
  AppError,
  generateOpaqueToken,
  hashPassword,
  normalizeAllergenList,
  verifyPassword,
} from '@twiggy/core';
import { CITY_DEFAULT_COORDS, LoginInputSchema, SignupInputSchema } from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

export function createAuthRouter(ctx: AppContext): Router {
  const router = Router();

  router.post('/signup', async (req, res, next) => {
    try {
      const input = SignupInputSchema.parse(req.body);
      const existing = await ctx.repo.getUserByEmail(input.email);
      if (existing) {
        throw new AppError(
          'CONFLICT',
          'An account with this email already exists.',
          'Sign in instead or use a different email address.',
          409,
        );
      }

      const now = ctx.clock.now();
      const userId = randomUUID();
      const defaults = CITY_DEFAULT_COORDS[input.city];
      const { user, profile } = await ctx.repo.createUserWithProfile(
        {
          id: userId,
          email: input.email,
          passwordHash: hashPassword(input.password),
          name: input.name,
          isEvalUser: false,
        },
        {
          userId,
          city: input.city,
          addressLine: input.addressLine ?? defaults.addressLine,
          lat: input.lat ?? defaults.lat,
          lng: input.lng ?? defaults.lng,
          diet: input.diet,
          allergens: normalizeAllergenList(input.allergens),
          defaultBudgetPaise: input.defaultBudgetPaise ?? null,
        },
        now,
      );

      const { token, tokenHash } = generateOpaqueToken('tg');
      const expiresAt = new Date(now.getTime() + ctx.config.sessionTokenTtlSeconds * 1000);
      await ctx.repo.createAuthToken({
        id: randomUUID(),
        userId: user.id,
        tokenHash,
        kind: 'session',
        expiresAt,
        revokedAt: null,
      });

      res.status(201).json({
        token,
        expiresAt: expiresAt.toISOString(),
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          isEvalUser: user.isEvalUser,
        },
        profile,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const input = LoginInputSchema.parse(req.body);
      const user = await ctx.repo.getUserByEmail(input.email);
      if (!user || !verifyPassword(input.password, user.passwordHash)) {
        throw new AppError(
          'UNAUTHORIZED',
          'Invalid email or password.',
          'Double-check your credentials and try again.',
          401,
        );
      }

      const now = ctx.clock.now();
      const { token, tokenHash } = generateOpaqueToken('tg');
      const expiresAt = new Date(now.getTime() + ctx.config.sessionTokenTtlSeconds * 1000);
      await ctx.repo.createAuthToken({
        id: randomUUID(),
        userId: user.id,
        tokenHash,
        kind: 'session',
        expiresAt,
        revokedAt: null,
      });

      const profile = await ctx.repo.getProfile(user.id);
      res.json({
        token,
        expiresAt: expiresAt.toISOString(),
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          isEvalUser: user.isEvalUser,
        },
        profile,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', requireAuth(ctx), async (req: AuthenticatedRequest, res, next) => {
    try {
      await ctx.repo.revokeAuthTokenByHash(req.auth!.tokenHash, ctx.clock.now());
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth(ctx), async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await ctx.repo.getUserById(req.auth!.userId);
      const profile = await ctx.repo.getProfile(req.auth!.userId);
      if (!user || !profile) {
        throw new AppError('NOT_FOUND', 'Account not found.', 'Sign in again.', 404);
      }
      res.json({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          isEvalUser: user.isEvalUser,
        },
        profile,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
