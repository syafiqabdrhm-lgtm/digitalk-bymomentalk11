-- ============================================================================
-- Migration: 20261219083000_retention_minimal_archive_and_orphan_cleanup.sql
-- Project: digitalk-production (ushvtpbquxvzgfbdjrmn)
-- Purpose:
--   Tahap 3B.4 — Penyesuaian keputusan bisnis final & pengetatan cleanup/retensi:
--     1. Retensi acara hanya berlaku bagi acara `archived` (`completed_at` + 1 bulan).
--        Acara `draft` dan `active` tidak pernah dijadwalkan hapus otomatis.
--     2. Setelah lewat 1 bulan sejak `completed_at`, media & kiriman pelanggan
--        dihapus permanen, sementara baris `public.events` dipertahankan sebagai
--        arsip minimal yang telah dianonimisasi (`purged_at` dicatat).
--     3. `rpc_get_due_cleanup_targets` & `rpc_get_event_all_media_paths` ikut
--        mengambil seluruh `photo_path`/`audio_path` dari `private.upload_intents`
--        yang masih menggantung milik acara terkait agar tidak tertinggal di Storage.
-- ============================================================================

-- 1. Penanda bahwa media acara arsip sudah dibersihkan permanen
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS purged_at timestamptz NULL;

DROP INDEX IF EXISTS public.events_purge_due_idx;
CREATE INDEX IF NOT EXISTS events_purge_due_idx
  ON public.events (purge_at)
  WHERE status = 'archived'::public.event_status
    AND purged_at IS NULL
    AND purge_at IS NOT NULL;

-- 2. Trigger retensi: hanya acara `archived` yang memiliki `completed_at` & `purge_at`
CREATE OR REPLACE FUNCTION private.sync_event_retention_dates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'archived'::public.event_status THEN
    IF OLD IS NULL OR OLD.status IS DISTINCT FROM 'archived'::public.event_status THEN
      NEW.completed_at := COALESCE(NEW.completed_at, now());
      NEW.purge_at := NEW.completed_at + interval '1 month';
      NEW.purged_at := NULL;
    ELSE
      IF OLD.purged_at IS NOT NULL THEN
        NEW.purged_at := OLD.purged_at;
      END IF;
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

-- 3. Helper RPC untuk mengambil SELURUH path media milik 1 acara (termasuk upload_intents)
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
        SELECT ui.photo_path AS p FROM private.upload_intents ui WHERE ui.event_id = p_event_id AND ui.photo_path IS NOT NULL
        UNION ALL
        SELECT ui.audio_path AS p FROM private.upload_intents ui WHERE ui.event_id = p_event_id AND ui.audio_path IS NOT NULL
      ) all_paths
      WHERE p IS NOT NULL AND char_length(trim(p)) > 0
    ),
    ARRAY[]::text[]
  );
$$;

-- 4. Ambil target cleanup: acara archived kedaluwarsa + seluruh upload_intents terkait + file yatim global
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
    SELECT id, slug, cover_image_path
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

-- 5. Finalisasi cleanup: hapus memories/frames/intents secara permanen & anonimisasi event menjadi arsip minimal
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
      SET couple_names = 'Arsip Acara (Media Dihapus)',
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

-- 6. Hak eksekusi RPC tetap terkunci hanya untuk `service_role`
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
