import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { generateOpaqueToken, hashPassword, normalizeAllergenList, rupeesToPaise } from '@twiggy/core';
import { CITY_DEFAULT_COORDS, EvalTokenInputSchema } from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

export function createEvalRouter(ctx: AppContext): Router {
  const router = Router();
  const rateLimiter = createRateLimiter({
    maxRequests: ctx.config.evalTokenRateLimitMax,
    windowMs: ctx.config.evalTokenRateLimitWindowMs,
  });

  /**
   * Required contract: POST /api/eval/token
   * Creates a fresh isolated user with the requested profile and returns {"token": "..."}.
   */
  router.post('/token', rateLimiter, async (req, res, next) => {
    try {
      const input = EvalTokenInputSchema.parse(req.body ?? {});
      const now = ctx.clock.now();
      const userId = randomUUID();
      const defaults = CITY_DEFAULT_COORDS[input.city];
      const budgetPaise =
        input.budgetPaise ?? (input.budget !== undefined ? rupeesToPaise(input.budget) : null);

      const { user, profile } = await ctx.repo.createUserWithProfile(
        {
          id: userId,
          email: `eval-${userId}@twiggy.local`,
          passwordHash: hashPassword(randomUUID()),
          name: input.name ?? `Eval User ${userId.slice(0, 8)}`,
          isEvalUser: true,
        },
        {
          userId,
          city: input.city,
          addressLine: input.addressLine ?? defaults.addressLine,
          lat: input.lat ?? defaults.lat,
          lng: input.lng ?? defaults.lng,
          diet: input.diet,
          allergens: normalizeAllergenList(input.allergens),
          defaultBudgetPaise: budgetPaise,
        },
        now,
      );

      const { token, tokenHash } = generateOpaqueToken('tgeval');
      const expiresAt = new Date(now.getTime() + ctx.config.evalTokenTtlSeconds * 1000);
      await ctx.repo.createAuthToken({
        id: randomUUID(),
        userId: user.id,
        tokenHash,
        kind: 'eval',
        expiresAt,
        revokedAt: null,
      });

      res.status(201).json({
        token,
        tokenType: 'Bearer',
        userId: user.id,
        expiresAt: expiresAt.toISOString(),
        profile,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
