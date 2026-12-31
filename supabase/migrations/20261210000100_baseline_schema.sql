-- ============================================================================
-- Migration: 20261210000100_baseline_schema.sql
-- Project: digitalk-production (ushvtpbquxvzgfbdjrmn)
-- Purpose:
--   Baseline migration idempotent dari struktur database yang sudah ada di
--   digitalk-production (enum, tabel, constraint, index, fungsi, trigger,
--   RLS policy awal, dan definisi bucket Storage digitalk-media).
-- Risk:
--   Rendah pada environment baru/staging. Pada digitalk-production yang sudah
--   memiliki tabel dan 1 record events + 1 record admin_profiles, JANGAN
--   menjalankan ulang DDL ini secara mentah tanpa menandainya sebagai applied
--   (`supabase migration repair --status applied 20261210000100`) atau
--   menguji terlebih dahulu di staging/local branch.
-- App Impact:
--   Tidak mengubah perilaku database yang sudah berjalan; hanya menyinkronkan
--   jejak skema agar tercatat dalam version control supabase/migrations/.
-- Rollback:
--   Lihat bagian ROLLBACK di bagian bawah file ini (hanya untuk environment
--   baru/staging; jangan drop tabel di production yang berisi data).
-- ============================================================================

-- 1. Enums
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'event_status'
  ) THEN
    CREATE TYPE public.event_status AS ENUM ('draft', 'active', 'archived');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'memory_status'
  ) THEN
    CREATE TYPE public.memory_status AS ENUM ('pending', 'approved', 'rejected');
  END IF;
END
$$;

-- 2. Tables
CREATE TABLE IF NOT EXISTS public.admin_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Momentalk Admin'::text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  couple_names text NOT NULL,
  event_date date NULL,
  welcome_message text NOT NULL DEFAULT 'Every moment has a story, every guest has a word.'::text,
  status public.event_status NOT NULL DEFAULT 'draft'::public.event_status,
  cover_image_path text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_slug_format CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text),
  CONSTRAINT events_couple_names_length CHECK (char_length(couple_names) >= 2 AND char_length(couple_names) <= 120),
  CONSTRAINT events_welcome_message_length CHECK (char_length(welcome_message) <= 500)
);

CREATE TABLE IF NOT EXISTS public.memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  guest_name text NOT NULL,
  wish text NOT NULL,
  -- photo_path WAJIB (NOT NULL) sesuai alur pengiriman foto prototype
  photo_path text NOT NULL,
  audio_path text NULL,
  status public.memory_status NOT NULL DEFAULT 'pending'::public.memory_status,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT memories_guest_name_length CHECK (char_length(guest_name) >= 1 AND char_length(guest_name) <= 70),
  CONSTRAINT memories_wish_length CHECK (char_length(wish) >= 1 AND char_length(wish) <= 600)
);

-- 3. Indexes
CREATE INDEX IF NOT EXISTS memories_event_submitted_idx
  ON public.memories (event_id, submitted_at DESC);

-- 4. Baseline Functions & Trigger (keadaan pre-hardening)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

DROP TRIGGER IF EXISTS events_set_updated_at ON public.events;
CREATE TRIGGER events_set_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.is_digitalk_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.admin_profiles p where p.user_id = auth.uid()
  );
$function$;

-- 5. Enable RLS
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memories ENABLE ROW LEVEL SECURITY;

-- 6. Baseline RLS Policies (keadaan pre-hardening)
DROP POLICY IF EXISTS "admin reads own profile" ON public.admin_profiles;
CREATE POLICY "admin reads own profile"
  ON public.admin_profiles
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "admins manage events" ON public.events;
CREATE POLICY "admins manage events"
  ON public.events
  AS PERMISSIVE
  FOR ALL
  TO authenticated
  USING (is_digitalk_admin())
  WITH CHECK (is_digitalk_admin());

DROP POLICY IF EXISTS "public reads active events" ON public.events;
CREATE POLICY "public reads active events"
  ON public.events
  AS PERMISSIVE
  FOR SELECT
  TO anon, authenticated
  USING (status = 'active'::event_status);

DROP POLICY IF EXISTS "admins manage memories" ON public.memories;
CREATE POLICY "admins manage memories"
  ON public.memories
  AS PERMISSIVE
  FOR ALL
  TO authenticated
  USING (is_digitalk_admin())
  WITH CHECK (is_digitalk_admin());

DROP POLICY IF EXISTS "public reads approved memories for active events" ON public.memories;
CREATE POLICY "public reads approved memories for active events"
  ON public.memories
  AS PERMISSIVE
  FOR SELECT
  TO anon, authenticated
  USING (
    status = 'approved'::memory_status
    AND EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = memories.event_id
        AND e.status = 'active'::event_status
    )
  );

-- 7. Baseline Storage Bucket (idempotent)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'digitalk-media',
  'digitalk-media',
  false,
  10485760,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/ogg'
  ]
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- ROLLBACK (HANYA UNTUK STAGING / LOCAL TEST — JANGAN JALANKAN DI PRODUCTION):
--   DELETE FROM storage.buckets WHERE id = 'digitalk-media';
--   DROP TRIGGER IF EXISTS events_set_updated_at ON public.events;
--   DROP TABLE IF EXISTS public.memories;
--   DROP TABLE IF EXISTS public.events;
--   DROP TABLE IF EXISTS public.admin_profiles;
--   DROP FUNCTION IF EXISTS public.is_digitalk_admin();
--   DROP FUNCTION IF EXISTS public.set_updated_at();
--   DROP TYPE IF EXISTS public.memory_status;
--   DROP TYPE IF EXISTS public.event_status;
-- ============================================================================
