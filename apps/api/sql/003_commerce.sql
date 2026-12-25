-- Twiggy Genie — Migration 003: Commerce Entities (Carts, Confirmations, Orders, Simulator)
-- Preserves 001_catalog.sql and 002_core_platform.sql.

-- Optional delivery coordinates on user_profiles for distance-based Haversine ETA.
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;

CREATE SEQUENCE IF NOT EXISTS order_number_seq START 100001;

CREATE TABLE IF NOT EXISTS carts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID UNIQUE NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants (id) ON DELETE RESTRICT,
  version       INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cart_items (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id              UUID NOT NULL REFERENCES carts (id) ON DELETE CASCADE,
  dish_id              TEXT NOT NULL REFERENCES dishes (id) ON DELETE RESTRICT,
  quantity             INT NOT NULL CHECK (quantity > 0 AND quantity <= 20),
  special_instructions TEXT CHECK (special_instructions IS NULL OR char_length(special_instructions) <= 250),
  UNIQUE (cart_id, dish_id)
);

CREATE INDEX IF NOT EXISTS idx_cart_items_cart_id ON cart_items (cart_id);

CREATE TABLE IF NOT EXISTS order_confirmations (
  id                           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- SHA-256 hex digest of external opaque cfm_<48 hex> token; raw token is never stored.
  token_hash                   TEXT UNIQUE NOT NULL CHECK (char_length(token_hash) = 64),
  user_id                      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  cart_id                      UUID NOT NULL REFERENCES carts (id) ON DELETE CASCADE,
  cart_version                 INT NOT NULL,
  restaurant_id                TEXT NOT NULL REFERENCES restaurants (id) ON DELETE RESTRICT,
  subtotal                     NUMERIC(10, 2) NOT NULL CHECK (subtotal >= 0),
  delivery_fee                 NUMERIC(10, 2) NOT NULL CHECK (delivery_fee >= 0),
  taxes                        NUMERIC(10, 2) NOT NULL CHECK (taxes >= 0),
  total_amount                 NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
  applicable_budget            NUMERIC(10, 2) NOT NULL CHECK (applicable_budget > 0),
  budget_overage_amount        NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (budget_overage_amount >= 0),
  exceeds_profile_budget       BOOLEAN NOT NULL DEFAULT false,
  budget_override_reason       TEXT CHECK (
    budget_override_reason IS NULL OR
    budget_override_reason IN ('EXCEEDS_REQUEST_BUDGET', 'EXCEEDS_PROFILE_BUDGET', 'RAISES_PROFILE_BUDGET')
  ),
  requires_budget_override_ack BOOLEAN NOT NULL DEFAULT false,
  requires_high_value_ack      BOOLEAN NOT NULL DEFAULT false,
  snapshot_json                JSONB NOT NULL,
  expires_at                   TIMESTAMPTZ NOT NULL,
  used_at                      TIMESTAMPTZ,
  invalidated_at               TIMESTAMPTZ,
  created_at                   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_confirmations_user_expires ON order_confirmations (user_id, expires_at);

CREATE TABLE IF NOT EXISTS orders (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number              TEXT UNIQUE NOT NULL,
  user_id                   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  restaurant_id             TEXT NOT NULL REFERENCES restaurants (id) ON DELETE RESTRICT,
  -- Strict internal UUID FK ensuring 1 confirmation authorizes at most 1 order.
  confirmation_record_id    UUID UNIQUE NOT NULL REFERENCES order_confirmations (id) ON DELETE RESTRICT,
  status                    TEXT NOT NULL CHECK (
    status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
  ),
  subtotal                  NUMERIC(10, 2) NOT NULL CHECK (subtotal >= 0),
  delivery_fee              NUMERIC(10, 2) NOT NULL CHECK (delivery_fee >= 0),
  taxes                     NUMERIC(10, 2) NOT NULL CHECK (taxes >= 0),
  total_amount              NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
  budget_override_confirmed BOOLEAN NOT NULL DEFAULT false,
  high_value_confirmed      BOOLEAN NOT NULL DEFAULT false,
  estimated_eta_mins        INT NOT NULL CHECK (estimated_eta_mins > 0),
  delivery_address          TEXT,
  placed_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  next_transition_at        TIMESTAMPTZ,
  cancelled_at              TIMESTAMPTZ,
  delivered_at              TIMESTAMPTZ,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_placed ON orders (user_id, placed_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_simulator_due ON orders (next_transition_at)
  WHERE status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY');

CREATE TABLE IF NOT EXISTS order_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id     UUID NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  dish_id      TEXT NOT NULL,
  dish_name    TEXT NOT NULL,
  unit_price   NUMERIC(10, 2) NOT NULL CHECK (unit_price > 0),
  quantity     INT NOT NULL CHECK (quantity > 0 AND quantity <= 20),
  line_total   NUMERIC(10, 2) NOT NULL CHECK (line_total > 0),
  veg_type     TEXT NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  spice_level  INT NOT NULL CHECK (spice_level BETWEEN 0 AND 5)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items (order_id);

CREATE TABLE IF NOT EXISTS order_status_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id    UUID NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  from_status TEXT,
  to_status   TEXT NOT NULL CHECK (
    to_status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
  ),
  reason      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_status_events_order_id ON order_status_events (order_id, created_at ASC);
