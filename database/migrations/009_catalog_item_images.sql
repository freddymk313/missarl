-- ============================================================================
-- Migration: 009_catalog_item_images.sql
-- Description: Add nullable catalog_image_url column to items table for
--              persistent Vercel Blob product images.
-- ============================================================================

ALTER TABLE items
ADD COLUMN IF NOT EXISTS catalog_image_url TEXT;

INSERT INTO schema_migrations (version, name)
VALUES ('009', '009_catalog_item_images')
ON CONFLICT (version) DO NOTHING;
