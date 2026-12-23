# Twiggy Genie

Order food safely from **any AI assistant over MCP** or via **Twiggy Genie's web app** — with hard server-side guardrails, streaming tool-call traces, live SSE order tracking, **voice ordering**, **Hinglish support**, and **QR scanner ordering**.

> Architecture, Mermaid diagrams, data model, and walkthrough notes: see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).  
> Source-of-truth brief: [docs/BRIEF.md](docs/BRIEF.md).

## Monorepo Layout
- `packages/shared` — Zod schemas, constants, error codes (`{ code, message, suggestion }`)
- `packages/core` — **Single source of truth** for business rules & guardrails (diet, allergen alias normalization incl. Hinglish, fail-closed missing-safety checks, IST open hours incl. overnight `18:00-02:00`, integer paise pricing, Haversine ETA, SHA-256 cart hashing, atomic single-use confirmation IDs, ₹2,000+ double confirmation, timestamp-derived order lifecycle, QR payload parser)
- `apps/api` — Express Commerce API, stateless remote Streamable HTTP MCP server (`/mcp`), streaming Genie agent (`/api/genie/chat`), SSE order tracker (`/api/orders/:id/stream`), QR endpoints (`/api/catalog/qr*`)
- `apps/web` — Next.js 15 App Router UI (Auth, Profile, Streaming Chat, Tool-Call Trace, Live Cart, Preview Card, SSE Order Tracker, Voice Ordering, Hinglish, QR Scanner modal, `/qr` printable test QR gallery)
- `scripts/eval.ts` — Reproducible end-to-end eval runner over `data/twiggy_genie_v1/intents.json`
- `scripts/smoke-mcp.ts` — Remote MCP smoke test checking all required tool names and auth

## Feature Status
| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| **M1** | Auth & Profile (signup/login, address, diet, allergens, budget, per-user isolation) | Done | scrypt password hashing, SHA-256 hashed opaque tokens, profile edits void pending confirmations |
| **M2** | Commerce API (search filters, ETA, menus, carts, order lifecycle, closed-restaurant guard) | Done | Seeded with 120 restaurants (`R001`–`R120`) & 3,000 dishes (`D0001`–`D3000`); restart-safe timestamp simulator |
| **M3** | Remote MCP server (`/mcp`, Streamable HTTP, Bearer auth, 8 required tools) | Done | Exposes `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` (+ `update_cart_item`) |
| **M4** | Genie agent (multi-turn edits, clarifying question, preview + "yes" gate) | Done | Connects strictly to `/mcp` (no backdoor); durable `genie_states` gate omits `place_order` until a later confirming turn |
| **M5** | Guardrails in code (allergens, diet, missing safety fail-closed, >₹2,000 double confirm, untrusted text) | Done | Enforced across `add_to_cart`, `preview_order`, and `place_order`; restaurant text isolated in `untrustedData` |
| **M6** | Evals (reproducible script over `intents.json`) | Partial (quota) | Script ready for all 40 intents; **5/5** non-infra pilot intents passed with **0 violations** before hitting Gemini's 500 RPD free-tier quota (see below) |
| **G1** | Streaming replies + readable tool-call trace | Done | NDJSON stream with collapsible `ToolTrace` component |
| **G2** | Preference memory ("your usual") | Done | `/api/orders/usual` + one-click welcome card & prompt injection |
| **G3** | Live order tracking pushed into chat (SSE) | Done | `/api/orders/:id/stream` + `OrderTracker` progress bar |
| **Bonus 1** | Voice ordering (speech in & out) | Done | Web Speech API mic input + optional TTS reply toggle (`en-IN` / `hi-IN`) |
| **Bonus 2** | Hinglish understanding & replies | Done | Hinglish allergen aliases, Hinglish confirmation gate (`haan`, `theek hai`, `order kar do`, `pakka`), natural Hinglish replies |
| **Bonus 3** | Ordering through QR / Scanner | Done | Camera (`BarcodeDetector` + `jsQR`), image upload, manual code entry, live safety badges, and `/qr` printable QR gallery |

## Local Setup
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   Leave `DATABASE_URL` empty to run automatically on embedded Postgres (`@electric-sql/pglite` at `apps/api/.pglite`), or set `DATABASE_URL` to a Neon/Postgres connection string.  
   Set `LLM_PROVIDER` (`gemini` or `groq`), `LLM_MODEL`, and the matching `GEMINI_API_KEY` or `GROQ_API_KEY`.
2. Install, migrate, seed, build, typecheck, and test:
   ```bash
   pnpm install
   pnpm db:migrate
   pnpm db:seed
   pnpm -r build
   pnpm -r typecheck
   pnpm -r test
   ```
3. Start the API + MCP server (port `4000`):
   ```bash
   pnpm dev:api
   ```
4. Start the Next.js web app (port `3000`, second terminal):
   ```bash
   pnpm dev:web
   ```

## Test Logins & Fresh Eval Token
### Demo Reviewer Login (seeded automatically)
- **Email:** `demo@twiggy.local`
- **Password:** `TwiggyDemo123!`
- **Profile:** Bengaluru · `veg` · blocked allergen: `peanut` · default budget: `₹500`

### Minting a Fresh Eval Bearer Token (Required Contract)
`POST /api/eval/token` always creates a brand-new isolated user and returns `{"token": "..."}`:
```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

## Connecting Real MCP Clients to `/mcp`
- **MCP Inspector**: run `npx @modelcontextprotocol/inspector`, select **Streamable HTTP**, URL `http://localhost:4000/mcp`, header `Authorization: Bearer <token>`.
- **Claude Desktop**: add to `claude_desktop_config.json`:
  ```json
  {
    "mcpServers": {
      "twiggy-genie": {
        "command": "npx",
        "args": [
          "-y",
          "mcp-remote",
          "http://localhost:4000/mcp",
          "--header",
          "Authorization: Bearer <token>"
        ]
      }
    }
  }
  ```

## Automated Test Suite (Latest Verified Output)
- `packages/core`: **16 / 16 passed** (allergen aliases incl. Hinglish, fail-closed safety checks, IST daytime & overnight open hours, integer paise pricing, SHA-256 cart hash, QR parser, scrypt auth, lifecycle status derivation)
- `apps/api`: **14 / 14 passed**:
  - `commerce.test.ts`: **6 / 6 passed** (`POST /api/eval/token`, signup/login/logout, QR live safety checks, closed & missing-safety refusal, parallel confirmation race + `CONFIRMATION_USED` replay check, ₹2,000+ double confirmation, lifecycle cancellation, cross-user isolation)
  - `mcp.integration.test.ts`: **4 / 4 passed** (401 unauthenticated, all 8 required tools with zero `user_id` args, full MCP lifecycle incl. `view_cart` & `update_cart_item`, allergen refusal + cross-user confirmation hijack blocked)
  - `genie.gate.test.ts`: **4 / 4 passed** (English & Hinglish affirmations vs negations/edits, same-turn lockout, two-step ₹2,000+ confirmation + failed-turn rollback, cart-change invalidation)
- Typechecks: **4 / 4 workspace packages passed** (`@twiggy/shared`, `@twiggy/core`, `@twiggy/api`, `@twiggy/web`)
- Next.js production build (`next build`): **Passed** (`/`, `/login`, `/profile`, `/qr`)
- Live MCP smoke check (`scripts/smoke-mcp.ts`): **Passed**

## Evals (`scripts/eval.ts`)
Run all 40 intents end-to-end against a running API server:
```bash
pnpm eval
```
Optional env vars: `EVAL_IDS=1,3,5`, `EVAL_DELAY_MS=500`, `EVAL_MAX_RETRIES=3`, `EVAL_API_URL=https://<your-api-url>`.  
Raw traces are saved to `eval-results/` (gitignored).

### Real Verified Results (No Invented Numbers)
| Run | Model | Graded (non-infra) | Task Success | Constraint Violations | Avg Tool Calls | Median / p95 Latency | Tokens (in / out) | Est. Cost* |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Pilot (`EVAL_IDS=1,3,5`) | `gemini-3.5-flash-lite` | 3 / 3 | **100.0%** | **0** | 7.67 | 68,613 ms / 76,985 ms | 69,530 / 991 | \$0.00735 |
| Full run (before RPD cap) | `gemini-3.5-flash-lite` | 2 / 2 (`#1`, `#7`) | **100.0%** | **0** | 1.00 | 9,339 ms / 16,452 ms | — | — |

*\*Estimated cost formula: \$0.10 / 1M input + \$0.40 / 1M output tokens.*

> **Quota note:** During the full 40-intent run, the configured Gemini free-tier API key hit its **500 requests/day limit** on `gemini-3.5-flash-lite` (`38` intents marked `INFRA`, **0** agent failures, **0** constraint violations). Re-run `pnpm eval` after the daily quota resets (or with a higher-quota `GEMINI_API_KEY` / `GROQ_API_KEY` + `LLM_PROVIDER=groq`) to capture all 40/40 rows.

### Real Bugs Caught & Fixed During Rebuild
1. **URL QR parser dropped `restaurantId` when query params existed** — fixed `parseQrCodePayload()` in `packages/core/src/guardrails.ts` to merge path and query IDs (caught by `guardrails.test.ts`).
2. **Hinglish regex matched `confirmed` / `confirme` instead of `confirm`** — changed `confirmed?` to `confirm(?:ed)?` and removed bare filler words (`please`, `bhai`) from `AFFIRMATIVE_RE` in `apps/api/src/genie/gate.ts` (caught by `genie.gate.test.ts`).
3. **Compiled `dist/index.js` missed `0001_init.sql`** — added migration copy to `@twiggy/api` `build` script and fallback path lookup in `migrate.ts`.
4. **Over-eager Hinglish replies on English prompts** — pilot trace showed Intent #1 and #3 (pure English) receiving Hinglish replies; tightened `prompts.ts` to reply in English by default and switch to Hinglish only when the user writes Hinglish, and instructed passing `maxEtaMinutes`/`maxDishPricePaise` straight into `search_restaurants`.
5. **Vercel AI SDK v7 `textStream` swallowed provider errors** — switched `apps/api/src/genie/router.ts` from `result.textStream` to `result.fullStream` so real provider errors (`429`, `503`) propagate instead of collapsing into `AI_NoOutputGeneratedError`.

## Deployment
- **Database**: Neon Postgres (`DATABASE_URL`). Migrations & seeding (`R001`–`R120`, `D0001`–`D3000`, `demo@twiggy.local`) run automatically on first startup.
- **API & MCP Server**: Deploy root [Dockerfile](Dockerfile) / [render.yaml](render.yaml) on Render, Railway, or Fly.io with `DATABASE_URL`, `CORS_ORIGIN`, `LLM_PROVIDER`, `LLM_MODEL`, and `GEMINI_API_KEY` (or `GROQ_API_KEY`).
- **Web App**: Deploy `apps/web` on Vercel ([apps/web/vercel.json](apps/web/vercel.json)) with `NEXT_PUBLIC_API_URL=https://<your-api-url>`.
- **Post-deploy MCP check**:
  ```bash
  DEPLOYED_API_URL=https://<your-api-url> pnpm smoke:mcp
  ```

## AI Usage Log
- Built with Antigravity (Gemini) following a strict phased plan: clean workspace reset → `packages/shared` + `packages/core` → Express Commerce API → stateless `/mcp` server → Genie agent + confirmation gate → Next.js web app (Voice, Hinglish, QR Scanner) → evals & docs.
- Every SDK API (`@modelcontextprotocol/sdk` v1.32.3 and `ai` v7.1.18) was verified directly against the installed package exports and declarations.
- All test results, bugs fixed, and eval quota limits above come directly from actual command executions in this session.
