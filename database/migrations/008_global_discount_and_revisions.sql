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

ALTER TABLE quotations
DROP CONSTRAINT IF EXISTS chk_quotations_global_discount_percent;

ALTER TABLE quotations
ADD CONSTRAINT chk_quotations_global_discount_percent
CHECK (global_discount_percent >= 0 AND global_discount_percent <= 100);

ALTER TABLE quotations
DROP CONSTRAINT IF EXISTS chk_quotations_global_discount_amount;

ALTER TABLE quotations
ADD CONSTRAINT chk_quotations_global_discount_amount
CHECK (global_discount_amount >= 0);

-- 2. Orders: global discount inherited from quotation
ALTER TABLE orders
ADD COLUMN IF NOT EXISTS global_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0;

ALTER TABLE orders
ADD COLUMN IF NOT EXISTS global_discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0;

ALTER TABLE orders
DROP CONSTRAINT IF EXISTS chk_orders_global_discount_percent;

ALTER TABLE orders
ADD CONSTRAINT chk_orders_global_discount_percent
CHECK (global_discount_percent >= 0 AND global_discount_percent <= 100);

ALTER TABLE orders
DROP CONSTRAINT IF EXISTS chk_orders_global_discount_amount;

ALTER TABLE orders
ADD CONSTRAINT chk_orders_global_discount_amount
CHECK (global_discount_amount >= 0);

-- 3. Invoices: global discount inherited from order / partial delivery batch
ALTER TABLE invoices
ADD COLUMN IF NOT EXISTS global_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0;

ALTER TABLE invoices
ADD COLUMN IF NOT EXISTS global_discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0;

ALTER TABLE invoices
DROP CONSTRAINT IF EXISTS chk_invoices_global_discount_percent;

ALTER TABLE invoices
ADD CONSTRAINT chk_invoices_global_discount_percent
CHECK (global_discount_percent >= 0 AND global_discount_percent <= 100);

ALTER TABLE invoices
DROP CONSTRAINT IF EXISTS chk_invoices_global_discount_amount;

ALTER TABLE invoices
ADD CONSTRAINT chk_invoices_global_discount_amount
CHECK (global_discount_amount >= 0);

INSERT INTO schema_migrations (version, name)
VALUES ('008', '008_global_discount_and_revisions')
ON CONFLICT (version) DO NOTHING;
