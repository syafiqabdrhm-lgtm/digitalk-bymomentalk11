# Panduan Deploy Tahap 3 — Sinkronisasi Database, Edge Functions, & Penghapus Otomatis 1 Bulan

Setelah **Tahap 1 & 2** selesai dan perbaikan lokal (**Tahap 3A & 3B.2**) diverifikasi pada proyek `digitalk-production` (`<PROD_PROJECT_REF>`), ikuti urutan berikut agar database, secret, 5 petugas loket (*Edge Functions*), dan jadwal harian penghapus otomatis 1 bulan selaras di server.

---

## 0. Sinkronkan Migrasi Lokal & Auth Production

1. Di **Supabase Dashboard → Authentication → Sign In / Providers**, pastikan **Leaked Password Protection** aktif.
2. Dorong migrasi lokal terbaru (`20261219064455_rpc_upload_intents_and_indexes.sql`, `20261219074500_harden_frame_enforcement_and_retention.sql`, dan `20261219083000_retention_minimal_archive_and_orphan_cleanup.sql`) **sebelum** deploy Edge Functions:
   ```powershell
   node node_modules\supabase\dist\supabase.js migration list --remote
   node node_modules\supabase\dist\supabase.js db push
   ```

---

## 1. Setel Rahasia Server (Edge Function Secrets)

Jalankan di terminal folder proyek (ganti nilai contoh dengan domain Vercel Anda & rahasia acak minimal 32 karakter):

```powershell
# 1. Domain website Vercel Anda (boleh lebih dari satu, pisahkan dengan koma; sertakan origin pengujian lokal jika perlu)
node node_modules\supabase\dist\supabase.js secrets set ALLOWED_ORIGINS="https://<DOMAIN_VERCEL_ANDA>,http://127.0.0.1:3000"

# 2. Garam pengacak IP & rahasia jadwal pembersih otomatis (buat string acak minimal 32 karakter)
node node_modules\supabase\dist\supabase.js secrets set RATE_LIMIT_PEPPER="<RAHASIA_ACAK_MINIMAL_32_KARAKTER>"
node node_modules\supabase\dist\supabase.js secrets set CLEANUP_CRON_SECRET="<RAHASIA_CRON_MINIMAL_32_KARAKTER>"
```

---

## 2. Deploy Semua Edge Functions (`--use-api`)

Gunakan `--use-api` agar bundling & deploy berjalan melalui Management API Supabase (tidak bergantung pada Docker lokal):

```powershell
node node_modules\supabase\dist\supabase.js functions deploy get-public-gallery --use-api --no-verify-jwt
node node_modules\supabase\dist\supabase.js functions deploy create-guest-upload --use-api --no-verify-jwt
node node_modules\supabase\dist\supabase.js functions deploy submit-memory --use-api --no-verify-jwt
node node_modules\supabase\dist\supabase.js functions deploy admin-manage --use-api
node node_modules\supabase\dist\supabase.js functions deploy cleanup-expired-events --use-api --no-verify-jwt
```

*(Catatan: `admin-manage` memakai `verify_jwt = true` di gateway Supabase DAN tetap mengecek JWT + kunci ganda `aal2` + tabel `admin_profiles` di dalam kode `requireAdminAal2()`; fungsi publik menggunakan `--no-verify-jwt` dengan validasi handler lengkap; `cleanup-expired-events` menggunakan `--no-verify-jwt` dan memverifikasi `CLEANUP_CRON_SECRET` via header `x-cleanup-secret`.)*

---

## 3. Jadwalkan Penghapus Otomatis 1 Bulan (Lewat `pg_cron` + `pg_net` + Vault)

Buka **Supabase Dashboard → Database → Extensions**, pastikan **`pg_cron`** dan **`pg_net`** aktif, lalu jalankan SQL ini **satu kali** di **SQL Editor**:

```sql
-- Simpan URL proyek dan rahasia pembersih di Supabase Vault (aman, tidak ditulis langsung di jadwal)
SELECT vault.create_secret('https://<PROD_PROJECT_REF>.supabase.co', 'digitalk_project_url');
SELECT vault.create_secret('<RAHASIA_CRON_YANG_SAMA_DENGAN_CLEANUP_CRON_SECRET>', 'digitalk_cleanup_secret');

-- Jadwalkan pembersih otomatis berjalan setiap hari jam 03:00 WIB (20:00 UTC)
-- timeout_milliseconds disetel 60000 ms (60 detik) karena default pg_net hanya 2000 ms.
SELECT cron.schedule(
  'digitalk-daily-cleanup',
  '0 20 * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'digitalk_project_url') || '/functions/v1/cleanup-expired-events',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cleanup-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'digitalk_cleanup_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) AS request_id;
  $$
);
```

Untuk menguji pembersih otomatis kapan saja secara aman:
```sql
SELECT net.http_post(
  url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'digitalk_project_url') || '/functions/v1/cleanup-expired-events',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'x-cleanup-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'digitalk_cleanup_secret')
  ),
  body := '{}'::jsonb,
  timeout_milliseconds := 60000
);
```
