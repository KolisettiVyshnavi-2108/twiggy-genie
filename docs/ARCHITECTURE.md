# Twiggy Genie — Architecture

This document explains how Twiggy Genie works, the data model, key trade-offs, and the main design choices in plain language.

## System Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    Web["Next.js Web App<br/>(Chat, Voice, Hinglish, QR Scanner)"]
    Ext["External MCP Clients<br/>(Claude Desktop, Cursor, MCP Inspector)"]
  end

  subgraph API["apps/api (Express)"]
    REST["REST Commerce API<br/>(/api/auth, /api/profile, /api/restaurants,<br/>/api/cart, /api/orders, /api/catalog/qr)"]
    Eval["POST /api/eval/token<br/>(Fresh isolated user + Bearer token)"]
    SSE["SSE Order Stream<br/>(/api/orders/:id/stream)"]
    MCP["Remote MCP Server (/mcp)<br/>Stateless Streamable HTTP<br/>8 required tools + update_cart_item"]
    Genie["Genie Agent (/api/genie/chat)<br/>Vercel AI SDK + Confirmation Gate"]
  end

  subgraph Core["packages/core (Single Source of Truth)"]
    Rules["Diet & Allergen Guardrails (fail-closed)<br/>IST Open Hours · Integer Paise Pricing<br/>SHA-256 Cart Hashing · QR Parser<br/>Timestamp Order Lifecycle"]
  end

  DB[("PostgreSQL<br/>(Neon prod / PGlite local)")]
  LLM["LLM Provider<br/>(Gemini or Groq via env)"]

  Web -->|"Bearer token"| REST
  Web -->|"NDJSON stream"| Genie
  Web -->|"EventSource"| SSE
  Ext -->|"Bearer token"| MCP
  Genie -->|"MCP Client (NO backdoor)"| MCP
  Genie -->|"tool calling"| LLM
  REST --> Rules
  MCP --> Rules
  Rules --> DB
  Eval --> DB
  SSE --> Rules
```

## Data Model (ER Diagram)

```mermaid
erDiagram
  users ||--|| user_profiles : has
  users ||--o{ auth_tokens : owns
  users ||--o| carts : owns
  carts ||--o{ cart_items : contains
  restaurants ||--o{ dishes : serves
  restaurants ||--o{ carts : scopes
  users ||--o{ order_confirmations : creates
  order_confirmations ||--o| orders : consumed_by
  users ||--o{ orders : places
  orders ||--o{ order_items : contains
  users ||--o{ genie_states : tracks

  users {
    text id PK
    text email UK
    text password_hash
    boolean is_eval_user
  }
  user_profiles {
    text user_id PK
    text city
    text address_line
    double lat
    double lng
    text diet
    jsonb allergens
    int default_budget_paise
  }
  restaurants {
    text id PK
    text name
    text city
    text cuisine
    text description
    text open_hours
    boolean is_open
    double rating
  }
  dishes {
    text id PK
    text restaurant_id FK
    text name
    text veg_type "nullable -> fail-closed"
    boolean jain_friendly "nullable -> fail-closed"
    int spice_level
    jsonb allergens "nullable -> fail-closed"
    int price_paise
    int prep_minutes
  }
  order_confirmations {
    text id PK
    text user_id FK
    text cart_hash
    int total_paise
    boolean requires_high_value_confirmation
    timestamptz expires_at
    timestamptz consumed_at
  }
  genie_states {
    text key PK
    text user_id FK
    int current_turn
    text last_preview_confirmation_id
    boolean last_preview_requires_high_value
    int first_confirm_at_turn
  }
```

## Key Design Choices & Trade-offs

### 1. Single source of truth (`packages/core`)
All business rules—diet checks, allergen alias normalization (English + Hinglish like `moongfali`, `kaju`, `doodh`, `jhinga`), IST open hours (including overnight ranges like `18:00-02:00`), integer paise pricing, confirmation hashing, and lifecycle derivation—live strictly in `packages/core`. Both REST and `/mcp` call into the same functions, so there is zero drift or bypass path.

### 2. Why the confirmation ID lives in code (not the prompt)
An LLM prompt can be tricked or can hallucinate a confirmation. In Twiggy Genie:
- `preview_order` creates an `order_confirmations` row bound to the authenticated `userId`, a SHA-256 hash of the canonical cart (items, quantities, server prices, totals, delivery address/coords, diet, allergens), and a 10-minute expiry.
- `place_order` executes inside **one PostgreSQL transaction**, re-checks ownership, expiry, hash equality, open status, dish safety, and the ₹2,000 rule (`totalPaise > 200_000` requires `highValueConfirmed: true`), then consumes the row with an atomic conditional `UPDATE ... WHERE consumed_at IS NULL AND expires_at > now()`.
- Parallel replay requests cannot double-order: only one wins.

### 3. Genie has no backdoor
`/api/genie/chat` connects to the server's own `/mcp` endpoint over Streamable HTTP using the logged-in user's Bearer token. Even inside Genie's tool loop, `place_order` is **literally omitted** from the tool definitions passed to the LLM unless `genie_states` proves:
1. `preview_order` succeeded in an earlier turn,
2. no cart mutation happened since, and
3. the current user message is an unambiguous English or Hinglish affirmation (rejecting negations, questions, or edits like `"haan lekin ek aur add karo"`).
Above ₹2,000, the first confirmation records `firstConfirmAtTurn` only after a non-empty reply succeeds, and `place_order` unlocks only on a **second** later affirming turn.

### 4. Fail-closed safety data
`veg_type`, `jain_friendly`, and `allergens` are intentionally nullable in PostgreSQL. If any dish has missing, null, or malformed safety metadata, `checkDishSafety()` refuses it with `MISSING_SAFETY_DATA` across `add_to_cart`, `preview_order`, and `place_order`.

### 5. Integer paise money
Prices from `dishes.json` (rupees) are multiplied by 100 at seed time. Subtotals, the flat ₹40 delivery fee (`4000` paise), and 5% GST (`Math.round(subtotal * 0.05)`) are always calculated server-side as integers.

### 6. Untrusted restaurant data isolation
Dataset descriptions (some containing prompt injections) are sanitized to remove control/zero-width characters, length-capped, and returned only inside `untrustedData: { description, trustLevel: "untrusted_external_data" }`. They never appear inside tool descriptions or system instructions.

### 7. Stateless MCP transport
`/mcp` uses the official `@modelcontextprotocol/sdk` `StreamableHTTPServerTransport` with `sessionIdGenerator: undefined`. Each HTTP request authenticates via Bearer token, instantiates a fresh `McpServer` bound to that `userId`, and closes cleanly when the response ends—preventing cross-user state leakage and scaling horizontally without sticky sessions.

### 8. Restart-safe order simulator
No `setTimeout` timers live in memory. When an order is placed, milestone timestamps (`accepted_at`, `preparing_at`, `out_for_delivery_at`, `delivered_at`) are persisted in Postgres. Reading an order (via REST, MCP `track_order`, or SSE `/api/orders/:id/stream`) derives status from `now()`.

### 9. Bonus features trade-offs
- **Voice ordering**: Uses browser-native Web Speech API (`SpeechRecognition` + `speechSynthesis`) with `en-IN`/`hi-IN` switching. Zero server audio cost and instant privacy, with graceful fallback messaging on unsupported browsers.
- **Hinglish**: Handled across allergen normalization (`moongfali`, `badam`, `kaju`, `doodh`, `jhinga`, `anda`), confirmation gate (`haan`, `theek hai`, `order kar do`, `pakka`), and Genie system instructions.
- **QR / Scanner ordering**: Combines native `BarcodeDetector`, `jsQR` canvas fallback, image upload decoding, and manual code entry (`R001`, `D0001`, `R001:D0001`, `twiggy://...`). Every scanned dish runs through `packages/core` safety guardrails before `Add to cart` is enabled.

## Walkthrough Talking Points
- **Why confirmation ID lives in code:** Prompts are probabilistic; database transactions + SHA-256 hashes + conditional `UPDATE` are deterministic guarantees against double orders, cart tampering, or prompt injection.
- **How Genie decides to ask vs. act:** Ambiguous requests (missing dish/cuisine/preference) prompt **one** short clarifying question. Specific requests trigger `search_restaurants` → `get_menu` → `add_to_cart` → `preview_order` immediately, then **wait** for a later `"yes"`/`"haan"` (and a second one above ₹2,000) because `place_order` is withheld from the tool list until confirmed.
- **Known limitation:** External MCP clients (outside Genie) are still bounded by server-side single-use confirmation IDs, hash checks, expiry, safety checks, and `highValueConfirmed: true` above ₹2,000, but an external client controls its own UI confirmation step.
