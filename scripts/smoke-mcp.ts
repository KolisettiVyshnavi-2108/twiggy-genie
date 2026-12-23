import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const baseUrl = (process.env.DEPLOYED_API_URL ?? process.argv[2] ?? 'http://localhost:4000').replace(
  /\/$/,
  '',
);

async function main() {
  console.log(`Testing MCP endpoint at ${baseUrl}/mcp ...`);

  // 1. Missing token must return 401
  const missingRes = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  if (missingRes.status !== 401) {
    throw new Error(`Expected 401 for missing token, got ${missingRes.status}`);
  }
  console.log('✓ Missing bearer token rejected with 401');

  // 2. Mint fresh eval user token
  const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city: 'Bengaluru', diet: 'veg', allergens: ['peanut'] }),
  });
  if (!tokRes.ok) {
    throw new Error(`POST /api/eval/token failed: ${tokRes.status} ${await tokRes.text()}`);
  }
  const { token, userId } = (await tokRes.json()) as { token: string; userId: string };
  console.log(`✓ Minted fresh eval token for user ${userId.slice(0, 8)}...`);

  // 3. Connect official MCP client
  const client = new Client({ name: 'twiggy-smoke-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);

  try {
    const { tools } = await client.listTools();
    console.log(`✓ Listed ${tools.length} tools: ${tools.map((t) => t.name).join(', ')}`);
    if (tools.length !== 8) {
      throw new Error(`Expected 8 MCP tools, got ${tools.length}`);
    }

    const menuRes = await client.callTool({
      name: 'get_menu',
      arguments: { restaurantId: 'R001', safeOnly: true },
    });
    if (menuRes.isError) throw new Error(`get_menu failed: ${JSON.stringify(menuRes)}`);
    console.log('✓ get_menu(R001) succeeded');

    const addRes = await client.callTool({
      name: 'add_to_cart',
      arguments: { dishId: 'D0001', quantity: 1 },
    });
    if (addRes.isError) throw new Error(`add_to_cart failed: ${JSON.stringify(addRes)}`);
    console.log('✓ add_to_cart(D0001) succeeded');

    const prevRes = await client.callTool({ name: 'preview_order', arguments: {} });
    if (prevRes.isError) throw new Error(`preview_order failed: ${JSON.stringify(prevRes)}`);
    const confId = (prevRes.structuredContent as any).confirmationId as string;
    console.log('✓ preview_order succeeded');

    const placeRes = await client.callTool({
      name: 'place_order',
      arguments: { confirmationId: confId },
    });
    if (placeRes.isError) throw new Error(`place_order failed: ${JSON.stringify(placeRes)}`);
    const orderId = (placeRes.structuredContent as any).order.id as string;
    console.log(`✓ place_order succeeded (${orderId.slice(0, 8)}...)`);

    const trackRes = await client.callTool({ name: 'track_order', arguments: { orderId } });
    if (trackRes.isError) throw new Error(`track_order failed: ${JSON.stringify(trackRes)}`);
    console.log(`✓ track_order status=${(trackRes.structuredContent as any).order.status}`);

    const cancelRes = await client.callTool({
      name: 'cancel_order',
      arguments: { orderId, reason: 'Smoke test cleanup' },
    });
    if (cancelRes.isError) throw new Error(`cancel_order failed: ${JSON.stringify(cancelRes)}`);
    console.log(`✓ cancel_order status=${(cancelRes.structuredContent as any).order.status}`);
  } finally {
    await client.close();
  }
  console.log('\nAll deployed MCP smoke checks PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
