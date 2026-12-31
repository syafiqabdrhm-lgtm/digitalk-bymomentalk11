-- ============================================================================
-- Migration: 20261219013837_register_initial_admins.sql
-- Purpose:
--   Mendaftarkan 2 akun admin awal ke `public.admin_profiles`
--   secara aman dan idempoten (aman juga jika dijalankan pada DB lokal kosong).
--
-- Security Note (Pre-Publication Cleanup):
--   Email admin asli sengaja diganti dengan placeholder RFC 2606
--   (@example.invalid) agar tidak terpublikasi di repository publik.
--   Nomor versi migrasi (20261219013837) dipertahankan agar sinkron dengan
--   riwayat migrasi database yang sudah diterapkan.
--   Untuk bootstrap akun admin pada database baru, lakukan secara privat
--   melalui Supabase Dashboard / SQL Editor menggunakan UUID user asli
--   (lihat `supabase/docs/02_TAHAP_1_2_EXECUTION_GUIDE.md` bagian 1.3).
-- ============================================================================

INSERT INTO public.admin_profiles (user_id, display_name)
SELECT
  u.id,
  CASE lower(u.email)
    WHEN 'admin-utama@example.invalid' THEN 'Admin Utama Momentalk'
    WHEN 'admin-cadangan@example.invalid' THEN 'Admin Cadangan Momentalk'
  END
FROM auth.users u
WHERE lower(u.email) IN ('admin-utama@example.invalid', 'admin-cadangan@example.invalid')
ON CONFLICT (user_id) DO NOTHING;
