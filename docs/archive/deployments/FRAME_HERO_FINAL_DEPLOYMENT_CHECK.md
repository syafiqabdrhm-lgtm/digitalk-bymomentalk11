# Final Read-Only Deployment Check: Frame & Hero Upload Standardization

Tanggal: 2026-12-23
Mode: **READ-ONLY** (tidak ada deployment, tidak ada eksekusi migration, tidak ada perubahan source code, secrets, Production, maupun Vercel).
Target yang diperiksa: **Supabase Staging (`<STAGING_PROJECT_REF>`)** secara eksplisit melalui `--remote=<STAGING_PROJECT_REF>`.
Production (`<PROD_PROJECT_REF>`): **TIDAK disentuh dan TIDAK diakses**.

> Catatan penting: file lokal `supabase/.temp/project-ref` masih menunjuk ke Production (`<PROD_PROJECT_REF>`). Seluruh perintah CLI pada pemeriksaan ini menggunakan flag `--remote=<STAGING_PROJECT_REF>` secara eksplisit (tanpa `supabase link`).

---

## 1. Seluruh Edge Functions yang Mengimpor `_shared/media.ts`

Pemeriksaan statis seluruh `supabase/functions/*/index.ts` dan `supabase/functions/_shared/*.ts` (tidak ada impor tidak langsung melalui modul `_shared/` lain; `_shared/supabase.ts` hanya mengimpor `./cors.ts` dan `./keys.ts`):

| Edge Function | File | Simbol yang Diimpor dari `_shared/media.ts` |
|---|---|---|
| `admin-manage` | [admin-manage/index.ts](../../../supabase/functions/admin-manage/index.ts) | `ALLOWED_FRAME_MIMES`, `ALLOWED_PHOTO_MIMES`, `detectMediaMimeFromBytes`, `extractCoverSettingsFromRow`, `inspectImageHeader`, `inspectPngFrame`, `isValidCoverPathForEvent`, `isValidFramePathForEvent`, `isValidSlug`, `isValidUuid`, `MAX_PHOTO_BYTES`, `mimeToExtension`, `parseCoverSettings` |
| `get-public-gallery` | [get-public-gallery/index.ts](../../../supabase/functions/get-public-gallery/index.ts) | `extractCoverSettingsFromRow`, `getTrustedClientIp`, `hmacSha256Hex`, `isValidSlug`, `sanitizePostgrestSearch` |
| `create-guest-upload` | [create-guest-upload/index.ts](../../../supabase/functions/create-guest-upload/index.ts) | `ALLOWED_AUDIO_MIMES`, `ALLOWED_PHOTO_MIMES`, `getTrustedClientIp`, `hmacSha256Hex`, `isValidSlug`, `isValidUuid`, `MAX_AUDIO_BYTES`, `MAX_PHOTO_BYTES`, `mimeToExtension` |
| `submit-memory` | [submit-memory/index.ts](../../../supabase/functions/submit-memory/index.ts) | `ALLOWED_AUDIO_MIMES`, `ALLOWED_PHOTO_MIMES`, `detectMediaMimeFromBytes`, `getTrustedClientIp`, `hmacSha256Hex`, `isValidUuid`, `MAX_AUDIO_BYTES`, `MAX_PHOTO_BYTES` |
| `cleanup-expired-events` | [cleanup-expired-events/index.ts](../../../supabase/functions/cleanup-expired-events/index.ts) | `constantTimeEqual` |

---

## 2. Analisis Dampak Perubahan `_shared/media.ts` dan `admin-manage/index.ts`

### A. Perubahan lokal pada `supabase/functions/_shared/media.ts`
- **Baru ditambahkan:** `MAX_IMAGE_DIMENSION` (`8000`), `ALLOWED_FRAME_MIMES` (`Set(['image/png'])`), `VALID_PNG_COLOR_TYPES` (internal), `ImageHeaderInspection`, `inspectImageHeader(bytes)`, `isValidFramePathForEvent(eventId, imagePath, expectedFrameId?)`.
- **Diperketat:** `inspectPngFrame(bytes)` (mewajibkan `IHDR` sebagai chunk pertama dengan `chunkLen === 13`, validasi `colorType`, batas chunk `nextPos <= pos`, keberadaan chunk `IEND`, dan batas dimensi `1..8000 px`).
- **Tidak diubah:** `MAX_PHOTO_BYTES`, `MAX_AUDIO_BYTES`, `ALLOWED_PHOTO_MIMES`, `ALLOWED_AUDIO_MIMES`, `mimeToExtension`, `detectMediaMimeFromBytes`, `isFourByFiveRatio`, `isValidUuid`, `isValidSlug`, `CoverSettings`, `DEFAULT_COVER_SETTINGS`, `isValidCoverPathForEvent`, `parseCoverSettings`, `extractCoverSettingsFromRow`, `sanitizePostgrestSearch`, `getTrustedClientIp`, `hmacSha256Hex`, `constantTimeEqual`.

### B. Perubahan lokal pada `supabase/functions/admin-manage/index.ts`
- `confirm_cover`: memanggil `inspectImageHeader(bytes)` untuk menolak file gambar rusak/terpotong sebelum menyimpan cover (tetap `requireAdminAal2(req)` dan `isValidCoverPathForEvent`).
- `create_frame_upload_url`: memakai `ALLOWED_FRAME_MIMES.has(mime)` dan mendukung parameter opsional `replace_frame_id` dengan validasi kepemilikan `event_id`.
- `confirm_frame`: mengganti pengecekan `.startsWith(...)` dengan regex ketat `isValidFramePathForEvent(eventId, imagePath, frameId)`, memanggil `inspectPngFrame(bytes)` versi baru, mendukung penggantian bingkai aman (`replace_frame_id`) yang hanya menghapus file lama setelah update DB sukses dan lolos `isValidFramePathForEvent(eventId, oldPath)`, serta mengembalikan signed URL bertempo pendek (`180` detik).
- `delete_frame`: menerima `event_id` opsional, memanggil `ensureEventMutable`, menghapus DB row terlebih dahulu lalu menghapus file Storage hanya jika lolos `isValidFramePathForEvent(frameRow.event_id, frameRow.image_path)`.
- Tidak ada pemanggilan `getPublicUrl` di `admin-manage/index.ts`.

### C. Pemetaan fungsi terdampak

| Edge Function | Terdampak Perubahan `media.ts` / Lokal? | Alasan |
|---|---|---|
| **`admin-manage`** | **YA (Wajib Deploy Ulang)** | Mengimpor `ALLOWED_FRAME_MIMES`, `inspectImageHeader`, `isValidFramePathForEvent`, dan `inspectPngFrame` yang berubah, serta memiliki perubahan logika langsung di `admin-manage/index.ts`. |
| `get-public-gallery` | **Tidak** | Tidak mengimpor simbol baru maupun `inspectPngFrame`. |
| `create-guest-upload` | **Tidak** | Tidak mengimpor simbol baru maupun `inspectPngFrame`. |
| `submit-memory` | **Tidak** | Tidak mengimpor simbol baru maupun `inspectPngFrame`. |
| `cleanup-expired-events` | **Tidak** | Hanya mengimpor `constantTimeEqual` yang tidak berubah. |

*(Catatan: repo workspace tidak berupa repositori Git, sehingga perbandingan terhadap versi terdeploy diverifikasi melalui inspeksi kode lokal + kecocokan `ezbr_sha256` remote Staging terhadap laporan deployment sebelumnya.)*

---

## 3. Status Remote Staging vs Lokal

Hasil `.\node_modules\.bin\supabase.cmd functions list --remote=<STAGING_PROJECT_REF>`:

| Function | Status Remote | Version Remote | `verify_jwt` Remote | `verify_jwt` Lokal (`config.jsonc`) | `import_map` | `ezbr_sha256` Remote | Sinkronisasi Kode Lokal |
|---|---|---|---|---|---|---|---|
| **`admin-manage`** | `ACTIVE` | `2` | **`true`** | **`true`** | `true` | `b6a2322ef6994584081096ebc82f85120d3552bffcf3b783fb7f5510cbb5f6b7` | **Tertinggal (lokal lebih baru)**; hash cocok dengan deployment Couple Hero sebelumnya, belum memuat standarisasi Frame & Hero terbaru. |
| `get-public-gallery` | `ACTIVE` | `2` | **`false`** | **`false`** | `true` | `2202c45addc4d42d3be409389b6632bf55722b40c0ecee81174f3c3c96535505` | **Tersinkron** dengan implementasi signed cover URL + `cover_settings` terbaru. |
| `create-guest-upload` | `ACTIVE` | `1` | `false` | `false` | `true` | `cae30569005c07fa465e5f7acc931d8b05fc41688917289f0c6e4edb904e5058` | **Tidak terdampak** (tidak perlu redeploy). |
| `submit-memory` | `ACTIVE` | `1` | `false` | `false` | `true` | `1cfb38cda38b5bd78c3402f3cd086d2bc0740aff8c7ae75818b0a268b11ad600` | **Tidak terdampak** (tidak perlu redeploy). |
| `cleanup-expired-events` | `ACTIVE` | `1` | `false` | `false` | `true` | `33bede99b648ebd75d064dfa7acb5d1d6975ad0f9f12d6725b27367c5b998fa1` | **Tidak terdampak** (tidak perlu redeploy). |

---

## 4. Verifikasi Konfigurasi JWT `admin-manage`

- Lokal (`supabase/config.jsonc`): `"admin-manage": { "verify_jwt": true }`.
- Remote Staging (`<STAGING_PROJECT_REF>`): `"verify_jwt": true`.
- Guard runtime di kode: `admin-manage/index.ts:121` tetap memanggil `await requireAdminAal2(req)` sebelum seluruh aksi.
- Deployment **wajib tanpa** `--no-verify-jwt`.

---

## 5. Verifikasi Migration Staging (`20261223000100_hero_cover_focal_settings.sql`)

Hasil `.\node_modules\.bin\supabase.cmd migration list --remote=<STAGING_PROJECT_REF>`:

| Local | Remote Staging | Timestamp | Status |
|---|---|---|---|
| `20261210000100` | `20261210000100` | `2026-12-10 00:01:00` | Tersinkron |
| `20261218115420` | `20261218115420` | `2026-12-18 11:54:20` | Tersinkron |
| `20261219013837` | `20261219013837` | `2026-12-19 01:38:37` | Tersinkron |
| `20261219064455` | `20261219064455` | `2026-12-19 06:44:55` | Tersinkron |
| `20261219074500` | `20261219074500` | `2026-12-19 07:45:00` | Tersinkron |
| `20261219083000` | `20261219083000` | `2026-12-19 08:30:00` | Tersinkron |
| `20261219090000` | `20261219090000` | `2026-12-19 09:00:00` | Tersinkron |
| **`20261223000100`** | **`20261223000100`** | **`2026-12-23 00:01:00`** | **Tersinkron (Sudah Diterapkan di Staging)** |

Seluruh **8 migration** sudah tercatat di Staging. Tidak ada migration baru yang tertunda dan tidak ada `db push` yang diperlukan.

---

## 6. Verifikasi `get-public-gallery` (Signed Cover URL)

Inspeksi kode [get-public-gallery/index.ts](../../../supabase/functions/get-public-gallery/index.ts) dan status Staging:
- Mengambil kolom `cover_image_path` serta 6 kolom focal/zoom (`cover_desktop_x`, `cover_desktop_y`, `cover_desktop_zoom`, `cover_mobile_x`, `cover_mobile_y`, `cover_mobile_zoom`) dari `public.events` (`status = 'active'`).
- Menandatangani `cover_image_path` melalui `adminClient.storage.from(MEDIA_BUCKET).createSignedUrls(batch, 180)` (bucket privat `digitalk-media`, TTL 180 detik, tanpa `getPublicUrl`).
- Mengembalikan `event.cover_image_url` (signed URL atau `null`) dan `event.cover_settings` via `extractCoverSettingsFromRow(...)`, tanpa mengekspos `cover_image_path` mentah.
- Hash remote Staging (`2202c45addc4d42d3be409389b6632bf55722b40c0ecee81174f3c3c96535505`, `version: 2`) cocok dengan laporan deployment Couple Hero Staging sebelumnya. **Tidak perlu redeploy `get-public-gallery`.**

---

## 7. Daftar Edge Functions Minimum yang Wajib Dideploy & Perintah Tepat

Berdasarkan dependency import aktual dan perubahan lokal, **hanya 1 Edge Function** yang wajib dideploy ulang ke Staging:

1. **`admin-manage`** (bundel otomatis menyertakan `_shared/media.ts` terbaru)

Perintah deployment yang tepat (dijalankan **hanya setelah persetujuan eksplisit**):

```powershell
.\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api --yes
```

*(Tanpa `--no-verify-jwt` agar `verify_jwt = true` tetap aktif.)*

Fungsi yang **tidak** perlu dideploy ulang:
- `get-public-gallery` (tidak terdampak; sudah v2 dengan signed cover URL & `cover_settings`)
- `create-guest-upload` (tidak terdampak; simbol yang diimpor dari `_shared/media.ts` tidak berubah)
- `submit-memory` (tidak terdampak; simbol yang diimpor dari `_shared/media.ts` tidak berubah)
- `cleanup-expired-events` (tidak terdampak; hanya mengimpor `constantTimeEqual`)

---

## 8. Konfirmasi Target & Kepatuhan Read-Only

- Seluruh pengecekan remote dijalankan **read-only** (`functions list` dan `migration list`) terhadap **Staging (`<STAGING_PROJECT_REF>`)** saja.
- **Production (`<PROD_PROJECT_REF>`)**: tidak disentuh, tidak diubah, dan tidak diakses.
- **Deployment / Migration / Secrets / Source Code / Vercel**: tidak ada yang dijalankan atau diubah.
- **Credentials / Tokens**: tidak ada yang ditampilkan.

Berhenti dan menunggu persetujuan Anda sebelum menjalankan deployment `admin-manage` ke Staging.
