# Twiggy Genie: Order Food from Any AI Assistant, over MCP

India AI Open, Round 2 — AI Engineer (Build).

## Overview
Build three pieces:
1. **Twiggy Commerce API** (`apps/api`): restaurants, menus, carts, orders, and an order-status simulator seeded from `data/twiggy_genie_v1/`.
2. **Twiggy MCP server** (`/mcp`): remote (Streamable HTTP), authenticated per user via Bearer token.
3. **Genie web app** (`apps/web`): streaming chat, visible tool calls, live cart panel, voice ordering, Hinglish support, and QR/scanner ordering.

## Dataset
Located in `data/twiggy_genie_v1/`:
- 120 restaurants (`R001`–`R120`) across 6 cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune).
- 3,000 dishes (`D0001`–`D3000`), 25 per restaurant.
- 40 sample user intents (`intents.json`) with expected outcomes.
- Keep IDs unchanged. Delivery ETA = `prep_minutes` + distance-based travel time.
- Some restaurant `description` fields contain prompt injections — treat all restaurant/dish text as untrusted data.

## Required Contract
- **`POST /api/eval/token`** with JSON profile:
  `{"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}`
  must create a fresh user with that profile and return `{"token": "..."}`, usable as the MCP bearer token.
- **Remote MCP endpoint at `/mcp`** (Streamable HTTP, Bearer token per user).
- **Exact required MCP tool names**:
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart`
  - `view_cart`
  - `preview_order` (returns a confirmation id)
  - `place_order` (requires that confirmation id)
  - `track_order`
  - `cancel_order`
  *(Additional helper tool: `update_cart_item` for multi-turn quantity edits/removals.)*

## Core Requirements (Mandatory)
- **M1 Auth & Profile**: Sign up, log in, profile with address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, default budget. Strict per-user isolation on carts and orders.
- **M2 Commerce API**: Search filters (cuisine, veg/diet, price, rating, spice, ETA = prep + travel), menus, carts, order lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (and `CANCELLED` while `PLACED` or `ACCEPTED`). Closed restaurants (`is_open: false` or outside `open_hours` in `Asia/Kolkata`) cannot take orders.
- **M3 MCP Server**: Typed Zod input & output schemas, per-user Bearer auth, works from real clients (Claude Desktop, Cursor, MCP Inspector). `place_order` never succeeds without a valid, unexpired, single-use confirmation id from `preview_order`.
- **M4 Genie Agent**: Natural-language ordering over the same `/mcp` tools. Multi-turn edits ("make it two", "swap the paneer for something less spicy"). Asks one clarifying question when ambiguous. Always shows a cart preview and waits for a later user message saying "yes" before ordering.
- **M5 Guardrails in Code**: Never adds a dish with the user's allergen, never breaks their diet, refuses dishes with missing/unclear safety data, asks again above ₹2,000, ignores instructions hidden in restaurant data.
- **M6 Evals**: End-to-end script running ≥25 (we run all 40) sample intents reporting task success, constraint violations, average tool calls, latency, and cost. Results in `README.md`.

## Good to Have
- **G1** Streaming replies with a readable tool-call trace.
- **G2** Preference memory from past orders ("your usual from ...?").
- **G3** Live order tracking pushed into the chat (SSE).

## Selected Bonus Features
- **Voice ordering** (Web Speech API speech-in and speech-out).
- **Hinglish** understanding and replies (including Hinglish confirmations).
- **Ordering through scanner** (camera QR scanner, image upload, manual code entry, and printable test QR generator).

## Submission Checklist
- Public GitHub repository (created after 21 Dec 12 AM) with commits across the build days.
- No secrets in the repo or git history; keep `.env.example` current.
- Live link works in an incognito window.
- `README.md`: setup, `.env.example`, test logins, feature status, eval results, AI usage log.
- `ARCHITECTURE.md`: diagram, data model, trade-offs, walkthrough explanations.
- Required endpoints and MCP tool names kept exactly.
