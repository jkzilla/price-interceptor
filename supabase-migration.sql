-- ============================================================================
-- Price Interceptor — Supabase Table Setup
--
-- Run this in your Supabase SQL Editor:
-- https://supabase.com/dashboard → SQL Editor → New Query
-- ============================================================================

-- Products table
CREATE TABLE IF NOT EXISTS products (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  regular_price NUMERIC(10,2),
  sale_price    NUMERIC(10,2),
  unit_price    TEXT,
  image_url     TEXT,
  page_url      TEXT,
  search_query  TEXT,
  category      TEXT,
  source        TEXT DEFAULT 'dom',
  sku           TEXT,
  captured_at   TIMESTAMPTZ DEFAULT now(),
  created_at    TIMESTAMPTZ DEFAULT now(),
  updated_at    TIMESTAMPTZ DEFAULT now()
);

-- Index for fast lookups by name (used for upsert dedup)
CREATE INDEX IF NOT EXISTS idx_products_name ON products (name);

-- Index for filtering by category
CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);

-- Index for sorting by capture time
CREATE INDEX IF NOT EXISTS idx_products_captured_at ON products (captured_at DESC);

-- Enable Row Level Security (required by Supabase)
ALTER TABLE products ENABLE ROW LEVEL SECURITY;

-- Policy: allow anonymous inserts (the extension uses the anon key)
CREATE POLICY "Allow anonymous inserts"
  ON products FOR INSERT
  WITH CHECK (true);

-- Policy: allow anonymous reads
CREATE POLICY "Allow anonymous reads"
  ON products FOR SELECT
  USING (true);

-- Policy: allow anonymous updates (for upserts)
CREATE POLICY "Allow anonymous updates"
  ON products FOR UPDATE
  USING (true)
  WITH CHECK (true);

-- Policy: allow anonymous deletes (for "Clear All")
CREATE POLICY "Allow anonymous deletes"
  ON products FOR DELETE
  USING (true);

-- Auto-update the updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();
