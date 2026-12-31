# Laporan Deployment Staging: Couple Hero Cover

Tanggal: 2026-12-23
Status: **BERHASIL (Staging saja; Production & Vercel tidak diubah)**

---

## 1. Target Project & Reference

- **Target Deployment:** `digitalk-staging` (`<STAGING_PROJECT_REF>`), selalu dipanggil eksplisit dengan `--remote=<STAGING_PROJECT_REF>`.
- **Supabase CLI:** `.\node_modules\.bin\supabase.cmd` versi **`3.6.0`**.
- **`supabase link`:** Tidak dijalankan.
- **Konfirmasi Production (`<PROD_PROJECT_REF>`):** **TIDAK diubah, TIDAK diakses untuk write/push/deploy**, dan file `supabase/.temp/project-ref` tidak digunakan sebagai target.
- **Vercel:** **TIDAK di-deploy**.
- **Data nyata:** Tidak ada event uji baru maupun upload foto sungguhan yang dilakukan.

---

## 2. Migration yang Diterapkan

- Dry-run ulang sebelum push memastikan hanya 1 migration tertunda: `20261223000100_hero_cover_focal_settings.sql` (`seeds: []`, `roles: []`).
- Dieksekusi via:
  ```powershell
  .\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --yes
  ```
- Verifikasi `migration list --remote=<STAGING_PROJECT_REF>`: seluruh **8 migration** (`20261210000100` s.d. **`20261223000100`**) berstatus tersinkron di local dan remote Staging.
- Verifikasi `db query --remote=<STAGING_PROJECT_REF> --read-only` pada `information_schema.columns` & `pg_constraint`:
  - `cover_image_path` (`text`, nullable) — existing, dipertahankan
  - `cover_desktop_x` (`numeric`, `NOT NULL`, default `50.00`)
  - `cover_desktop_y` (`numeric`, `NOT NULL`, default `20.00`)
  - `cover_desktop_zoom` (`numeric`, `NOT NULL`, default `1.00`)
  - `cover_mobile_x` (`numeric`, `NOT NULL`, default `50.00`)
  - `cover_mobile_y` (`numeric`, `NOT NULL`, default `20.00`)
  - `cover_mobile_zoom` (`numeric`, `NOT NULL`, default `1.00`)
  - Constraint aktif: `events_cover_focal_bounds` dan `events_cover_image_path_length`.

---

## 3. Status Edge Functions & Konfigurasi JWT

Verifikasi read-only `functions list --remote=<STAGING_PROJECT_REF>` pasca deployment:

| Function | Status | Version (sebelum → sesudah) | `verify_jwt` | `import_map` | `ezbr_sha256` (sesudah) |
|---|---|---|---|---|---|
| `admin-manage` | `ACTIVE` | `1` → **`2`** | **`true`** | `true` | `b6a2322ef6994584081096ebc82f85120d3552bffcf3b783fb7f5510cbb5f6b7` |
| `get-public-gallery` | `ACTIVE` | `1` → **`2`** | **`false`** | `true` | `2202c45addc4d42d3be409389b6632bf55722b40c0ecee81174f3c3c96535505` |

- `admin-manage` dideploy **tanpa** `--no-verify-jwt` (`verify_jwt = true`).
- `get-public-gallery` dideploy **dengan** `--no-verify-jwt` (`verify_jwt = false`) sesuai konfigurasi endpoint publik (dibatasi CORS allowlist dan rate limit DB).
- Fungsi lain (`create-guest-upload`, `submit-memory`, `cleanup-expired-events`) tetap `ACTIVE` versi `1` (tidak diubah).
- Secrets tidak diubah dan tidak ditampilkan.

---

## 4. Verifikasi Storage & Keamanan

Hasil query read-only terhadap `storage.buckets` di Staging (`<STAGING_PROJECT_REF>`):
- `id`: **`digitalk-media`**
- `public`: **`false`** (tetap **private**)
- `file_size_limit`: `10485760` (10 MB)
- Tidak ada perubahan RLS policy maupun Storage policy.

---

## 5. Hasil Regression Tests

### A. Unit Tests (`node --test tests/digitalk.test.mjs`)
- **Passed:** `24`
- **Failed:** `0`
- **Skipped:** `0`

### B. Playwright E2E (`npx playwright test --reporter=list`, read-only Staging `http://localhost:3000`)
- Sebelum dijalankan, safety guard pada `tests/e2e/digitalk.spec.js` memastikan pemblokiran seluruh request ke Production (`<PROD_PROJECT_REF>`) dan seluruh mutating Edge Functions (`create-guest-upload`, `submit-memory`, `admin-manage`, `cleanup-expired-events`).
- **Passed:** `18` (`9` `desktop-chromium` + `9` `mobile-chromium`, termasuk tes `Hero cover photo`, `Multi-event cover isolation`, tes responsif `320px–1280px`, dan tes konfigurasi Staging)
- **Failed:** `0`
- **Skipped:** `0`

---

## 6. Error, Catatan, & Risiko yang Ditemukan

1. **Non-blocking:** Percobaan pertama `functions deploy admin-manage` tanpa `--yes` ditolak oleh pengaman agent-mode CLI `3.6.0` (`HostedMutationConsentRequiredError`). Tidak ada perubahan yang terjadi pada percobaan tersebut; deploy berhasil setelah dijalankan ulang dengan `--yes` sesuai persetujuan eksplisit pengguna.
2. **Non-blocking:** Saat verifikasi awal, `supabase db query` di CLI `3.6.0` menolak flag `--sql` (argumen SQL bersifat posisional) dan hanya menampilkan hasil statement terakhir. Pengambilan hasil diulang dengan `--read-only "<SQL>"` per query dan seluruh verifikasi lulus.
3. **Catatan peringatan yang sudah ada:** `node --test` masih menampilkan peringatan kosmetik `[MODULE_TYPELESS_PACKAGE_JSON]`, dan bug lama `Tahap D` (`window.name`) tetap terdokumentasi di luar cakupan deployment ini.
4. **Pengujian manual lanjutan yang disarankan:** Upload foto asli ke 2 acara berbeda di dashboard Admin Staging (dengan login + MFA `aal2`), atur focal point/zoom desktop & mobile, lalu cek `/e/slug-a` vs `/e/slug-b` sebelum mempertimbangkan deployment Production atau Vercel.
5. **Pengingat target:** `supabase/.temp/project-ref` lokal tetap berisi ref Production (`<PROD_PROJECT_REF>`); selalu sertakan `--remote=<STAGING_PROJECT_REF>` saat bekerja dengan Staging.
