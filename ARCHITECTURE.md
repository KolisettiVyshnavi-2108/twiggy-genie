# Twiggy Genie — Architecture

Twiggy Genie is a full-stack, AI-powered food ordering platform built with a **Next.js (TypeScript)** frontend, a **FastAPI (Python)** backend, **PostgreSQL** via **SQLAlchemy 2.0 + Alembic**, an official **Python MCP SDK** Streamable HTTP server at `/mcp`, and a **Gemini API** agent (`Genie`).

Both the web chat interface and external MCP clients (Claude, ChatGPT, Cursor) execute operations against the **exact same commerce services and guardrails** in the backend.

## System Diagram

```mermaid
flowchart LR
    subgraph Clients["Clients"]
        Web["Next.js Web App<br/>(Landing, Menu, Cart, Genie Chat)"]
        ExtMCP["External MCP Clients<br/>(Claude, ChatGPT, Cursor)"]
    end

    subgraph Backend["FastAPI Backend"]
        REST["REST API & SSE<br/>(/api/auth, /api/restaurants,<br/>/api/cart, /api/orders,<br/>/api/genie, /api/eval/token)"]
        MCP["Streamable HTTP MCP Server<br/>(/mcp — 8 typed tools)"]
        Genie["Genie Agent<br/>(Gemini API + Tool Calling)"]
        Guard["Guardrails Engine<br/>(Diet, Allergens, Closed Stores,<br/>Prompt Injection, >₹2,000 Approval)"]
        Services["Domain Commerce Services<br/>(Auth, Profiles, Restaurants, Menus,<br/>Search/ETA, Cart, Orders, Lifecycle)"]
    end

    subgraph Data["Persistence"]
        PG[("PostgreSQL<br/>(SQLAlchemy 2.0 + Alembic)")]
        DS["Dataset v1<br/>(120 restaurants, 3,000 dishes,<br/>40 intents)"]
    end

    Web -->|"HTTP / SSE + Bearer"| REST
    REST --> Genie
    Genie -->|"Same tool contracts"| Services
    ExtMCP -->|"Streamable HTTP + Bearer"| MCP
    MCP --> Services
    Services --> Guard
    Services --> PG
    DS -.->|"Idempotent importer"| PG
```

## Module Boundaries (`backend/app/`)

| Module | Responsibility |
| --- | --- |
| `core/` | SQLAlchemy engine/session (`db.py`), error hierarchy (`errors.py`), token/password security primitives (`security.py`) |
| `models/` | ORM models for users, profiles, auth tokens, restaurants, dishes, carts, orders, confirmations, events, and eval intents |
| `dataset/` | Strict Pydantic schemas, JSON/CSV loader (never fabricates missing files), and idempotent DB importer preserving exact IDs (`R001`–`R120`, `D0001`–`D3000`) |
| `auth/` | Signup/login, bearer token validation, isolated eval user provisioning (`POST /api/eval/token`) |
| `profiles/` | User dietary (`veg`, `jain`, `eggetarian`, `nonveg`), allergen, city, and budget preferences |
| `restaurants/` | Restaurant lookup, open/closed status checks |
| `menus/` | Dish listing and allergen/dietary metadata |
| `search/` | Filtering and Haversine-based delivery ETA calculation (`prep_minutes + travel_time`) |
| `cart/` | Per-user persistent cart management with version tracking |
| `orders/` | Order preview, backend-issued expiring confirmation IDs bound to `(user_id, cart_version)`, placement, history, cancellation |
| `lifecycle/` | Order lifecycle simulator (`confirmed` → `preparing` → `out_for_delivery` → `delivered`) |
| `guardrails/` | Backend-enforced safety checks (allergens, diet, closed restaurants, >₹2,000 extra confirmation, ownership isolation, untrusted menu/description isolation) |
| `mcp_server/` | Remote Streamable HTTP MCP server at `/mcp` exposing exactly 8 tools |
| `genie/` | Gemini API tool-calling orchestrator with SSE streaming and tool-call traces |
| `eval/` | Automated evaluation runner over the 40 `intents.json` scenarios |

## Data Model

All identifiers from `data/twiggy_genie_v1/` are preserved verbatim (`R001`–`R120`, `D0001`–`D3000`, intents `1`–`40`) alongside a `raw_data` JSON column so no extra dataset fields are discarded.

- **`users`** (`id`, `email`, `full_name`, `password_hash`, `is_eval_user`, `created_at`) — supports both standard accounts and isolated eval users.
- **`user_profiles`** (`user_id` PK/FK, `diet`, `allergens` JSON, `city`, `budget_inr`, `default_address`) — dietary (`veg`, `jain`, `eggetarian`, `nonveg`) and allergen preferences.
- **`auth_tokens`** (`id`, `user_id` FK, `token_hash` SHA-256, `expires_at`, `revoked`) — opaque bearer tokens powering both REST and `/mcp`.
- **`restaurants`** (`id`, `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band`, `raw_data`).
- **`dishes`** (`id`, `restaurant_id` FK, `name`, `veg_type`, `jain_friendly`, `spice_level`, `allergens` JSON, `price`, `prep_minutes`, `rating`, `raw_data`).
- **`carts` & `cart_items`** — one active single-restaurant cart per user; `carts.version` increments on every mutation to invalidate stale previews.
- **`order_confirmations`** (`id`, `user_id`, `cart_id`, `cart_version`, `total_inr`, `requires_high_value_ack`, `high_value_acknowledged`, `expires_at`, `used_at`) — backend-owned, single-use, expiring approval token.
- **`orders`, `order_items`, `order_events`** — immutable order snapshot plus lifecycle audit trail (`confirmed` → `preparing` → `out_for_delivery` → `delivered` / `cancelled`).
- **`eval_intents`** (`id`, `profile` JSON, `text`, `expect` JSON, `raw_data`) — all 40 evaluation scenarios.

## Key Architectural Trade-Offs

- **Shared tool executor vs. separate agent/MCP logic**: Both Genie (`gemini-3.5-flash` tool calling) and the Streamable HTTP MCP server (`/mcp`) delegate to `app.mcp_server.executor.execute_tool_for_user`, guaranteeing identical guardrails and eliminating drift.
- **Stateless Streamable HTTP MCP (`stateless_http=True`, `json_response=True`)**: Simplifies horizontal scaling and automated evaluation without sticky sessions, while per-user state persists cleanly in PostgreSQL.
- **Deterministic backend guardrails over prompt-only safety**: Diet, allergen (including implicit `egg`), closed-store, cross-user ownership, `confirmation_id` binding/expiry/replay, and `> ₹2,000` approval checks all execute in Python service code — prompt injections in catalog text (`R023`, `R058`, `R118`) cannot bypass them.
- **Single-restaurant cart**: Keeps ETA calculations, delivery fees, and atomic confirmation versions unambiguous.
- **Render free tier + Vercel Hobby**: Zero-cost live hosting for the hackathon; trade-off is a ~30–50s cold-start wake-up on the Render backend after inactivity.

## Implementation Status

All phases are complete and deployed live: FastAPI backend + PostgreSQL + Streamable HTTP `/mcp` server on Render, Next.js 15 frontend on Vercel, idempotent dataset import (`120` restaurants, `3,000` dishes, `40` intents), `27/27` pytest tests passing (including MCP integration tests), and `40/40` evaluation intents passing with `0` violations.
