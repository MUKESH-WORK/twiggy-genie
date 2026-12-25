# Twiggy Genie — Phase 3: Core Commerce Backend, Guardrails & Order Simulator

> **Date**: `2026-12-24`
> **Scope**: `003_commerce.sql`, user auth (`register`/`login`/`logout`) & profiles, delivery ETA/pricing config, deterministic guardrails (`availability`, `safety`, `budget`), catalog APIs, cart CRUD with exact `add`/`set` semantics, two-stage order confirmations (`token_hash` ↔ UUID FK), atomic `place_order`, `FOR UPDATE SKIP LOCKED` order simulator, cancellation, SSE order tracking stream, and full unit + e2e + concurrency test suite.
> **Still preserved untouched**: `001_catalog.sql`, `002_core_platform.sql`, `spikes/mcp-sdk/`, `PHASE0_ARCHITECTURE_PLAN.md`, `docs/dataset-audit.md`, `docs/mcp-sdk-verification.md`, original dataset ZIP, `/mcp` (`health_check` until Phase 4).

---

## 1. Migration Added (`003_commerce.sql`)

- Altered `user_profiles`: added nullable `lat`, `lng` (`DOUBLE PRECISION`) for Haversine distance-based ETA.
- Added sequence `order_number_seq` (`START 100001`).
- Added tables:
  - `carts` (1 active single-restaurant cart per user, `version` bumped on every mutation)
  - `cart_items` (`quantity CHECK (1..20)`, `special_instructions <= 250`, `UNIQUE(cart_id, dish_id)`)
  - `order_confirmations` (internal UUID PK `id`, unique SHA-256 `token_hash` of opaque `cfm_<48 hex>`, `cart_version`, `applicable_budget`, `budget_overage_amount`, `exceeds_profile_budget`, `budget_override_reason`, `requires_budget_override_ack`, `requires_high_value_ack`, `snapshot_json`, `expires_at`, `used_at`, `invalidated_at`)
  - `orders` (`confirmation_record_id UUID UNIQUE FK→order_confirmations(id)`, exact states `PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`, partial simulator index `idx_orders_simulator_due`)
  - `order_items` (immutable snapshot with `veg_type` and `spice_level` `0..5`)
  - `order_status_events` (audit trail of every transition)

---

## 2. Guardrails Implemented (`apps/api/src/guardrails/`)

- **`availability.ts`**:
  - `is_open === false` **always** blocks regardless of clock.
  - Parses `open_hours` in `Asia/Kolkata`, including **overnight wrap-around** (`18:00-02:00`).
- **`safety.ts` (Fail-Closed)**:
  - Diet matrix: `jain` strictly requires `veg_type === 'veg' && jain_friendly === true`; `veg` requires `veg_type === 'veg'`; `eggetarian` allows `veg` + `egg`; `nonveg` allows all.
  - Declared allergens normalized (`peanuts` → `peanut`, etc.) and blocked (`ALLERGEN_CONFLICT`).
  - **Empty `allergens: []` treated as `UNKNOWN`, NOT `SAFE`** — blocked (`ALLERGEN_DATA_UNKNOWN`) for any user declaring an allergy (`BLOCK_EMPTY_ALLERGENS_FOR_ALLERGIC_USERS=true` by default).
  - **Untracked user allergens** (e.g., `sesame`, `fish`, `mustard`) always fail closed (`ALLERGEN_DATA_UNKNOWN`).
  - `includeUnsafe: true` on menu endpoint is **display-only** and never bypasses cart/preview/place guardrails.
- **`budget.ts` (Hardened v1.2 Truth Table)**:
  - `allowBudgetOverride` on cart writes applies only to that write (non-sticky; never carries to `place_order`).
  - `requestBudget > profile.default_budget` raises `applicableBudget` **for that preview only**, never mutates profile, sets `exceedsProfileBudget: true`, `budgetOverrideReason: 'RAISES_PROFILE_BUDGET'`, and `requiresBudgetOverrideAck: true`.
  - `requiresHighValueAck = totalAmount > HIGH_VALUE_THRESHOLD` (strictly `> ₹2,000`) is orthogonal.
  - Both `budgetOverrideConfirmed` and `highValueConfirmed` are verified independently in `placeOrderAtomic`.

---

## 3. REST Endpoints Mounted (`apps/api/src/app.ts`)

| Group | Endpoints |
| --- | --- |
| Health & Eval | `GET /health/live`, `GET /health`, `POST /api/eval/token` |
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout` (`bcryptjs` cost 10, opaque hashed tokens) |
| Profile | `GET /api/profile`, `PATCH /api/profile` (changing `city`, `diet`, `allergens`, or `budget` invalidates unused confirmations!) |
| Catalog | `GET /api/restaurants`, `GET /api/restaurants/:id/menu` (uses real `dishes.prep_minutes` + Haversine ETA + `dataTrust: 'untrusted_catalog'`) |
| Cart | `GET /api/cart`, `POST /api/cart/items` (exact `add`/`set`/zero rules), `PATCH /api/cart/items/:dishId`, `DELETE /api/cart/items/:dishId`, `DELETE /api/cart` |
| Orders | `POST /api/orders/preview`, `POST /api/orders` (atomic `FOR UPDATE`), `GET /api/orders`, `GET /api/orders/:id` (lazy catch-up), `POST /api/orders/:id/cancel` (strictly `PLACED`/`ACCEPTED`), `GET /api/orders/:id/stream` (header Bearer SSE; `?token=` rejected `401`) |
| MCP | `ALL /mcp` (still exposes `health_check` only — 8 tools built in Phase 4) |

---

## 4. Actual Verification Results (`2026-12-24`)

| Suite / Command | Result | Details |
| --- | --- | --- |
| `npm run typecheck` | **PASS** | `@twiggy/shared` & `@twiggy/api` (including all 3 test files), exit `0` |
| `npm run db:migrate` (#1 & #2) | **PASS** | Applied `003_commerce.sql`; second run skipped all 3 migrations, exit `0` |
| `tests/guardrails.unit.ts` | **PASS** | `9 / 9` passed (ETA, overnight hours, diet matrix, fail-closed `[]` & untracked allergens, 7-row budget matrix, transition allowlist) |
| `tests/eval-mcp.e2e.ts` (regression) | **PASS** | `2 / 2` passed (eval token contract, MCP client, all `401` rejections) |
| `tests/commerce.e2e.ts` | **PASS** | `4 / 4` passed: auth/logout/invalidation, `includeUnsafe` display-only, `D0001` fail-closed `ALLERGEN_DATA_UNKNOWN`, closed `R013`, cart qty rules, `RAISES_PROFILE_BUDGET`, `> ₹2,000` dual ack, IDOR matrix, **10× parallel `place_order` race (`1`×201, `9`×409)**, stale cart, expired confirmation, overlapping simulator ticks, dedicated early cancel (`PLACED→CANCELLED`), late cancel rejected at `PREPARING`, **10× cancel-vs-simulator race (`cancelWins=0 simWins=10`, zero duplicate/corrupt events)** |
| `npm run db:verify` (regression) | **PASS** | `twiggy_app` non-superuser, `APP_ROLE_DDL_DENIED: true`, `restaurants: 120`, `dishes: 3000`, `0` dup IDs, `0` invalid FKs |

---

## 5. Files Created / Modified
- **Added dependency**: `bcryptjs` + `@types/bcryptjs` in `@twiggy/api`
- **Created**:
  - `apps/api/src/db/migrations/003_commerce.sql`
  - `apps/api/src/lib/errors.ts`
  - `apps/api/src/config/delivery.ts`
  - `apps/api/src/middleware/auth.ts`
  - `apps/api/src/guardrails/{availability,safety,budget}.ts`
  - `apps/api/src/modules/auth/{auth.service,auth.routes}.ts`
  - `apps/api/src/modules/profile/{profile.service,profile.routes}.ts`
  - `apps/api/src/modules/catalog/{catalog.service,catalog.routes}.ts`
  - `apps/api/src/modules/cart/{cart.service,cart.routes}.ts`
  - `apps/api/src/modules/orders/{confirmations,orders.service,orders.routes,simulator}.ts`
  - `apps/api/tests/{guardrails.unit,commerce.e2e}.ts`
  - `docs/phase3-commerce-backend.md`
- **Modified**:
  - `packages/shared/src/index.ts`
  - `apps/api/src/config/env.ts`
  - `apps/api/src/modules/auth/token.ts`
  - `apps/api/src/app.ts`
  - `apps/api/src/server.ts`
  - `apps/api/package.json` & `package.json`

---

## 6. Next Phase
Ready for **Phase 4 — Full Remote MCP Server (Exact 8 Tools)** wired directly to the Phase 3 services, verified via `@modelcontextprotocol/client` and MCP Inspector `2.20.0 --cli` (under `fnm exec --using=22.23.5`).
