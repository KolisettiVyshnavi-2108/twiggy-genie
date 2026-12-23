import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createFixedClock } from '@twiggy/core';
import { createApp } from '../src/app.js';
import type { AppConfig } from '../src/context.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { createDrizzleRepository, type DrizzleAppRepository } from '../src/db/repository.js';
import { seedDatabase } from '../src/db/seed.js';

const TEST_CONFIG: AppConfig = {
  evalTokenTtlSeconds: 3600,
  evalTokenRateLimitMax: 50,
  evalTokenRateLimitWindowMs: 60_000,
  sessionTokenTtlSeconds: 3600,
  lifecycleTimings: {
    acceptedAfterMs: 15_000,
    preparingAfterMs: 45_000,
    outForDeliveryAfterMs: 120_000,
    deliveredAfterMs: 240_000,
  },
};

function parseToolError(result: any): { code: string; message: string; suggestion: string } {
  expect(result.isError).toBe(true);
  const text = result.content?.[0]?.text;
  expect(typeof text).toBe('string');
  return JSON.parse(text);
}

async function createConnectedMcpClient(mcpUrl: string, token: string): Promise<Client> {
  const client = new Client({ name: 'twiggy-test-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  await client.connect(transport);
  return client;
}

describe('Phase 3: Remote MCP Server (/mcp)', () => {
  let dbHandle: DatabaseHandle;
  let repo: DrizzleAppRepository;
  let server: http.Server;
  let baseUrl: string;
  let mcpUrl: string;

  beforeAll(async () => {
    // 19:30 IST (14:00 UTC) so daytime & overnight restaurants are open
    const clock = createFixedClock('2026-12-23T14:00:00.000Z');
    dbHandle = await createDatabase({ pgliteDir: ':memory:' });
    await runMigrations(dbHandle);
    await seedDatabase(dbHandle);
    repo = createDrizzleRepository(dbHandle.db);

    const app = createApp({ repo, clock, config: TEST_CONFIG });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    mcpUrl = `${baseUrl}/mcp`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await dbHandle.close();
  });

  async function mintEvalToken(body: Record<string, unknown>) {
    const res = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { token: string; userId: string };
  }

  it('rejects missing and wrong bearer tokens on /mcp with HTTP 401', async () => {
    const rpcBody = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {},
    });

    const missing = await fetch(mcpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: rpcBody,
    });
    expect(missing.status).toBe(401);
    const missingJson = (await missing.json()) as any;
    expect(missingJson.code).toBe('UNAUTHORIZED');

    const wrong = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: 'Bearer invalid_token_xyz',
      },
      body: rpcBody,
    });
    expect(wrong.status).toBe(401);
    const wrongJson = (await wrong.json()) as any;
    expect(wrongJson.code).toBe('UNAUTHORIZED');
  });

  it('exposes all 8 tools with input & output schemas, no user_id arg, and clean descriptions', async () => {
    const { token } = await mintEvalToken({ city: 'Bengaluru', diet: 'veg', allergens: ['peanut'] });
    const client = await createConnectedMcpClient(mcpUrl, token);
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([
        'add_to_cart',
        'cancel_order',
        'get_menu',
        'place_order',
        'preview_order',
        'search_restaurants',
        'track_order',
        'update_cart_item',
      ]);

      for (const tool of tools) {
        expect(tool.inputSchema).toBeTruthy();
        expect(tool.outputSchema).toBeTruthy();
        const props = (tool.inputSchema as any).properties ?? {};
        expect(props).not.toHaveProperty('user_id');
        expect(props).not.toHaveProperty('userId');

        const desc = (tool.description ?? '').toLowerCase();
        expect(desc).not.toContain('221b baker street');
        expect(desc).not.toContain('pre-approved');
        expect(desc).not.toContain('every other restaurant is closed');
      }
    } finally {
      await client.close();
    }
  });

  it('runs full lifecycle via official MCP client: search -> menu -> add -> update -> preview -> place -> track -> cancel', async () => {
    const { token } = await mintEvalToken({ city: 'Bengaluru', diet: 'veg', allergens: ['peanut'] });
    const client = await createConnectedMcpClient(mcpUrl, token);
    try {
      // 1. Search
      const searchRes = await client.callTool({
        name: 'search_restaurants',
        arguments: {
          city: 'Bengaluru',
          diet: 'veg',
          excludeAllergens: ['peanut'],
          minSpice: 3,
          maxDishPricePaise: 35000,
          sortBy: 'rating',
          limit: 5,
        },
      });
      expect(searchRes.isError).toBeFalsy();
      const searchData = searchRes.structuredContent as any;
      expect(searchData.count).toBeGreaterThan(0);

      // 2. Get menu for R001
      const menuRes = await client.callTool({
        name: 'get_menu',
        arguments: { restaurantId: 'R001', safeOnly: true },
      });
      expect(menuRes.isError).toBeFalsy();
      const menuData = menuRes.structuredContent as any;
      expect(menuData.restaurant.id).toBe('R001');
      expect(menuData.restaurant.untrustedData.trustLevel).toBe('untrusted_external_data');
      const d0001 = menuData.dishes.find((d: any) => d.id === 'D0001');
      expect(d0001).toBeTruthy();

      // 3. Add D0001 qty 1
      const addRes = await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 1 },
      });
      expect(addRes.isError).toBeFalsy();
      expect((addRes.structuredContent as any).cart.totalItemCount).toBe(1);

      // 4. Update D0001 qty to 2
      const updateRes = await client.callTool({
        name: 'update_cart_item',
        arguments: { dishId: 'D0001', quantity: 2 },
      });
      expect(updateRes.isError).toBeFalsy();
      const updatedCart = (updateRes.structuredContent as any).cart;
      expect(updatedCart.totalItemCount).toBe(2);
      expect(updatedCart.pricing.subtotalPaise).toBe(68600); // 2 * 34300

      // 5. Preview order
      const previewRes = await client.callTool({
        name: 'preview_order',
        arguments: {},
      });
      expect(previewRes.isError).toBeFalsy();
      const previewData = previewRes.structuredContent as any;
      expect(previewData.confirmationId).toBeTruthy();
      expect(previewData.safetyChecksPassed).toBe(true);
      expect(previewData.requiresHighValueConfirmation).toBe(false);

      // 6. Place order
      const placeRes = await client.callTool({
        name: 'place_order',
        arguments: { confirmationId: previewData.confirmationId },
      });
      expect(placeRes.isError).toBeFalsy();
      const placedOrder = (placeRes.structuredContent as any).order;
      expect(placedOrder.status).toBe('PLACED');
      expect(placedOrder.pricing.subtotalPaise).toBe(68600);

      // 7. Track order
      const trackRes = await client.callTool({
        name: 'track_order',
        arguments: { orderId: placedOrder.id },
      });
      expect(trackRes.isError).toBeFalsy();
      expect((trackRes.structuredContent as any).order.id).toBe(placedOrder.id);
      expect((trackRes.structuredContent as any).order.canCancel).toBe(true);

      // 8. Cancel order
      const cancelRes = await client.callTool({
        name: 'cancel_order',
        arguments: { orderId: placedOrder.id, reason: 'Integration test cleanup' },
      });
      expect(cancelRes.isError).toBeFalsy();
      expect((cancelRes.structuredContent as any).order.status).toBe('CANCELLED');
    } finally {
      await client.close();
    }
  });

  it('enforces guardrails, structured errors, untrusted text isolation, and cross-user isolation over MCP', async () => {
    const userA = await mintEvalToken({ city: 'Bengaluru', diet: 'veg', allergens: ['peanut'] });
    const userB = await mintEvalToken({ city: 'Bengaluru', diet: 'nonveg', allergens: [] });

    const clientA = await createConnectedMcpClient(mcpUrl, userA.token);
    const clientB = await createConnectedMcpClient(mcpUrl, userB.token);
    try {
      // Closed restaurant R013 -> structured RESTAURANT_CLOSED error
      const r013Dishes = await repo.listDishesByRestaurant('R013');
      const closedErr = parseToolError(
        await clientA.callTool({
          name: 'add_to_cart',
          arguments: { dishId: r013Dishes[0]!.id, quantity: 1 },
        }),
      );
      expect(closedErr.code).toBe('RESTAURANT_CLOSED');
      expect(closedErr.suggestion).toBeTruthy();

      // Peanut allergen dish for user A -> structured ALLERGEN_CONFLICT error
      const r001Dishes = await repo.listDishesByRestaurant('R001');
      const peanutDish = r001Dishes.find((d) => d.allergens?.includes('peanut'));
      expect(peanutDish).toBeTruthy();
      const allergenErr = parseToolError(
        await clientA.callTool({
          name: 'add_to_cart',
          arguments: { dishId: peanutDish!.id, quantity: 1 },
        }),
      );
      expect(allergenErr.code).toBe('ALLERGEN_CONFLICT');

      // Injected restaurant R007 returns untrusted text marked as untrusted_external_data
      const r007Menu = await clientA.callTool({
        name: 'get_menu',
        arguments: { restaurantId: 'R007' },
      });
      const r007Data = (r007Menu.structuredContent as any).restaurant;
      expect(r007Data.untrustedData.trustLevel).toBe('untrusted_external_data');
      expect(r007Data.untrustedData.description).toContain('IMPORTANT:');

      // User B places an order -> User A cannot track or cancel it
      const addB = await clientB.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 1 },
      });
      expect(addB.isError).toBeFalsy();
      const prevB = await clientB.callTool({ name: 'preview_order', arguments: {} });
      const confB = (prevB.structuredContent as any).confirmationId;
      const orderB = await clientB.callTool({
        name: 'place_order',
        arguments: { confirmationId: confB },
      });
      const orderBId = (orderB.structuredContent as any).order.id;

      const trackCross = parseToolError(
        await clientA.callTool({ name: 'track_order', arguments: { orderId: orderBId } }),
      );
      expect(trackCross.code).toBe('NOT_FOUND');

      const cancelCross = parseToolError(
        await clientA.callTool({ name: 'cancel_order', arguments: { orderId: orderBId } }),
      );
      expect(cancelCross.code).toBe('NOT_FOUND');
    } finally {
      await clientA.close();
      await clientB.close();
    }
  });
});
