import { Router } from 'express';
import {
  cancelOrderForUser,
  getOrderForUser,
  getUsualOrderForUser,
  listOrdersForUser,
  placeOrderForUser,
  previewOrderForUser,
} from '@twiggy/core';
import {
  CancelOrderInputSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
} from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';

export function createOrdersRouter(ctx: AppContext): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(ctx);
  const requireAuthOrQuery = createAuthMiddleware(ctx, { allowQueryToken: true });

  router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const orders = await listOrdersForUser(ctx.repo, req.auth!.userId, ctx.clock.now());
      res.json({ orders });
    } catch (err) {
      next(err);
    }
  });

  router.get('/usual', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const usual = await getUsualOrderForUser(ctx.repo, req.auth!.userId);
      res.json({ usual });
    } catch (err) {
      next(err);
    }
  });

  router.post('/preview', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = PreviewOrderInputSchema.parse(req.body ?? {});
      const preview = await previewOrderForUser(ctx.repo, req.auth!.userId, input, ctx.clock.now());
      res.json(preview);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = PlaceOrderInputSchema.parse(req.body);
      const order = await placeOrderForUser(
        ctx.repo,
        req.auth!.userId,
        input,
        ctx.clock.now(),
        ctx.config.lifecycleTimings,
      );
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const order = await getOrderForUser(ctx.repo, req.auth!.userId, req.params.id, ctx.clock.now());
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/cancel', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = CancelOrderInputSchema.parse(req.body ?? {});
      const order = await cancelOrderForUser(
        ctx.repo,
        req.auth!.userId,
        req.params.id,
        input.reason,
        ctx.clock.now(),
      );
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  // G3: Live order status pushed over Server-Sent Events
  router.get('/:id/stream', requireAuthOrQuery, async (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = req.params.id;
      const userId = req.auth!.userId;
      // Verify ownership before starting SSE stream
      let current = await getOrderForUser(ctx.repo, userId, orderId, ctx.clock.now());

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const send = () => {
        res.write(`event: order\ndata: ${JSON.stringify({ order: current })}\n\n`);
      };

      send();
      if (current.status === 'DELIVERED' || current.status === 'CANCELLED') {
        res.end();
        return;
      }

      const interval = setInterval(async () => {
        try {
          const nextOrder = await getOrderForUser(ctx.repo, userId, orderId, ctx.clock.now());
          if (nextOrder.status !== current.status || nextOrder.cancelledAt !== current.cancelledAt) {
            current = nextOrder;
            send();
          } else {
            res.write(`: heartbeat\n\n`);
          }
          if (current.status === 'DELIVERED' || current.status === 'CANCELLED') {
            clearInterval(interval);
            res.end();
          }
        } catch {
          clearInterval(interval);
          res.end();
        }
      }, 2000);

      req.on('close', () => {
        clearInterval(interval);
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
