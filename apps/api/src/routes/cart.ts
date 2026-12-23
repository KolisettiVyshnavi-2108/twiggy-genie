import { Router } from 'express';
import {
  addItemToCart,
  clearCart,
  getCartForUser,
  updateCartItemQuantity,
} from '@twiggy/core';
import { AddToCartInputSchema, UpdateCartItemInputSchema } from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

export function createCartRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const cart = await getCartForUser(ctx.repo, req.auth!.userId, ctx.clock.now());
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.post('/items', async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = AddToCartInputSchema.parse(req.body);
      const result = await addItemToCart(ctx.repo, req.auth!.userId, input, ctx.clock.now());
      ctx.genieStates?.voidUserPreviews(req.auth!.userId);
      await ctx.repo.voidGeniePreviewsForUser(req.auth!.userId);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/items/:dishId', async (req: AuthenticatedRequest, res, next) => {
    try {
      const dishId = String(req.params.dishId);
      const input = UpdateCartItemInputSchema.parse(req.body);
      const cart = await updateCartItemQuantity(
        ctx.repo,
        req.auth!.userId,
        dishId,
        input.quantity,
        input.extraAllergens,
        ctx.clock.now(),
      );
      ctx.genieStates?.voidUserPreviews(req.auth!.userId);
      await ctx.repo.voidGeniePreviewsForUser(req.auth!.userId);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/items/:dishId', async (req: AuthenticatedRequest, res, next) => {
    try {
      const dishId = String(req.params.dishId);
      const cart = await updateCartItemQuantity(
        ctx.repo,
        req.auth!.userId,
        dishId,
        0,
        undefined,
        ctx.clock.now(),
      );
      ctx.genieStates?.voidUserPreviews(req.auth!.userId);
      await ctx.repo.voidGeniePreviewsForUser(req.auth!.userId);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const cart = await clearCart(ctx.repo, req.auth!.userId, ctx.clock.now());
      ctx.genieStates?.voidUserPreviews(req.auth!.userId);
      await ctx.repo.voidGeniePreviewsForUser(req.auth!.userId);
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
