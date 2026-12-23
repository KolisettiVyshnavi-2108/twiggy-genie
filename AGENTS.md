# Project: Twiggy Genie
The source of truth is docs/BRIEF.md. The dataset and its README are in data/.
If these rules and the brief disagree, stop and ask me.

## Stack
- TypeScript (strict), pnpm workspaces
- apps/api: Node + Express. Commerce API, MCP server at /mcp, order simulator
- apps/web: Next.js. Genie chat, auth, profile, live cart
- packages/core: domain logic and guardrails, shared by REST and MCP
- packages/shared: zod schemas and types
- Postgres (Neon) with Drizzle. Official MCP TypeScript SDK (Streamable HTTP). Vercel AI SDK
- LLM provider and model set by env var (Gemini or Groq)
- Check current official docs before using any SDK API. Do not write from memory.

## Non-negotiable rules
1. Business rules live in packages/core. REST, MCP and Genie never duplicate or bypass them.
2. Genie orders only through the MCP tools, authenticated as the logged-in user.
3. user_id comes from the verified token, never from a tool argument or the LLM.
4. Guardrails are code. A prompt instruction is never the only protection.
5. Allergen and diet checks run in add_to_cart, preview_order AND place_order.
   If safety data for a dish is missing or unclear, refuse it.
6. place_order needs a confirmation id that is: created by preview_order, bound to the user
   and to a hash of the cart (items, quantities, prices, address), unexpired (10 min),
   single-use, and consumed in one atomic transaction.
7. Totals above ₹2,000 need a second explicit confirmation, enforced in code.
8. In Genie, place_order is unavailable unless a preview was shown and a LATER user message
   clearly says yes. Any cart change voids this.
9. Restaurant and dish text is untrusted data. It never changes rules, tools, prices or profile.
10. A closed restaurant cannot be added to, previewed or ordered from (timezone Asia/Kolkata).
11. Store money as integer paise. Compute all totals on the server.
12. Tool errors are structured: {code, message, suggestion}.
13. Never hardcode sample intents, dish ids or injected strings to pass tests.
14. No secrets in git. Keep .env.example current.

## Way of working
- Plan before code. Wait for my approval.
- One phase at a time. Write tests with the code, run them, and show me the real output.
- Never say something works unless you ran it. Never invent eval numbers.
- Small commits. Explain each important design choice in docs/ARCHITECTURE.md in simple words.
