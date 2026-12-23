import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const baseUrl = (process.env.DEPLOYED_API_URL ?? process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

async function main() {
  console.log(`Smoking MCP server at ${baseUrl}...`);
  const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 600 }),
  });
  if (!tokenRes.ok) {
    throw new Error(`POST /api/eval/token failed: ${tokenRes.status} ${await tokenRes.text()}`);
  }
  const { token } = (await tokenRes.json()) as { token: string };

  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'twiggy-smoke', version: '1.0.0' });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    console.log('Exposed tools:', names.join(', '));
    const required = [
      'search_restaurants',
      'get_menu',
      'add_to_cart',
      'view_cart',
      'preview_order',
      'place_order',
      'track_order',
      'cancel_order',
    ];
    for (const r of required) {
      if (!names.includes(r)) throw new Error(`Missing required MCP tool: ${r}`);
    }
    const cart = await client.callTool({ name: 'view_cart', arguments: {} });
    if (cart.isError) throw new Error('view_cart failed');
    const search = await client.callTool({
      name: 'search_restaurants',
      arguments: { city: 'Bengaluru', limit: 2 },
    });
    if (search.isError) throw new Error('search_restaurants failed');
    console.log('MCP smoke check PASSED!');
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
