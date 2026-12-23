import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Router } from 'express';
import type { AppContext } from '../context.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';
import { registerTwiggyTools } from './tools.js';

export function createMcpRouter(ctx: AppContext): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(ctx);

  /**
   * Stateless Streamable HTTP MCP endpoint at /mcp.
   * Fresh McpServer + transport per request scoped strictly to verified userId.
   */
  router.post('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.auth!.userId;
    const server = new McpServer({
      name: 'twiggy-genie-mcp',
      version: '1.0.0',
    });
    registerTwiggyTools(server, ctx, userId);

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      // Express req uses our custom `auth` payload instead of MCP OAuth AuthInfo;
      // userId is already verified and captured by registerTwiggyTools above.
      await transport.handleRequest(
        req as unknown as Parameters<typeof transport.handleRequest>[0],
        res,
        req.body,
      );
    } catch (err) {
      console.error('[MCP Error]', err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal MCP server error' },
          id: null,
        });
      }
    }
  });

  // Stateless mode does not keep server-initiated SSE sessions open on GET/DELETE /mcp
  router.get('/', requireAuth, (_req, res) => {
    res.status(405).json({
      code: 'VALIDATION_ERROR',
      message: 'Method Not Allowed. This MCP endpoint operates in stateless Streamable HTTP mode (POST /mcp).',
      suggestion: 'Connect with a Streamable HTTP MCP client sending POST requests with Authorization: Bearer <token>.',
    });
  });

  router.delete('/', requireAuth, (_req, res) => {
    res.status(405).json({
      code: 'VALIDATION_ERROR',
      message: 'Method Not Allowed in stateless MCP mode.',
      suggestion: 'No session teardown is required.',
    });
  });

  return router;
}
