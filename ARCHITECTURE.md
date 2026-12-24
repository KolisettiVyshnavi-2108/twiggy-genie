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

## Phase 1 Status

Phase 1 delivers the repository structure, FastAPI & Next.js foundations, PostgreSQL SQLAlchemy/Alembic setup, dataset import foundation, and initial tests. Feature modules (`auth`, `profiles`, `restaurants`, `menus`, `search`, `cart`, `orders`, `lifecycle`, `guardrails`, `mcp_server`, `genie`, `eval`) are scaffolded as packages and awaiting approval for subsequent phases.
