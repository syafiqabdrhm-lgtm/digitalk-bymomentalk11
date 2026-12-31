# Staging Deployment Preflight: Couple Hero Cover

Tanggal: 2026-12-23
Status: **READ-ONLY PREFLIGHT SELESAI (Menunggu Persetujuan Deploy)**

Tidak ada perubahan remote, `db push`, `functions deploy`, ataupun `supabase link` yang dijalankan pada tahap ini. Production (`<PROD_PROJECT_REF>`) tidak disentuh.

---

## A. Target Project yang Diperiksa

- **Target eksplisit (Staging):** `<STAGING_PROJECT_REF>` (dilewatkan eksplisit via `--remote=<STAGING_PROJECT_REF>`).
- **Supabase CLI yang digunakan:** `.\node_modules\.bin\supabase.cmd` versi **`3.6.0`** (tidak ada di global `PATH`).
- **Peringatan file link lokal:** `supabase/.temp/project-ref` saat ini berisi **`<PROD_PROJECT_REF>` (Production)**; file tersebut **tidak** digunakan sebagai target dan tidak diubah. Semua perintah preflight dan perintah deployment yang direkomendasikan memakai `--remote=<STAGING_PROJECT_REF>` secara eksplisit.

---

## B. Migration Lokal vs History Remote Staging

Hasil `.\node_modules\.bin\supabase.cmd migration list --remote=<STAGING_PROJECT_REF>`:

| Versi Migration | File Lokal | Status Remote Staging (`<STAGING_PROJECT_REF>`) |
|---|---|---|
| `20261210000100` | `20261210000100_baseline_schema.sql` | Terpasang (`20261210000100`) |
| `20261218115420` | `20261218115420_v2_frames_retention_security_hardening.sql` | Terpasang (`20261218115420`) |
| `20261219013837` | `20261219013837_register_initial_admins.sql` | Terpasang (`20261219013837`) |
| `20261219064455` | `20261219064455_rpc_upload_intents_and_indexes.sql` | Terpasang (`20261219064455`) |
| `20261219074500` | `20261219074500_harden_frame_enforcement_and_retention.sql` | Terpasang (`20261219074500`) |
| `20261219083000` | `20261219083000_retention_minimal_archive_and_orphan_cleanup.sql` | Terpasang (`20261219083000`) |
| `20261219090000` | `20261219090000_anonymize_slug_and_lock_purged_archive.sql` | Terpasang (`20261219090000`) |
| **`20261223000100`** | **`20261223000100_hero_cover_focal_settings.sql`** | **Belum terpasang (siap diterapkan)** |

Migration baru bersifat aditif dan aman (menambahkan 6 kolom `cover_desktop_x/y/zoom`, `cover_mobile_x/y/zoom` dengan constraint `CHECK`, constraint panjang `cover_image_path`, dan memperbarui `rpc_finalize_cleanup` tanpa mengubah RLS atau membuat bucket `digitalk-media` public).

---

## C. Hasil `db push --dry-run` (Staging)

Perintah:
```powershell
.\node_modules\.bin\supabase.cmd db push --dry-run --remote=<STAGING_PROJECT_REF>
```

Hasil:
- `upToDate`: `false`
- `dryRun`: `true`
- `migrations`: `["20261223000100_hero_cover_focal_settings.sql"]`
- `seeds`: `[]`
- `roles`: `[]`
- Hanya **1 migration** (`20261223000100_hero_cover_focal_settings.sql`) yang akan diterapkan ke Staging.

---

## D. Kesiapan Kedua Edge Functions

Pemeriksaan source code, `deno.json`, dan daftar file di `supabase/functions/`:

1. **`admin-manage`:**
   - Entrypoint: `supabase/functions/admin-manage/index.ts`
   - Import map (`supabase/functions/admin-manage/deno.json`): `"@supabase/supabase-js": "npm:@supabase/supabase-js@2.49.4"` (versi terkunci, konsisten dengan root `supabase/functions/deno.json`).
   - Shared imports: `../_shared/cors.ts`, `../_shared/media.ts`, `../_shared/supabase.ts` (seluruhnya tersedia).
   - Aksi cover baru: `create_cover_upload_url`, `confirm_cover`, `update_cover_settings`, `delete_cover` (semuanya dijaga `requireAdminAal2`, `ensureEventMutable`, `isValidCoverPathForEvent`, dan validasi magic bytes JPG/PNG/WebP `<= 10 MB`).
   - Status di Staging saat ini: `ACTIVE`, `version: 1`, `verify_jwt: true`, `import_map: true`.
2. **`get-public-gallery`:**
   - Entrypoint: `supabase/functions/get-public-gallery/index.ts`
   - Import map (`supabase/functions/get-public-gallery/deno.json`): `"@supabase/supabase-js": "npm:@supabase/supabase-js@2.49.4"`.
   - Shared imports: `../_shared/cors.ts`, `../_shared/media.ts`, `../_shared/supabase.ts` (seluruhnya tersedia).
   - Mengambil `cover_image_path` beserta 6 kolom focal/zoom dan mengembalikan signed URL TTL 180 detik + `event.cover_settings` tanpa `getPublicUrl()`.
   - Status di Staging saat ini: `ACTIVE`, `version: 1`, `verify_jwt: false`, `import_map: true`.
3. **Pemeriksaan secrets & file sensitif:**
   - Tidak ditemukan file `.env`, `.env.*`, `*.pem`, atau `*.key` di dalam `supabase/functions/` maupun root proyek.
   - Pemindaian pola (`sb_secret_`, `sb_publishable_`, JWT `eyJ...`, literal key, dan ref Production `<PROD_PROJECT_REF>`) pada `supabase/functions/**/*.ts` menghasilkan **0 temuan**.
   - `.gitignore` mengabaikan `.env`, `.env.*`, `supabase/functions/.env`, `supabase/.temp/`, `digitalk_by_momentalk/config.js`, dan backup SQL/JSON.
   - Catatan: folder proyek tidak berada dalam repository `.git` lokal (`git status` tidak aktif).

---

## E. Konfigurasi JWT

| Edge Function | `supabase/config.jsonc` | Status Live Staging | Keterangan |
|---|---|---|---|
| `admin-manage` | `verify_jwt: true` | `verify_jwt: true` | **Wajib tetap `true`** (deploy **tanpa** `--no-verify-jwt`). Ditambah validasi MFA `aal2` di runtime. |
| `get-public-gallery` | `verify_jwt: false` | `verify_jwt: false` | Endpoint publik tamu (deploy **dengan** `--no-verify-jwt`). Dijaga rate limit DB & CORS allowlist. |

---

## F. Risiko & Kendala

1. **Risiko salah target project (HIGH bila lalai):** `supabase/.temp/project-ref` menunjuk ke Production (`<PROD_PROJECT_REF>`). Jika seseorang menjalankan `db push` atau `functions deploy` tanpa `--remote=<STAGING_PROJECT_REF>`, perubahan akan masuk ke Production.
2. **Urutan deploy wajib (MEDIUM):** Migration `20261223000100_hero_cover_focal_settings.sql` **harus** dijalankan **sebelum** deploy ulang `admin-manage` dan `get-public-gallery`, karena kedua fungsi baru me-select 6 kolom focal/zoom baru dari `public.events`.
3. **Tidak ada Docker lokal yang dibutuhkan bila memakai `--use-api`:** Gunakan flag `--use-api` saat `functions deploy` agar bundling berjalan server-side di Supabase.
4. **Cakupan secrets runtime Staging:** Pastikan `ALLOWED_ORIGINS` di Staging memuat origin pengujian (`http://localhost:3000` atau origin preview Staging) agar request browser tidak diblokir `origin_not_allowed` (403). Nilai secrets tidak diperiksa/ditampilkan dalam preflight ini.
5. **Keterbatasan sandbox / repo non-git:** Preflight remote membutuhkan koneksi jaringan di luar sandbox; karena folder tidak memakai `.git`, perubahan file lokal sebaiknya di-backup/diperiksa manual sebelum rilis Production kelak.
6. **Validasi runtime Staging belum terjadi:** `admin-manage` & `get-public-gallery` perlu diuji upload/preview/swap/hapus asli menggunakan 2 acara Staging berbeda setelah deployment disetujui.

---

## G. Perintah Deployment Staging yang Direkomendasikan (Menunggu Persetujuan)

Jalankan **berurutan** dengan target **Staging eksplisit (`<STAGING_PROJECT_REF>`)**:

```powershell
# 1. Terapkan migration baru ke STAGING (hanya 20261223000100_hero_cover_focal_settings.sql)
.\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF>

# 2. Deploy ulang admin-manage ke STAGING (WAJIB verify_jwt=true -> TANPA --no-verify-jwt)
.\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api

# 3. Deploy ulang get-public-gallery ke STAGING (endpoint publik -> DENGAN --no-verify-jwt)
.\node_modules\.bin\supabase.cmd functions deploy get-public-gallery --remote=<STAGING_PROJECT_REF> --use-api --no-verify-jwt

# 4. Verifikasi status migration & flag verify_jwt setelah deploy
.\node_modules\.bin\supabase.cmd migration list --remote=<STAGING_PROJECT_REF>
.\node_modules\.bin\supabase.cmd functions list --remote=<STAGING_PROJECT_REF>
```

> **Jangan jalankan perintah di atas sebelum ada persetujuan eksplisit dari pemilik proyek.**
