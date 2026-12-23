import cors from 'cors';
import express, { type Express } from 'express';
import type { AppContext } from './context.js';
import { createGenieRouter } from './genie/router.js';
import { createMcpRouter } from './mcp/server.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/auth.js';
import { createCartRouter } from './routes/cart.js';
import { createCatalogRouter } from './routes/catalog.js';
import { createEvalRouter } from './routes/eval.js';
import { createOrdersRouter } from './routes/orders.js';
import { createProfileRouter } from './routes/profile.js';

export function createApp(ctx: AppContext): Express {
  const app = express();
  const allowedOrigins = ctx.config.corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (allowedOrigins.includes('http://localhost:3000') && !allowedOrigins.includes('http://127.0.0.1:3000')) {
    allowedOrigins.push('http://127.0.0.1:3000');
  }

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'twiggy-genie-api',
      timestamp: ctx.clock.now().toISOString(),
    });
  });

  app.use('/api/auth', createAuthRouter(ctx));
  app.use('/api/profile', createProfileRouter(ctx));
  app.use('/api/eval', createEvalRouter(ctx));
  app.use('/api', createCatalogRouter(ctx));
  app.use('/api/cart', createCartRouter(ctx));
  app.use('/api/orders', createOrdersRouter(ctx));
  app.use('/api/genie', createGenieRouter(ctx));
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
