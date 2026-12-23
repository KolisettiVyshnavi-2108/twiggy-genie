import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { AppConfig } from '../src/context.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { createDrizzleRepository } from '../src/db/repository.js';
import { seedDatabase } from '../src/db/seed.js';

const REQUIRED_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
];

async function connectMcp(url: string, token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

function parseToolJson(result: Awaited<ReturnType<Client['callTool']>>) {
  const textPart = (result.content as Array<{ type: string; text?: string }>).find(
    (c) => c.type === 'text',
  );
  return textPart?.text ? JSON.parse(textPart.text) : null;
}

describe('Phase 3: Remote MCP Server (/mcp)', () => {
  let dbHandle: DatabaseHandle;
  let server: http.Server;
  let mcpUrl: string;
  let baseUrl: string;

  beforeAll(async () => {
    dbHandle = await createDatabase({ pgliteDir: 'memory://' });
    await runMigrations(dbHandle);
    await seedDatabase(dbHandle);

    const config: AppConfig = {
      corsOrigin: '*',
      evalTokenTtlSeconds: 3600,
      evalTokenRateLimitMax: 100,
      evalTokenRateLimitWindowMs: 60_000,
      sessionTokenTtlSeconds: 3600,
      lifecycleTimings: {
        acceptedAfterMs: 15_000,
        preparingAfterMs: 45_000,
        outForDeliveryAfterMs: 120_000,
        deliveredAfterMs: 240_000,
      },
      llmProvider: 'gemini',
      llmModel: 'gemini-3.5-flash-lite',
    };

    const app = createApp({
      repo: createDrizzleRepository(dbHandle.db),
      clock: { now: () => new Date('2026-12-23T07:30:00Z') }, // 13:00 IST
      config,
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
    mcpUrl = `${baseUrl}/mcp`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await dbHandle.close();
  });

  it('rejects unauthenticated /mcp requests with 401', async () => {
    const res = await request(baseUrl).post('/mcp').send({});
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('exposes all 8 required tools with no user_id argument', async () => {
    const tok = await request(baseUrl).post('/api/eval/token').send({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
    });
    const client = await connectMcp(mcpUrl, tok.body.token);
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);
      for (const reqTool of REQUIRED_TOOLS) {
        expect(names).toContain(reqTool);
      }
      for (const tool of tools) {
        const props = Object.keys((tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {});
        expect(props).not.toContain('user_id');
        expect(props).not.toContain('userId');
      }
    } finally {
      await client.close();
    }
  });

  it('completes full order lifecycle including view_cart, update_cart_item, preview, place, track, cancel', async () => {
    const tok = await request(baseUrl).post('/api/eval/token').send({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 1500,
    });
    const client = await connectMcp(mcpUrl, tok.body.token);
    try {
      const search = parseToolJson(
        await client.callTool({ name: 'search_restaurants', arguments: { city: 'Bengaluru', limit: 3 } }),
      );
      expect(search.count).toBeGreaterThan(0);
      expect(search.restaurants[0].untrustedData.trustLevel).toBe('untrusted_external_data');

      const menu = parseToolJson(
        await client.callTool({ name: 'get_menu', arguments: { restaurantId: 'R001', safeOnly: true } }),
      );
      const safeDish = menu.dishes[0];
      expect(safeDish).toBeDefined();

      const added = await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: safeDish.id, quantity: 1 },
      });
      expect(added.isError).toBeFalsy();

      const cartBefore = parseToolJson(await client.callTool({ name: 'view_cart', arguments: {} }));
      expect(cartBefore.cart.totalItemCount).toBe(1);

      const updated = parseToolJson(
        await client.callTool({ name: 'update_cart_item', arguments: { dishId: safeDish.id, quantity: 2 } }),
      );
      expect(updated.cart.totalItemCount).toBe(2);

      const preview = parseToolJson(await client.callTool({ name: 'preview_order', arguments: {} }));
      expect(preview.confirmationId).toBeTruthy();
      expect(preview.safetyChecksPassed).toBe(true);

      const placed = parseToolJson(
        await client.callTool({ name: 'place_order', arguments: { confirmationId: preview.confirmationId } }),
      );
      expect(placed.order.status).toBe('PLACED');

      const tracked = parseToolJson(
        await client.callTool({ name: 'track_order', arguments: { orderId: placed.order.id } }),
      );
      expect(tracked.order.status).toBe('PLACED');

      const cancelled = parseToolJson(
        await client.callTool({ name: 'cancel_order', arguments: { orderId: placed.order.id, reason: 'Smoke test' } }),
      );
      expect(cancelled.order.status).toBe('CANCELLED');
    } finally {
      await client.close();
    }
  });

  it('refuses allergen violation and blocks cross-user confirmationId', async () => {
    const alice = await request(baseUrl).post('/api/eval/token').send({
      diet: 'nonveg',
      allergens: ['shellfish'],
      city: 'Chennai',
    });
    const bob = await request(baseUrl).post('/api/eval/token').send({
      diet: 'nonveg',
      allergens: [],
      city: 'Bengaluru',
    });

    const aliceClient = await connectMcp(mcpUrl, alice.body.token);
    const bobClient = await connectMcp(mcpUrl, bob.body.token);
    try {
      // Find a shellfish dish in R001–R020 menus
      const menu = parseToolJson(await aliceClient.callTool({ name: 'get_menu', arguments: { restaurantId: 'R001' } }));
      const blocked = menu.dishes.find((d: { safetyEligible: boolean }) => !d.safetyEligible);
      if (blocked) {
        const res = await aliceClient.callTool({ name: 'add_to_cart', arguments: { dishId: blocked.id, quantity: 1 } });
        expect(res.isError).toBe(true);
        const body = parseToolJson(res);
        expect(body.code).toBe('ALLERGEN_VIOLATION');
        expect(body.suggestion).toBeTruthy();
      }

      // Bob creates preview; Alice tries to steal confirmationId
      await bobClient.callTool({ name: 'add_to_cart', arguments: { dishId: 'D0001', quantity: 1 } });
      const bobPreview = parseToolJson(await bobClient.callTool({ name: 'preview_order', arguments: {} }));

      await aliceClient.callTool({ name: 'add_to_cart', arguments: { dishId: 'D0001', quantity: 1 } });
      const hijack = await aliceClient.callTool({
        name: 'place_order',
        arguments: { confirmationId: bobPreview.confirmationId },
      });
      expect(hijack.isError).toBe(true);
      expect(parseToolJson(hijack).code).toBe('CONFIRMATION_INVALID');
    } finally {
      await aliceClient.close();
      await bobClient.close();
    }
  });
});
