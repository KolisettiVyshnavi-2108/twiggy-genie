import cors from 'cors';
import express, { type Express } from 'express';
import type { AppContext } from './context.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/auth.js';
import { createCartRouter } from './routes/cart.js';
import { createCatalogRouter } from './routes/catalog.js';
import { createEvalRouter } from './routes/eval.js';
import { GenieStateStore } from './genie/gate.js';
import { createGenieRouter } from './genie/router.js';
import { createMcpRouter } from './mcp/server.js';
import { createOrdersRouter } from './routes/orders.js';
import { createProfileRouter } from './routes/profile.js';

export function createApp(ctx: AppContext): Express {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigin = process.env.CORS_ORIGIN;
  app.use(
    cors({
      origin: allowedOrigin ? allowedOrigin.split(',').map((s) => s.trim()) : true,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'twiggy-api', timeIst: ctx.clock.now().toISOString() });
  });

  app.use('/api/auth', createAuthRouter(ctx));
  app.use('/api/profile', createProfileRouter(ctx));
  app.use('/api/eval', createEvalRouter(ctx));
  app.use('/api', createCatalogRouter(ctx));
  const genieStates = ctx.genieStates ?? new GenieStateStore();
  ctx.genieStates = genieStates;

  app.use('/api/cart', createCartRouter(ctx));
  app.use('/api/orders', createOrdersRouter(ctx));
  app.use('/api/genie', createGenieRouter(ctx, genieStates));
  app.use('/mcp', createMcpRouter(ctx));

  app.use((_req, res) => {
    res.status(404).json({
      code: 'NOT_FOUND',
      message: 'Endpoint not found.',
      suggestion: 'Check the URL path and HTTP method.',
    });
  });

  app.use(errorHandler);
  return app;
}
