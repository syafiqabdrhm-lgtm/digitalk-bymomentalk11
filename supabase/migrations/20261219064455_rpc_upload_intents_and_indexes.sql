-- ============================================================================
-- Migration: 20261219064455_rpc_upload_intents_and_indexes.sql
-- Purpose:
--   Tahap 3A — Menutup temuan audit pada schema `private`:
--     1. Menambahkan index covering untuk FK `private.upload_intents(frame_id)`.
--     2. Menambahkan RPC `public.rpc_create_upload_intent` dan
--        `public.rpc_get_upload_intent` (SECURITY INVOKER, `search_path = ''`,
--        hanya boleh dieksekusi oleh `service_role`) sehingga Edge Functions
--        tidak perlu memanggil `.schema('private')` melalui PostgREST dan
--        schema `private` tetap tertutup penuh dari Data API.
-- ============================================================================

-- 1. Index covering untuk foreign key `upload_intents_frame_id_fkey`
CREATE INDEX IF NOT EXISTS upload_intents_frame_id_idx
  ON private.upload_intents (frame_id)
  WHERE frame_id IS NOT NULL;

-- 2. RPC untuk mencatat tiket upload sementara (15 menit) di `private.upload_intents`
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
    RAISE EXCEPTION 'MISSING_EVENT_ID' USING ERRCODE = '22023';
  END IF;

  IF p_photo_path IS NULL OR char_length(trim(p_photo_path)) = 0 THEN
    RAISE EXCEPTION 'MISSING_PHOTO_PATH' USING ERRCODE = '22023';
  END IF;

  IF p_client_ip_hash IS NULL OR char_length(trim(p_client_ip_hash)) = 0 THEN
    RAISE EXCEPTION 'MISSING_CLIENT_IP_HASH' USING ERRCODE = '22023';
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

  IF p_frame_id IS NOT NULL THEN
    PERFORM 1
    FROM public.event_frames ef
    WHERE ef.id = p_frame_id
      AND ef.event_id = p_event_id
      AND ef.is_active = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVALID_FRAME' USING ERRCODE = '22023';
    END IF;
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

-- 3. RPC untuk membaca detail `upload_intent` tanpa mengekspos `client_ip_hash` atau schema `private`
CREATE OR REPLACE FUNCTION public.rpc_get_upload_intent(
  p_upload_intent_id uuid
)
RETURNS TABLE (
  id uuid,
  event_id uuid,
  frame_id uuid,
  photo_path text,
  audio_path text,
  expires_at timestamptz,
  consumed_at timestamptz
)
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    ui.id,
    ui.event_id,
    ui.frame_id,
    ui.photo_path,
    ui.audio_path,
    ui.expires_at,
    ui.consumed_at
  FROM private.upload_intents ui
  WHERE ui.id = p_upload_intent_id;
$$;

-- 4. Batasi eksekusi RPC hanya kepada `service_role`
REVOKE ALL ON FUNCTION public.rpc_create_upload_intent(uuid, uuid, text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_upload_intent(uuid, uuid, text, text, text, timestamptz)
  TO service_role;

REVOKE ALL ON FUNCTION public.rpc_get_upload_intent(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_upload_intent(uuid)
  TO service_role;
