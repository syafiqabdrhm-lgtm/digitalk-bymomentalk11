-- ============================================================================
-- Migration: 20261223000200_hero_frame_settings.sql
-- Target: STAGING ONLY (lyyypgwqchflhrhsbyoj) - LOCAL ONLY, DO NOT run yet
-- Purpose:
--   Hero Frame Editor (separate overlay layer above Hero Image):
--     1. Add `hero_frame_path`, `hero_frame_enabled`, and `hero_frame_settings`
--        to `public.events` WITHOUT modifying `cover_image_path`,
--        `cover_desktop_*`, `cover_mobile_*`, or Capture `public.event_frames`.
--     2. Update cleanup RPCs (`rpc_get_event_all_media_paths`,
--        `rpc_get_due_cleanup_targets`, `rpc_finalize_cleanup`) so archived
--        event cleanup also removes and resets `hero_frame_path`.
--   Security:
--     - Storage bucket `digitalk-media` remains PRIVATE (`public = false`).
--     - Existing RLS policies (`require aal2 for events`) remain untouched
--       and govern the new columns automatically.
--     - All RPCs stay `SECURITY INVOKER`, `SET search_path = ''`, and
--       executable by `service_role` only.
-- ============================================================================

-- 1. Separate Hero Frame columns on `public.events` (backward-compatible defaults)
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS hero_frame_path text NULL,
  ADD COLUMN IF NOT EXISTS hero_frame_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hero_frame_settings jsonb NOT NULL DEFAULT '{"desktop":{"scale":1,"position_x":50,"position_y":50},"mobile":{"scale":0.75,"position_x":50,"position_y":50}}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_hero_frame_path_length'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_hero_frame_path_length
      CHECK (
        hero_frame_path IS NULL
        OR (char_length(trim(hero_frame_path)) >= 1 AND char_length(hero_frame_path) <= 500)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_hero_frame_settings_object'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_hero_frame_settings_object
      CHECK (jsonb_typeof(hero_frame_settings) = 'object');
  END IF;
END
$$;

-- 2. Include `hero_frame_path` in `rpc_get_event_all_media_paths`
CREATE OR REPLACE FUNCTION public.rpc_get_event_all_media_paths(
  p_event_id uuid
)
RETURNS text[]
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT COALESCE(
    ARRAY(
      SELECT DISTINCT p
      FROM (
        SELECT m.photo_path AS p FROM public.memories m WHERE m.event_id = p_event_id AND m.photo_path IS NOT NULL
        UNION ALL
        SELECT m.audio_path AS p FROM public.memories m WHERE m.event_id = p_event_id AND m.audio_path IS NOT NULL
        UNION ALL
        SELECT ef.image_path AS p FROM public.event_frames ef WHERE ef.event_id = p_event_id AND ef.image_path IS NOT NULL
        UNION ALL
        SELECT e.cover_image_path AS p FROM public.events e WHERE e.id = p_event_id AND e.cover_image_path IS NOT NULL
        UNION ALL
        SELECT e.hero_frame_path AS p FROM public.events e WHERE e.id = p_event_id AND e.hero_frame_path IS NOT NULL
        UNION ALL
        SELECT ui.photo_path AS p FROM private.upload_intents ui WHERE ui.event_id = p_event_id AND ui.photo_path IS NOT NULL
        UNION ALL
        SELECT ui.audio_path AS p FROM private.upload_intents ui WHERE ui.event_id = p_event_id AND ui.audio_path IS NOT NULL
      ) all_paths
      WHERE p IS NOT NULL AND char_length(trim(p)) > 0
    ),
    ARRAY[]::text[]
  );
$$;

-- 3. Include `hero_frame_path` in `rpc_get_due_cleanup_targets`
CREATE OR REPLACE FUNCTION public.rpc_get_due_cleanup_targets(
  p_event_limit integer DEFAULT 10,
  p_orphan_limit integer DEFAULT 100
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_expired_events jsonb;
  v_orphan_intents jsonb;
BEGIN
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'event_id', e.id,
        'slug', e.slug,
        'cover_image_path', e.cover_image_path,
        'hero_frame_path', e.hero_frame_path,
        'media_paths', COALESCE((
          SELECT jsonb_agg(p)
          FROM (
            SELECT DISTINCT p
            FROM (
              SELECT m.photo_path AS p FROM public.memories m WHERE m.event_id = e.id AND m.photo_path IS NOT NULL
              UNION ALL
              SELECT m.audio_path AS p FROM public.memories m WHERE m.event_id = e.id AND m.audio_path IS NOT NULL
              UNION ALL
              SELECT ef.image_path AS p FROM public.event_frames ef WHERE ef.event_id = e.id AND ef.image_path IS NOT NULL
              UNION ALL
              SELECT e.cover_image_path AS p WHERE e.cover_image_path IS NOT NULL
              UNION ALL
              SELECT e.hero_frame_path AS p WHERE e.hero_frame_path IS NOT NULL
              UNION ALL
              SELECT ui.photo_path AS p FROM private.upload_intents ui WHERE ui.event_id = e.id AND ui.photo_path IS NOT NULL
              UNION ALL
              SELECT ui.audio_path AS p FROM private.upload_intents ui WHERE ui.event_id = e.id AND ui.audio_path IS NOT NULL
            ) raw_paths
            WHERE p IS NOT NULL AND char_length(trim(p)) > 0
          ) distinct_paths
        ), '[]'::jsonb)
      )
    ),
    '[]'::jsonb
  )
  INTO v_expired_events
  FROM (
    SELECT id, slug, cover_image_path, hero_frame_path
    FROM public.events
    WHERE status = 'archived'::public.event_status
      AND purged_at IS NULL
      AND purge_at IS NOT NULL
      AND purge_at <= now()
    ORDER BY purge_at ASC
    LIMIT GREATEST(p_event_limit, 1)
  ) e;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'intent_id', ui.id,
        'photo_path', ui.photo_path,
        'audio_path', ui.audio_path
      )
    ),
    '[]'::jsonb
  )
  INTO v_orphan_intents
  FROM (
    SELECT id, photo_path, audio_path
    FROM private.upload_intents
    WHERE consumed_at IS NULL
      AND created_at < now() - interval '2 hours 15 minutes'
    ORDER BY created_at ASC
    LIMIT GREATEST(p_orphan_limit, 1)
  ) ui;

  RETURN jsonb_build_object(
    'expired_events', v_expired_events,
    'orphan_intents', v_orphan_intents
  );
END;
$$;

-- 4. Reset `hero_frame_*` columns inside `rpc_finalize_cleanup`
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
          hero_frame_path = NULL,
          hero_frame_enabled = false,
          hero_frame_settings = '{"desktop":{"scale":1,"position_x":50,"position_y":50},"mobile":{"scale":0.75,"position_x":50,"position_y":50}}'::jsonb,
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

-- 5. Maintain least-privilege execute lock (`service_role` only)
REVOKE ALL ON FUNCTION public.rpc_get_event_all_media_paths(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_event_all_media_paths(uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.rpc_get_due_cleanup_targets(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_due_cleanup_targets(integer, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.rpc_finalize_cleanup(uuid[], uuid[], integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_finalize_cleanup(uuid[], uuid[], integer)
  TO service_role;
