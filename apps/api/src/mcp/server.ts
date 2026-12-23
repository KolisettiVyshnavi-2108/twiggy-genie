import { Router } from 'express';
import type { IncomingMessage } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { AppContext } from '../context.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { registerTwiggyTools } from './tools.js';

export function createMcpServerForUser(ctx: AppContext, userId: string): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie',
    version: '0.1.0',
  });
  registerTwiggyTools(server, ctx, userId);
  return server;
}

/**
 * Stateless Streamable HTTP MCP endpoint mounted at `/mcp`.
 * Every request is authenticated with a per-user Bearer token, spins up an isolated
 * McpServer + transport scoped to that verified userId, and cleans up on close.
 */
export function createMcpRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  router.post('/', async (req: AuthenticatedRequest, res) => {
    const authContext = req.auth!;
    const server = createMcpServerForUser(ctx, authContext.userId);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      const mcpReq = req as unknown as IncomingMessage & { auth?: AuthInfo };
      mcpReq.auth = {
        token: authContext.tokenHash,
        clientId: authContext.userId,
        scopes: [authContext.kind],
      };
      await transport.handleRequest(mcpReq, res, req.body);
    } catch (err) {
      console.error('[mcp error]', err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal MCP server error',
          },
          id: null,
        });
      }
    }
  });

  router.get('/', (_req, res) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed in stateless MCP mode. Use POST /mcp.',
      },
      id: null,
    });
  });

  router.delete('/', (_req, res) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed in stateless MCP mode.',
      },
      id: null,
    });
  });

  return router;
}
