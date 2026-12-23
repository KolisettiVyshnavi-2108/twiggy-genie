import { Router } from 'express';
import { AppError, normalizeAllergenList } from '@twiggy/core';
import { CITY_DEFAULT_COORDS, UpdateProfileInputSchema } from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

export function createProfileRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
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

  router.put('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = UpdateProfileInputSchema.parse(req.body);
      const existing = await ctx.repo.getProfile(req.auth!.userId);
      if (!existing) {
        throw new AppError('NOT_FOUND', 'Profile not found.', 'Sign in again.', 404);
      }

      if (input.name !== undefined) {
        await ctx.repo.updateUserName(req.auth!.userId, input.name);
      }

      const cityChanged = input.city !== undefined && input.city !== existing.city;
      const cityDefaults = input.city ? CITY_DEFAULT_COORDS[input.city] : null;

      let nextBudgetPaise = existing.defaultBudgetPaise;
      if (input.defaultBudgetPaise !== undefined) {
        nextBudgetPaise = input.defaultBudgetPaise;
      } else if (input.defaultBudget !== undefined) {
        nextBudgetPaise = input.defaultBudget === null ? null : Math.round(input.defaultBudget * 100);
      }

      const updated = await ctx.repo.upsertProfile({
        userId: req.auth!.userId,
        city: input.city ?? existing.city,
        addressLine:
          input.addressLine ?? (cityChanged && cityDefaults ? cityDefaults.addressLine : existing.addressLine),
        lat: input.lat ?? (cityChanged && cityDefaults ? cityDefaults.lat : existing.lat),
        lng: input.lng ?? (cityChanged && cityDefaults ? cityDefaults.lng : existing.lng),
        diet: input.diet ?? existing.diet,
        allergens:
          input.allergens !== undefined
            ? normalizeAllergenList(input.allergens)
            : existing.allergens,
        defaultBudgetPaise: nextBudgetPaise,
        updatedAt: ctx.clock.now(),
      });

      res.json({ profile: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
