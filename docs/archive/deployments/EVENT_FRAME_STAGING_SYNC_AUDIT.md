# Staging Synchronization Audit: Event Frame Position Editor

Tanggal: 23 Desember 2026
Mode: **READ-ONLY AUDIT** (tidak ada perubahan source code, migration remote, deploy Edge Function, database, Storage, secrets, Vercel, Production, maupun Git commit/push).
Target yang diperiksa: **Supabase Staging (`<STAGING_PROJECT_REF>`)** secara eksplisit melalui `--remote=<STAGING_PROJECT_REF>` dan probe HTTP langsung.
Supabase Production (`<PROD_PROJECT_REF>`): **TIDAK disentuh dan TIDAK diakses.**

> Pengingat keamanan target: file lokal `supabase/.temp/project-ref` menunjuk ke Production (`<PROD_PROJECT_REF>`). Jangan pernah menjalankan perintah CLI Supabase tanpa flag eksplisit `--remote=<STAGING_PROJECT_REF>`.

---

## 1. Penyebab Pasti `400 unknown_action: Aksi admin tidak dikenal.`

1. File lokal [config.js](../../../digitalk_by_momentalk/config.js) mengarahkan frontend lokal langsung ke **Supabase Staging (`<STAGING_PROJECT_REF>`)** (mode `online`, bukan mode demo lokal).
2. Saat admin menekan **Simpan posisi** pada Bingkai Khusus Acara, [app.js](../../../digitalk_by_momentalk/js/app.js#L2141) mengirim `{ action: 'update_frame_settings', event_id, frame_id, label, transform_settings }` ke Edge Function `admin-manage` di Staging.
3. `admin-manage` yang sedang aktif di Staging (`ACTIVE`, `version: 5`, `ezbr_sha256: cf4fb66d7c1698d27031f584be967e40103b70f2c954dc9ca184be7f716d8ebc`) adalah **bundle deployment Hero Frame sebelumnya**, sehingga belum memiliki handler `if (action === 'update_frame_settings')`.
4. Permintaan jatuh ke baris fallback akhir `admin-manage`: `errorResponse(req, 400, 'unknown_action', 'Aksi admin tidak dikenal.')`.
5. Secara bersamaan, kolom database `public.event_frames.transform_settings` juga **belum ada** di Staging karena migration `20261223000300_event_frame_transform_settings.sql` masih berstatus lokal saja.

---

## 2. Migration yang Dibutuhkan

Daftar seluruh file di `supabase/migrations/` dibandingkan dengan output aktual `supabase.cmd migration list --remote=<STAGING_PROJECT_REF>`:

| Migration | Lokal | Staging (`<STAGING_PROJECT_REF>`) | Status |
|---|---|---|---|
| `20261210000100_baseline_schema.sql` | Ada | `20261210000100` | Tersinkron |
| `20261218115420_v2_frames_retention_security_hardening.sql` | Ada | `20261218115420` | Tersinkron |
| `20261219013837_register_initial_admins.sql` | Ada | `20261219013837` | Tersinkron |
| `20261219064455_rpc_upload_intents_and_indexes.sql` | Ada | `20261219064455` | Tersinkron |
| `20261219074500_harden_frame_enforcement_and_retention.sql` | Ada | `20261219074500` | Tersinkron |
| `20261219083000_retention_minimal_archive_and_orphan_cleanup.sql` | Ada | `20261219083000` | Tersinkron |
| `20261219090000_anonymize_slug_and_lock_purged_archive.sql` | Ada | `20261219090000` | Tersinkron |
| `20261223000100_hero_cover_focal_settings.sql` | Ada | `20261223000100` | Tersinkron |
| `20261223000200_hero_frame_settings.sql` | Ada | `20261223000200` | Tersinkron *(Hero Frame tetap utuh di DB Staging)* |
| **`20261223000300_event_frame_transform_settings.sql`** | **Ada** | *(belum ada)* | **Pending (1 migration)** |

Pemeriksaan detail `20261223000300_event_frame_transform_settings.sql`:
- **Tidak ada duplikat** migration.
- **Struktur kolom:** `transform_settings jsonb NOT NULL`.
- **Default value:** `'{"position_x":50,"position_y":50,"scale":1}'::jsonb` (kompatibel penuh dengan bingkai lama; baris yang sudah ada otomatis menerima posisi tengah `50% / 50%` dan skala `1.00x`).
- **Constraint:** `event_frames_transform_settings_object` (`CHECK (jsonb_typeof(transform_settings) = 'object')`).
- **RLS:** tidak mengubah atau melemahkan policy RLS yang sudah ada; policy `event_frames` (admin AAL2) otomatis berlaku pada kolom baru.
- **Isolasi skema:** tidak menyentuh `public.events` (`cover_settings` maupun `hero_frame_*`), `public.memories`, maupun bucket `digitalk-media`.

---

## 3. Status `transform_settings` di Staging

Hasil probe langsung read-only ke `https://<STAGING_PROJECT_REF>.supabase.co/functions/v1/get-public-gallery`:
- HTTP status: **`200`**
- `has_cover_settings`: **`true`**
- `has_hero_frame`: **`true`** (`{"enabled":false,"image_url":null,"desktop":{"scale":1,"position_x":50,"position_y":50},"mobile":{"scale":0.75,"position_x":50,"position_y":50}}`)
- `leaks_hf_path`: **`false`**
- `frames_count`: **`1`** (ada 1 bingkai acara aktif di Staging)
- `first_frame_has_transform`: **`false`** (mengonfirmasi `get-public-gallery` di Staging belum memilih maupun mengembalikan `transform_settings`)
- Hasil probe `admin-manage` tanpa JWT: HTTP **`401`** (`verify_jwt: true` aktif).

---

## 4. Perbandingan Frontend dan Backend

### A. Kontrak `update_frame_settings` & `event_frames.transform_settings` (Lokal)

| Pemeriksaan | Frontend (`digitalk_by_momentalk/js/app.js` & `frames.js`) | Backend (`admin-manage/index.ts`, `get-public-gallery/index.ts`, `_shared/media.ts`) | Status |
|---|---|---|---|
| Nama action | `'update_frame_settings'` (`app.js:2141`) | `if (action === 'update_frame_settings')` (`admin-manage/index.ts:687`) | **PASS** |
| Payload | `{ action, event_id, frame_id, label, transform_settings }` | Membaca `body.event_id`, `body.frame_id`, `body.label` (opsional, 1-60), `body.transform_settings` | **PASS** |
| Validasi ID event & frame | `currentEventId`, `draft.editFrameId` | `isValidUuid(eventId)` dan `isValidUuid(frameId)` (`400 invalid_ids`) | **PASS** |
| Validasi Position X & Y | `0..100` (slider + `normalizeFrameTransform`) | `parseFrameTransformSettings`: `0..100`, finite number (`422 invalid_frame_transform`) | **PASS** |
| Validasi Scale | `0.5..3` (slider step `0.05` + `normalizeFrameTransform`) | `parseFrameTransformSettings`: `0.5..3`, finite number (`422 invalid_frame_transform`) | **PASS** |
| Otorisasi admin | Mengirim Bearer JWT admin | `verify_jwt = true` + `requireAdminAal2(req)` (`admin-manage/index.ts:123`) | **PASS** |
| Isolasi antar-event | `state.frameDraft` dicek `eventId` | Query update memfilter `.eq('id', frameId).eq('event_id', eventId)` + `ensureEventMutable(eventId)` (`404 frame_not_found` bila bukan milik event) | **PASS** |
| Tambah/ganti bingkai (`confirm_frame`) | Mengirim `transform_settings` | `confirm_frame` memvalidasi dan menyimpan `transform_settings` pada INSERT maupun replace UPDATE | **PASS** |
| Penggunaan di Capture tamu | `renderFramePicker`, `updateFrameOverlay`, dan `compositeFramedPhoto(..., { frameTransform: frame.transform_settings })` | `get-public-gallery` lokal mengembalikan `frames[].transform_settings` via `extractFrameTransform` | **PASS (Lokal)** / **FAIL (Staging belum sinkron)** |

### B. Ketidaksesuaian Kritis Frontend vs Backend (Hero Frame Overlay)

| Sistem | Status di Staging (`<STAGING_PROJECT_REF>`) | Status di Source Code Lokal Saat Ini |
|---|---|---|
| **1. Hero Image Editor (`cover_settings`)** | **AKTIF** | **AKTIF** |
| **2. Hero Frame Overlay (`hero_frame`)** | **AKTIF** (migration `20261223000200` terpasang; `admin-manage` v5 & `get-public-gallery` v5 mengembalikan `event.hero_frame`) | **TERHAPUS / TIDAK ADA** di `admin-manage/index.ts`, `get-public-gallery/index.ts`, `_shared/media.ts` (sebagian), `upload.js` (sebagian), `frames.js`, `index.html`, `styles.css`, dan `app.js` |
| **3. Bingkai Khusus Acara (`event_frames.transform_settings`)** | **BELUM ADA** (migration `20261223000300` pending; `admin-manage` v5 & `get-public-gallery` v5 belum mengenali `update_frame_settings` / `transform_settings`) | **AKTIF** |

**Bahaya deployment langsung:** Jika `admin-manage` dan `get-public-gallery` lokal saat ini langsung di-deploy ke Staging tanpa memulihkan kode Hero Frame Overlay terlebih dahulu, **fitur Hero Frame Overlay yang saat ini masih hidup di Staging akan terhapus/rusak.**

---

## 5. Daftar Fungsi Edge & Dependency `_shared/media.ts`

Pemindaian seluruh `supabase/functions/*/index.ts` dan `supabase/functions/_shared/*.ts` (termasuk indirect imports; `_shared/supabase.ts` hanya mengimpor `./cors.ts` dan `./keys.ts`, tidak ada indirect import `_shared/media.ts`):

| Edge Function | Status Staging | Version Staging | `verify_jwt` Staging | `ezbr_sha256` Staging | Import `_shared/media.ts` | Perlu Deploy Ulang? | Alasan |
|---|---|---|---|---|---|---|---|
| **`admin-manage`** | `ACTIVE` | `5` | **`true`** | `cf4fb66d7c1698d2...` | Direct (`ALLOWED_FRAME_MIMES`, `ALLOWED_PHOTO_MIMES`, `detectMediaMimeFromBytes`, `extractCoverSettingsFromRow`, `extractFrameTransform`, `inspectImageHeader`, `inspectPngFrame`, `isValidCoverPathForEvent`, `isValidFramePathForEvent`, `isValidSlug`, `isValidUuid`, `MAX_PHOTO_BYTES`, `mimeToExtension`, `parseCoverSettings`, `parseFrameTransformSettings`) | **WAJIB** *(setelah Hero Frame dipulihkan)* | Menambah `update_frame_settings` & `transform_settings`, **serta wajib mempertahankan** 4 aksi Hero Frame. |
| **`get-public-gallery`** | `ACTIVE` | `5` | **`false`** | `090126b664cd9c2f...` | Direct (`extractCoverSettingsFromRow`, `extractFrameTransform`, `getTrustedClientIp`, `hmacSha256Hex`, `isValidSlug`, `sanitizePostgrestSearch`) | **WAJIB** *(setelah Hero Frame dipulihkan)* | Mengembalikan `frames[].transform_settings`, **serta wajib mempertahankan** `event.hero_frame` & signed URL 180 detik. |
| `create-guest-upload` | `ACTIVE` | `3` | `false` | `cae30569005c07fa...` | Direct (`ALLOWED_AUDIO_MIMES`, `ALLOWED_PHOTO_MIMES`, `getTrustedClientIp`, `hmacSha256Hex`, `isValidSlug`, `isValidUuid`, `MAX_AUDIO_BYTES`, `MAX_PHOTO_BYTES`, `mimeToExtension`) | **Tidak** | Tidak ada simbol yang diimpor berubah. |
| `submit-memory` | `ACTIVE` | `3` | `false` | `1cfb38cda38b5bd7...` | Direct (`ALLOWED_AUDIO_MIMES`, `ALLOWED_PHOTO_MIMES`, `detectMediaMimeFromBytes`, `getTrustedClientIp`, `hmacSha256Hex`, `isValidUuid`, `MAX_AUDIO_BYTES`, `MAX_PHOTO_BYTES`) | **Tidak** | Tidak ada simbol yang diimpor berubah. |
| `cleanup-expired-events` | `ACTIVE` | `3` | `false` | `33bede99b648ebd7...` | Direct (`constantTimeEqual`) | **Tidak** | Hanya memakai `constantTimeEqual` yang tidak berubah; pembersihan `hero_frame_path` sudah diatur oleh RPC di migration `20261223000200`. |

*(Catatan: `supabase/config.jsonc` menetapkan `admin-manage.verify_jwt = true`, sementara 4 fungsi lainnya `verify_jwt = false`.)*

---

## 6. Status Fitur Hero Frame Overlay

Konteks histori objektif dari sesi sebelumnya:
- Fitur Hero Frame Overlay (`hero_frame`) **pernah diimplementasikan, dimigrasi (`20261223000200`), dan dideploy ke Staging (`admin-manage` & `get-public-gallery` dengan hash saat ini)**.
- Pada giliran sebelumnya di percakapan ini, kode Hero Frame Overlay sempat **dihapus di source code lokal saja** (mengikuti tangkapan layar dan pesan *"saya ingin menghapus fitur ini"* pada saat itu), sementara database Staging dan bundle Edge Function Staging **tidak disentuh**.
- Karena pada permintaan audit ini Anda menegaskan secara eksplisit untuk **MEMPERTAHANKAN Hero Frame Overlay** berdampingan dengan `cover_settings` dan `event_frames.transform_settings`, maka kondisi source code lokal saat ini **tidak boleh dideploy sebelum Hero Frame Overlay dipulihkan kembali**.

Bukti kondisi saat ini:
- **Database Staging:** kolom `hero_frame_path`, `hero_frame_enabled`, `hero_frame_settings` dan 3 RPC cleanup dari `20261223000200` masih utuh.
- **Edge Functions Staging:** `get-public-gallery` masih mengembalikan `event.hero_frame` (terbukti lewat HTTP probe `200`), dan `admin-manage` masih memiliki bundle hash deployment Hero Frame (`cf4fb66d7c1698d2...`).
- **Source code lokal:** `Select-String` pada `digitalk_by_momentalk/**/*` dan `supabase/functions/**/*.ts` menemukan **0 kemunculan** `hero_frame` / `hero-frame` (kecuali fungsi helper umum `inspectTransparentPng` di `supabase/functions/_shared/media.ts`).

---

## 7. Daftar Kode yang Perlu Dipertahankan atau Dipulihkan

Seluruh kontrak Hero Frame Overlay berikut (merujuk pada dokumentasi implementasi [HERO_FRAME_EDITOR_IMPLEMENTATION_REPORT.md](../../HERO_FRAME_EDITOR_IMPLEMENTATION_REPORT.md) dan [HERO_FRAME_STAGING_READINESS_AUDIT.md](../../HERO_FRAME_STAGING_READINESS_AUDIT.md)) **wajib dipulihkan** ke kode lokal **tanpa menghapus** `transform_settings`:

1. **`supabase/functions/_shared/media.ts`**
   - **Dipertahankan:** `inspectTransparentPng(bytes, { requireFourByFive })`, `inspectPngFrame`, `parseFrameTransformSettings`, `extractFrameTransform`, `parseCoverSettings`, `extractCoverSettingsFromRow`.
   - **Perlu dipulihkan:**
     - `HeroFrameViewportSettings`, `HeroFrameSettings`, `DEFAULT_HERO_FRAME_SETTINGS` (`desktop: { scale: 1, position_x: 50, position_y: 50 }`, `mobile: { scale: 0.75, position_x: 50, position_y: 50 }`).
     - `isValidHeroFramePathForEvent(eventId, path)` (strict regex `^events/{eventId}/hero-frame/{uuid}\.png$`).
     - `parseHeroFrameSettings(raw)` (`scale: 0.25..2.5`, `position_x: 0..100`, `position_y: 0..100`).
     - `extractHeroFrameFromRow(row)`.

2. **`supabase/functions/admin-manage/index.ts`**
   - **Dipertahankan:** `requireAdminAal2(req)`, `ensureEventMutable`, `create_cover_upload_url`, `confirm_cover`, `update_cover_settings`, `delete_cover`, `list_frames`, `create_frame_upload_url`, `confirm_frame` (dengan `transform_settings`), `update_frame_settings`, `delete_frame`.
   - **Perlu dipulihkan:**
     - Kolom `hero_frame_path`, `hero_frame_enabled`, `hero_frame_settings` pada `list_events`, `save_event`, `ensureEventMutable`, dan `decorateEventWithSignedCover` (signed URL privat `digitalk-media`, TTL `180` detik).
     - Keempat handler aksi Hero Frame (dilindungi `requireAdminAal2(req)` + `ensureEventMutable`):
       - `create_hero_frame_upload_url` (path `events/{eventId}/hero-frame/{uuid}.png`, `image/png`, maks. `10 MB`).
       - `confirm_hero_frame` (validasi `inspectTransparentPng({ requireFourByFive: false })`, hapus file lama hanya jika valid milik event yang sama).
       - `update_hero_frame_settings` (ubah `hero_frame_enabled` & `hero_frame_settings`).
       - `delete_hero_frame` (reset kolom `hero_frame_*` & hapus file Storage; tidak menyentuh `cover_*` atau `event_frames`).

3. **`supabase/functions/get-public-gallery/index.ts`**
   - **Dipertahankan:** `cover_settings`, `frames[].transform_settings`, signed URL `createSignedUrls(batch, 180)` pada bucket privat `digitalk-media`, tanpa `getPublicUrl`.
   - **Perlu dipulihkan:**
     - Select `hero_frame_path`, `hero_frame_enabled`, `hero_frame_settings` pada query `events`.
     - Masukkan `eventRow.hero_frame_path` ke `mediaPaths` untuk ditandatangani (TTL `180` detik).
     - Kembalikan `event.hero_frame` (`{ enabled, image_url, desktop, mobile }`) via `extractHeroFrameFromRow` tanpa mengekspos `hero_frame_path` mentah.

4. **Frontend (bila UI Hero Frame Editor juga ingin aktif kembali di browser lokal):**
   - `digitalk_by_momentalk/js/upload.js`: pulihkan `validateHeroFrameFileMeta(file)` (`inspectTransparentPngBytes(bytes, { requireFourByFive: false })`).
   - `digitalk_by_momentalk/js/frames.js`: pulihkan `validateTransparentPngFile(file, { requireFourByFive })` sambil mempertahankan `validatePngFrameFile`, `normalizeFrameTransform`, `applyFrameTransformStyle`, dan `compositeFramedPhoto` (`frameTransform`).
   - `digitalk_by_momentalk/index.html`, `styles.css`, dan `js/app.js`: pulihkan `<img id="hero-frame-overlay">`, `#hero-frame-section`, `#hero-frame-editor`, `applyHeroFrame()`, dan 4 panggilan `admin-manage` Hero Frame, terpisah penuh dari `#cover-editor` dan `#admin-frame-editor`.

5. **Pengujian:**
   - `tests/digitalk.test.mjs`: perbarui assertion regresi yang sebelumnya memeriksa `hero-frame-section` tidak ada menjadi memverifikasi **ketiga sistem hadir dan terisolasi**.
   - `tests/e2e/digitalk.spec.js`: pulihkan E2E test Hero Frame Editor berdampingan dengan E2E test Event Frame Position & Zoom Editor.

---

## 8. Risiko Keamanan

| Pemeriksaan Keamanan | Status | Bukti |
|---|---|---|
| `admin-manage verify_jwt = true` | **PASS** | Terkonfirmasi di `supabase/config.jsonc`, `functions list --remote=<STAGING_PROJECT_REF>`, dan live probe tanpa JWT (`HTTP 401`). |
| `requireAdminAal2(req)` aktif | **PASS** | `admin-manage/index.ts:123` memanggil `requireAdminAal2(req)` sebelum seluruh aksi admin termasuk `update_frame_settings`. |
| Bucket `digitalk-media` tetap private | **PASS** | Migration `20261223000300` tidak mengubah bucket; audit sebelumnya mengonfirmasi `public = false`, `file_size_limit = 10485760`. |
| RLS aktif & tanpa akses tulis anonim | **PASS** | Migration `20261223000300` tidak melemahkan policy RLS pada `events` / `event_frames` / `memories`. |
| Tidak ada `service_role` / `sb_secret` di frontend | **PASS** | `Select-String` pada `digitalk_by_momentalk/js/app.js`: **0** temuan. |
| Tidak ada `getPublicUrl` di Edge Functions | **PASS** | `Select-String` pada `supabase/functions/**/*.ts`: **0** temuan. Seluruh URL memakai `createSignedUrl(s)(..., 180)`. |
| **Risiko regresi fitur Hero Frame saat deploy** | **FAIL (Blocker)** | Kode lokal Edge Functions belum memiliki Hero Frame Overlay; deployment langsung akan menimpa/menghapus Hero Frame dari Staging. |
| **Risiko salah target project CLI** | **WARNING** | `supabase/.temp/project-ref` lokal menunjuk ke Production (`<PROD_PROJECT_REF>`). Wajib selalu memakai `--remote=<STAGING_PROJECT_REF>`. |

---

## 9. Urutan Perbaikan dan Deployment (Setelah Disetujui)

1. **Pulihkan Hero Frame Overlay di lokal** (pada `_shared/media.ts`, `admin-manage/index.ts`, `get-public-gallery/index.ts`, `upload.js`, `frames.js`, `index.html`, `styles.css`, `app.js`) sambil mempertahankan seluruh kode `event_frames.transform_settings`.
2. **Perbarui unit test & Playwright E2E** agar memverifikasi ketiga sistem berjalan terpisah (`cover_settings`, `hero_frame`, dan `event_frames.transform_settings`). Pastikan seluruh unit & E2E tests lulus.
3. **Dry-run & apply migration `20261223000300_event_frame_transform_settings.sql`** ke Staging (`<STAGING_PROJECT_REF>`) terlebih dahulu (wajib sebelum deploy Edge Functions agar query kolom `transform_settings` tidak error).
4. **Deploy ulang `admin-manage`** (`--remote=<STAGING_PROJECT_REF>`, **tanpa** `--no-verify-jwt` agar `verify_jwt = true`).
5. **Deploy ulang `get-public-gallery`** (`--remote=<STAGING_PROJECT_REF>`).
6. **Verifikasi online Staging:** probe `get-public-gallery` harus mengembalikan **keduanya** (`event.hero_frame` dan `frames[].transform_settings`), probe `admin-manage` tanpa JWT harus `401`, lalu uji end-to-end dengan login Admin AAL2 (`Simpan posisi` pada Bingkai Khusus Acara tidak lagi `unknown_action`, dan Hero Frame Overlay tetap berfungsi).
7. **Deployment Frontend / Vercel** dilakukan terpisah hanya setelah verifikasi Staging selesai.

---

## 10. Keputusan Kesiapan Deployment

**KEPUTUSAN: `NO-GO`**

Alasan:
1. Deployment **langsung dari kode lokal saat ini** akan menghapus/menonaktifkan fitur **Hero Frame Overlay** (`hero_frame`) yang masih aktif di Staging (`admin-manage` v5, `get-public-gallery` v5, dan migration `20261223000200`).
2. Migration `20261223000300_event_frame_transform_settings.sql` belum diterapkan ke Staging.
3. Ketiga sistem (`cover_settings`, `hero_frame`, dan `event_frames.transform_settings`) **belum terverifikasi hadir bersamaan** di source code lokal maupun Staging.

*(Berhenti di sini sesuai instruksi. Tidak ada perubahan kode sumber, database, maupun deployment yang dilakukan. Menunggu instruksi Anda selanjutnya untuk pemulihan Hero Frame Overlay di lokal atau langkah berikutnya.)*
