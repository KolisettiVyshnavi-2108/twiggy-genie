import { Router } from 'express';
import {
  cancelOrderForUser,
  getOrderForUser,
  getUsualSuggestions,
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
import {
  requireAuth,
  requireAuthOrQueryToken,
  type AuthenticatedRequest,
} from '../middleware/auth.js';

export function createOrdersRouter(ctx: AppContext): Router {
  const router = Router();

  /**
   * SSE live order tracking stream. Supports Bearer header or `?token=` query param
   * for browser EventSource compatibility, always scoped strictly to the verified user.
   */
  router.get('/:id/stream', requireAuthOrQueryToken(ctx), async (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = String(req.params.id);
      const initial = await getOrderForUser(ctx.repo, req.auth!.userId, orderId, ctx.clock.now());

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      let lastStatus = initial.status;
      const sendEvent = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      sendEvent('status', { order: initial });

      if (initial.status === 'DELIVERED' || initial.status === 'CANCELLED') {
        res.end();
        return;
      }

      const interval = setInterval(async () => {
        try {
          const latest = await getOrderForUser(
            ctx.repo,
            req.auth!.userId,
            orderId,
            ctx.clock.now(),
          );
          if (latest.status !== lastStatus) {
            lastStatus = latest.status;
            sendEvent('status', { order: latest });
          } else {
            res.write(': keepalive\n\n');
          }
          if (latest.status === 'DELIVERED' || latest.status === 'CANCELLED') {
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

  router.use(requireAuth(ctx));

  router.post('/preview', async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = PreviewOrderInputSchema.parse(req.body ?? {});
      const preview = await previewOrderForUser(ctx.repo, req.auth!.userId, input, ctx.clock.now());
      res.json(preview);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req: AuthenticatedRequest, res, next) => {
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

  router.get('/usual', async (req: AuthenticatedRequest, res, next) => {
    try {
      const suggestions = await getUsualSuggestions(ctx.repo, req.auth!.userId);
      res.json({ suggestions });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const orders = await listOrdersForUser(ctx.repo, req.auth!.userId, ctx.clock.now());
      res.json({ orders });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = String(req.params.id);
      const order = await getOrderForUser(ctx.repo, req.auth!.userId, orderId, ctx.clock.now());
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/cancel', async (req: AuthenticatedRequest, res, next) => {
    try {
      const orderId = String(req.params.id);
      const input = CancelOrderInputSchema.parse(req.body ?? {});
      const order = await cancelOrderForUser(
        ctx.repo,
        req.auth!.userId,
        orderId,
        input.reason,
        ctx.clock.now(),
      );
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
