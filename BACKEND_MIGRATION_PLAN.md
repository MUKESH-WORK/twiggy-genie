# Twiggy Genie — Backend Migration Plan: Node.js/Express → Python/FastAPI

> **Audit Date**: `2026-12-25 12:02 IST` (~**60 hours** remaining until **`2026-12-27 23:59 IST`** submission deadline)
> **Status**: **MIGRATION COMPLETED & VERIFIED (`2026-12-25`)** — Obsolete Node.js/Express backend removed after full Python/FastAPI parity verification. SQL migrations preserved in `apps/api/sql/`.
> **Principle**: Build and verify the Python/FastAPI backend **side-by-side** against the existing PostgreSQL database (`twiggy_genie`, `120` restaurants, `3,000` dishes, `8` injection-flagged) before removing any Node.js/Express backend files.

---

## 1. Environment & Repository Audit Findings

| Check | Inspected Result | Migration Impact |
| --- | --- | --- |
| **Python installed** | `Python 3.11.0` & `3.10.11` (`python3.12`/`3.13` missing) | Use **`uv python install 3.12`** (via installed **`uv 0.10.10`**) for an isolated Python 3.12 `.venv` without touching system Python |
| **Docker** | Installed (`docker.exe`), **daemon NOT running** | Start Docker Desktop before running `docker build` verification |
| **PostgreSQL** | `18.3` running locally (`twiggy_genie` DB, `twiggy_app` least-privilege role) | Preserved untouched (`001_catalog.sql`, `002_core_platform.sql`, `003_commerce.sql`, `120` restaurants, `3,000` dishes) |
| **MCP Inspector** | `2.20.0 --cli` works via `fnm exec --using=22.23.5` | Will verify Python `/mcp` identically to Node `/mcp` |
| **`apps/web`** | **7-line stub only** (`package.json`, `README.md`) — React/Vite/Tailwind NOT yet installed | Preserved completely untouched; root workspace retained for P7 React build |
| **Current Backend** | `apps/api/` (Express `5.3.0`, TypeScript, MCP SDK `2.6.0`, Zod `4.6.7`, `pg`) | **17/17 tests passing** + MCP Inspector verified — keep untouched until Python parity passes! |
| **PyPI Latest Versions (verified `2026-12-25`)** | `mcp 2.4.1`, `fastapi 0.168.4`, `uvicorn 0.58.0`, `pydantic 2.14.4`, `pydantic-settings 2.16.4`, `sqlalchemy 2.1.10`, `psycopg 3.3.11`, `bcrypt 5.1.0`, `pytest 9.2.0`, `httpx 0.29.0` | Pin tested compatible versions in `apps/api/requirements.txt` (verify `mcp 2.4.1` Streamable HTTP API before coding `/mcp`!) |

---

## 2. Existing vs Target Architecture

### Existing (Node.js + Express + TS)
- `apps/api/src/config/{env,delivery}.ts` → config, Haversine ETA, price breakdown
- `apps/api/src/db/{pool,migrate,verify}.ts` + `migrations/001..003.sql` → `pg` pool, SQL migrations, DB verifier
- `apps/api/src/guardrails/{availability,safety,budget}.ts` → overnight hours, fail-closed allergens, hardened budget truth table
- `apps/api/src/middleware/auth.ts` → header-only Bearer middleware (no `?token=`)
- `apps/api/src/modules/{auth,evalToken,profile,catalog,cart,orders}` → domain services & Express routes
- `apps/api/src/mcp/{server,errors,tools/{catalog,cart,orders}}.ts` → stateless Streamable HTTP `/mcp` with exact 8 tools
- `apps/api/tests/{guardrails.unit,eval-mcp.e2e,commerce.e2e,mcp-8-tools.e2e}.ts` → 17 automated tests
- `packages/shared/src/index.ts` → Zod v4 constants, allergen aliases, DTO schemas, injection detector
- `scripts/import-dataset.ts` → idempotent importer (`120` / `3,000`)

### Target (Python 3.12 + FastAPI + SQLAlchemy 2.x + Psycopg 3 + Official Python MCP SDK)
```text
apps/api/
  app/
    main.py                     # FastAPI app + CORS + error handlers + lifespan (simulator) + /mcp mount
    core/
      config.py                 # Pydantic Settings (DB, auth, delivery, simulator, MCP, future AI hooks)
      security.py               # bcrypt hashing, CSPRNG token gen, SHA-256 hash, timing-safe verify, RFC 8707
      database.py               # SQLAlchemy 2.x engine (psycopg 3), session/transaction helpers
      errors.py                 # AppError + standardized error envelope + MCP remediation map
    models/                     # SQLAlchemy 2.x mapped classes matching 001..003 SQL tables EXACTLY
    schemas/                    # Pydantic v2 request/response schemas (matching existing REST contracts)
    repositories/               # Parameterized DB access helpers scoped by user_id
    services/
      auth_service.py           # register, login, logout, eval token issuance
      profile_service.py        # get/update profile + invalidate pending confirmations
      availability_service.py   # is_open=false always blocks + overnight 18:00-02:00 Asia/Kolkata
      safety_service.py         # diet matrix + fail-closed allergens=[] & untracked allergens
      budget_service.py         # non-sticky cart override + RAISES_PROFILE_BUDGET + >₹2,000 orthogonal
      restaurant_service.py     # search, menu, Haversine ETA, includeUnsafe display-only
      cart_service.py           # exact add/set/zero rules, FOR UPDATE lock, version++
      order_service.py          # preview, atomic place_order, list, get (lazy catch-up), cancel
    api/
      deps.py                   # FastAPI Bearer auth dependency (header only, rejects ?token=)
      routes/
        health.py               # GET /health/live, GET /health
        auth.py                 # POST /api/eval/token, /api/auth/{register,login,logout}
        profile.py              # GET/PATCH /api/profile
        restaurants.py          # GET /api/restaurants, GET /api/restaurants/{id}/menu
        cart.py                 # GET /api/cart, POST/PATCH/DELETE /api/cart/items, DELETE /api/cart
        orders.py               # POST /api/orders/preview, POST /api/orders, GET /api/orders, GET/cancel
        stream.py               # GET /api/orders/{id}/stream (SSE via Bearer header)
    mcp/
      server.py                 # Official Python MCP SDK Streamable HTTP /mcp + Bearer auth middleware
      tools/                    # Exact 8 tools delegating ONLY to services/:
        search_restaurants.py
        get_menu.py
        add_to_cart.py
        view_cart.py
        preview_order.py
        place_order.py
        track_order.py
        cancel_order.py
    simulator/
      order_simulator.py        # FOR UPDATE SKIP LOCKED poller + lazy single-step catch-up
    ai/
      provider.py               # Provider-agnostic Protocol stub (Gemini / CF Workers AI / Ollama — NO agent yet!)
    tests/                      # pytest equivalent of all 17 tests + extra parity checks
  requirements.txt
  Dockerfile                    # python:3.12-slim, non-root user, uvicorn, HEALTHCHECK
  .env.example
  README.md
```

---

## 3. Existing Endpoint & MCP Tool Contract Mapping

### REST Endpoints (Exact Parity Required)
| Method & Path | Auth | Behavior |
| --- | --- | --- |
| `GET /health/live`, `GET /health` | Public | Liveness & DB readiness (`SELECT 1`) |
| `POST /api/eval/token` | Public (rate-limited) | Exact `{ "token": "twg_..." }` response; rejects unsupported allergens/cities; SHA-256 stored |
| `POST /api/auth/register` | Public | `201 { token, user, profile }`, bcrypt hash, `409 EMAIL_EXISTS` |
| `POST /api/auth/login` | Public | `200 { token, user, profile }`, `401` on invalid creds |
| `POST /api/auth/logout` | Bearer | `204`, sets `revoked_at = now()` |
| `GET /api/profile`, `PATCH /api/profile` | Bearer | Invalidates unused confirmations if `city`, `diet`, `allergens`, or `budget` changes |
| `GET /api/restaurants`, `GET /api/restaurants/{id}/menu` | Bearer | Real `dishes.prep_minutes` + Haversine ETA, `dataTrust: "untrusted_catalog"`, `includeUnsafe` display-only |
| `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/{dishId}`, `DELETE /api/cart/items/{dishId}`, `DELETE /api/cart` | Bearer | Exact `add`/`set`/zero semantics, `FOR UPDATE`, single-restaurant conflict, `version++`, non-sticky `allowBudgetOverride` |
| `POST /api/orders/preview` | Bearer | Opaque `cfm_` token (SHA-256 stored), `cartVersion`, `budgetOverrideReason`, dual ack flags |
| `POST /api/orders` | Bearer | Atomic `FOR UPDATE` (`confirmations` → `carts`), rechecks open/safety/budget/`>₹2,000`, `201` |
| `GET /api/orders`, `GET /api/orders/{id}`, `POST /api/orders/{id}/cancel` | Bearer | User-scoped; lazy catch-up on GET; atomic cancel strictly in `PLACED`/`ACCEPTED` |
| `GET /api/orders/{id}/stream` | Bearer Header | SSE `event: status` / `event: done`; rejects `?token=` (`401`) |

### Exact 8 Mandatory MCP Tools (Zero Renames, Zero Extras)
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

---

## 4. Node.js Dependency Cleanup Plan (Executed ONLY After Python Passes 100%)

- **Remove (backend-only, after parity passes)**:
  - `apps/api/src/`, `apps/api/tests/`, `apps/api/package.json`, `apps/api/tsconfig.json`
  - Express/MCP/PG Node deps (`@modelcontextprotocol/{client,express,node,server}`, `express`, `pg`, `bcryptjs`, `dotenv`, `zod`, `@types/*`)
  - Backend-only npm scripts from root `package.json` (`api:start`, `test`, `test:e2e`, `db:migrate`, `db:verify`)
- **KEEP (required for frontend, docs, dataset, verification)**:
  - `apps/web/` (preserved intact for React/Vite/Tailwind in P7)
  - Root `package.json` workspace config (for `apps/web`), `.gitignore`, `.env`, `.env.example`
  - `data/raw/`, `docs/`, `PHASE0_ARCHITECTURE_PLAN.md`, `BACKEND_MIGRATION_PLAN.md`
  - `spikes/mcp-sdk/` (preserved as Phase 1 evidence; no conflict)
  - Existing SQL migrations (`apps/api/sql/001..003.sql` — moved cleanly so history is preserved!)
  - `scripts/import-dataset.ts` (keep until replaced/archived or kept with root `tsx`; confirm before deleting!)

---

## 5. Risks & Mitigations

| Risk | Severity | Mitigation |
| --- | --- | --- |
| **Python 3.12 not installed locally** (only 3.11/3.10) | High | Use `uv python install 3.12` + isolated `apps/api/.venv` (never alters system Python) |
| **Official Python `mcp` SDK `2.4.1` API drift** | High | Inspect installed `mcp` package exports & test Streamable HTTP + Bearer auth immediately before writing all 8 tools |
| **Docker daemon not running** | Medium | Start Docker Desktop to test `docker build`; report honestly if daemon remains stopped |
| **~60h remaining until `2026-12-27 23:59 IST`** | High | Keep migration strictly 1:1 (zero feature creep!), reuse existing PostgreSQL tables/data verbatim, and verify side-by-side before cleanup |
| **Exact camelCase JSON parity** | Medium | Configure Pydantic v2 `alias_generator=to_camel` (`populate_by_name=True`) so REST & MCP JSON keys match existing contract byte-for-byte |
| **SQL transaction / race parity** | High | Use SQLAlchemy 2.x explicit transactions with `SELECT ... FOR UPDATE` and `FOR UPDATE SKIP LOCKED` + verify 10× parallel `place_order` and 10× cancel-vs-simulator tests |

---

## 6. Testing & Verification Strategy

1. Verify Python `mcp` `2.4.1` Streamable HTTP + Bearer auth API.
2. Run **full `pytest` suite** covering all 20 required checks: register/login/logout, SHA-256 token & expiry/revocation/RFC 8707, profile invalidation, catalog & overnight hours, fail-closed `allergens: []` & untracked allergens, closed `R013`, cart `add`/`set`/zero qty, budget & `RAISES_PROFILE_BUDGET`, `> ₹2,000` dual ack, atomic `place_order`, 10× parallel `place_order` race, IDOR matrix, 10× cancel-vs-simulator race, SSE header auth & events, all 8 MCP tools, MCP `401` rejections, **MCP Inspector `2.20.0 --cli` `--strict`**, full `PLACED→DELIVERED` lifecycle, replay prevention, two-user isolation.
3. Verify PostgreSQL data untouched: `restaurants = 120`, `dishes = 3000`, `injection_suspected = 8`, `closed_restaurants = 9`, `twiggy_app` non-superuser + DDL denied.
4. Only **after** every test passes, remove obsolete Node.js backend files/deps and re-run verification.
5. Build Docker image (`docker build`) once Docker Desktop daemon is running.
