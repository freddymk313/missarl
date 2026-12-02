-- ============================================================================
-- Migration: 008_global_discount_and_revisions.sql
-- Description: Add document-level global discount fields to quotations, orders,
--              and invoices, plus source_quotation_id for validated quotation
--              revisions. Strictly additive and backward-compatible.
-- ============================================================================

-- 1. Quotations: global discount + revision link
ALTER TABLE quotations
ADD COLUMN IF NOT EXISTS global_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0;

ALTER TABLE quotations
ADD COLUMN IF NOT EXISTS global_discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0;

ALTER TABLE quotations
ADD COLUMN IF NOT EXISTS source_quotation_id UUID REFERENCES quotations(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_quotations_global_discount_percent'
  ) THEN
    ALTER TABLE quotations
      ADD CONSTRAINT chk_quotations_global_discount_percent
      CHECK (global_discount_percent >= 0 AND global_discount_percent <= 100);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_quotations_global_discount_amount'
  ) THEN
    ALTER TABLE quotations
      ADD CONSTRAINT chk_quotations_global_discount_amount
      CHECK (global_discount_amount >= 0);
  END IF;
END $$;

-- 2. Orders: global discount inherited from quotation
ALTER TABLE orders
ADD COLUMN IF NOT EXISTS global_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0;

ALTER TABLE orders
ADD COLUMN IF NOT EXISTS global_discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_global_discount_percent'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT chk_orders_global_discount_percent
      CHECK (global_discount_percent >= 0 AND global_discount_percent <= 100);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_global_discount_amount'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT chk_orders_global_discount_amount
      CHECK (global_discount_amount >= 0);
  END IF;
END $$;

-- 3. Invoices: global discount inherited from order / partial delivery batch
ALTER TABLE invoices
ADD COLUMN IF NOT EXISTS global_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0;

ALTER TABLE invoices
ADD COLUMN IF NOT EXISTS global_discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_invoices_global_discount_percent'
  ) THEN
    ALTER TABLE invoices
      ADD CONSTRAINT chk_invoices_global_discount_percent
      CHECK (global_discount_percent >= 0 AND global_discount_percent <= 100);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_invoices_global_discount_amount'
  ) THEN
    ALTER TABLE invoices
      ADD CONSTRAINT chk_invoices_global_discount_amount
      CHECK (global_discount_amount >= 0);
  END IF;
END $$;

INSERT INTO schema_migrations (version, name)
VALUES ('008', '008_global_discount_and_revisions')
ON CONFLICT (version) DO NOTHING;
