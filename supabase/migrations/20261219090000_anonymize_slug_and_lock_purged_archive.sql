-- ============================================================================
-- Migration: 20261219090000_anonymize_slug_and_lock_purged_archive.sql
-- Purpose:
--   Tahap 3C.0b — Pengetatan privasi & penguncian permanen arsip kedaluwarsa:
--     1. Anonimisasi `slug` menjadi `'arsip-' || id::text` pada `rpc_finalize_cleanup`
--        agar slug lama yang memuat nama mempelai terhapus & bebas dipakai ulang
--        untuk acara baru, tanpa konflik UNIQUE.
--     2. Larangan mengubah atau mengaktifkan kembali acara yang sudah memiliki
--        `purged_at IS NOT NULL` di trigger `private.sync_event_retention_dates()`.
--     3. Larangan menambah/mengubah bingkai pada acara yang sudah di-purge melalui
--        trigger `event_frames_reject_purged_event` pada `public.event_frames`.
-- ============================================================================

-- 1. Kunci baris `public.events` yang sudah memiliki `purged_at IS NOT NULL`
CREATE OR REPLACE FUNCTION private.sync_event_retention_dates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD IS NOT NULL AND OLD.purged_at IS NOT NULL THEN
    RAISE EXCEPTION 'PURGED_EVENT_LOCKED' USING ERRCODE = '42501';
  END IF;

  IF NEW.status = 'archived'::public.event_status THEN
    IF OLD IS NULL OR OLD.status IS DISTINCT FROM 'archived'::public.event_status THEN
      NEW.completed_at := COALESCE(NEW.completed_at, now());
      NEW.purge_at := NEW.completed_at + interval '1 month';
      NEW.purged_at := NULL;
    ELSE
      IF NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
        NEW.completed_at := COALESCE(NEW.completed_at, now());
        NEW.purge_at := NEW.completed_at + interval '1 month';
      ELSIF NEW.completed_at IS NOT NULL AND NEW.purge_at IS NULL THEN
        NEW.purge_at := NEW.completed_at + interval '1 month';
      END IF;
    END IF;
  ELSE
    -- Acara `draft` dan `active` tidak pernah dijadwalkan cleanup otomatis.
    NEW.completed_at := NULL;
    NEW.purge_at := NULL;
    NEW.purged_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Tolak penambahan atau perubahan bingkai pada acara yang sudah di-purge
CREATE OR REPLACE FUNCTION private.reject_frames_for_purged_event()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = NEW.event_id
      AND e.purged_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'PURGED_EVENT_LOCKED' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS event_frames_reject_purged_event ON public.event_frames;
CREATE TRIGGER event_frames_reject_purged_event
  BEFORE INSERT OR UPDATE ON public.event_frames
  FOR EACH ROW
  EXECUTE FUNCTION private.reject_frames_for_purged_event();

-- 3. Finalisasi cleanup: ikut anonimisasi `slug` menjadi `'arsip-' || id::text`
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

-- 4. Pastikan privilege RPC tetap minimal & terkunci hanya untuk `service_role`
REVOKE ALL ON FUNCTION private.reject_frames_for_purged_event()
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.rpc_finalize_cleanup(uuid[], uuid[], integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_finalize_cleanup(uuid[], uuid[], integer)
  TO service_role;
