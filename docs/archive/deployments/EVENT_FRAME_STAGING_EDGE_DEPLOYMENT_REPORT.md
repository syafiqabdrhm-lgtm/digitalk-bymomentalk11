# Laporan Deployment Edge Functions Staging: Event Frame Position Editor

Tanggal: 23 Desember 2026
Target: **Supabase Staging (`digitalk-staging` / `<STAGING_PROJECT_REF>`)** saja.
Production (`<PROD_PROJECT_REF>`): **TIDAK disentuh.**
Migration, database, Storage, secrets, Vercel, dan Git: **TIDAK diubah.**

---

## 1. Perintah Deployment

Seluruh perintah dijalankan berurutan dari root workspace dengan `--remote=<STAGING_PROJECT_REF>` eksplisit dan **tanpa** `--no-verify-jwt`:

```powershell
# Tahap 1: admin-manage (wajib verify_jwt = true)
.\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api --yes

# Tahap 2: get-public-gallery
.\node_modules\.bin\supabase.cmd functions deploy get-public-gallery --remote=<STAGING_PROJECT_REF> --use-api --yes
```

---

## 2. Output Deployment Asli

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

## 3. Status Seluruh Edge Functions di Staging (`functions list`)

| Function | Status | Version (sebelum → sesudah) | `verify_jwt` | `ezbr_sha256` (terbaru) |
|---|---|---|---|---|
| **`admin-manage`** | **`ACTIVE`** | `5` → **`6`** | **`true`** | `7a19813eb96f76e6edcefcfa655497c3139c1a95ee06845ce26171761b7d078d` |
| **`get-public-gallery`** | **`ACTIVE`** | `5` → **`6`** | **`false`** | `d80cf4350631dbac09d95f626ff655ae7771af934202fe52558020d6b2304d99` |
| `create-guest-upload` | `ACTIVE` | `3` *(tetap)* | `false` | `cae30569005c07fa465e5f7acc931d8b05fc41688917289f0c6e4edb904e5058` |
| `submit-memory` | `ACTIVE` | `3` *(tetap)* | `false` | `1cfb38cda38b5bd78c3402f3cd086d2bc0740aff8c7ae75818b0a268b11ad600` |
| `cleanup-expired-events` | `ACTIVE` | `3` *(tetap)* | `false` | `33bede99b648ebd75d064dfa7acb5d1d6975ad0f9f12d6725b27367c5b998fa1` |

---

## 4. Hasil Probe Langsung Staging (Read-Only)

```json
{
  "gallery_status": 200,
  "has_cover_settings": true,
  "has_cover_signed_url": true,
  "has_hero_frame": false,
  "leaks_hf_path": false,
  "leaks_cover_path": false,
  "frames_count": 1,
  "first_frame_has_transform": true,
  "first_frame_transform": { "position_x": 50, "position_y": 50, "scale": 1 },
  "first_frame_signed": true,
  "ttl_seconds_approx": 179,
  "admin_no_jwt_status": 401
}
```

---

## 5. Tabel Verifikasi Akhir

| Pemeriksaan | Target | Hasil Aktual | Status |
|---|---|---|---|
| `admin-manage` | `ACTIVE` | `ACTIVE` (`version: 6`) | **PASS** |
| `admin-manage verify_jwt` | `true` | `true` (probe tanpa JWT → `401`) | **PASS** |
| `requireAdminAal2(req)` | Tetap aktif | Aktif di `admin-manage/index.ts:123` | **PASS** |
| `get-public-gallery` | `ACTIVE` | `ACTIVE` (`version: 6`) | **PASS** |
| `get-public-gallery verify_jwt` | `false` | `false` (probe → `200`) | **PASS** |
| Hero Image `cover_settings` & signed URL | Tetap ada | `has_cover_settings: true`, `has_cover_signed_url: true` | **PASS** |
| `event_frames.transform_settings` | Tersedia | `first_frame_has_transform: true`, default `{50, 50, 1}` | **PASS** |
| Penghapusan `hero_frame` API | Tidak dikembalikan | `has_hero_frame: false`, `leaks_hf_path: false` | **PASS** |
| Signed URL private & TTL `180` detik | Bucket `digitalk-media`, tanpa `getPublicUrl` | `/object/sign/digitalk-media/`, `ttl_seconds_approx: 179`, `0` `getPublicUrl` | **PASS** |
| Migration | `10 / 10` sinkron | `20261210000100` s.d. `20261223000300` | **PASS** |
| Uji `Simpan posisi` via UI Admin MFA `aal2` | Berhasil tanpa `unknown_action` | Menunggu uji manual pengguna di `http://localhost:3000` | **NOT VERIFIED** |

---

## 6. Langkah Pengujian Pengguna di `http://localhost:3000`

1. Muat ulang `http://localhost:3000` (server lokal masih terhubung ke Staging `<STAGING_PROJECT_REF>`).
2. Masuk ke **Kelola Album** dengan akun Admin MFA `aal2`.
3. Pada **Bingkai khusus acara**, klik **Atur posisi** pada bingkai existing → geser slider / drag pratinjau → tekan **Simpan posisi** (error `unknown_action` seharusnya sudah hilang).
4. Muat ulang halaman untuk memastikan posisi tetap tersimpan.
5. Buka halaman **Capture** dan pastikan overlay bingkai mengikuti posisi & zoom yang sama tanpa menggeser foto tamu.
6. Pastikan **Hero Image Editor** tetap normal dan tidak ada panel/overlay **Hero Frame**.
