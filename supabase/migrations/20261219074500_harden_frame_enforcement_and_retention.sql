-- ============================================================================
-- Migration: 20261219074500_harden_frame_enforcement_and_retention.sql
-- Project: digitalk-production (ushvtpbquxvzgfbdjrmn)
-- Purpose:
--   Tahap 3B.2 — Pengetatan aturan wajib bingkai (PRD V2.3) & sinkronisasi
--   jadwal retensi 1 bulan ketika tanggal/status acara diperbarui:
--     1. `private.sync_event_retention_dates()`: hitung ulang `purge_at` saat
--        `event_date` diubah pada acara aktif, serta reset `completed_at`
--        bila status dikembalikan dari `archived`.
--     2. `public.rpc_create_upload_intent()`: wajib `p_frame_id NOT NULL` dan
--        harus aktif milik acara tersebut.
--     3. `public.rpc_commit_memory_submission()`: wajib `p_frame_id NOT NULL`,
--        cocok dengan `upload_intents.frame_id`, aktif, dan milik acara
--        tersebut (tidak pernah fallback ke NULL).
-- ============================================================================

-- 1. Trigger retensi: pastikan `purge_at` ikut diperbarui saat tanggal acara diubah
CREATE OR REPLACE FUNCTION private.sync_event_retention_dates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'archived'::public.event_status THEN
    IF OLD IS NULL OR OLD.status IS DISTINCT FROM 'archived'::public.event_status THEN
      NEW.completed_at := COALESCE(NEW.completed_at, now());
      NEW.purge_at := COALESCE(NEW.purge_at, NEW.completed_at + interval '1 month');
    ELSIF NEW.completed_at IS NOT NULL AND NEW.purge_at IS NULL THEN
      NEW.purge_at := NEW.completed_at + interval '1 month';
    END IF;
  ELSIF NEW.status = 'active'::public.event_status THEN
    IF OLD IS NOT NULL AND OLD.status = 'archived'::public.event_status THEN
      NEW.completed_at := NULL;
      IF NEW.event_date IS NOT NULL THEN
        NEW.purge_at := ((NEW.event_date::timestamp + interval '1 day') AT TIME ZONE 'Asia/Jakarta') + interval '1 month';
      ELSE
        NEW.purge_at := NULL;
      END IF;
    ELSIF OLD IS NOT NULL AND OLD.event_date IS DISTINCT FROM NEW.event_date AND NEW.completed_at IS NULL THEN
      IF NEW.event_date IS NOT NULL THEN
        NEW.purge_at := ((NEW.event_date::timestamp + interval '1 day') AT TIME ZONE 'Asia/Jakarta') + interval '1 month';
      ELSE
        NEW.purge_at := NULL;
      END IF;
    ELSIF NEW.completed_at IS NOT NULL AND NEW.purge_at IS NULL THEN
      NEW.purge_at := NEW.completed_at + interval '1 month';
    ELSIF NEW.event_date IS NOT NULL AND NEW.purge_at IS NULL THEN
      NEW.purge_at := ((NEW.event_date::timestamp + interval '1 day') AT TIME ZONE 'Asia/Jakarta') + interval '1 month';
    END IF;
  ELSE
    IF OLD IS NOT NULL AND OLD.status = 'archived'::public.event_status THEN
      NEW.completed_at := NULL;
      NEW.purge_at := NULL;
    ELSIF NEW.completed_at IS NULL THEN
      NEW.purge_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 2. RPC tiket unggah: wajib `p_frame_id` valid, aktif, dan milik acara
CREATE OR REPLACE FUNCTION public.rpc_create_upload_intent(
  p_event_id uuid,
  p_frame_id uuid,
  p_photo_path text,
  p_audio_path text,
  p_client_ip_hash text,
  p_expires_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_intent_id uuid;
BEGIN
  IF p_event_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_EVENT_ID' USING ERRCODE = '22023';
  END IF;

  IF p_frame_id IS NULL THEN
    RAISE EXCEPTION 'FRAME_REQUIRED' USING ERRCODE = '22023';
  END IF;

  IF p_photo_path IS NULL OR char_length(trim(p_photo_path)) = 0 THEN
    RAISE EXCEPTION 'INVALID_PHOTO_PATH' USING ERRCODE = '22023';
  END IF;

  IF p_client_ip_hash IS NULL OR char_length(trim(p_client_ip_hash)) = 0 THEN
    RAISE EXCEPTION 'INVALID_CLIENT_IP_HASH' USING ERRCODE = '22023';
  END IF;

  IF p_expires_at IS NULL OR p_expires_at <= now() THEN
    RAISE EXCEPTION 'INVALID_EXPIRES_AT' USING ERRCODE = '22023';
  END IF;

  PERFORM 1
  FROM public.events e
  WHERE e.id = p_event_id
    AND e.status = 'active'::public.event_status;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EVENT_NOT_ACTIVE' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.event_frames ef
  WHERE ef.id = p_frame_id
    AND ef.event_id = p_event_id
    AND ef.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_FRAME' USING ERRCODE = '22023';
  END IF;

  INSERT INTO private.upload_intents (
    event_id,
    frame_id,
    photo_path,
    audio_path,
    client_ip_hash,
    expires_at
  )
  VALUES (
    p_event_id,
    p_frame_id,
    p_photo_path,
    p_audio_path,
    p_client_ip_hash,
    p_expires_at
  )
  RETURNING id INTO v_intent_id;

  RETURN v_intent_id;
END;
$$;

-- 3. RPC commit kenangan: wajib frame cocok dengan tiket, aktif, dan milik acara
CREATE OR REPLACE FUNCTION public.rpc_commit_memory_submission(
  p_upload_intent_id uuid,
  p_event_id uuid,
  p_guest_name text,
  p_wish text,
  p_photo_path text,
  p_audio_path text DEFAULT NULL,
  p_frame_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_intent private.upload_intents%ROWTYPE;
  v_event_status public.event_status;
  v_existing_memory_id uuid;
  v_existing_status public.memory_status;
  v_memory_id uuid;
BEGIN
  IF p_frame_id IS NULL THEN
    RAISE EXCEPTION 'FRAME_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_intent
  FROM private.upload_intents
  WHERE id = p_upload_intent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UPLOAD_INTENT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_intent.event_id <> p_event_id
     OR v_intent.photo_path <> p_photo_path
     OR v_intent.audio_path IS DISTINCT FROM p_audio_path THEN
    RAISE EXCEPTION 'UPLOAD_INTENT_MISMATCH' USING ERRCODE = '42501';
  END IF;

  IF v_intent.frame_id IS NULL OR v_intent.frame_id <> p_frame_id THEN
    RAISE EXCEPTION 'INVALID_FRAME' USING ERRCODE = '42501';
  END IF;

  -- Idempoten: jika tombol Kirim diklik dua kali, kembalikan data yang sudah tersimpan.
  IF v_intent.consumed_at IS NOT NULL THEN
    SELECT id, status
    INTO v_existing_memory_id, v_existing_status
    FROM public.memories
    WHERE upload_intent_id = p_upload_intent_id;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'memory_id', v_existing_memory_id,
        'status', v_existing_status,
        'already_committed', true
      );
    END IF;

    RAISE EXCEPTION 'UPLOAD_INTENT_ALREADY_CONSUMED' USING ERRCODE = '40900';
  END IF;

  IF v_intent.expires_at <= now() THEN
    RAISE EXCEPTION 'UPLOAD_INTENT_EXPIRED' USING ERRCODE = '41000';
  END IF;

  SELECT status
  INTO v_event_status
  FROM public.events
  WHERE id = p_event_id
  FOR SHARE;

  IF NOT FOUND OR v_event_status <> 'active'::public.event_status THEN
    RAISE EXCEPTION 'EVENT_NOT_ACTIVE' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.event_frames ef
  WHERE ef.id = p_frame_id
    AND ef.event_id = p_event_id
    AND ef.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_FRAME' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.memories (
    event_id,
    guest_name,
    wish,
    photo_path,
    audio_path,
    status,
    upload_intent_id,
    frame_id
  )
  VALUES (
    p_event_id,
    trim(p_guest_name),
    trim(p_wish),
    p_photo_path,
    p_audio_path,
    'approved'::public.memory_status,
    p_upload_intent_id,
    p_frame_id
  )
  RETURNING id INTO v_memory_id;

  UPDATE private.upload_intents
  SET consumed_at = now()
  WHERE id = p_upload_intent_id;

  RETURN jsonb_build_object(
    'memory_id', v_memory_id,
    'status', 'approved',
    'already_committed', false
  );
END;
$$;

-- 4. Pastikan privilege RPC tetap terkunci hanya untuk `service_role`
REVOKE ALL ON FUNCTION public.rpc_create_upload_intent(uuid, uuid, text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_upload_intent(uuid, uuid, text, text, text, timestamptz)
  TO service_role;

REVOKE ALL ON FUNCTION public.rpc_commit_memory_submission(uuid, uuid, text, text, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_commit_memory_submission(uuid, uuid, text, text, text, text, uuid)
  TO service_role;
