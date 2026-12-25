# Twiggy Genie — Project Status & Next Steps

> **Updated**: `2026-12-25 12:18 IST` (~**59.7 hours** remaining until the **27 December 2026, 11:59 PM IST** submission deadline)
> **Live Hosting Requirement**: Keep deployed frontend, backend, `/mcp`, and persistent PostgreSQL live through **`2027-01-31`**.
> **Backend Stack**: **Python 3.12 + FastAPI + SQLAlchemy 2.x + Psycopg 3 + Official Python MCP SDK (`mcp==2.4.1`)** (migrated from Node.js/Express/TS; SQL migrations preserved in `apps/api/sql/`).

---

## 1. Completed & Verified So Far (Phases 0–4 + Python Backend Migration)

| Phase | Status | What Was Built & Verified | Reference Doc |
| --- | --- | --- | --- |
| **Phase 0** — Architecture Blueprint | **DONE** | Complete system blueprint (Final v1.2): architecture, DB/API/MCP contracts, hardened confirmation & budget rules, security model, testing & eval strategy | [PHASE0_ARCHITECTURE_PLAN.md](../PHASE0_ARCHITECTURE_PLAN.md) |
| **Phase 1.1** — Dataset Audit | **DONE** | Extracted & audited `twiggy_genie_v1`: **120 restaurants**, **3,000 dishes** (`25` each), **40 intents** (`13` unique texts), **8 prompt-injection descriptions** (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`), **9 closed restaurants**, **7 tracked singular allergens**, `spice_level 0..5`, `price_band 1..3`, overnight `18:00-02:00` hours, `875` dishes with `allergens: []` | [dataset-audit.md](dataset-audit.md) |
| **Phase 1.2** — Postgres Verification | **DONE** | Verified local PostgreSQL **`18.3`** running (`UTF8`, `Asia/Calcutta`); created safe `.env.example` | [phase2-database-setup.md](phase2-database-setup.md) |
| **Phase 1.3** — MCP SDK + Inspector | **DONE** | Historical Phase 1 Node spike preserved in `spikes/mcp-sdk/`. **MCP Inspector `2.20.0 --cli`** verified via `fnm exec --using=22.23.5` against both Node and Python `/mcp` | [mcp-sdk-verification.md](mcp-sdk-verification.md) |
| **Phase 2.1** — Monorepo & DB Setup | **DONE** | `npm workspaces` (`apps/web`, `packages/*`, `evals`), `.gitignore`, local `.env` (gitignored), `twiggy_genie` DB, least-privilege `twiggy_app` role (`rolsuper: false`, DDL denied), `001_catalog.sql`, idempotent importer (`120` restaurants / `3,000` dishes, `8` injection-flagged) | [phase2-database-setup.md](phase2-database-setup.md) |
| **Phase 2.2** — Eval Auth & Minimal `/mcp` | **DONE** | `002_core_platform.sql` (`users`, `user_profiles`, `auth_tokens`), SHA-256 hashed CSPRNG bearer tokens + expiry + revocation + RFC 8707 resource binding, `POST /api/eval/token` exact `{ "token": "..." }` contract | [phase2-auth-mcp.md](phase2-auth-mcp.md) |
| **Phase 3** — Commerce Backend, Guardrails & Simulator | **DONE** | `003_commerce.sql` (`carts`, `cart_items`, `order_confirmations`, `orders`, `order_items`, `order_status_events`), Haversine ETA, `register`/`login`/`logout` (`bcrypt`), `GET`/`PATCH /api/profile` (invalidates pending confirmations), catalog/menu APIs, fail-closed `safety_service.py` (`allergens: []` & untracked allergens blocked), overnight `availability_service.py`, hardened `budget_service.py` (`RAISES_PROFILE_BUDGET` + `> ₹2,000` orthogonal dual ack), cart `add`/`set`/zero semantics, atomic `place_order`, `FOR UPDATE SKIP LOCKED` simulator (`PLACED→ACCEPTED→PREPARING→OUT_FOR_DELIVERY→DELIVERED`), early-only cancel, header-Bearer SSE `/stream` | [phase3-commerce-backend.md](phase3-commerce-backend.md) |
| **Phase 4** — Full Remote MCP Server (8 Tools) | **DONE** | Stateless Streamable HTTP `/mcp` exposing the **exact 8 mandatory tools**: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` with Pydantic/MCP structured schemas and error/remediation responses | [phase4-mcp-server.md](phase4-mcp-server.md) |
| **Backend Migration** — Node/Express → Python/FastAPI | **DONE** | Migrated `apps/api` to isolated Python **`3.12.13`** (`apps/api/.venv`), FastAPI `0.168.4`, SQLAlchemy `2.1.10`, Psycopg `3.3.11`, `bcrypt 5.1.0`, `mcp 2.4.1`; preserved SQL migrations in `apps/api/sql/`, added `apps/api/Dockerfile`, `app/ai/provider.py` stub, removed obsolete Node backend files | [BACKEND_MIGRATION_PLAN.md](../BACKEND_MIGRATION_PLAN.md) |

### Latest Verified Test Totals (All Green)
- `apps/api/.venv/Scripts/python.exe -m pytest app/tests -v`: **PASS (`11 / 11`)**
  - `test_guardrails.py`: **6 / 6** — Haversine ETA, price breakdown, daytime/overnight hours, diet matrix & fail-closed allergens, 7-row budget truth table, linear simulator allowlist
  - `test_commerce_and_mcp.py`: **5 / 5** — DB dataset integrity (`120`/`3000`/`8`/`9`, `twiggy_app` non-superuser), eval token validation & `401` rejections (missing/bad/expired/revoked/wrong-resource/`?token=`), register/login/profile invalidation/logout, commerce guardrails + IDOR + 10× parallel `place_order` race + SSE header stream + full `PLACED→DELIVERED` + late cancel `409` + 10× cancel-vs-simulator race, end-to-end official Python MCP client over all 8 tools
- `npm run typecheck` (`@twiggy/shared`): **PASS (`0`)**
- **MCP Inspector `2.20.0 --cli`** (against Python/FastAPI `/mcp`): **PASS** — no-auth rejected (`auth_required`), `tools/list --strict` returned exact 8 tools with zero portability errors, `tools/call search_restaurants` succeeded
- **Docker build (`docker build -t twiggy-genie-api apps/api`)**: **NOT RUN** (Docker Desktop daemon not running locally)
- Post-test DB state: clean (`users=0`, `orders=0`, `restaurants=120`, `dishes=3000`, `injection_suspected=8`, `closed_restaurants=9`)

---

## 2. What Is Left — Next Steps (Phases 5–9)

| Next Phase | Est. Time | What We Will Build | Needs From You |
| --- | --- | --- | --- |
| **Phase 5** — Early Cloud Deployment Validation | `2–3 h` | `git init` + push to GitHub repo, `apps/api/Dockerfile`, Neon prod Postgres + import (`120`/`3,000`), deploy API+`/mcp` to Render/Railway (verify real pricing, sleep, DB limits!), test remote `/mcp` with Inspector while laptop is off | GitHub repo URL + hosting account choices (Neon, Render/Railway, Vercel) |
| **Phase 6** — Genie AI Agent + Streaming (`M4`, `G1`) | `5–6 h` | `004_conversations.sql`, `@google/genai` provider (configurable `GEMINI_MODEL` — verify live model & pricing first!), MCP client bridge calling **`/mcp`** (zero bypass!), untrusted-data prompt framing, multi-turn memory, approval & budget gates, SSE `/api/agent/chat` | **`GEMINI_API_KEY`** added to local `.env` (never shared in chat) |
| **Phase 7** — React Web App (`G2` Tool Trace, `G4` Live Tracker) | `6–7 h` | React 18 + Vite + Tailwind CSS in `apps/web`: `/login`, `/signup`, 3-pane chat UI, Preview Card (unchecked dual-ack checkboxes), Live Cart, Tool Trace tab (`G2`), Live Order Tracker (`G4`), `/discover`, `/orders`, `/profile`, strict CSP & `sessionStorage` + header SSE, deploy to Vercel/CF Pages | None (ready once P6 works) |
| **Phase 8** — Reproducible M6 Evaluation Suite + Fixes | `4–5 h` | `evals/` running ≥25 (target all `40`) official `intents.json` + **separate** supplemental suite (`eggetarian`, multi-turn, closed `R013`, direct injections, `allergens: []`, untracked allergens), asserting **real Postgres outcomes**, exporting real metrics (`latest.json`/`latest.md`) + failure/fix log | Active `GEMINI_API_KEY` |
| **Phase 9** — Final Docs, Real Client Proof & Freeze | `3–4 h` | Root `README.md`, 20-min `docs/walkthrough-guide.md`, connect 1 real external MCP client (Claude/ChatGPT/Cursor/VS Code), secret scan, clean clone check, final prod smoke test, **code freeze ~21:00 IST on Dec 27** | Confirm external MCP client test & submission form check |

*Protected debugging/integration buffer: reserve **`4–6 h`**. Defer `G3` and bonus items (`B1–B5`) unless Phase 8 finishes ahead of schedule.*

---

## 3. Recommended Immediate Next Move

You can pick either:
1. **Phase 6 (Genie AI Agent)** right now on localhost if you already have `GEMINI_API_KEY` in `.env` — fastest path to chatting with Genie over your real 8-tool MCP server!
2. **Phase 5 (Cloud Deploy)** right now if you want the public HTTPS `/mcp` link live first before building Genie & the React UI.
