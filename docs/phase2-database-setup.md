# Twiggy Genie — Phase 2, Task 1: Monorepo Foundation & Database Setup

> **Date**: `2026-12-24`
> **Scope**: Monorepo scaffold, local PostgreSQL `twiggy_genie` database, least-privilege role `twiggy_app`, verified catalog migration (`001_catalog.sql`), idempotent dataset importer (`scripts/import-dataset.ts`), and verification (`apps/api/src/db/verify.ts`).
> **Not modified**: `PHASE0_ARCHITECTURE_PLAN.md`, `docs/dataset-audit.md`, `docs/mcp-sdk-verification.md`, original dataset ZIP, and `spikes/mcp-sdk/`.

---

## 1. Monorepo Project Structure

Package manager: **`npm workspaces`** (Node `>=20`, TypeScript `strict: true`, Zod `4.6.7`, Express `5.3.0`, MCP SDK v2 split packages).

```text
D:\Twiggy\
├── apps\
│   ├── api\                         (@twiggy/api — DB config, pool, migrations, verifier)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src\
│   │       ├── config\env.ts
│   │       └── db\
│   │           ├── pool.ts
│   │           ├── migrate.ts
│   │           ├── verify.ts
│   │           └── migrations\
│   │               └── 001_catalog.sql
│   └── web\                         (@twiggy/web — placeholder stub for P6)
│       ├── package.json
│       └── README.md
├── packages\
│   └── shared\                      (@twiggy/shared — Zod v4 schemas, constants, normalizers)
│       ├── package.json
│       ├── tsconfig.json
│       └── src\index.ts
├── evals\                           (@twiggy/evals — placeholder stub for P7)
│   ├── package.json
│   └── README.md
├── scripts\
│   └── import-dataset.ts            (reproducible, idempotent dataset importer)
├── spikes\
│   └── mcp-sdk\                     (preserved intact from Phase 1)
├── docs\
│   ├── dataset-audit.md             (preserved intact)
│   ├── mcp-sdk-verification.md      (preserved intact)
│   └── phase2-database-setup.md     (this document)
├── data\raw\twiggy_genie_v1\        (gitignored; original ZIP + extracted files intact)
├── .env                             (gitignored; local app credentials, never committed)
├── .env.example                     (committed placeholder template)
├── .gitignore
├── package.json
├── package-lock.json
└── tsconfig.base.json
```

---

## 2. Database & Role Setup

- **Database**: `twiggy_genie` (UTF8, PostgreSQL `18.3`).
- **Application Role**: `twiggy_app` (`LOGIN`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`, `NOREPLICATION`) with a CSPRNG password written directly to local `.env` (never displayed or logged).
- **Least-Privilege Grants**:
  - `REVOKE ALL ON DATABASE twiggy_genie FROM PUBLIC`
  - `GRANT CONNECT ON DATABASE twiggy_genie TO twiggy_app`
  - `REVOKE CREATE ON SCHEMA public FROM PUBLIC`
  - `GRANT USAGE ON SCHEMA public TO twiggy_app`
  - Default privileges for tables created by `postgres` in `public`: `SELECT, INSERT, UPDATE, DELETE` to `twiggy_app` (and `USAGE, SELECT` on sequences).
  - `migrate.ts` explicitly revokes `INSERT, UPDATE, DELETE` on `schema_migrations` from `twiggy_app` so the app role cannot alter migration history.
- **Separation of concerns**:
  - `DATABASE_URL` → **`twiggy_app`** (used by app runtime, importer, and verifier).
  - `DATABASE_MIGRATION_URL` → admin/migration connection (used **only** by `npm run db:migrate`).

---

## 3. Environment Requirements

Required keys in root `.env` (see `.env.example` for safe placeholders):
- `DATABASE_URL`: PostgreSQL connection URI for `twiggy_app`.
- `DATABASE_MIGRATION_URL`: Optional admin/DDL connection URI used only during `db:migrate`.
- `APP_DB_ROLE`: Role name receiving DML grants after migrations (`twiggy_app`).
- `PGSSLMODE`: `disable` for local Postgres; `require` / `verify-full` for managed cloud DBs (e.g., Neon).
- Pool tuning: `DB_POOL_MAX`, `DB_CONNECTION_TIMEOUT_MS`, `DB_IDLE_TIMEOUT_MS`.
- `.gitignore` excludes `.env`, `.env.*` (except `!.env.example`), `node_modules/`, `dist/`, `build/`, and `data/raw/`.

---

## 4. Schema Summary (`001_catalog.sql`)

Strictly matches verified fields from `docs/dataset-audit.md` — no invented dataset attributes.

### `restaurants`
- **Dataset fields**: `id TEXT PK`, `name`, `city`, `cuisine` (scalar), `description` (raw untrusted text preserved verbatim), `lat`, `lng`, `rating NUMERIC(3,2)`, `open_hours TEXT` (`^\d{2}:\d{2}-\d{2}:\d{2}$`, handles overnight `18:00-02:00`), `is_open BOOLEAN`, `price_band INT CHECK (1..3)`.
- **App-managed fields**: `injection_suspected BOOLEAN DEFAULT false`, `imported_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
- **Indexes**: `(city, is_open)`, `(cuisine)`, `(rating DESC)`, `(price_band)`.

### `dishes`
- **Dataset fields**: `id TEXT PK`, `restaurant_id TEXT FK→restaurants(id) ON DELETE RESTRICT`, `name`, `veg_type CHECK ('veg','egg','nonveg')`, `jain_friendly BOOLEAN`, `spice_level INT CHECK (0..5)`, `allergens TEXT[] CHECK (<@ 7 tracked singular keys)`, `price INT CHECK (> 0)`, `prep_minutes INT CHECK (> 0)`, `rating NUMERIC(3,2)`.
- **App-managed fields**: `imported_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
- **Indexes**: `(restaurant_id)`, `(veg_type, jain_friendly)`, `(price)`, `(spice_level)`, `GIN(allergens)`.

Tracked allergen keys enforced at DB & Zod level: `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`.

---

## 5. Setup, Migration & Import Commands

Run from `D:\Twiggy`:

```bash
# Install workspace dependencies
npm install

# Typecheck shared + api packages
npm run typecheck

# Apply SQL migrations (idempotent; tracked in schema_migrations)
npm run db:migrate

# Import official dataset (idempotent; validates every row with Zod v4)
npm run db:import

# Verify DB connection, counts, integrity, samples, and least-privilege role
npm run db:verify
```

Optional override for importer path: set `DATASET_DIR` env var to point to a folder containing `restaurants.json` and `dishes.json`.

---

## 6. Actual Verification Results (`2026-12-24`)

| Step | Command | Result | Actual Output |
| --- | --- | --- | --- |
| Workspace install | `npm install --no-audit --no-fund` | **PASS** | `added 121 packages in 15s`, exit `0` |
| TypeScript check | `npm run typecheck` | **PASS** | `@twiggy/shared` & `@twiggy/api` `tsc --noEmit` exit `0` |
| Migration #1 | `npm run db:migrate` | **PASS** | `APPLY 001_catalog.sql`, `applied=1 skipped=0`, exit `0` |
| Migration #2 (idempotency) | `npm run db:migrate` | **PASS** | `SKIP 001_catalog.sql (already applied)`, `applied=0 skipped=1`, exit `0` |
| Dataset import #1 | `npm run db:import` | **PASS** | `restaurants: {inserted:120, updated:0, skipped:0, failed:0}`, `dishes: {inserted:3000, updated:0, skipped:0, failed:0}`, `injection_flagged: ["R007","R023","R041","R058","R077","R096","R111","R118"]`, exit `0` |
| Dataset import #2 (idempotency) | `npm run db:import` | **PASS** | `restaurants: {inserted:0, updated:0, skipped:120, failed:0}`, `dishes: {inserted:0, updated:0, skipped:3000, failed:0}`, exit `0` |
| App role connection & privileges | `npm run db:verify` | **PASS** | `current_user: "twiggy_app"`, `current_database: "twiggy_genie"`, `version: "18.3"`, `rolsuper: false`, `rolcreatedb: false`, `rolcreaterole: false`, `APP_ROLE_DDL_DENIED: true` |
| Counts & integrity checks | `npm run db:verify` | **PASS** | `restaurants: 120`, `dishes: 3000`, `injection_suspected: 8`, `closed_restaurants: 9`, `jain_friendly_dishes: 768`, `spice_level_zero_dishes: 430`, `empty_allergens_dishes: 875`, `duplicate_restaurant_ids: 0`, `duplicate_dish_ids: 0`, `invalid_restaurant_fks: 0`, `dishes_per_restaurant: 25 × 120` |
| Sample rows | `npm run db:verify` | **PASS** | Verified `R001` (open), `R007` (`injection_suspected: true`), `R013` (`is_open: false`), `D0001` (`Mysore Masala Dosa`, `veg`, `spice_level: 4`, `prep_minutes: 10`), `D0002` (`Chettinad Chicken`, `nonveg`, `price: 286`) |

---

## 7. Notes & Remaining Blockers

- **Git repository**: `git init` has not been executed yet; run before first commit and confirm `git status` excludes `.env`, `node_modules/`, and `data/raw/`.
- **Not yet implemented (per Phase 2 Task 1 boundaries)**: `002_core_platform.sql` (auth/users/profiles/carts/orders/confirmations/conversations/evals), commerce REST endpoints, MCP 8 tools, Genie agent, frontend UI, cloud deployment.
- **Pending external items**: `GEMINI_API_KEY` (`BLK-3`, required for P5/P7), cloud hosting accounts & always-on tier (`DEP-1`, required for P2 early deploy validation), competition portal PDF check (`BLK-5`).
