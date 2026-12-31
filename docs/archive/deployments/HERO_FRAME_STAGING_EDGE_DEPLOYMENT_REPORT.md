# Laporan Deployment Edge Functions Staging — Hero Frame Editor

Tanggal: 2026-12-23
Target: **Supabase Staging (`digitalk-staging` / `<STAGING_PROJECT_REF>`)** saja.
Production (`<PROD_PROJECT_REF>`): **TIDAK disentuh, TIDAK diubah, TIDAK diakses.**
Frontend / Vercel: **TIDAK dideploy** pada tahap ini.

---

## 1. Perintah Deployment yang Dijalankan

Seluruh perintah dijalankan berurutan dari root workspace (`<REPO_ROOT>`), dengan flag eksplisit `--remote=<STAGING_PROJECT_REF>` dan **tanpa** `--no-verify-jwt`:

```powershell
# Tahap 1: admin-manage
.\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api --yes

# Tahap 2: get-public-gallery (hanya setelah Tahap 1 lulus verifikasi)
.\node_modules\.bin\supabase.cmd functions deploy get-public-gallery --remote=<STAGING_PROJECT_REF> --use-api --yes
```

---

## 2. Output Terminal Asli Masing-Masing Fungsi

### A. Tahap 1 — `admin-manage`
```text
Target: project <STAGING_PROJECT_REF> (not the linked project)
Confirmed by --yes: Deploy 1 Function on project <STAGING_PROJECT_REF> (not the linked project)
Uploading asset (admin-manage): supabase/functions/admin-manage/deno.json
Uploading asset (admin-manage): supabase/functions/admin-manage/index.ts
Uploading asset (admin-manage): supabase/functions/_shared/supabase.ts
Uploading asset (admin-manage): supabase/functions/_shared/keys.ts
Uploading asset (admin-manage): supabase/functions/_shared/cors.ts
Uploading asset (admin-manage): supabase/functions/_shared/media.ts
{"project_ref":"<STAGING_PROJECT_REF>","functions":["admin-manage"],"dashboard_url":"https://supabase.com/dashboard/project/<STAGING_PROJECT_REF>/functions","message":"Deployed Functions.","target":{"kind":"linked","project_ref":"<STAGING_PROJECT_REF>","environment":"unverified"}}
```

### B. Tahap 2 — `get-public-gallery`
```text
Target: project <STAGING_PROJECT_REF> (not the linked project)
Confirmed by --yes: Deploy 1 Function on project <STAGING_PROJECT_REF> (not the linked project)
Uploading asset (get-public-gallery): supabase/functions/get-public-gallery/deno.json
Uploading asset (get-public-gallery): supabase/functions/get-public-gallery/index.ts
Uploading asset (get-public-gallery): supabase/functions/_shared/supabase.ts
Uploading asset (get-public-gallery): supabase/functions/_shared/keys.ts
Uploading asset (get-public-gallery): supabase/functions/_shared/cors.ts
Uploading asset (get-public-gallery): supabase/functions/_shared/media.ts
{"project_ref":"<STAGING_PROJECT_REF>","functions":["get-public-gallery"],"dashboard_url":"https://supabase.com/dashboard/project/<STAGING_PROJECT_REF>/functions","message":"Deployed Functions.","target":{"kind":"linked","project_ref":"<STAGING_PROJECT_REF>","environment":"unverified"}}
```

---

## 3. Status Deployment, Versi, & JWT (Hasil `functions list`)

| Function | Status | Version (sebelum → sesudah) | `verify_jwt` | `import_map` | `ezbr_sha256` (sesudah) |
|---|---|---|---|---|---|
| **`admin-manage`** | **`ACTIVE`** | `2` → **`3`** | **`true`** | `true` | `cf4fb66d7c1698d27031f584be967e40103b70f2c954dc9ca184be7f716d8ebc` |
| **`get-public-gallery`** | **`ACTIVE`** | `2` → **`3`** | **`false`** | `true` | `090126b664cd9c2f861df2bb8f8d26c9ee6f966bd729f8ee164d327dd6003d51` |
| `create-guest-upload` | `ACTIVE` | `1` *(tetap)* | `false` | `true` | `cae30569005c07fa465e5f7acc931d8b05fc41688917289f0c6e4edb904e5058` |
| `submit-memory` | `ACTIVE` | `1` *(tetap)* | `false` | `true` | `1cfb38cda38b5bd78c3402f3cd086d2bc0740aff8c7ae75818b0a268b11ad600` |
| `cleanup-expired-events` | `ACTIVE` | `1` *(tetap)* | `false` | `true` | `33bede99b648ebd75d064dfa7acb5d1d6975ad0f9f12d6725b27367c5b998fa1` |

---

## 4. Hasil Pemeriksaan Kontrak & Probe Langsung Staging (Read-Only)

### A. Live Probe `get-public-gallery` (Staging)
- HTTP status: **`200`**
- `has cover_settings`: **`true`** (terpisah utuh)
- `has hero_frame`: **`true`**
- Nilai aktual `event.hero_frame`:
  ```json
  {
    "enabled": false,
    "image_url": null,
    "desktop": { "scale": 1, "position_x": 50, "position_y": 50 },
    "mobile": { "scale": 0.75, "position_x": 50, "position_y": 50 }
  }
  ```
- `leaks hero_frame_path`: **`false`**
- `leaks cover_image_path`: **`false`**
- `frames` array (Capture `event_frames`): terpisah (`count: 0`)
- `has signed cover url`: **`true`** (`/object/sign/digitalk-media/...`)

### B. Live Probe Keamanan `admin-manage` tanpa JWT
- HTTP status: **`401`** (ditolak gateway karena `verify_jwt = true`).
- Pemeriksaan statis lokal mengonfirmasi `requireAdminAal2(req)` aktif di awal handler (`admin-manage/index.ts:138`), keempat aksi Hero Frame tersedia (`create_hero_frame_upload_url`, `confirm_hero_frame`, `update_hero_frame_settings`, `delete_hero_frame`), dan `0` penggunaan `getPublicUrl`.

---

## 5. Tabel Verifikasi Akhir

| Pemeriksaan | Target | Hasil Aktual | Status |
|---|---|---|---|
| `admin-manage` | `ACTIVE` | `ACTIVE` (v3) | **PASS** |
| `admin-manage verify_jwt` | `true` | `true` (probe tanpa JWT → `401`) | **PASS** |
| `requireAdminAal2` | Tetap aktif | Aktif di `admin-manage/index.ts:138` | **PASS** |
| `get-public-gallery` | `ACTIVE` | `ACTIVE` (v3) | **PASS** |
| `get-public-gallery verify_jwt` | `false` | `false` (probe → `200`) | **PASS** |
| Hero Frame actions | Tersedia | Keempat aksi terbundel di v3 | **PASS** |
| Hero Frame signed URL | Berfungsi (private, TTL 180s) | `createSignedUrls(..., 180)` pada `digitalk-media`, tanpa `getPublicUrl` | **PASS** *(uji file nyata menunggu upload Admin MFA)* |
| Storage `digitalk-media` | Private | `public = false`, `file_size_limit = 10485760` | **PASS** |
| Migration | 9/9 sinkron | `20261210000100` s.d. `20261223000200` tersinkron | **PASS** |

---

## 6. Pemisahan Fitur & Konfirmasi Keamanan

- **`hero_frame`** tetap terpisah dari **`cover_settings`** dan dari **`event_frames`** (Capture `4:5`).
- Konfigurasi **Desktop** dan **Mobile** independen (`{ desktop: { scale, position_x, position_y }, mobile: { scale, position_x, position_y } }`).
- **Supabase Production (`<PROD_PROJECT_REF>`)**: **TIDAK disentuh.**
- **Migration, database, Storage, secrets, RLS, Vercel, Git**: **TIDAK diubah.**

---

## 7. Masalah yang Ditemukan

- **Tidak ada error deployment.** Seluruh proses berjalan bersih pada percobaan pertama.
- **Hal belum diuji dengan file nyata:** unggahan file PNG Hero Frame sungguhan (menghasilkan `hero_frame.image_url` non-null signed URL) belum dijalankan karena membutuhkan login akun Admin MFA `aal2` oleh pengguna.

---

## 8. Rekomendasi Pengujian Berikutnya

1. Buka `http://localhost:3000` (sudah terhubung ke Staging `<STAGING_PROJECT_REF>`), masuk ke **Kelola Album** dengan akun Admin Staging + kode MFA `aal2`.
2. Uji alur nyata pada acara Staging:
   - Upload PNG transparan **Hero Frame** → atur **Desktop (`16:9`)** dan **Mobile (`9:16`)** secara berbeda (drag + slider) → uji **Samakan dari Desktop** dan **Reset Posisi** → tekan **Simpan bingkai hero**.
   - Buka Beranda (`http://localhost:3000`) di desktop & mobile, pastikan Hero Image dan focal point tetap tidak berubah, sementara Hero Frame tampil sebagai overlay transparan proporsional tanpa distorsi.
   - Uji toggle enable/disable dan hapus Hero Frame (pastikan Hero Image tetap aman).
   - Uji juga upload bingkai **Capture `4:5`** agar dipastikan tidak tercampur dengan Hero Frame.
3. Setelah pengujian Staging lulus, barulah pertimbangkan deployment frontend/Vercel secara terpisah.
