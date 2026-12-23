import { Router } from 'express';
import { AppError, normalizeAllergenList, rupeesToPaise } from '@twiggy/core';
import { CITY_DEFAULT_COORDS, UpdateProfileInputSchema } from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';

export function createProfileRouter(ctx: AppContext): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(ctx);

  router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await ctx.repo.getProfile(req.auth!.userId);
      if (!profile) {
        throw new AppError('NOT_FOUND', 'Profile not found.', 'Sign in again.', 404);
      }
      res.json({ profile });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = UpdateProfileInputSchema.parse(req.body ?? {});
      const now = ctx.clock.now();
      const patch: Parameters<typeof ctx.repo.updateProfile>[1] = {};

      if (input.city !== undefined) {
        patch.city = input.city;
        if (input.lat === undefined && input.lng === undefined) {
          patch.lat = CITY_DEFAULT_COORDS[input.city].lat;
          patch.lng = CITY_DEFAULT_COORDS[input.city].lng;
        }
        if (input.addressLine === undefined) {
          patch.addressLine = CITY_DEFAULT_COORDS[input.city].addressLine;
        }
      }
      if (input.addressLine !== undefined) patch.addressLine = input.addressLine;
      if (input.lat !== undefined) patch.lat = input.lat;
      if (input.lng !== undefined) patch.lng = input.lng;
      if (input.diet !== undefined) patch.diet = input.diet;
      if (input.allergens !== undefined) patch.allergens = normalizeAllergenList(input.allergens);
      if (input.defaultBudgetPaise !== undefined) {
        patch.defaultBudgetPaise = input.defaultBudgetPaise;
      } else if (input.defaultBudget !== undefined) {
        patch.defaultBudgetPaise =
          input.defaultBudget === null ? null : rupeesToPaise(input.defaultBudget);
      }

      const profile = await ctx.repo.updateProfile(req.auth!.userId, patch, now);
      // Profile changes (address, diet, allergens) invalidate pending confirmations (Rules 5 & 6)
      await ctx.repo.invalidatePendingConfirmations(req.auth!.userId, now);
      await ctx.repo.voidGeniePendingConfirmations(req.auth!.userId, now);

      res.json({ profile });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
