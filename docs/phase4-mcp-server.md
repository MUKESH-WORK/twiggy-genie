# Twiggy Genie — Phase 4: Remote MCP Server (Exact 8 Tools)

> **Date**: `2026-12-24`
> **Scope**: Replaced temporary `health_check` tool with the **exact 8 mandatory Twiggy Genie MCP tools** over stateless Streamable HTTP (`/mcp`) with Bearer authentication, Zod v4 schemas, structured error/remediation responses, automated e2e tests, and official **MCP Inspector `2.20.0 --cli`** verification.
> **Still untouched**: `001_catalog.sql`, `002_core_platform.sql`, `003_commerce.sql`, `spikes/mcp-sdk/`, `PHASE0_ARCHITECTURE_PLAN.md`, `dataset-audit.md`, `mcp-sdk-verification.md`, original dataset ZIP.

---

## 1. Exact 8 MCP Tools Exposed at `/mcp`

| # | Tool Name | Source File | Delegates To | Key Rules |
| --- | --- | --- | --- | --- |
| 1 | `search_restaurants` | `src/mcp/tools/catalog.ts` | `searchRestaurants` | Defaults `city` to profile city; labels `dataTrust: "untrusted_catalog"`; marks closed restaurants |
| 2 | `get_menu` | `src/mcp/tools/catalog.ts` | `getRestaurantMenu` | Hides unsafe dishes by default; `includeUnsafe: true` is display-only |
| 3 | `add_to_cart` | `src/mcp/tools/cart.ts` | `mutateCartItem` | `mode="add"` increments (`0` invalid); `mode="set"` replaces (`0` removes); diet, fail-closed allergens, closed restaurant, non-sticky `allowBudgetOverride` |
| 4 | `view_cart` | `src/mcp/tools/cart.ts` | `buildCartView` | Scoped strictly to authenticated user; live safety/open/budget status |
| 5 | `preview_order` | `src/mcp/tools/orders.ts` | `createOrderPreview` | Issues opaque `cfm_` token (`TTL=300s`), snapshots `cartVersion`, sets `budgetOverrideReason` (`RAISES_PROFILE_BUDGET` etc.), `requiresBudgetOverrideAck`, `requiresHighValueAck` (`> ₹2,000`) |
| 6 | `place_order` | `src/mcp/tools/orders.ts` | `placeOrderAtomic` | Enforces owner, expiry, single-use, cart version, open restaurant, safety, `budgetOverrideConfirmed`, `highValueConfirmed` |
| 7 | `track_order` | `src/mcp/tools/orders.ts` | `getOrderById` / `listOrders` | Defaults to latest active order (or latest order) when `orderId` omitted; runs lazy catch-up |
| 8 | `cancel_order` | `src/mcp/tools/orders.ts` | `cancelOrder` | Strictly allowed only in `PLACED` or `ACCEPTED` |

- **Error handling (`src/mcp/errors.ts`)**: All domain errors return `{ isError: true, content: [{ type: 'text', text: JSON.stringify({ code, message, details?, remediation }) }] }`.
- **Auth**: Every request goes through `requireBearerAuth` (`@modelcontextprotocol/express@2.0.3`) backed by `verifyBearerToken` (SHA-256 hash, timing-safe check, expiry, revocation, RFC 8707 resource binding). Zero `?token=` query-param auth accepted.

---

## 2. Actual Verification Results (`2026-12-24`)

| Verification | Command / Tool | Result | Actual Output |
| --- | --- | --- | --- |
| TypeScript check | `npm run typecheck` | **PASS** | Exit `0` across `@twiggy/shared` & `@twiggy/api` |
| Unit tests | `tests/guardrails.unit.ts` | **PASS** | `9 / 9` |
| Auth & MCP regression | `tests/eval-mcp.e2e.ts` | **PASS** | `2 / 2` (exact 8 tools, hashed tokens, all `401` rejections) |
| Commerce & race regression | `tests/commerce.e2e.ts` | **PASS** | `4 / 4` (incl. 10× `place_order` race & 10× cancel-vs-simulator race) |
| MCP 8-tools e2e | `tests/mcp-8-tools.e2e.ts` | **PASS** | `2 / 2`: happy path (`search→menu→add→view→preview→place→track` through `DELIVERED` without cancelling), replay rejected, dedicated early cancel (`PLACED→CANCELLED`), second cancel rejected, `includeUnsafe` display-only (`D0001` blocked), closed `R013` blocked, Jain blocked on non-Jain veg, `add` qty `0` rejected, `RAISES_PROFILE_BUDGET` + `> ₹2,000` dual ack, 2-user isolation |
| **MCP Inspector — No Auth** | `fnm exec --using=22.23.5 npx @modelcontextprotocol/inspector@2.20.0 --cli ...` | **PASS** | Rejected: `auth_required` (`Missing Authorization header`, exit `3`) |
| **MCP Inspector — `tools/list --strict`** | Same with Bearer token from `POST /api/eval/token` | **PASS** | Exit `0`; exact 8 mandatory tools, Draft 2020-12 schemas, zero portability errors |
| **MCP Inspector — `tools/call search_restaurants`** | `--tool-arg city=Bengaluru --tool-arg openOnly=true --tool-arg limit=2` | **PASS** | Exit `0`; returned `R001` (`Chaat Hub 1`, `etaMins: 34`) & `R031` (`Biryani Express 31`, `etaMins: 32`) w/ `dataTrust: "untrusted_catalog"` |
| Post-test DB state | `psql` count check | **PASS** | `users=0`, `orders=0`, `restaurants=120`, `dishes=3000` |

---

## 3. Files Created / Modified
- **Created**:
  - `apps/api/src/mcp/errors.ts`
  - `apps/api/src/mcp/tools/{catalog,cart,orders}.ts`
  - `apps/api/tests/mcp-8-tools.e2e.ts`
  - `docs/phase4-mcp-server.md`
- **Modified**:
  - `apps/api/src/mcp/server.ts` (wired exact 8 tools, exported `MANDATORY_MCP_TOOLS`, removed `health_check`)
  - `apps/api/src/app.ts` (passed `serviceOptions` into `createTwiggyMcpMount`)
  - `apps/api/tests/eval-mcp.e2e.ts` (updated tool list check to exact 8 tools; kept all security assertions)
  - `apps/api/package.json` (added `test:mcp` into `test`)

---

## 4. Next Phase
- **Phase 5 — Early Cloud Deployment Validation**: Prepare `git init`/GitHub repo, `apps/api/Dockerfile`, Neon Postgres + Render/Railway + Vercel setup (verifying real hosting pricing/sleep/DB limits before committing!).
- *Note*: Connecting a real external desktop/web MCP client (Claude Desktop / ChatGPT / Cursor) should be verified right after Phase 5 deploys the public HTTPS `/mcp` URL.
