-- ============================================================================
-- Migration: 20261218115420_v2_frames_retention_security_hardening.sql
-- Project: digitalk-production (ushvtpbquxvzgfbdjrmn)
-- Alignment: PRD Versi 2.3 (Final & Terkunci)
-- Purpose:
--   Tahap 2 — Menyiapkan struktur database & keamanan untuk versi peluncuran:
--     1. Schema `private` untuk tiket unggah (`upload_intents`) & pembatas kirim (`rate_limits`).
--     2. Tabel `public.event_frames` untuk bingkai khusus per acara (diunggah di Ruang Admin).
--     3. Penanda selesai & masa simpan 1 bulan (`completed_at`, `purge_at`) pada `public.events`.
--     4. Idempotensi & referensi bingkai (`upload_intent_id`, `frame_id`, `hidden_at`, `hidden_by`)
--        pada `public.memories`.
--     5. RPC atomik (`service_role` only) untuk submit kenangan langsung tampil (`approved`),
--        pengecekan batas kirim, dan pengambilan/pembersihan target penghapus otomatis 1 bulan.
--     6. Pengetatan izin (`GRANT` minimal, cabut `TRUNCATE`/izin berlebih), perbaikan fungsi
--        `set_updated_at()`, penghapusan akses langsung `anon`, serta kewajiban MFA `aal2`
--        pada seluruh policy admin sejak awal.
-- Note:
--   File baseline `20261210000100_baseline_schema.sql` tidak diubah.
-- ============================================================================

-- 1. Schema privat (tidak diekspos ke Data API publik)
CREATE SCHEMA IF NOT EXISTS private;

-- 2. Pembaruan `public.events` untuk penanda selesai & retensi 1 bulan
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS completed_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS purge_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS events_purge_due_idx
  ON public.events (purge_at)
  WHERE purge_at IS NOT NULL;

CREATE OR REPLACE FUNCTION private.sync_event_retention_dates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Jika acara diarsipkan, pastikan tanggal selesai & jadwal hapus 1 bulan terisi.
  IF NEW.status = 'archived'::public.event_status THEN
    IF OLD IS NULL OR OLD.status IS DISTINCT FROM 'archived'::public.event_status THEN
      NEW.completed_at := COALESCE(NEW.completed_at, now());
      NEW.purge_at := COALESCE(NEW.purge_at, NEW.completed_at + interval '1 month');
    ELSIF NEW.completed_at IS NOT NULL AND NEW.purge_at IS NULL THEN
      NEW.purge_at := NEW.completed_at + interval '1 month';
    END IF;
  ELSIF NEW.status = 'active'::public.event_status THEN
    -- Jika tanggal acara sudah diisi dan jadwal hapus belum ditentukan,
    -- patokan otomatis = 1 hari setelah tanggal acara + 1 bulan (WIB).
    IF NEW.completed_at IS NOT NULL AND NEW.purge_at IS NULL THEN
      NEW.purge_at := NEW.completed_at + interval '1 month';
    ELSIF NEW.event_date IS NOT NULL AND NEW.purge_at IS NULL THEN
      NEW.purge_at := ((NEW.event_date::timestamp + interval '1 day') AT TIME ZONE 'Asia/Jakarta') + interval '1 month';
    END IF;
  ELSE
    -- Draft yang belum punya tanggal selesai eksplisit tidak dijadwalkan hapus otomatis.
    IF NEW.completed_at IS NULL THEN
      NEW.purge_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS events_sync_retention_dates ON public.events;
CREATE TRIGGER events_sync_retention_dates
  BEFORE INSERT OR UPDATE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_event_retention_dates();

-- 3. Tabel `public.event_frames` (bingkai khusus per acara, memuat nama mempelai & tanggal)
CREATE TABLE IF NOT EXISTS public.event_frames (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  label text NOT NULL,
  image_path text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_frames_label_length CHECK (char_length(trim(label)) >= 1 AND char_length(label) <= 60),
  CONSTRAINT event_frames_image_path_length CHECK (char_length(trim(image_path)) >= 1 AND char_length(image_path) <= 500)
);

CREATE INDEX IF NOT EXISTS event_frames_event_sort_idx
  ON public.event_frames (event_id, sort_order ASC, created_at ASC)
  WHERE is_active = true;

ALTER TABLE public.event_frames ENABLE ROW LEVEL SECURITY;

-- 4. Pembaruan `public.memories` (idempotensi submit, bingkai terpilih, & jejak sembunyikan)
ALTER TABLE public.memories
  ADD COLUMN IF NOT EXISTS upload_intent_id uuid NULL,
  ADD COLUMN IF NOT EXISTS frame_id uuid NULL REFERENCES public.event_frames (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS hidden_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS hidden_by uuid NULL REFERENCES public.admin_profiles (user_id) ON DELETE SET NULL;

-- Pastikan setiap upload_intent hanya menghasilkan maksimal 1 baris kenangan.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'memories_upload_intent_id_key'
      AND conrelid = 'public.memories'::regclass
  ) THEN
    ALTER TABLE public.memories
      ADD CONSTRAINT memories_upload_intent_id_key UNIQUE (upload_intent_id);
  END IF;
END
$$;

-- Wajib NOT NULL jika tabel memories saat migrasi kosong (sesuai kondisi digitalk-production).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.memories LIMIT 1) THEN
    ALTER TABLE public.memories
      ALTER COLUMN upload_intent_id SET NOT NULL;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS memories_public_album_idx
  ON public.memories (event_id, submitted_at DESC)
  WHERE status = 'approved'::public.memory_status;

CREATE INDEX IF NOT EXISTS memories_frame_id_idx
  ON public.memories (frame_id)
  WHERE frame_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS memories_hidden_by_idx
  ON public.memories (hidden_by)
  WHERE hidden_by IS NOT NULL;

-- 5. Tabel privat: tiket unggah sementara (15 menit) & pembatas kirim sederhana
CREATE TABLE IF NOT EXISTS private.upload_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  frame_id uuid NULL REFERENCES public.event_frames (id) ON DELETE SET NULL,
  photo_path text NOT NULL,
  audio_path text NULL,
  client_ip_hash text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  consumed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT upload_intents_photo_path_length CHECK (char_length(photo_path) >= 1 AND char_length(photo_path) <= 500),
  CONSTRAINT upload_intents_audio_path_length CHECK (audio_path IS NULL OR (char_length(audio_path) >= 1 AND char_length(audio_path) <= 500))
);

CREATE INDEX IF NOT EXISTS upload_intents_orphan_idx
  ON private.upload_intents (created_at)
  WHERE consumed_at IS NULL;

CREATE INDEX IF NOT EXISTS upload_intents_event_ip_idx
  ON private.upload_intents (event_id, client_ip_hash, created_at DESC);

ALTER TABLE private.upload_intents ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS private.rate_limits (
  bucket_key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hit_count integer NOT NULL DEFAULT 1,
  CONSTRAINT rate_limits_hit_count_positive CHECK (hit_count >= 1)
);

CREATE INDEX IF NOT EXISTS rate_limits_window_start_idx
  ON private.rate_limits (window_start);

ALTER TABLE private.rate_limits ENABLE ROW LEVEL SECURITY;

-- 6. Perbaiki fungsi baseline `set_updated_at()` (tutup advisor search_path mutable)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 7. RPC Atomik (hanya boleh dipanggil oleh Edge Functions dengan `service_role`)

-- 7a. Cek & tambah hitungan batas kirim sederhana di database (tanpa Upstash)
CREATE OR REPLACE FUNCTION public.rpc_check_rate_limit(
  p_bucket_key text,
  p_max_hits integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_window interval := make_interval(secs => GREATEST(p_window_seconds, 1));
  v_count integer;
BEGIN
  IF p_bucket_key IS NULL OR char_length(trim(p_bucket_key)) = 0 THEN
    RAISE EXCEPTION 'INVALID_BUCKET_KEY' USING ERRCODE = '22023';
  END IF;

  IF p_max_hits IS NULL OR p_max_hits < 1 THEN
    RAISE EXCEPTION 'INVALID_MAX_HITS' USING ERRCODE = '22023';
  END IF;

  INSERT INTO private.rate_limits (bucket_key, window_start, hit_count)
  VALUES (p_bucket_key, v_now, 1)
  ON CONFLICT (bucket_key) DO UPDATE
    SET hit_count = CASE
          WHEN private.rate_limits.window_start + v_window <= v_now THEN 1
          ELSE private.rate_limits.hit_count + 1
        END,
        window_start = CASE
          WHEN private.rate_limits.window_start + v_window <= v_now THEN v_now
          ELSE private.rate_limits.window_start
        END
  RETURNING hit_count INTO v_count;

  RETURN v_count <= p_max_hits;
END;
$$;

-- 7b. Simpan kiriman tamu secara atomik (langsung tampil / status = 'approved')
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
  v_effective_frame_id uuid;
BEGIN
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

  v_effective_frame_id := COALESCE(p_frame_id, v_intent.frame_id);
  IF v_effective_frame_id IS NOT NULL THEN
    PERFORM 1
    FROM public.event_frames ef
    WHERE ef.id = v_effective_frame_id
      AND ef.event_id = p_event_id;

    IF NOT FOUND THEN
      v_effective_frame_id := NULL;
    END IF;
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
    v_effective_frame_id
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

-- 7c. Daftar target untuk penghapus otomatis sederhana (acara > 1 bulan + file yatim + rate limit lama)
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
            SELECT m.photo_path AS p FROM public.memories m WHERE m.event_id = e.id AND m.photo_path IS NOT NULL
            UNION ALL
            SELECT m.audio_path AS p FROM public.memories m WHERE m.event_id = e.id AND m.audio_path IS NOT NULL
            UNION ALL
            SELECT ef.image_path AS p FROM public.event_frames ef WHERE ef.event_id = e.id AND ef.image_path IS NOT NULL
            UNION ALL
            SELECT e.cover_image_path AS p WHERE e.cover_image_path IS NOT NULL
          ) paths
        ), '[]'::jsonb)
      )
    ),
    '[]'::jsonb
  )
  INTO v_expired_events
  FROM (
    SELECT id, slug, cover_image_path
    FROM public.events
    WHERE purge_at IS NOT NULL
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

-- 7d. Selesaikan pembersihan baris database setelah file fisik di Storage dihapus oleh Edge Function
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
  v_deleted_events integer := 0;
  v_deleted_intents integer := 0;
  v_deleted_rate_limits integer := 0;
BEGIN
  IF array_length(p_purged_event_ids, 1) IS NOT NULL THEN
    -- Menghapus event akan ikut menghapus memories, event_frames, dan upload_intents via ON DELETE CASCADE.
    DELETE FROM public.events
    WHERE id = ANY(p_purged_event_ids)
      AND purge_at IS NOT NULL
      AND purge_at <= now();
    GET DIAGNOSTICS v_deleted_events = ROW_COUNT;
  END IF;

  IF array_length(p_purged_intent_ids, 1) IS NOT NULL THEN
    DELETE FROM private.upload_intents
    WHERE id = ANY(p_purged_intent_ids)
      AND consumed_at IS NULL;
    GET DIAGNOSTICS v_deleted_intents = ROW_COUNT;
  END IF;

  DELETE FROM private.rate_limits
  WHERE window_start < now() - make_interval(hours => GREATEST(p_rate_limit_max_age_hours, 1));
  GET DIAGNOSTICS v_deleted_rate_limits = ROW_COUNT;

  RETURN jsonb_build_object(
    'deleted_events', v_deleted_events,
    'deleted_intents', v_deleted_intents,
    'deleted_rate_limits', v_deleted_rate_limits
  );
END;
$$;

-- 8. Ganti RLS Policies lama -> tutup akses langsung `anon` & wajibkan kunci ganda `aal2` untuk admin

-- Hapus semua policy baseline lama
DROP POLICY IF EXISTS "admin reads own profile" ON public.admin_profiles;
DROP POLICY IF EXISTS "admins manage events" ON public.events;
DROP POLICY IF EXISTS "public reads active events" ON public.events;
DROP POLICY IF EXISTS "admins manage memories" ON public.memories;
DROP POLICY IF EXISTS "public reads approved memories for active events" ON public.memories;

-- Hapus fungsi `is_digitalk_admin()` (menutup advisor 0028 & 0029)
DROP FUNCTION IF EXISTS public.is_digitalk_admin();

-- 8a. `public.admin_profiles`: admin dapat membaca profil miliknya sendiri (aal1 atau aal2, non-anonim)
--     agar frontend dapat mengarahkan admin baru ke pendaftaran/verifikasi kunci ganda TOTP.
CREATE POLICY "admin reads own profile"
  ON public.admin_profiles
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
  );

-- 8b. `public.events`: wajib MFA `aal2` (RESTRICTIVE) + terpisah per aksi untuk admin terverifikasi
CREATE POLICY "require aal2 for events"
  ON public.events
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (((SELECT auth.jwt())->>'aal') = 'aal2')
  WITH CHECK (((SELECT auth.jwt())->>'aal') = 'aal2');

CREATE POLICY "admins select events"
  ON public.events
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "admins insert events"
  ON public.events
  AS PERMISSIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "admins update events"
  ON public.events
  AS PERMISSIVE
  FOR UPDATE
  TO authenticated
  USING (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "admins delete events"
  ON public.events
  AS PERMISSIVE
  FOR DELETE
  TO authenticated
  USING (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

-- 8c. `public.event_frames`: wajib MFA `aal2` (RESTRICTIVE) + kelola oleh admin terverifikasi
CREATE POLICY "require aal2 for event_frames"
  ON public.event_frames
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (((SELECT auth.jwt())->>'aal') = 'aal2')
  WITH CHECK (((SELECT auth.jwt())->>'aal') = 'aal2');

CREATE POLICY "admins select event_frames"
  ON public.event_frames
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "admins insert event_frames"
  ON public.event_frames
  AS PERMISSIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "admins update event_frames"
  ON public.event_frames
  AS PERMISSIVE
  FOR UPDATE
  TO authenticated
  USING (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "admins delete event_frames"
  ON public.event_frames
  AS PERMISSIVE
  FOR DELETE
  TO authenticated
  USING (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

-- 8d. `public.memories`: wajib MFA `aal2` (RESTRICTIVE) + baca/ubah/hapus untuk admin;
--     tamu tidak punya akses langsung ke tabel (semua lewat Edge Functions).
CREATE POLICY "require aal2 for memories"
  ON public.memories
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (((SELECT auth.jwt())->>'aal') = 'aal2')
  WITH CHECK (((SELECT auth.jwt())->>'aal') = 'aal2');

CREATE POLICY "admins select memories"
  ON public.memories
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "admins update memories"
  ON public.memories
  AS PERMISSIVE
  FOR UPDATE
  TO authenticated
  USING (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "admins delete memories"
  ON public.memories
  AS PERMISSIVE
  FOR DELETE
  TO authenticated
  USING (
    COALESCE(((SELECT auth.jwt())->>'is_anonymous')::boolean, false) = false
    AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = (SELECT auth.uid())
    )
  );

-- 9. Pengetatan Privilege / GRANT (cabut `TRUNCATE`, `TRIGGER`, `REFERENCES`, `MAINTAIN` & izin `anon`)
REVOKE ALL ON SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA private FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA private FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC, anon, authenticated, service_role;

-- Default privileges agar objek baru di masa depan tidak otomatis terbuka.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

-- Schema `USAGE` minimal
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT USAGE ON SCHEMA private TO service_role;

-- Tabel `public` untuk `authenticated` (tetap dijaga oleh RLS `aal2`)
GRANT SELECT ON TABLE public.admin_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_frames TO authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.memories TO authenticated;

-- Tabel `public` & `private` untuk `service_role` (tanpa `TRUNCATE`/`TRIGGER`/`REFERENCES`)
GRANT SELECT ON TABLE public.admin_profiles TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.events TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_frames TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.memories TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.upload_intents TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.rate_limits TO service_role;

-- Hak eksekusi RPC hanya untuk `service_role`
GRANT EXECUTE ON FUNCTION public.rpc_check_rate_limit(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_commit_memory_submission(uuid, uuid, text, text, text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_get_due_cleanup_targets(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_finalize_cleanup(uuid[], uuid[], integer) TO service_role;
