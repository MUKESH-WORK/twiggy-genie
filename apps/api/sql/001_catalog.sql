-- Twiggy Genie — Migration 001: Verified Catalog Schema (twiggy_genie_v1)
-- Grounded strictly in docs/dataset-audit.md.
-- No invented dataset attributes are added here.

CREATE TABLE IF NOT EXISTS restaurants (
  -- Dataset fields (verbatim from restaurants.json)
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL CHECK (char_length(name) > 0),
  city          TEXT NOT NULL CHECK (char_length(city) > 0),
  cuisine       TEXT NOT NULL CHECK (char_length(cuisine) > 0),
  description   TEXT NOT NULL,
  lat           DOUBLE PRECISION NOT NULL,
  lng           DOUBLE PRECISION NOT NULL,
  rating        NUMERIC(3, 2) NOT NULL CHECK (rating >= 0 AND rating <= 5),
  open_hours    TEXT NOT NULL CHECK (open_hours ~ '^\d{2}:\d{2}-\d{2}:\d{2}$'),
  is_open       BOOLEAN NOT NULL,
  price_band    INT NOT NULL CHECK (price_band BETWEEN 1 AND 3),

  -- Application-managed operational metadata (separate from raw dataset fields)
  injection_suspected BOOLEAN NOT NULL DEFAULT false,
  imported_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_restaurants_city_open ON restaurants (city, is_open);
CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants (cuisine);
CREATE INDEX IF NOT EXISTS idx_restaurants_rating ON restaurants (rating DESC);
CREATE INDEX IF NOT EXISTS idx_restaurants_price_band ON restaurants (price_band);

CREATE TABLE IF NOT EXISTS dishes (
  -- Dataset fields (verbatim from dishes.json)
  id            TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants (id) ON DELETE RESTRICT,
  name          TEXT NOT NULL CHECK (char_length(name) > 0),
  veg_type      TEXT NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly BOOLEAN NOT NULL,
  spice_level   INT NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  allergens     TEXT[] NOT NULL DEFAULT '{}'
                CHECK (allergens <@ ARRAY['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut']::TEXT[]),
  price         INT NOT NULL CHECK (price > 0),
  prep_minutes  INT NOT NULL CHECK (prep_minutes > 0),
  rating        NUMERIC(3, 2) NOT NULL CHECK (rating >= 0 AND rating <= 5),

  -- Application-managed operational metadata (separate from raw dataset fields)
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dishes_restaurant_id ON dishes (restaurant_id);
CREATE INDEX IF NOT EXISTS idx_dishes_veg_jain ON dishes (veg_type, jain_friendly);
CREATE INDEX IF NOT EXISTS idx_dishes_price ON dishes (price);
CREATE INDEX IF NOT EXISTS idx_dishes_spice_level ON dishes (spice_level);
CREATE INDEX IF NOT EXISTS idx_dishes_allergens_gin ON dishes USING GIN (allergens);
