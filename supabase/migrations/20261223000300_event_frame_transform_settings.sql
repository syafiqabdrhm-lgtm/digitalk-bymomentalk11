-- ============================================================================
-- Migration: 20261223000300_event_frame_transform_settings.sql
-- Target: STAGING ONLY (lyyypgwqchflhrhsbyoj) - LOCAL ONLY, DO NOT push yet
-- Purpose:
--   Event Frame Position & Zoom Editor (`public.event_frames`):
--     1. Add `transform_settings jsonb NOT NULL` with safe default
--        `{"position_x":50,"position_y":50,"scale":1}` so every existing
--        and new frame stores its own independent horizontal position,
--        vertical position, and zoom/crop scale.
--     2. Does NOT modify `public.events` (`cover_settings` or `hero_frame_*`),
--        `public.memories`, RLS policies, or Storage bucket privacy.
--   Security:
--     - Storage bucket `digitalk-media` remains PRIVATE (`public = false`).
--     - Existing RLS policies (`require aal2 for event_frames`) govern the
--       new column automatically.
-- ============================================================================

ALTER TABLE public.event_frames
  ADD COLUMN IF NOT EXISTS transform_settings jsonb NOT NULL
    DEFAULT '{"position_x":50,"position_y":50,"scale":1}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_frames_transform_settings_object'
      AND conrelid = 'public.event_frames'::regclass
  ) THEN
    ALTER TABLE public.event_frames
      ADD CONSTRAINT event_frames_transform_settings_object
      CHECK (jsonb_typeof(transform_settings) = 'object');
  END IF;
END
$$;
