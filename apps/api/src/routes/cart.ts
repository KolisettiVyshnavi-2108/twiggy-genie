import { Router } from 'express';
import {
  addItemToCart,
  buildCartView,
  clearCartForUser,
  updateCartItemQuantity,
} from '@twiggy/core';
import { AddToCartInputSchema, UpdateCartItemInputSchema } from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';

export function createCartRouter(ctx: AppContext): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(ctx);

  router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const cart = await buildCartView(ctx.repo, req.auth!.userId, ctx.clock.now());
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.post('/items', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = AddToCartInputSchema.parse(req.body);
      const result = await addItemToCart(ctx.repo, req.auth!.userId, input, ctx.clock.now());
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/items/:dishId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = UpdateCartItemInputSchema.parse(req.body);
      const cart = await updateCartItemQuantity(
        ctx.repo,
        req.auth!.userId,
        req.params.dishId,
        input.quantity,
        input.extraAllergens,
        ctx.clock.now(),
      );
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const cart = await clearCartForUser(ctx.repo, req.auth!.userId, ctx.clock.now());
      res.json({ cart });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
