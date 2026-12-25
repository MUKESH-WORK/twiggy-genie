-- Twiggy Genie — Migration 002: Core Platform (Users, Profiles, Auth Tokens)
-- Strictly scoped to Phase 2 Task 2: NO cart, order, payment, or delivery lifecycle tables yet.
-- Uses PostgreSQL built-in gen_random_uuid() (PostgreSQL 13+).

CREATE TABLE IF NOT EXISTS users (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email        TEXT UNIQUE NOT NULL CHECK (char_length(email) > 3),
  password_hash TEXT NOT NULL,
  full_name    TEXT NOT NULL CHECK (char_length(full_name) > 0),
  is_eval_user BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id          UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  city             TEXT NOT NULL CHECK (city IN ('Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Mumbai', 'Pune')),
  delivery_address TEXT,
  diet             TEXT NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens        TEXT[] NOT NULL DEFAULT '{}'
                   CHECK (allergens <@ ARRAY['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut']::TEXT[]),
  default_budget   NUMERIC(10, 2) NOT NULL CHECK (default_budget > 0),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- SHA-256 hex digest of the opaque bearer token; plaintext tokens are never stored.
  token_hash TEXT UNIQUE NOT NULL CHECK (char_length(token_hash) = 64),
  -- RFC 8707 resource identifier binding the token to a specific MCP server URL.
  resource   TEXT NOT NULL CHECK (char_length(resource) > 0),
  scopes     TEXT[] NOT NULL DEFAULT ARRAY['mcp:tools']::TEXT[],
  label      TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_id ON auth_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires_at ON auth_tokens (expires_at);
CREATE INDEX IF NOT EXISTS idx_users_is_eval_user ON users (is_eval_user) WHERE is_eval_user = true;
