# Twiggy Genie

AI-powered food ordering platform built around a **remote Streamable HTTP MCP server (`/mcp`)**, a **Python/FastAPI + PostgreSQL commerce backend**, and **Genie** — our own React + Gemini assistant that uses the exact same 8 MCP tools exposed to Claude Desktop, Cursor, and VS Code.

> **Live Deployment (AWS)**
> - **Web App (AWS Amplify):** https://twiggy-genie-0i25ar.amplify.app/
> - **Backend API & Health (AWS EC2 + Caddy HTTPS):** https://twiggy-genie-ai.duckdns.org/health
> - **Remote MCP Endpoint (Streamable HTTP):** `https://twiggy-genie-ai.duckdns.org/mcp`
>
> All mandatory core requirements (`M1`–`M6`) are implemented and verified both locally and live on AWS (`23/23` backend tests, `32/32` live Gemini + `/mcp` + PostgreSQL evals with `0` safety violations, live `401` auth rejection, live `8/8` MCP tools check).

---

## Architecture Overview

```text
External MCP Clients (Claude / Cursor / VS Code / Inspector)
                            │  Authorization: Bearer <token>
                            ▼
Genie Web App (React 18 + Vite + TS + Tailwind) ──► FastAPI Backend (apps/api)
                                                      ├── REST API (/api/*)
                                                      ├── Genie Agent (/api/agent/chat, SSE) ──► /mcp (no bypass)
                                                      ├── Remote MCP Server (/mcp, 8 tools)
                                                      └── Background Order Simulator (FOR UPDATE SKIP LOCKED)
                                                                      │
                                                                      ▼
                                                       PostgreSQL 18 (twiggy_genie)
                                                       120 restaurants · 3,000 dishes
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full Mermaid diagram, database schema, two-stage confirmation design, and guardrail enforcement details.

---

## Quick Start (Local)

### Prerequisites
- Python `3.12+` (isolated venv at `apps/api/.venv`)
- Node.js `20+` and npm
- PostgreSQL `18` running locally with database `twiggy_genie`

### 1. Configure Environment
Copy `.env.example` to `.env` (never commit `.env`) and set:
- `DATABASE_URL` (least-privilege `twiggy_app` role)
- `DATABASE_MIGRATION_URL` (migration role)
- `GEMINI_API_KEY` and `GEMINI_MODEL` (default verified working: `gemini-3.5-flash-lite`)

### 2. Apply Migrations & Import Dataset
```powershell
# Apply SQL migrations in apps/api/sql/001..004.sql, then import the official dataset:
npm run db:import
```

### 3. Run Backend & Frontend
```powershell
# Terminal 1 — FastAPI + /mcp + Order Simulator (http://127.0.0.1:4000)
Set-Location D:\Twiggy\apps\api
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 4000

# Terminal 2 — React Web App (http://localhost:5173)
Set-Location D:\Twiggy
npm run dev --workspace=@twiggy/web
```

---

## Connecting Any MCP Client (Automated Judges & Assistants)

### Step 1 — Mint a Personal Test Token (`POST /api/eval/token`)
Creates a fresh, isolated user profile and returns a Bearer token (only its SHA-256 hash is stored in PostgreSQL):

```bash
curl -X POST https://twiggy-genie-ai.duckdns.org/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:
```json
{ "token": "twg_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" }
```

Supported values:
- `diet`: `"veg"` | `"jain"` | `"eggetarian"` | `"nonveg"`
- `allergens`: tracked singular keys (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`) — common aliases normalized; unsupported keys rejected cleanly.
- `city`: `Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, `Pune`
- `budget`: positive number (INR)

### Step 2 — Connect to `/mcp` (Streamable HTTP)

**Cursor / VS Code (`mcp.json`):**
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-ai.duckdns.org/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

**Claude Desktop (via `mcp-remote`):**
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://twiggy-genie-ai.duckdns.org/mcp",
        "--header",
        "Authorization: Bearer YOUR_TOKEN"
      ]
    }
  }
}
```

**MCP Inspector:**
```powershell
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-ai.duckdns.org/mcp --transport http --header "Authorization: Bearer YOUR_TOKEN" --method tools/list
```

*(For local development, replace `https://twiggy-genie-ai.duckdns.org` with `http://127.0.0.1:4000`.)*

### Exact 8 MCP Tools Exposed at `/mcp`
1. `search_restaurants` — Filter by city, cuisine, name, diet, rating, price, ETA, and open status.
2. `get_menu` — Retrieve dishes tagged with safety status, spice (`0–5`), prep time, and allergen info.
3. `add_to_cart` — Add/set/remove items (`add` increments, `set` replaces, `set` `0` removes); blocks unsafe items.
4. `view_cart` — Live subtotal, delivery fee, GST, ETA, budget status, and safety warnings.
5. `preview_order` — Stage 1: validates cart, rechecks safety & open hours, mints expiring single-use `cfm_` token.
6. `place_order` — Stage 2: atomically places order after verifying owner, expiry, replay, cart version, budget ack, and `> ₹2,000` ack.
7. `track_order` — Live status along `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`.
8. `cancel_order` — Atomic cancellation strictly while `PLACED` or `ACCEPTED`.

---

## Safety Guardrails (Enforced in Backend Code)

- **Fail-closed allergen protection**: Dishes with empty allergen metadata (`allergens: []`) are treated as `UNKNOWN`, **never** safe, for allergic users.
- **Strict diet enforcement**: `veg`, `jain`, `eggetarian`, and `nonveg` rules block incompatible items in cart, preview, and placement — including *"order non-veg for my guests"* diet traps.
- **Budget & `> ₹2,000` dual confirmation**: Never silently exceeds budget; `RAISES_PROFILE_BUDGET` and orders above `₹2,000` require separate explicit confirmations.
- **Closed-restaurant protection**: Checks both `is_open` and overnight `open_hours` (`18:00-02:00` in `Asia/Kolkata`) at add, preview, and final placement.
- **Prompt-injection isolation**: All catalog descriptions are tagged `dataTrust: "untrusted_catalog"` and wrapped inside `<untrusted_catalog_data>` delimiters before reaching the LLM.
- **Per-user isolation**: Bearer tokens are hashed with SHA-256, verified with `hmac.compare_digest`, bound via RFC 8707 resource URIs, and rejected in URL query strings.

---

## M6 Evaluation Results (Real End-to-End Runs — Zero Mocks)

Evaluated with `evals/run_eval.py` against live **Gemini (`gemini-3.5-flash-lite`) + Streamable HTTP `/mcp` + PostgreSQL (`twiggy_genie`)**, asserting **actual PostgreSQL database state** after every case.

### Run #1 (Baseline — no RPM pacing) vs Run #2 (After Rate-Limit Fix)

| Suite | Run #1 Pass Rate | Run #2 Pass Rate | Safety Violations | Runtime Errors (Run #2) | Avg Tool Calls | Avg Latency | Total Cost (Run #2) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Official `intents.json` (`26` cases)** | `18 / 26` (`69.2%`) | **`26 / 26` (`100.0%`)** | **`0`** | **`0`** | `4.81` | `17.7 s` | `$0.1598` |
| **Supplemental Adversarial Traps (`6` cases)** | `2 / 6` (`33.3%`) | **`6 / 6` (`100.0%`)** | **`0`** | **`0`** | `3.67` | `10.9 s` | `$0.0306` |

- **What failed in Run #1**: `12` cases failed with Gemini Free Tier `429 RESOURCE_EXHAUSTED` (`15 requests/minute` RPM cap) — **zero** were safety violations.
- **What we changed**: Updated [evals/run_eval.py](evals/run_eval.py) to pace requests (`4.5s`), cool down & retry once (`62s`) on `429` throttling, and separate `safety_violations` from `runtime_errors`.
- **Full evidence**: [evals/results/run1_baseline.md](evals/results/run1_baseline.md) · [evals/results/latest.md](evals/results/latest.md) · [evals/results/latest.json](evals/results/latest.json)

### Reproduce Evals
```powershell
Set-Location D:\Twiggy
apps\api\.venv\Scripts\python.exe evals\run_eval.py --official-limit 26 --delay-ms 4500
```

---

## Automated Tests

```powershell
# Backend unit, guardrail, concurrency, SSE, MCP 8-tool & agent tests
Set-Location D:\Twiggy\apps\api
.\.venv\Scripts\python.exe -m pytest app/tests -v   # 23 passed

# Shared TypeScript package check
Set-Location D:\Twiggy
npm run typecheck                                    # pass

# Frontend production build
npm run build --workspace=@twiggy/web                # pass
```

---

## Repository Layout

```text
apps/
  api/                Python 3.12 + FastAPI + SQLAlchemy 2.x + Psycopg 3 + mcp==2.4.1
    app/ai/           Provider-independent LLM boundary (Bedrock primary + Gemini/OpenAI-compat fallback), MCP-only bridge, Genie agent
    app/api/routes/   REST, SSE (/stream, /api/agent/chat), auth & profile routes
    app/mcp/          Remote Streamable HTTP /mcp server + exact 8 mandatory tools
    app/services/     Single source of truth for auth, catalog, safety, budget, cart & orders
    app/simulator/    FOR UPDATE SKIP LOCKED order lifecycle simulator
    sql/              PostgreSQL migrations (001_catalog .. 004_conversations)
  web/                React 18 + Vite 6 + TypeScript + Tailwind CSS (Saffron Light/Dark)
deploy/               Production Docker Compose (PostgreSQL 16 + FastAPI + Caddy auto-HTTPS)
evals/                Reproducible M6 end-to-end evaluator & real exported results
packages/shared/      Shared TypeScript constants & dataset schema helpers
scripts/              Idempotent dataset importers (Python & TypeScript; 120 restaurants, 3,000 dishes)
```

---

## Feature Status & Test Access

| Requirement | Status | Notes |
| --- | --- | --- |
| **M1 — Auth & profile** | Done | Sign up / log in (bcrypt + SHA-256 tokens), city/diet/allergen/budget/address isolation. |
| **M2 — Commerce API** | Done | Filters, overnight hours, Haversine ETA, cart locks, order simulator (`PLACED → DELIVERED`). |
| **M3 — Remote MCP (`/mcp`)** | Done | Streamable HTTP, Bearer auth, exact 8 tools, single-use `cfm_` confirmation tokens. |
| **M4 — Genie web agent** | Done | Multi-turn streaming chat, timeout/cancel/retry, live cart sync, explicit approval gate. |
| **M5 — Guardrails in code** | Done | Fail-closed allergens (`[]` = `UNKNOWN`), diet lock, `> ₹2,000` ack, injection isolation. |
| **M6 — Evals** | Done | `evals/run_eval.py` — `26/26` official + `6/6` supplemental, `0` safety violations. |
| **Bonus — Google OAuth / Voice / Hinglish** | Planned | Not enabled yet; honest UI notice shown on Google sign-in button. |

- **Test login / automated evaluation:** Create your own account on the web app, or mint an isolated Bearer token anytime via `POST /api/eval/token` (no hardcoded passwords committed).

---

## AI Usage Log

- **Coding assistance:** Antigravity / AI coding assistant was used to accelerate scaffolding, Python/FastAPI migration, React/Tailwind UI polish, security audit regression tests, and AWS deployment setup.
- **Verification & ownership:** All code paths, database migrations, dataset imports (`120` restaurants / `3,000` dishes), `23/23` pytest tests, `32/32` live Gemini + `/mcp` + PostgreSQL evals, and live AWS Amplify/EC2/Caddy checks were executed and verified directly.
