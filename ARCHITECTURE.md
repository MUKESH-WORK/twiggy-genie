# Twiggy Genie — System Architecture

## 1. High-Level Diagram

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    WEB["Genie Web App (React 18 + Vite + TS)"]
    EXT["External MCP Clients (Claude / Cursor / VS Code / Inspector)"]
  end

  subgraph API["FastAPI Backend (apps/api)"]
    AUTH["Auth & Profile Routes (/api/eval/token, /api/auth/*, /api/profile)"]
    REST["Commerce REST & SSE (/api/restaurants, /api/cart, /api/orders, /stream)"]
    AGENT["Genie Agent (/api/agent/chat SSE)"]
    MCP["Remote MCP Server (/mcp · Streamable HTTP · 8 Tools)"]
    SVC["Domain Services & Guardrails (safety, availability, budget, cart, order)"]
    SIM["Order Simulator (FOR UPDATE SKIP LOCKED)"]
  end

  subgraph LLM["AI Provider Boundary"]
    GEM["GeminiProvider (google-genai · gemini-3.5-flash-lite)"]
  end

  DB[("PostgreSQL 18 (twiggy_genie)\n120 restaurants · 3,000 dishes")]

  WEB -->|"Bearer Header + Fetch SSE"| AUTH
  WEB -->|"Bearer Header + Fetch SSE"| REST
  WEB -->|"Bearer Header + Fetch SSE"| AGENT
  EXT -->|"Bearer Header · Streamable HTTP"| MCP
  AGENT -->|"MCP Tool Calls ONLY (no bypass)"| MCP
  AGENT <-->|"Function Calling + thought_signature"| GEM
  AUTH --> SVC
  REST --> SVC
  MCP --> SVC
  SVC --> DB
  SIM --> DB
```

---

## 2. Core Components & Boundaries

| Component | Responsibility | Location |
| --- | --- | --- |
| **Catalog & Commerce DB** | Normalized restaurants, dishes, users, profiles, hashed tokens, carts, confirmations, orders, status events, chat history | `apps/api/sql/001..004.sql` |
| **Domain Service Layer** | Single source of truth for diet/allergen checks, overnight hours, Haversine ETA, budget truth table, cart locks, and atomic checkout | `apps/api/app/services/` |
| **Remote MCP Server** | Stateless Streamable HTTP `/mcp` with RFC 8707 resource validation, DNS rebinding protection (`_build_allowed_hosts`), and exact 8 tools | `apps/api/app/mcp/` |
| **Provider-Independent AI** | `LlmProvider` Protocol, `GeminiProvider` (`thought_signature` preservation + backoff), `McpToolBridge` (calls `/mcp` exclusively), Genie orchestrator | `apps/api/app/ai/` |
| **Order Simulator** | Advances orders linearly `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` safely across concurrent workers | `apps/api/app/simulator/` |
| **Genie Web App** | Landing page (`FloatingFoodHero`), 3D-flip Auth screen, Saffron Light/Dark theme, streaming chat with expandable MCP traces, live cart & preview gate, SSE tracker | `apps/web/` |
| **M6 Evaluation Suite** | Runs real official `intents.json` + supplemental adversarial traps end-to-end and asserts real PostgreSQL state | `evals/run_eval.py` |

---

## 3. Two-Stage Checkout & Confirmation Token Flow

```mermaid
sequenceDiagram
  participant User as User / AI Client
  participant MCP as /mcp (FastAPI)
  participant DB as PostgreSQL

  User->>MCP: preview_order(requestBudget?)
  MCP->>DB: Validate cart, open hours, diet, allergens, budget
  MCP->>DB: Insert order_confirmations (SHA-256 token_hash, cart_version, expires_at)
  MCP-->>User: { confirmationId: "cfm_...", breakdown, ack flags }

  Note over User: Explicit human approval required!

  User->>MCP: place_order(confirmationId, budgetOverrideConfirmed, highValueConfirmed)
  MCP->>DB: BEGIN · SELECT order_confirmations FOR UPDATE
  MCP->>DB: Verify owner, unused, unexpired, not invalidated, ack flags
  MCP->>DB: SELECT carts FOR UPDATE · verify cart_version unchanged
  MCP->>DB: Re-check restaurant open + dish safety
  MCP->>DB: Mark used_at = now() · INSERT orders, order_items, status_event · clear cart
  MCP-->>User: { id, orderNumber, status: "PLACED", ... }
```

**Why the confirmation ID lives in backend code:**
Prompts can be misinterpreted or bypassed via prompt injection. Storing only the **SHA-256 hash** of an opaque single-use `cfm_` token linked to `(user_id, cart_id, cart_version, expires_at)` guarantees that **no LLM or replayed/concurrent request** can ever place an unapproved, modified, expired, or cross-user order.

---

## 4. Security & Isolation Guarantees

1. **Authentication**: CSPRNG opaque tokens (`twg_...`) stored solely as SHA-256 hex digests, checked via `hmac.compare_digest`, bound to `MCP_RESOURCE_URI` (RFC 8707), header-only (`?token=` rejected with `401`).
2. **Passwords**: `bcrypt` hashing via `bcrypt.hashpw` / `bcrypt.checkpw`.
3. **Database least privilege**: Runtime app connects as `twiggy_app` (`NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, DDL denied).
4. **Allergen fail-closed rule**: `allergens: []` on any dish is classified as `UNKNOWN` and **blocked** for users with declared allergies.
5. **Budget independence**: Cart `allowBudgetOverride` never carries over to `place_order`. `RAISES_PROFILE_BUDGET` and `> ₹2,000` (`highValueConfirmed`) are enforced independently.
6. **Untrusted data separation**: Catalog descriptions returned by `search_restaurants` and `get_menu` are flagged `untrusted_catalog` and wrapped in `<untrusted_catalog_data>` delimiters before reaching Gemini.
7. **Concurrency**: Deadlock-free lock order (`order_confirmations → carts`), atomic `FOR UPDATE SKIP LOCKED` simulator ticks, and pre-update `SELECT status ... FOR UPDATE` cancellation locking (verified via 10× parallel race tests in `test_commerce_and_mcp.py` and `test_audit_fixes.py`).
8. **XSS safety**: Frontend never uses `dangerouslySetInnerHTML`, keeps tokens strictly in `sessionStorage`, and sets a Content-Security-Policy in `apps/web/index.html`.

---

## 5. Evaluation & Testing Strategy

- **Unit & Integration (`pytest`)**: `19/19` passing covering ETA math, overnight hours, diet/allergen safety, budget truth table, UUID validation, bounded pagination, exact cancel audit status, MCP allowed hosts, 10× concurrent placement race, 10× cancel-vs-simulator race, SSE header auth, all 8 MCP tools, and multi-turn agent loop.
- **End-to-End (`evals/run_eval.py`)**: Real Gemini + `/mcp` + PostgreSQL evaluation on **26 official `intents.json` cases + 6 supplemental adversarial traps**, checking real DB rows (`32/32` passing with `0` safety violations on Run #2).
- **Static & Build**: `npm run typecheck` (`@twiggy/shared`), `npm run build --workspace=@twiggy/web`, `21st check` (`0` errors on landing/auth/UI).
