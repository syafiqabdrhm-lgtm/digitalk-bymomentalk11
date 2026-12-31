# Laporan Penghapusan Hero Frame Overlay & Fokus Bingkai Khusus Acara

Tanggal: 23 Desember 2026
Lingkup: **Source code lokal saja** (tidak ada deployment Edge Functions, migration remote, perubahan database Staging/Production, Storage remote, secrets, Vercel, maupun Git commit/push).

---

## Ringkasan Keputusan

Sesuai keputusan terbaru, arsitektur Digitalk by Momentalk difokuskan pada **dua sistem saja**:
1. **Hero Image Editor (`cover_settings`)** — dipertahankan utuh.
2. **Bingkai Khusus Acara / Capture (`event_frames` + `transform_settings`)** — dipertahankan dan siap disinkronkan ke Staging.
3. **Hero Frame Overlay (`hero_frame`)** — **dihapus sepenuhnya** dari source code lokal frontend dan Edge Functions.

Kolom database dari migration `20261223000200_hero_frame_settings.sql` (`hero_frame_path`, `hero_frame_enabled`, `hero_frame_settings`) **dibiarkan dormant** di Staging tanpa rollback, tanpa hapus history migration, dan tanpa `db reset`.

---

## 1. Daftar Kode Hero Frame yang Dihapus

Seluruh implementasi aktif Hero Frame Overlay telah dibersihkan dari source code lokal (termasuk penghapusan sebelumnya di tahap awal sesi + pembersihan sisa komentar terakhir di giliran ini):

- **Frontend (`digitalk_by_momentalk/`):**
  - Elemen `#hero-frame-overlay` di halaman pembuka (`#hero-art`).
  - Panel & editor `#hero-frame-section`, `#hero-frame-editor`, tab Desktop `16:9` / Mobile `9:16` khusus Hero Frame, kontrol upload, toggle enable/disable, slider & drag Hero Frame.
  - State draft Hero Frame, fungsi `applyHeroFrame()` / `renderHeroFrameEditorUI()` / `renderAdminHeroFrame()`, dan helper `validateHeroFrameFileMeta`.
  - Referensi `hero_frame` dan penggunaan `localStorage['digitalk-hero-frame']`.
- **Backend (`supabase/functions/`):**
  - `admin-manage/index.ts`: aksi `create_hero_frame_upload_url`, `confirm_hero_frame`, `update_hero_frame_settings`, `delete_hero_frame`, serta signed URL dan select kolom `hero_frame_*`.
  - `get-public-gallery/index.ts`: select kolom `hero_frame_*`, penandatanganan `hero_frame_path`, dan field `event.hero_frame` pada response publik.
  - `_shared/media.ts`: type & helper khusus Hero Frame (`HeroFrameViewportSettings`, `HeroFrameSettings`, `DEFAULT_HERO_FRAME_SETTINGS`, `isValidHeroFramePathForEvent`, `parseHeroFrameSettings`, `extractHeroFrameFromRow`). Pada giliran ini, komentar sisa pada helper internal `inspectTransparentPng` juga telah dibersihkan dan export `inspectTransparentPng` dijadikan private internal (hanya dipakai `inspectPngFrame` untuk validasi PNG `4:5`).
- **Hasil pemindaian verifikasi:**
  - `0` kemunculan `hero_frame`, `hero-frame`, `heroFrame`, `digitalk-hero-frame`, `create_hero_frame_upload_url`, `confirm_hero_frame`, `update_hero_frame_settings`, `delete_hero_frame` di seluruh file frontend (`index.html`, `styles.css`, `js/app.js`, `js/frames.js`, `js/upload.js`) dan backend (`_shared/media.ts`, `admin-manage/index.ts`, `get-public-gallery/index.ts`).

---

## 2. Daftar File yang Berubah

### Diubah pada giliran pembersihan akhir ini
- [media.ts](../../../supabase/functions/_shared/media.ts): membersihkan komentar sisa Hero Frame pada `inspectTransparentPng` dan membatasi visibilitasnya menjadi helper internal (`function inspectTransparentPng(...)`) yang hanya dipanggil `inspectPngFrame`.
- [digitalk.test.mjs](../../../tests/digitalk.test.mjs): menambah unit test penjaga `Hero Frame Overlay Removal: nol referensi aktif di frontend dan backend` (total **28 unit tests**).

### File terkait yang sudah bersih (tidak perlu perubahan ulang)
- `digitalk_by_momentalk/index.html`
- `digitalk_by_momentalk/styles.css`
- `digitalk_by_momentalk/js/app.js`
- `digitalk_by_momentalk/js/frames.js`
- `digitalk_by_momentalk/js/upload.js`
- `supabase/functions/admin-manage/index.ts`
- `supabase/functions/get-public-gallery/index.ts`
- `supabase/migrations/20261223000300_event_frame_transform_settings.sql` *(lokal, siap untuk dry-run Staging)*
- `supabase/migrations/20261223000200_hero_frame_settings.sql` *(tidak disentuh; sudah tercatat di Staging)*

---

## 3. Konfirmasi Hero Image Editor Tetap Berfungsi

- `#hero-cover-img`, `#cover-editor`, upload JPG/PNG/WebP, focal point horizontal/vertikal, zoom/crop, preview Desktop `16:9` & Mobile `9:16`, serta penyimpanan `cover_settings` tetap utuh.
- `admin-manage` tetap menyediakan `create_cover_upload_url`, `confirm_cover`, `update_cover_settings`, dan `delete_cover` dengan validasi path `isValidCoverPathForEvent`.
- `get-public-gallery` tetap mengembalikan `event.cover_image_url` (signed URL privat `digitalk-media`, TTL `180` detik) dan `event.cover_settings`.
- Halaman pembuka hanya menampilkan Hero Image dan konten acara tanpa overlay bingkai dekoratif.
- Perbaikan padding Hero tablet `768×1024` (tidak memakai `var(--space-7)` undefined) tetap terjaga.

---

## 4. Konfirmasi Bingkai Khusus Acara (`event_frames`) Tetap Berfungsi

- Validasi ketat PNG transparan asli rasio `4:5` (maks. 10 MB, magic bytes, chunk `IHDR`/`IEND`, alpha channel / `tRNS`, dan cek piksel transparan nyata via canvas) tetap utuh melalui `DigitalkUpload.validateFrameFileMeta`, `DigitalkFrames.validatePngFrameFile`, dan `media.inspectPngFrame`.
- Preview checkerboard `.frame-thumb-checker` dalam wadah `4:5` (`#admin-frame-stage`) tetap aktif.
- Slider independen **Fokus horizontal** (`0–100%`), **Fokus vertikal** (`0–100%`), **Zoom / crop** (`0.50x–3.00x`), drag langsung pointer (`touch-action: none`), **Reset Posisi**, **Atur posisi** (tanpa unggah ulang PNG), **Ganti**, dan **Hapus bingkai** tetap berfungsi.
- Penerapan ke Capture tamu tetap konsisten pixel-for-pixel antara CSS (`applyFrameTransformStyle`) dan Canvas 2D (`compositeFramedPhoto`) tanpa menggeser foto tamu.

---

## 5. Implementasi `transform_settings`

- **Struktur:** `{ "position_x": 50, "position_y": 50, "scale": 1 }` (default aman untuk bingkai lama).
- **Normalisasi & validasi:**
  - Frontend: `DigitalkFrames.normalizeFrameTransform(raw)` (`position_x: 0..100`, `position_y: 0..100`, `scale: 0.5..3`).
  - Backend: `media.parseFrameTransformSettings(raw)` dan `media.extractFrameTransform(raw)` pada `list_frames`, `confirm_frame`, `update_frame_settings`, dan `get-public-gallery`.
- **Isolasi:** setiap bingkai memiliki `transform_settings` independen dan setiap query di-filter dengan `.eq('id', frameId).eq('event_id', eventId)`.

---

## 6. Status Migration Lokal dan Staging (`<STAGING_PROJECT_REF>`)

| Migration | Lokal | Staging | Keterangan |
|---|---|---|---|
| `20261210000100` s.d. `20261223000100` (8 file) | Ada | Tersinkron | Tidak diubah |
| `20261223000200_hero_frame_settings.sql` | Ada | Tersinkron | Dibiarkan apa adanya; kolom `hero_frame_*` menjadi **dormant** (tidak dibaca/ditulis aplikasi) |
| **`20261223000300_event_frame_transform_settings.sql`** | **Ada** | **Pending (belum diterapkan)** | Menambahkan `event_frames.transform_settings jsonb NOT NULL DEFAULT '{"position_x":50,"position_y":50,"scale":1}'::jsonb` + constraint `event_frames_transform_settings_object`. Tidak mengubah `cover_settings`, data Hero Image, RLS, maupun bucket `digitalk-media`. |

---

## 7. Hasil Unit Test

Perintah: `node --test tests/digitalk.test.mjs`
- **Status: `PASS` (`28 / 28`, `0` gagal)**
- Mencakup seluruh test lama + `Event Frame Position & Zoom Editor` + test penjaga baru `Hero Frame Overlay Removal: nol referensi aktif di frontend dan backend`.

---

## 8. Hasil Playwright E2E

Perintah: `npx playwright test --reporter=list`
- **Status: `PASS` (`28 / 28`, `0` gagal, `2.6m`)**
  - Desktop Chromium: `14 / 14 PASS`
  - Mobile Chromium: `14 / 14 PASS`
- Mencakup:
  - Hero Image upload, focal point, persist, responsif, hapus, & isolasi multi-event.
  - Bingkai Khusus Acara: validasi ketat PNG `4:5` transparan, slider X/Y/zoom, drag pointer (`scrollIntoView({ behavior: 'instant', block: 'center' })`), reset posisi, simpan, reload, edit posisi tanpa unggah ulang, Capture overlay & foto tamu tidak bergeser.
  - Penghapusan Hero Frame Overlay: `#hero-frame-section` dan `#hero-frame-overlay` tidak ada (`toHaveCount(0)`), serta padding tablet `768×1024 >= 20px`.
  - Isolasi multi-event untuk cover, frame, dan `transform_settings`.

---

## 9. Pemeriksaan Keamanan

| Aspek | Status | Bukti |
|---|---|---|
| `verify_jwt = true` pada `admin-manage` | **PASS** | `supabase/config.jsonc` & status Staging sebelumnya (`401` tanpa JWT). |
| `requireAdminAal2(req)` aktif | **PASS** | Dipanggil di `admin-manage/index.ts:123` sebelum semua aksi admin termasuk `update_frame_settings`. |
| RLS & isolasi `event_id` | **PASS** | Migration `20261223000300` tidak melemahkan RLS; `update_frame_settings` memfilter `id` dan `event_id`. |
| Storage `digitalk-media` tetap private | **PASS** | Tidak diubah (`public = false`). |
| Signed URL private TTL `180` detik, tanpa `getPublicUrl` | **PASS** | `0` kemunculan `getPublicUrl` di seluruh Edge Functions. |
| Tidak ada `service_role` / `sb_secret` di frontend | **PASS** | `0` kemunculan di `digitalk_by_momentalk/js/app.js`. |
| Target Production (`<PROD_PROJECT_REF>`) | **PASS** | Tidak disentuh; pengingat `supabase/.temp/project-ref` menunjuk ke Production sehingga wajib selalu memakai `--remote=<STAGING_PROJECT_REF>`. |

---

## 10. Daftar Edge Functions yang Perlu Diperbarui di Staging

| Edge Function | Perlu Deploy Ulang? | `verify_jwt` | Alasan |
|---|---|---|---|
| **`admin-manage`** | **WAJIB** | **`true`** *(jangan pakai `--no-verify-jwt`)* | Menambah `update_frame_settings` & `transform_settings` (mengatasi `400 unknown_action`) serta menghapus handler Hero Frame Overlay. |
| **`get-public-gallery`** | **WAJIB** | **`false`** | Mengembalikan `frames[].transform_settings` dan menghapus field `event.hero_frame` (tetap mengembalikan `cover_settings` & signed URL 180s). |
| `create-guest-upload` | **Tidak** | `false` | Tidak menggunakan helper yang berubah. |
| `submit-memory` | **Tidak** | `false` | Tidak menggunakan helper yang berubah. |
| `cleanup-expired-events` | **Tidak** | `false` | Hanya mengimpor `constantTimeEqual`; pembersihan kolom dormant tetap aman di RPC. |

---

## 11. Rekomendasi Urutan Deployment Staging (Menunggu Persetujuan)

> **BELUM DIJALANKAN.** Jalankan hanya setelah persetujuan eksplisit Anda. Target wajib eksplisit Staging (`<STAGING_PROJECT_REF>`).

1. **Dry-run migration `20261223000300_event_frame_transform_settings.sql`:**
   ```powershell
   .\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --dry-run
   ```
2. **Apply migration ke Staging** (hanya jika dry-run memastikan hanya `20261223000300` yang pending):
   ```powershell
   .\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --yes
   ```
3. **Deploy `admin-manage` (WAJIB tanpa `--no-verify-jwt`):**
   ```powershell
   .\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api --yes
   ```
4. **Deploy `get-public-gallery`:**
   ```powershell
   .\node_modules\.bin\supabase.cmd functions deploy get-public-gallery --remote=<STAGING_PROJECT_REF> --use-api --yes
   ```
5. **Verifikasi online Staging:**
   - Probe `get-public-gallery`: pastikan HTTP `200`, `event.cover_settings` ada, `frames[].transform_settings` ada, dan **`event.hero_frame` sudah tidak ada**.
   - Probe `admin-manage` tanpa JWT: pastikan HTTP `401`.
   - Login Admin MFA `aal2` di `http://localhost:3000` dan uji **Simpan posisi** pada Bingkai Khusus Acara (`unknown_action` hilang, reload tetap tersimpan, dan Capture menampilkan posisi yang sama).
6. **Pembersihan fisik kolom dormant (`hero_frame_*`) di DB:** hanya dilakukan di migration terpisah di masa mendatang bila Anda memintanya.

*(Berhenti di sini dan menunggu persetujuan eksplisit Anda untuk langkah dry-run/deployment Staging.)*
