# Twiggy Genie — Architecture

This document explains the key design choices in simple words as each phase is built.

> **Note:** `docs/BRIEF.md` was not present in the repository when Phases 1–2 were built. Every rule from `AGENTS.md` and `data/twiggy_genie_v1/README.md` is implemented directly. Once `docs/BRIEF.md` is added, any brief-specific adjustments (such as exact MCP tool names or cancellation timing windows) will be reconciled here.

## Monorepo layout
- `packages/shared`: zod schemas, constants, and structured error types (`{ code, message, suggestion }`). No runtime logic.
- `packages/core`: **single source of truth** for all business rules and guardrails. REST, MCP, and Genie all call into `packages/core` — none of them duplicate or bypass checks.
- `apps/api`: Express Commerce API (and `/mcp` server in Phase 3, Genie streaming endpoint in Phase 4).
- `apps/web`: Next.js frontend (Phase 4).

## Money in integer paise
Prices from the dataset (integer rupees) are converted to integer paise (`price * 100`) during seeding. All subtotals, delivery fees (₹40 = `4000` paise), taxes (5% GST rounded to the nearest paisa), and totals are computed strictly on the server with integers to avoid floating-point rounding bugs.

## Database choice & local testing
- The schema uses Drizzle `pg-core` (`apps/api/src/db/schema.ts`) and standard Postgres SQL (`0001_init.sql`).
- When `DATABASE_URL` is set, the API connects to Postgres/Neon via `pg`.
- When `DATABASE_URL` is unset, it automatically runs on embedded PostgreSQL (`@electric-sql/pglite`), giving real Postgres SQL, constraints, and transactions with zero local setup.

## Fail-closed safety checks
- `allergens`, `vegType`, and `jainFriendly` are nullable in the database on purpose. If any dish has missing, malformed, or unrecognized safety data, `packages/core/src/guardrails.ts` refuses it with `MISSING_SAFETY_DATA`.
- Diet and allergen checks run in **all three** places: `add_to_cart`, `preview_order`, and `place_order` — so even if a user's profile or a dish changes between steps, an unsafe order cannot slip through.
- All four diets are supported everywhere: `veg`, `jain`, `eggetarian`, and `nonveg`.
- Allergen aliases (`peanuts` → `peanut`, `prawns` → `shellfish`, `milk` → `dairy`, `cashews` → `tree_nut`, etc.) are normalized before matching, and any extra allergens stated in chat are unioned with the user's profile allergens (never replacing them).

## Atomic confirmation flow & ₹2,000 check
- `preview_order` creates a single-use `order_confirmations` row bound to:
  1. the authenticated `userId`,
  2. a SHA-256 hash of the canonical cart snapshot (items, quantities, server prices, totals, delivery address + coordinates, and diet/allergens), and
  3. a 10-minute expiry window.
- `place_order` executes inside **one database transaction**: it checks ownership, expiry, restaurant-open status, dish safety, cart hash equality, and the ₹2,000 rule (`totalPaise > 200_000` requires `highValueConfirmed: true`), then consumes the confirmation ID with an atomic conditional `UPDATE ... WHERE consumed_at IS NULL AND expires_at > now()`.
- If two `place_order` calls race in parallel, only one succeeds.

## Opening hours in `Asia/Kolkata`
A restaurant is open only if `is_open === true` **and** the current IST minute-of-day falls inside `open_hours`. Overnight ranges such as `18:00-02:00` wrap around midnight properly (`current >= start || current < end`).

## Restart-safe order status simulator
No background timers or in-memory state are used for order progression. When an order is placed, all milestone timestamps (`placedAt`, `acceptedAt`, `preparingAt`, `outForDeliveryAt`, `deliveredAt`) are persisted in Postgres. Reading an order derives its current status by comparing `now()` to those timestamps, so status stays accurate across server restarts. Cancellation is allowed only in `PLACED` or `ACCEPTED`.

## Untrusted restaurant text
Restaurant descriptions (which contain prompt injections in 8 dataset rows) are sanitized to strip control/zero-width characters, length-capped, and returned under explicitly named data fields (`untrustedDescription`). They are never executed as rules or used to modify prices, addresses, or confirmation requirements.

## Remote MCP server (`/mcp`)
- Built with the official `@modelcontextprotocol/sdk` (`v1.32.3`) using `StreamableHTTPServerTransport` in **stateless mode** (`sessionIdGenerator: undefined`).
- Every HTTP request requires a valid `Authorization: Bearer <token>` header (missing/invalid/expired/revoked returns HTTP `401` with `{ code: 'UNAUTHORIZED', ... }`).
- A fresh `McpServer` + transport is instantiated per request, scoped strictly to the verified `userId` from the token, and closed on `res.on('close')`. This prevents cross-user state leakage and scales horizontally without sticky sessions.
- All 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `update_cart_item`, `preview_order`, `place_order`, `track_order`, `cancel_order`) delegate directly to `packages/core`, declare both Zod `inputSchema` and `outputSchema`, never accept `user_id` as an argument, and return structured `{ code, message, suggestion }` errors with `isError: true`.
- Untrusted restaurant descriptions are returned exclusively inside `untrustedData: { description, trustLevel: 'untrusted_external_data' }` and are never placed in tool descriptions.

## Genie Agent & Confirmation Gate (Phase 4)
- `/api/genie/chat` connects to the server's own `/mcp` endpoint using the official MCP client authenticated with the user's Bearer token, so Genie has **no backdoor** to mutate carts or place orders outside MCP.
- `apps/api/src/genie/gate.ts` enforces Rules 7 & 8 **in code**, not just in prompts:
  - `place_order` is literally omitted from the tool list passed to the LLM unless a `preview_order` succeeded in an earlier turn, no cart change occurred since, and the current user message clearly affirms.
  - Any cart change via MCP (`add_to_cart`, `update_cart_item`) or REST (`/api/cart/*`) immediately voids pending previews.
  - For totals strictly above ₹2,000, the first affirmation records `firstConfirmAtTurn`, and `place_order` is unlocked only on a **second** later affirming turn (with `highValueConfirmed: true` pinned by the server).
- Live order tracking streams over Server-Sent Events (`GET /api/orders/:id/stream`), accepting Bearer auth or `?token=` for browser `EventSource`.

## Eval Runner (Phase 5)
- `scripts/eval.ts` (`pnpm eval`) runs all 40 intents end-to-end with a fresh user per intent via `POST /api/eval/token`, scripted follow-up confirmations (including the second confirmation above ₹2,000), and grades strictly from database state + tool traces rather than model self-reports.
- Retries rate-limited calls with exponential backoff, separates infrastructure errors from agent failures, logs raw JSONL traces to `eval-results/`, and reports latency (median/p95), avg tool calls, and estimated cost from real token usage.

## Durable Confirmation Gate (`genie_states`) & Eval Fixes
- Added the `genie_states` table in Postgres so Rule 7 & Rule 8 confirmation state survives server restarts and multi-replica deployments.
- Failed/retried LLM turns never commit `firstConfirmAtTurn` (and roll back `currentTurn` when no tool mutated state), preventing a retried `"yes"` after a transient 503/429 from masquerading as a second confirmation on orders above ₹2,000.
- `preview_order` description and Genie system prompt explicitly instruct passing `budgetLimitPaise` whenever a user states a budget limit, because final totals include ₹40 delivery fee + 5% GST.
