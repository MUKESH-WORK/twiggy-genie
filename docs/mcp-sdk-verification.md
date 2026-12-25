# Twiggy Genie — MCP SDK Compatibility Verification (`BLK-4` Spike)

> **Date**: `2026-12-24`
> **Spike Location**: `D:\Twiggy\spikes\mcp-sdk\` (isolated from root — no monorepo `package.json`, no DB, no migrations, no commerce tools, no Genie agent, no `.env` or real credentials).
> **Strict Restrictions Observed**: Did not modify `PHASE0_ARCHITECTURE_PLAN.md` or `docs/dataset-audit.md`. Added root `.gitignore` before installing packages.

---

## 1. Environment & Runtimes

| Tool | Inspected Version | Notes |
| --- | --- | --- |
| Node.js (system / project runtime) | `v20.20.1` | Preserved untouched (`C:\Program Files\nodejs\node.exe`); meets MCP SDK v2 `engines: ">=20"` |
| `fnm` (isolated Node manager) | `1.39.0` | `v22.23.5` already installed inside `fnm` (used solely for MCP Inspector `2.20.0`; `nvm-windows` not installed) |
| npm | `10.8.2` | Clean install, zero peer-dependency warnings |
| TypeScript (`tsc`) | `5.9.3` | Installed locally inside spike `devDependencies` (`"typescript": "^5.8.0"`) |
| `tsx` | `^4.19.0` | Used to run TS directly during spike |
| Docker | `29.8.2` | Installed on host (daemon not running during check) |

---

## 2. Official MCP Package Line Comparison (Verified via `npm view`)

| Package | Latest Version | Node Engine | Zod Requirement | Status |
| --- | --- | --- | --- | --- |
| **`@modelcontextprotocol/server`** | **`2.6.0`** | `>=20` | `zod: ^4.2.0` (bundled dep) | **Selected (v2 modular stable)** |
| **`@modelcontextprotocol/client`** | **`2.6.0`** | `>=20` | `zod: ^4.2.0` (bundled dep) | **Selected (v2 modular stable)** |
| **`@modelcontextprotocol/node`** | **`2.1.3`** | `>=20` | peer: `@modelcontextprotocol/server: ^2.6.0` | **Selected (`toNodeHandler`)** |
| **`@modelcontextprotocol/express`** | **`2.0.3`** | `>=20` | peer: `express: ^4.18.0 \|\| ^5.0.0`, `server: ^2.6.0` | **Selected (`createMcpExpressApp`, `requireBearerAuth`)** |
| `@modelcontextprotocol/sdk` | `1.32.3` | `>=18` | `zod: ^3.25 \|\| ^4.0` | Not selected (legacy v1 monolithic maintenance line) |
| `@modelcontextprotocol/inspector` | `2.20.0` | `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1` | `zod: ^4.4.3` | **Incompatible with local Node `v20.20.1`** |

### Pinned Spike Dependencies (`spikes/mcp-sdk/package.json`)
- `@modelcontextprotocol/server`: `2.6.0`
- `@modelcontextprotocol/client`: `2.6.0`
- `@modelcontextprotocol/node`: `2.1.3`
- `@modelcontextprotocol/express`: `2.0.3`
- `express`: `5.3.0` (`@types/express`: `^5.0.0`)
- `zod`: `4.6.7`

**Install result**: `added 101 packages in 13s`, exit code `0`, zero peer-dependency conflicts.

### Why These Versions Were Chosen
- Official v2 modular packages are the current stable line (replacing monolithic v1 `@modelcontextprotocol/sdk`), run on Node 20+, support **both Express 4 and Express 5** (`express: 5.3.0` verified), and use **Zod v4** (`4.6.7`).
- **Important migration note**: Because v2 requires **`zod: ^4.2.0`**, the entire monorepo (`packages/shared`, `apps/api`, `evals`) should standardize on **Zod v4** (do **not** install Zod v3).

---

## 3. Express, Zod & Streamable HTTP Compatibility

- **Express 5 (`5.3.0`)**: Works cleanly with `createMcpExpressApp({ host: '127.0.0.1' })`, `requireBearerAuth(...)`, and `app.all('/mcp', authMiddleware, (req, res) => { void nodeHandler(req, res, req.body); })`.
- **Zod v4 (`4.6.7`)**: `server.registerTool('health_check', { inputSchema: { echo: z.string()... }, outputSchema: { ... } }, handler)` compiled cleanly and emitted valid **JSON Schema Draft 2020-12** `inputSchema` and `outputSchema` in `listTools`.
- **Transport**: `createMcpHandler(({ authInfo }) => server)` paired with `toNodeHandler(mcpHandler)` implements **stateless per-request Streamable HTTP** (supporting both JSON and SSE streaming; `auto` mode negotiated `protocolVersion: "2025-11-25"` and responded with `content-type: text/event-stream`).
- **Auth threading (`AuthInfo`)**:
  - `OAuthTokenVerifier.verifyAccessToken(token)` validated an ephemeral SHA-256 hashed Bearer token using `crypto.timingSafeEqual`.
  - **Important v2 requirement**: `AuthInfo.expiresAt` is required by the SDK bearer-auth gate (tokens without `expiresAt` are rejected).
  - **Audience binding**: `expectedResource` (RFC 8707) binds accepted tokens to the exact `/mcp` resource URL.
  - Verified `authInfo.clientId` propagated cleanly into the `health_check` tool handler (`"clientId": "spike-user-1"`).
- **DNS rebinding / Origin protection**: `createMcpExpressApp({ host: '127.0.0.1' })` automatically enables localhost Host/Origin protection; in cloud deployment (binding `0.0.0.0`), configure `allowedHosts` and `allowedOrigins` explicitly!

---

## 4. Actual Verification Results

| Test | Tool / Command | Result | Details |
| --- | --- | --- | --- |
| TypeScript check | `npm run typecheck` (`tsc --noEmit`) | **PASS** | Exit code `0`, zero errors |
| Server startup | `tsx src/server.ts` on `127.0.0.1:4099` | **PASS** | Served `/health` and `/mcp` |
| Unauthorized (no header) | `POST /mcp` without `Authorization` | **PASS** | HTTP **`401`**, `WWW-Authenticate: Bearer error="invalid_token", error_description="Missing Authorization header", scope="mcp:tools"` |
| Unauthorized (invalid token) | `POST /mcp` with bad Bearer token | **PASS** | HTTP **`401`** |
| Raw Streamable HTTP `initialize` | `POST /mcp` w/ `Accept: application/json, text/event-stream` | **PASS** | HTTP **`200`**, `content-type: text/event-stream`, negotiated `protocolVersion: "2025-11-25"` |
| Official client `connect()` | `@modelcontextprotocol/client@2.6.0` `StreamableHTTPClientTransport` | **PASS** | `CLIENT_CONNECTED: true`, `serverInfo: { name: "twiggy-mcp-sdk-spike", version: "0.1.0" }` |
| Official client `listTools()` | `@modelcontextprotocol/client@2.6.0` | **PASS** | Returned exact 1 tool `health_check` with Draft 2020-12 `inputSchema` & `outputSchema` |
| Official client `callTool()` | `health_check({ echo: "twiggy-spike-ok" })` | **PASS** | Returned `content` + typed `structuredContent` with `clientId: "spike-user-1"` |
| **MCP Inspector (`2.20.0 --cli`) — No auth** | `fnm exec --using=22.23.5 npx -y @modelcontextprotocol/inspector@2.20.0 --cli --server-url http://127.0.0.1:4099/mcp --transport http --stored-auth-only --method tools/list` | **PASS** | Rejected with `auth_required` (`Missing Authorization header`, exit `3`); raw HTTP confirmed **`401`** |
| **MCP Inspector (`2.20.0 --cli`) — Invalid Bearer** | Same command with `Authorization: Bearer invalid_tok_xyz` | **PASS** | Rejected with `auth_required` (`Invalid or unknown Bearer token`, exit `3`) |
| **MCP Inspector (`2.20.0 --cli`) — `listTools --strict`** | Same command with valid Bearer token + `--method tools/list --strict` | **PASS** | Exit `0`; returned `health_check` with Draft 2020-12 `inputSchema` & `outputSchema`, zero strict portability errors |
| **MCP Inspector (`2.20.0 --cli`) — `callTool health_check`** | Same command with `--method tools/call --tool-name health_check --tool-arg echo=inspector-v2-ok` | **PASS** | Exit `0`; returned `content` + `structuredContent` with `"echo": "inspector-v2-ok"` and `"clientId": "spike-user-1"` |
| MCP Inspector (`2.20.0`) on system Node `v20.20.1` | Direct run without `fnm` | **NOT RUN** | Blocked by engine requirement `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1` |
| MCP Inspector (`0.14.0 --cli`) on Node `v20.20.1` | Earlier attempt using deprecated `0.14.0` | **FAIL (historical)** | Deprecated `0.14.0` rejected HTTP/header CLI args (`Arguments cannot be passed to a URL-based MCP server.`) |

*(Server ran **unmodified** on system Node `v20.20.1`; Inspector `2.20.0` ran isolated under `fnm exec --using=22.23.5`. System `node -v` remained `v20.20.1` afterwards.)*

---

## 5. Limitations & Remaining Notes

1. **Running MCP Inspector locally**: Use `fnm exec --using=22.23.5 npx -y @modelcontextprotocol/inspector@2.20.0 ...` (keeps system Node `v20.20.1` untouched). Interactive web UI mode (`--web`) was **NOT RUN** in this headless verification; CLI mode (`--cli`) verified protocol, auth, `tools/list --strict`, and `tools/call`.
2. **Not yet tested in this spike** *(scheduled for P2/P4/P8)*:
   - Real external MCP clients (Claude Desktop, ChatGPT, Cursor, VS Code).
   - Multi-host/reverse-proxy `allowedHosts` / `allowedOrigins` configuration (`0.0.0.0` binding behind Render/Railway).
   - Concurrent multi-user token isolation across simultaneous `/mcp` requests.
   - `RFC 9728` OAuth Protected Resource Metadata router (`mcpAuthMetadataRouter`) — evaluate if any real MCP client requires it during P4.
   - `GET /mcp` SSE / `DELETE /mcp` sessionless behavior under external clients.

**Overall `BLK-4` Status**: **RESOLVED** (MCP SDK v2.6.0 + Express 5.3.0 + Zod 4.6.7 + Streamable HTTP + Bearer auth verified via both `@modelcontextprotocol/client@2.6.0` and official `@modelcontextprotocol/inspector@2.20.0 --cli`).

---

## 6. Spike Files Created

- `D:\Twiggy\.gitignore` (added before package installs)
- `D:\Twiggy\spikes\mcp-sdk\package.json`
- `D:\Twiggy\spikes\mcp-sdk\package-lock.json`
- `D:\Twiggy\spikes\mcp-sdk\tsconfig.json`
- `D:\Twiggy\spikes\mcp-sdk\src\server.ts`
- `D:\Twiggy\spikes\mcp-sdk\src\verify-client.ts`

*(Do not delete `spikes/mcp-sdk/` until we promote the verified pattern into `apps/api/src/mcp/` during P2.)*
