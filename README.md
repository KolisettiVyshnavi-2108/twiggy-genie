# Twiggy Genie

AI-powered food ordering platform built for the AI Product Engineering Hackathon with **Next.js 15 (TypeScript)**, **FastAPI (Python)**, **PostgreSQL**, the **official Python MCP SDK (`mcp 2.4`)**, and the **Gemini API (`google-genai`)**.

Both the web Genie chat and external MCP-compatible AI assistants (Claude, ChatGPT, Cursor) operate on the **exact same backend commerce services and safety guardrails**.

## Repository Layout

- `backend/` — FastAPI API, SQLAlchemy 2.0 ORM, Alembic migrations, modular commerce services, Streamable HTTP MCP server (`/mcp`), Gemini Genie agent (`/api/genie/chat`), dataset importer, 40-intent evaluation suite, and pytest suite.
- `frontend/` — Next.js 15 App Router (TypeScript) consumer web app with Tailwind CSS, Framer Motion, Lucide icons, persistent live cart drawer, streaming Genie chat with tool-call traces, and all 9 pages.
- `data/twiggy_genie_v1/` — Official dataset (`120` restaurants, `3,000` dishes, `40` evaluation intents).
- `ARCHITECTURE.md` — System architecture diagram and module boundaries.
- `.env.example` — Environment template (copy to `.env`; secrets are never committed).

## Quick Start

### 1. Configure `.env`

Copy `.env.example` to `.env` and fill in:
- `DATABASE_URL` — PostgreSQL connection string (e.g. `postgresql+psycopg://user:pass@host:5432/twiggy_genie`)
- `GEMINI_API_KEY` — Google AI Studio Gemini API key
- `SECRET_KEY` — Long random string

### 2. Backend Setup, Migration & Dataset Import

```powershell
cd backend
uv venv .venv --python 3.13
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev]"

# Apply PostgreSQL migrations
.\.venv\Scripts\alembic.exe upgrade head

# Dry-run validate dataset (zero fabricated records)
.\.venv\Scripts\python.exe -m app.dataset.cli --data-dir ../data/twiggy_genie_v1 --dry-run

# Import 120 restaurants, 3,000 dishes, and 40 intents idempotently
.\.venv\Scripts\python.exe -m app.dataset.cli --data-dir ../data/twiggy_genie_v1

# Start FastAPI + Streamable HTTP MCP server (/mcp)
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

### 3. Frontend Setup

```powershell
cd frontend
pnpm install
pnpm dev
```

Visit `http://localhost:3000`.

## Connecting External MCP Assistants (Claude, ChatGPT, Cursor)

1. Provision an isolated user token via the mandatory endpoint:
   ```powershell
   Invoke-RestMethod -Method Post -Uri http://localhost:8000/api/eval/token `
     -ContentType "application/json" `
     -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   ```
2. Configure your MCP client to connect to the Streamable HTTP endpoint `http://localhost:8000/mcp`:
   ```json
   {
     "mcpServers": {
       "twiggy-genie": {
         "url": "http://localhost:8000/mcp",
         "headers": {
           "Authorization": "Bearer <YOUR_TOKEN>"
         }
       }
     }
   }
   ```

Exposed MCP tools (**exact 8**):
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Backend Guardrails

- Blocks dishes violating user diet (`veg`, `jain`, `eggetarian`, `nonveg`).
- Blocks dishes containing declared allergens (including implicit `egg` when `veg_type == "egg"`).
- Blocks closed restaurants (`is_open == false`) from accepting cart additions or orders.
- Detects and redacts prompt-injection phrases inside untrusted restaurant descriptions.
- Requires explicit `confirmation_id` from `preview_order` bound to `(user_id, cart_version, expiry)` and rejects missing, invalid, expired, reused, or mismatched IDs.
- Requires explicit `confirm_high_value=true` when order totals exceed ₹2,000.
- Enforces strict per-user ownership isolation across carts, confirmations, and orders.

## Live Deployments

- **Web App (Vercel)**: https://twiggy-genie-lilac-nine.vercel.app
- **Backend API (Render)**: https://twiggy-genie-api-tvs5.onrender.com (Swagger: `/docs`, Health: `/health`)
- **Streamable HTTP MCP**: `https://twiggy-genie-api-tvs5.onrender.com/mcp`

## Test Logins & Eval Token

- **Instant isolated demo login (Web UI)**: Open `/auth` → select a diet (`veg`, `jain`, `eggetarian`, `nonveg`) → click **Try isolated demo profile** (calls `POST /api/eval/token`).
- **Standard signup/login**: Create any account on `/auth` with email + password (8+ chars).
- **Automated evaluator token**:
  ```bash
  curl -X POST https://twiggy-genie-api-tvs5.onrender.com/api/eval/token \
    -H "Content-Type: application/json" \
    -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
  ```

## Feature Status

| Feature | Status |
| --- | --- |
| Dataset import (`120` restaurants, `3,000` dishes, `40` intents, exact IDs) | Complete |
| Auth (`signup`/`login`/`logout`/`me`) & `POST /api/eval/token` | Complete |
| Search, filters & Haversine ETA calculation | Complete |
| Menu safety annotations (diet + allergen + closed store) | Complete |
| Persistent cart with versioning & single-restaurant enforcement | Complete |
| Backend `confirmation_id` (user + cart version + expiry + replay protection) | Complete |
| High-value (`> ₹2,000`) explicit confirmation gate | Complete |
| Order lifecycle simulator (`confirmed` → `preparing` → `out_for_delivery` → `delivered` / `cancelled`) | Complete |
| Remote Streamable HTTP MCP server at `/mcp` (exact 8 tools, bearer auth) | Complete |
| Genie AI chat (`gemini-3.5-flash` tool calling, SSE streaming, live tool traces) | Complete |
| Prompt-injection detection & redaction (`R023`, `R058`, `R118`) | Complete |
| All 9 Next.js frontend pages (responsive, ivory/charcoal/coral UI) | Complete |
| 40-intent evaluation framework (`40/40` passing, `0` violations) | Complete |

## AI Usage Log

- **Development assistance**: Used an AI coding assistant (Antigravity) for architecture planning, modular FastAPI/SQLAlchemy/MCP/Next.js scaffolding, dataset schema validation, test authoring, and debugging (`CORS_ORIGINS` parsing, `spice_level` `0..5` dataset mismatch, `gemini-3.5-flash` model migration, Render/Vercel deployment setup).
- **Generated visual assets**: Used AI image generation for the 4 editorial food photos in `frontend/public/images/`.
- **Runtime AI model**: Google Gemini (`gemini-3.5-flash` via `google-genai`) powers multi-turn tool calling inside `/api/genie/chat`.

## Automated Tests & Evaluation

```powershell
cd backend
.\.venv\Scripts\ruff.exe check app tests
.\.venv\Scripts\python.exe -m pytest -v

# Run 40-intent deterministic guardrail evaluation (requires populated DB)
.\.venv\Scripts\python.exe -m app.eval.cli
```

```powershell
cd frontend
.\node_modules\.bin\tsc.cmd --noEmit
pnpm build
```
