# Twiggy Genie — Phase 2, Task 2: Core Platform, Eval Auth & Minimal MCP Slice

> **Date**: `2026-12-24`
> **Scope**: `002_core_platform.sql`, opaque Bearer-token hashing/verification, `POST /api/eval/token`, minimal authenticated Streamable HTTP `/mcp` server (`health_check` only), and automated official MCP client end-to-end tests.
> **Out of scope (deferred)**: Restaurant/menu REST APIs, cart/order/payment tables & routes, tracking/cancel, Genie agent/Gemini integration, frontend UI, cloud deployment.
> **Protected assets untouched**: `001_catalog.sql`, `PHASE0_ARCHITECTURE_PLAN.md`, `docs/dataset-audit.md`, `docs/mcp-sdk-verification.md`, original dataset ZIP, `spikes/mcp-sdk/`, `.env`.

---

## 1. Migration & Tables (`002_core_platform.sql`)

Preserves `001_catalog.sql` and uses PostgreSQL built-in `gen_random_uuid()` for internal UUID primary keys. **No** cart, order, payment, or delivery lifecycle tables were added yet.

| Table | Purpose | Key Constraints & Indexes |
| --- | --- | --- |
| `users` | Registered & evaluation user accounts | `id UUID PK`, `email TEXT UNIQUE NOT NULL`, `password_hash TEXT NOT NULL`, `is_eval_user BOOLEAN`, partial index `idx_users_is_eval_user` |
| `user_profiles` | Per-user city, address, diet, allergens, default budget | `user_id UUID PK FK→users(id) ON DELETE CASCADE`, `city IN (6 supported cities)`, `diet IN ('veg','jain','eggetarian','nonveg')`, `allergens <@ (7 tracked singular keys)`, `default_budget > 0` |
| `auth_tokens` | Hashed opaque bearer tokens & RFC 8707 resource binding | `id UUID PK`, `user_id UUID FK→users(id) ON DELETE CASCADE`, `token_hash TEXT UNIQUE (len=64 SHA-256 hex)`, `resource TEXT NOT NULL`, `scopes TEXT[]`, `expires_at TIMESTAMPTZ`, `revoked_at TIMESTAMPTZ`, indexes on `user_id` & `expires_at` |

- Plaintext bearer tokens are **never** stored in PostgreSQL or logged.
- `migrate.ts` grants `SELECT, INSERT, UPDATE, DELETE` on all tables (excluding `schema_migrations` DML) to least-privilege role `twiggy_app`.

---

## 2. Evaluation Token Contract (`POST /api/eval/token`)

Validated with Zod v4 (`EvalTokenRequestSchema` in `packages/shared/src/index.ts`).

### Example Request
```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```

### Example Response (`200 OK`)
```json
{
  "token": "twg_<opaque-token-redacted>"
}
```

### Validation & Error Behavior
- `diet`: must be one of `veg`, `jain`, `eggetarian`, `nonveg`.
- `allergens`: optional array (default `[]`). Known aliases are normalized (`peanuts` → `peanut`, `tree nuts` → `tree_nut`, etc.) and deduplicated; **unsupported allergens (e.g., `sesame`, `unknown_allergen`) are rejected with `400 VALIDATION_ERROR`** rather than silently discarded.
- `city`: validated case-insensitively against the 6 supported dataset cities (`Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, `Pune`); unsupported cities return `400 VALIDATION_ERROR`.
- `budget`: finite positive number (`<= 1,000,000`).
- Rate-limited per IP via `EVAL_RATE_LIMIT_PER_MIN` (returns `429 RATE_LIMITED`).

---

## 3. Authentication, Expiry & Resource Binding

- **Token format**: `twg_` + `24` CSPRNG bytes (`48` hex chars = `192` bits of entropy).
- **Storage**: SHA-256 hex digest stored in `auth_tokens.token_hash`; plaintext token returned **once** in HTTP response.
- **Verification (`apps/api/src/modules/auth/token.ts`)**:
  1. Rejects missing/malformed tokens outside length `16–256`.
  2. Looks up row by indexed `token_hash` joined with `users` + `user_profiles`, then re-verifies with `crypto.timingSafeEqual`.
  3. Rejects if `revoked_at IS NOT NULL` (`TOKEN_REVOKED`).
  4. Rejects if `expires_at <= now` (`TOKEN_EXPIRED`); default eval TTL is `EVAL_TOKEN_TTL_HOURS` (`24` hours).
  5. Enforces **RFC 8707 resource binding**: normalized `auth_tokens.resource` must match normalized `expectedMcpResource` (`WRONG_RESOURCE`).
  6. Maps all token auth failures to MCP `OAuthError(OAuthErrorCode.InvalidToken, ...)` → HTTP **`401`** with `WWW-Authenticate` header.
- **Query-parameter rejection**: `Authorization: Bearer <token>` header is required; `?token=...` query strings are ignored and return HTTP **`401`**.
- **No plaintext logging**: Neither `evalToken.routes.ts`, `token.ts`, `mcp/server.ts`, nor `eval-mcp.e2e.ts` logs raw tokens or passwords.

---

## 4. Minimal Authenticated MCP Server (`/mcp`)

Built using the verified Phase 1 stack (`@modelcontextprotocol/server@2.6.0`, `@modelcontextprotocol/express@2.0.3`, `@modelcontextprotocol/node@2.1.3`, `express@5.3.0`, `zod@4.6.7`).

- **Transport**: Stateless per-request Streamable HTTP (`createMcpHandler` + `toNodeHandler`).
- **Express guardrails**: `createMcpExpressApp({ host, allowedHosts, allowedOrigins, jsonLimit: '1mb' })` enables localhost DNS-rebinding Host/Origin validation automatically; `x-powered-by` disabled.
- **Endpoints mounted in `apps/api/src/app.ts`**:
  - `GET /health/live` — liveness (`200`)
  - `GET /health` — readiness with DB `SELECT 1` (`200` / `503`)
  - `POST /api/eval/token` — creates fresh eval user + profile + hashed Bearer token
  - `ALL /mcp` — authenticated Streamable HTTP endpoint (`requireBearerAuth` middleware)
- **Tool exposed (only 1)**: `health_check`
  - Input: `{ echo?: string (max 100) }`
  - Output (`structuredContent` + JSON text): `{ ok, server: "twiggy-genie-mcp", echo, userId, isEvalUser, city, diet, allergens, budget, timestamp }`
  - Identity is resolved strictly from verified server-side `authInfo.extra.twiggyUser` — client-supplied `userId` arguments are ignored.

---

## 5. Commands & Actual Verification Results (`2026-12-24`)

```bash
npm run typecheck
npm run db:migrate
npm run test:e2e
npm run db:verify
```

| Verification Step | Result | Actual Output |
| --- | --- | --- |
| `npm run typecheck` (`@twiggy/shared` + `@twiggy/api` incl. `tests/`) | **PASS** | Exit `0`, zero errors |
| `npm run db:migrate` (Run #1) | **PASS** | `SKIP 001_catalog.sql`, `APPLY 002_core_platform.sql` (`applied=1 skipped=1`), exit `0` |
| `npm run db:migrate` (Run #2 idempotency) | **PASS** | `SKIP 001_catalog.sql`, `SKIP 002_core_platform.sql` (`applied=0 skipped=2`), exit `0` |
| `npm run test:e2e` (`apps/api/tests/eval-mcp.e2e.ts` w/ `@modelcontextprotocol/client@2.6.0`) | **PASS** | `tests 2, suites 1, pass 2, fail 0` (exit `0`): invalid payloads (`400`), hashed storage (`token_hash !== token`), alias/city normalization, MCP initialize, `listTools === ['health_check']`, `callTool` user match, spoofed `userId` ignored, 2nd token creates distinct user, missing/invalid/`?token=`/expired/revoked/wrong-resource all return `401`, `/health` returns `200 db: "up"` |
| `npm run db:verify` regression | **PASS** | `twiggy_app`, `rolsuper: false`, `APP_ROLE_DDL_DENIED: true`, `restaurants: 120`, `dishes: 3000`, `0` duplicate IDs, `0` invalid FKs, `DB_VERIFY_PASSED` (exit `0`) |

---

## 6. Known Limitations & Remaining Work

- **Not yet implemented**: Commerce tables (carts, confirmations, orders, conversations, evals), auth register/login/logout, catalog/filter/ETA APIs, safety/budget guardrails, the 8 exact MCP tools, Genie agent/Gemini integration, frontend UI, cloud deployment.
- **Rate limiter**: Current per-IP limiter on `POST /api/eval/token` is in-memory (single-instance MVP); note for multi-replica deployments.
- **MCP Inspector**: Not re-run against this new `/mcp` server yet (verified on the identical SDK wiring in Phase 1 under `fnm exec --using=22.23.5`).
- **Reverse-proxy config**: When deploying behind Render/Railway (`HOST=0.0.0.0`), set `MCP_ALLOWED_HOSTS`, `ALLOWED_ORIGINS`, and `MCP_SERVER_INTERNAL_URL` to the public HTTPS URL/hostname.
