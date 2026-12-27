# Twiggy Genie — System Architecture

## 1. High-Level Diagram

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    WEB["Genie Web App (React 18 + Vite + TS · AWS Amplify)"]
    EXT["External MCP Clients (Claude / Cursor / VS Code / Inspector)"]
  end

  subgraph Edge["Edge / TLS (AWS EC2 · ap-south-1)"]
    CADDY["Caddy 2 (Auto Let's Encrypt HTTPS · SSE flush)"]
  end

  subgraph API["FastAPI Backend (apps/api · Docker)"]
    AUTH["Auth & Profile Routes (/api/eval/token, /api/auth/*, /api/profile)"]
    REST["Commerce REST & SSE (/api/restaurants, /api/cart, /api/orders, /stream)"]
    AGENT["Genie Agent (/api/agent/chat SSE)"]
    MCP["Remote MCP Server (/mcp · Streamable HTTP · 8 Tools)"]
    SVC["Domain Services & Guardrails (safety, availability, budget, cart, order)"]
    SIM["Order Simulator (FOR UPDATE SKIP LOCKED)"]
  end

  subgraph LLM["AI Provider Boundary (FallbackLlmProvider)"]
    BED["BedrockProvider (Claude Haiku 5.5 · EC2 IAM Role)"]
    GEM["GeminiProvider (gemini-3.5-flash-lite fallback)"]
    OAI["OpenAICompatibleProvider (Cloudflare / Groq / Ollama)"]
  end

  DB[("PostgreSQL 16 (prod) / 18 (local)\n120 restaurants · 3,000 dishes")]

  WEB -->|"Bearer Header + Fetch SSE"| CADDY
  EXT -->|"Bearer Header · Streamable HTTP"| CADDY
  CADDY --> AUTH
  CADDY --> REST
  CADDY --> AGENT
  CADDY --> MCP
  AGENT -->|"MCP Tool Calls ONLY (no bypass)"| MCP
  AGENT <-->|"Function Calling + automatic failover"| BED
  BED -.->|"failover"| GEM
  GEM -.->|"optional failover"| OAI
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
| **Provider-Independent AI** | `LlmProvider` Protocol, `BedrockProvider` (IAM role, Converse API), `GeminiProvider` (`thought_signature` preservation), `OpenAICompatibleProvider` (Cloudflare/Groq/Ollama), `FallbackLlmProvider`, `McpToolBridge` (calls `/mcp` exclusively) | `apps/api/app/ai/` |
| **Order Simulator** | Advances orders linearly `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` safely across concurrent workers | `apps/api/app/simulator/` |
| **Genie Web App** | Landing page (`FloatingFoodHero`), 3D-flip Auth screen, Saffron Light/Dark theme, streaming chat (timeout/cancel/retry, safe Markdown renderer, instant cart sync), catalog description sanitizer, live cart & preview gate, SSE tracker | `apps/web/` |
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
6. **Untrusted data separation**: Catalog descriptions returned by `search_restaurants` and `get_menu` are flagged `untrusted_catalog` and wrapped in `<untrusted_catalog_data>` delimiters before reaching the LLM. The frontend also runs `sanitizeCatalogDescription` so instruction-like listing copy is never rendered as normal text.
7. **Concurrency**: Deadlock-free lock order (`order_confirmations → carts`), atomic `FOR UPDATE SKIP LOCKED` simulator ticks, and pre-update `SELECT status ... FOR UPDATE` cancellation locking (verified via 10× parallel race tests in `test_commerce_and_mcp.py` and `test_audit_fixes.py`).
8. **XSS safety**: Frontend never uses `dangerouslySetInnerHTML`, keeps tokens strictly in `sessionStorage`, and sets a Content-Security-Policy in `apps/web/index.html`.

---

## 5. Production Deployment (AWS `ap-south-1`)

- **Frontend:** AWS Amplify Hosting (`apps/web`, auto-deploy from `main`) → https://twiggy-genie-0i25ar.amplify.app/
- **Backend + `/mcp` + PostgreSQL 16:** AWS EC2 `t3.micro` running `deploy/docker-compose.prod.yml` (`db`, `api`, `caddy:2-alpine` with Let's Encrypt HTTPS & SSE `flush_interval -1`) → https://twiggy-genie-ai.duckdns.org/
- **AI Credentials:** Zero AWS access keys on disk — EC2 uses IAM role `twiggy-ec2-bedrock-role` for Bedrock with automatic failover to Gemini.
- **Database Import:** Reproducible `scripts/import_dataset.py` downloads the official `twiggy_genie_v1` ZIP and idempotently upserts `120` restaurants, `3,000` dishes, and `8` `injection_suspected` flags.

---

## 6. Evaluation & Testing Strategy

- **Unit & Integration (`pytest`)**: `23/23` passing covering ETA math, overnight hours, diet/allergen safety, budget truth table, multi-provider AI failover, UUID validation, bounded pagination, exact cancel audit status, MCP allowed hosts, 10× concurrent placement race, 10× cancel-vs-simulator race, SSE header auth, all 8 MCP tools, and multi-turn agent loop.
- **End-to-End (`evals/run_eval.py`)**: Real Gemini + `/mcp` + PostgreSQL evaluation on **26 official `intents.json` cases + 6 supplemental adversarial traps**, checking real DB rows (`32/32` passing with `0` safety violations on Run #2).
- **Live Cloud Verification**: Verified `401` unauthenticated rejection, `POST /api/eval/token`, MCP `initialize`, `tools/list` (`8/8` exact tools), CORS preflight, and full browser account creation + chat flow on AWS.
- **Static & Build**: `npm run typecheck` (`@twiggy/shared`), `npm run build --workspace=@twiggy/web` (clean production build).

---

## 7. Data Model Summary (`apps/api/sql/001..004.sql`)

- **Catalog (`001_catalog.sql`):** `restaurants` (`id`, `name`, `city`, `cuisine`, `description`, `lat/lng`, `rating`, `open_hours`, `is_open`, `price_band`, `injection_suspected`), `dishes` (`id`, `restaurant_id`, `veg_type`, `jain_friendly`, `spice_level`, `allergens[]`, `price`, `prep_minutes`, `rating`).
- **Platform (`002_core_platform.sql`):** `users` (`id` UUID, `email`, `full_name`, `password_hash`, `is_eval_user`), `user_profiles` (`user_id`, `city`, `delivery_address`, `diet`, `allergens[]`, `budget`), `auth_tokens` (`token_hash`, `resource_uri`, `expires_at`, `revoked_at`).
- **Commerce (`003_commerce.sql`):** `carts`, `cart_items`, `order_confirmations` (`token_hash`, `cart_version`, `expires_at`, `used_at`, `invalidated_at`), `orders`, `order_items`, `order_status_events`.
- **Chat (`004_conversations.sql`):** `chat_sessions`, `chat_messages` (scoped per `user_id`, stores tool traces and token/cost metadata).

---

## 8. Key Architectural Trade-Offs

- **Fail-closed allergens (`[]` = `UNKNOWN`) vs. catalog recall:** Fewer dishes appear for allergic users, preventing false safety claims on untagged items.
- **Direct Gemini 3.5 Flash-Lite in production vs. Bedrock primary:** Switched production config to Gemini direct (`~1.38s` latency, `$0` AWS Bedrock cost while EC2 runs on credits) while keeping the `LlmProvider` boundary + `BedrockProvider` ready for instant switchback.
- **EC2 Docker Compose + DuckDNS + Caddy vs. managed PaaS:** Single `t3.micro` runs PostgreSQL, FastAPI, `/mcp`, order simulator, and auto-HTTPS together within AWS credits, at the trade-off of manual IP update if the instance stops without an Elastic IP.
- **SessionStorage bearer token vs. HttpOnly cookie:** Simplifies header-based SSE (`fetch`) and MCP parity across web and external clients, paired with strict CSP and zero `dangerouslySetInnerHTML`.
- **Single-use hashed `cfm_` confirmation tokens vs. prompt-only confirmation:** Slightly more backend state and locking complexity, but makes unapproved or replayed LLM orders impossible in code.
