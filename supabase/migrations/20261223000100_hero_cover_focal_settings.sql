-- ============================================================================
-- Migration: 20261223000100_hero_cover_focal_settings.sql
-- Target: STAGING ONLY (lyyypgwqchflhrhsbyoj) - DO NOT run on Production
-- Purpose:
--   Couple Hero Cover - Admin Upload Integration:
--     1. Audit confirmed `public.events.cover_image_path` (text NULL) already
--        exists and is already handled by `rpc_get_event_all_media_paths`,
--        `rpc_get_due_cleanup_targets`, and `rpc_finalize_cleanup`.
--     2. Add separate Desktop and Mobile focal point & zoom columns on
--        `public.events` with strict CHECK constraints (no duplicate path col).
--     3. Add safe length constraint on `cover_image_path`.
--     4. Update `public.rpc_finalize_cleanup` to reset cover focal/zoom values
--        when purging an archived event.
--   Security:
--     - Storage bucket `digitalk-media` remains PRIVATE (`public = false`).
--     - Existing RLS policies (`require aal2 for events`) remain untouched
--       and automatically govern the new columns.
--     - `anon` continues to have zero direct table access.
-- ============================================================================

-- 1. Safe length constraint on existing `cover_image_path` (if not already present)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_cover_image_path_length'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_cover_image_path_length
      CHECK (
        cover_image_path IS NULL
        OR (char_length(trim(cover_image_path)) >= 1 AND char_length(cover_image_path) <= 500)
      );
  END IF;
END
$$;

-- 2. Separate desktop and mobile focal point (0..100%) and zoom (1.00..3.00)
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS cover_desktop_x numeric(5,2) NOT NULL DEFAULT 50.00,
  ADD COLUMN IF NOT EXISTS cover_desktop_y numeric(5,2) NOT NULL DEFAULT 20.00,
  ADD COLUMN IF NOT EXISTS cover_desktop_zoom numeric(4,2) NOT NULL DEFAULT 1.00,
  ADD COLUMN IF NOT EXISTS cover_mobile_x numeric(5,2) NOT NULL DEFAULT 50.00,
  ADD COLUMN IF NOT EXISTS cover_mobile_y numeric(5,2) NOT NULL DEFAULT 20.00,
  ADD COLUMN IF NOT EXISTS cover_mobile_zoom numeric(4,2) NOT NULL DEFAULT 1.00;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_cover_focal_bounds'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_cover_focal_bounds
      CHECK (
        cover_desktop_x >= 0 AND cover_desktop_x <= 100
        AND cover_desktop_y >= 0 AND cover_desktop_y <= 100
        AND cover_desktop_zoom >= 1 AND cover_desktop_zoom <= 3
        AND cover_mobile_x >= 0 AND cover_mobile_x <= 100
        AND cover_mobile_y >= 0 AND cover_mobile_y <= 100
        AND cover_mobile_zoom >= 1 AND cover_mobile_zoom <= 3
      );
  END IF;
END
$$;

-- 3. Update `rpc_finalize_cleanup` so archived purge also resets cover focal/zoom defaults
CREATE OR REPLACE FUNCTION public.rpc_finalize_cleanup(
  p_purged_event_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_purged_intent_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_rate_limit_max_age_hours integer DEFAULT 24
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_purged_ids uuid[] := ARRAY[]::uuid[];
  v_purged_events integer := 0;
  v_deleted_memories integer := 0;
  v_deleted_frames integer := 0;
  v_deleted_event_intents integer := 0;
  v_deleted_orphan_intents integer := 0;
  v_deleted_rate_limits integer := 0;
BEGIN
  IF array_length(p_purged_event_ids, 1) IS NOT NULL THEN
    WITH updated_events AS (
      UPDATE public.events
      SET slug = 'arsip-' || id::text,
          couple_names = 'Arsip Acara (Media Dihapus)',
          event_date = NULL,
          welcome_message = '',
          cover_image_path = NULL,
          cover_desktop_x = 50.00,
          cover_desktop_y = 20.00,
          cover_desktop_zoom = 1.00,
          cover_mobile_x = 50.00,
          cover_mobile_y = 20.00,
          cover_mobile_zoom = 1.00,
          purged_at = now()
      WHERE id = ANY(p_purged_event_ids)
        AND status = 'archived'::public.event_status
        AND purged_at IS NULL
        AND purge_at IS NOT NULL
        AND purge_at <= now()
      RETURNING id
    )
    SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
    INTO v_purged_ids
    FROM updated_events;

    v_purged_events := COALESCE(array_length(v_purged_ids, 1), 0);

    IF v_purged_events > 0 THEN
      DELETE FROM public.memories
      WHERE event_id = ANY(v_purged_ids);
      GET DIAGNOSTICS v_deleted_memories = ROW_COUNT;

      DELETE FROM public.event_frames
      WHERE event_id = ANY(v_purged_ids);
      GET DIAGNOSTICS v_deleted_frames = ROW_COUNT;

      DELETE FROM private.upload_intents
      WHERE event_id = ANY(v_purged_ids);
      GET DIAGNOSTICS v_deleted_event_intents = ROW_COUNT;
    END IF;
  END IF;

  IF array_length(p_purged_intent_ids, 1) IS NOT NULL THEN
    DELETE FROM private.upload_intents
    WHERE id = ANY(p_purged_intent_ids)
      AND consumed_at IS NULL;
    GET DIAGNOSTICS v_deleted_orphan_intents = ROW_COUNT;
  END IF;

  DELETE FROM private.rate_limits
  WHERE window_start < now() - make_interval(hours => GREATEST(p_rate_limit_max_age_hours, 1));
  GET DIAGNOSTICS v_deleted_rate_limits = ROW_COUNT;

  RETURN jsonb_build_object(
    'purged_events', v_purged_events,
    'deleted_memories', v_deleted_memories,
    'deleted_frames', v_deleted_frames,
    'deleted_intents', v_deleted_event_intents + v_deleted_orphan_intents,
    'deleted_rate_limits', v_deleted_rate_limits
  );
END;
$$;

-- 4. Maintain least-privilege execute lock (`service_role` only)
REVOKE ALL ON FUNCTION public.rpc_finalize_cleanup(uuid[], uuid[], integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_finalize_cleanup(uuid[], uuid[], integer)
  TO service_role;
