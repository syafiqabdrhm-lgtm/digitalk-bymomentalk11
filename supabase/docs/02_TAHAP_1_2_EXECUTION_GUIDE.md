# Panduan Eksekusi Tahap 1 & 2 — **digitalk by momentalk**

Dokumen ini memandu langkah praktis menjalankan **Tahap 1 (Akun Admin Berkunci Ganda & Cadangan)** dan **Tahap 2 (Pembaruan Struktur Database & Keamanan)** ke proyek Supabase `digitalk-production` (`<PROD_PROJECT_REF>`).

> **Kenapa perlu panduan ini?**
> File pembaruan database sudah selesai dibuat di komputer Anda ([20261218115420_v2_frames_retention_security_hardening.sql](../migrations/20261218115420_v2_frames_retention_security_hardening.sql)), namun koneksi asisten ke Supabase saat ini bersifat baca-saja sehingga Anda perlu menjalankannya lewat akun pemilik proyek.

---

## Tahap 1 — Cadangan Terbaru & Akun Admin Berkunci Ganda

### 1.1 Ambil Cadangan (Backup) Terbaru
Sebelum menjalankan pembaruan struktur apa pun:
1. Buka **Supabase Dashboard** → proyek **`digitalk-production`** → **Database** → **Backups**.
2. Pastikan cadangan harian terbaru tersedia (atau jalankan dump lewat CLI jika sudah login):
   ```powershell
   npx supabase login
   npx supabase db dump --linked -f supabase/backups/backup_schema_latest.sql
   npx supabase db dump --linked --data-only --schema public -f supabase/backups/backup_data_latest.sql
   ```

### 1.2 Aktifkan Pengaman Auth & Kunci Ganda (TOTP)
1. Buka **Supabase Dashboard** → **Authentication** → **Sign In / Providers**:
   - **Matikan** pendaftaran publik baru (*Allow new users to sign up* = OFF) supaya orang luar tidak bisa mendaftar menjadi akun admin.
   - Pastikan **Anonymous Sign-Ins** = OFF.
   - Aktifkan **Leaked Password Protection** (perlindungan kata sandi bocor).
2. Buka **Authentication** → **Multi-Factor Authentication (MFA)**:
   - Aktifkan **Authenticator App (TOTP)** (*Enroll* & *Verify* = ON).
   *(Untuk pengembangan lokal, pengaturan ini sudah diaktifkan di [config.jsonc](../config.jsonc).)*

### 1.3 Siapkan Minimal 2 Akun Admin

> **Catatan Keamanan Pra-Publikasi (Bootstrap Admin Database Baru):**
> File migrasi `20261219013837_register_initial_admins.sql` di repository publik sengaja memakai email placeholder `@example.invalid` sehingga tidak mendaftarkan akun asli secara otomatis pada database baru. Untuk environment baru, buat akun admin dan daftarkan UUID-nya ke `public.admin_profiles` secara **privat dan aman** langsung melalui Supabase Dashboard / SQL Editor (jangan commit email atau UUID admin asli ke repository publik).
1. Buka **Authentication** → **Users** → **Add user** → **Create new user** untuk masing-masing admin (minimal **2 akun email berbeda** agar tidak terkunci jika satu perangkat hilang).
2. Catat UUID masing-masing user dari kolom **User UID**, lalu daftarkan ke tabel `public.admin_profiles` melalui **SQL Editor** di Supabase Dashboard:
   ```sql
   INSERT INTO public.admin_profiles (user_id, display_name)
   VALUES
     ('<UUID_ADMIN_1>', 'Admin Utama Momentalk'),
     ('<UUID_ADMIN_2>', 'Admin Cadangan Momentalk')
   ON CONFLICT (user_id) DO NOTHING;
   ```
3. Setelah website/halaman admin terhubung nanti, masing-masing admin wajib memindai QR Code MFA menggunakan aplikasi authenticator (mis. Google Authenticator / 1Password) saat login pertama kali agar bisa mengakses Ruang Admin.

---

## Tahap 2 — Jalankan Pembaruan Struktur Database

### Cara A — Lewat Supabase CLI (Disarankan, agar tercatat rapi di riwayat migrasi)
1. Jalankan di terminal folder proyek:
   ```powershell
   npx supabase login
   npx supabase migration list --remote
   ```
2. Pastikan migrasi awal `20261210000100` sudah tercatat sebagai *applied* (jika belum, tandai dulu tanpa menimpa tabel yang sudah ada):
   ```powershell
   npx supabase migration repair --status applied 20261210000100
   ```
3. Dorong migrasi Tahap 2 ke `digitalk-production`:
   ```powershell
   npx supabase db push
   ```

### Cara B — Lewat Supabase Dashboard (Jika tidak memakai CLI)
1. Buka **Supabase Dashboard** → **SQL Editor**.
2. Salin seluruh isi [20261218115420_v2_frames_retention_security_hardening.sql](../migrations/20261218115420_v2_frames_retention_security_hardening.sql) lalu klik **Run**.
3. Setelah sukses, catat versinya di riwayat migrasi agar sinkron dengan CLI:
   ```sql
   INSERT INTO supabase_migrations.schema_migrations (version, name)
   VALUES ('20261218115420', 'v2_frames_retention_security_hardening')
   ON CONFLICT (version) DO NOTHING;
   ```

---

## Verifikasi Setelah Tahap 2 Selesai

Jalankan query ini di **SQL Editor** untuk memastikan seluruh tabel, fungsi, dan aturan keamanan terpasang dengan benar:

```sql
-- 1. Cek tabel baru & kolom baru sudah ada
SELECT table_schema, table_name
FROM information_schema.tables
WHERE (table_schema = 'public' AND table_name IN ('admin_profiles', 'events', 'event_frames', 'memories'))
   OR (table_schema = 'private' AND table_name IN ('upload_intents', 'rate_limits'))
ORDER BY table_schema, table_name;

-- 2. Pastikan hak akses `anon` sudah kosong pada semua tabel public
SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('anon', 'PUBLIC')
ORDER BY table_name, grantee;
-- Harapan: 0 baris!

-- 3. Pastikan fungsi lama `is_digitalk_admin` sudah dihapus dan `set_updated_at` aman
SELECT p.proname, p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('set_updated_at', 'rpc_check_rate_limit', 'rpc_commit_memory_submission', 'rpc_get_due_cleanup_targets', 'rpc_finalize_cleanup');
```
