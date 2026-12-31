# Laporan Implementasi: Hero Frame Editor — Digitalk by Momentalk

Tanggal: 2026-12-23
Mode: **IMPLEMENTASI LOKAL SAJA** (tidak ada deploy Edge Function, tidak ada eksekusi migration remote, tidak ada perubahan Supabase Staging/Production/Storage/secrets/Vercel, tidak ada Git commit/push).

---

## 1. Daftar File yang Dibuat dan Diubah

| File | Jenis | Ringkasan Perubahan |
|---|---|---|
| [20261223000200_hero_frame_settings.sql](../../../supabase/migrations/20261223000200_hero_frame_settings.sql) | **Baru (lokal)** | Menambahkan kolom terpisah `hero_frame_path`, `hero_frame_enabled`, dan `hero_frame_settings` (`jsonb`) pada `public.events` tanpa mengubah `cover_*` atau `event_frames`. Memperbarui `rpc_get_event_all_media_paths`, `rpc_get_due_cleanup_targets`, dan `rpc_finalize_cleanup` agar ikut membersihkan & mereset Hero Frame saat acara diarsipkan/di-purge. |
| [media.ts](../../../supabase/functions/_shared/media.ts) | Diubah (lokal) | Menambahkan `HeroFrameViewportSettings`, `HeroFrameSettings`, `DEFAULT_HERO_FRAME_SETTINGS`, `inspectTransparentPng(bytes, { requireFourByFive })`, `isValidHeroFramePathForEvent()`, `parseHeroFrameSettings()`, dan `extractHeroFrameFromRow()`. `inspectPngFrame()` tetap mewajibkan `4:5` untuk bingkai Capture. |
| [admin-manage/index.ts](../../../supabase/functions/admin-manage/index.ts) | Diubah (lokal) | Menambahkan 4 aksi terproteksi `verify_jwt = true` + `requireAdminAal2(req)` + `ensureEventMutable()`: `create_hero_frame_upload_url`, `confirm_hero_frame`, `update_hero_frame_settings`, `delete_hero_frame`. `list_events` dan `save_event` ikut mengembalikan `hero_frame` (signed URL TTL 180 detik). |
| [get-public-gallery/index.ts](../../../supabase/functions/get-public-gallery/index.ts) | Diubah (lokal) | Mengambil kolom `hero_frame_path`, `hero_frame_enabled`, `hero_frame_settings`, menandatangani `hero_frame_path` dari bucket privat `digitalk-media` (TTL 180 detik, tanpa `getPublicUrl`), dan mengembalikan `event.hero_frame` tanpa mengekspos path mentah. |
| [upload.js](../../../digitalk_by_momentalk/js/upload.js) | Diubah | Menambahkan `inspectTransparentPngBytes(bytes, { requireFourByFive })` dan `validateHeroFrameFileMeta(file)` (PNG transparan asli, magic bytes, chunk `IHDR`/`IEND`, batas 10 MB, rasio bebas untuk Hero Frame). |
| [frames.js](../../../digitalk_by_momentalk/js/frames.js) | Diubah | Mengekstrak `validateTransparentPngFile(file, { requireFourByFive })` untuk dipakai bersama oleh Capture `4:5` (`validatePngFrameFile`) dan Hero Frame (tanpa memaksa `4:5`), tetap memeriksa piksel transparan nyata via canvas. |
| [index.html](../../../digitalk_by_momentalk/index.html) | Diubah | Menambahkan layer `<img id="hero-frame-overlay">` di `#hero-art` (sibling di luar `#hero-cover-img`), serta `#hero-frame-section` dan `#hero-frame-editor` di dalam panel `Pengaturan acara` mengikuti pola visual `#cover-editor`. |
| [styles.css](../../../digitalk_by_momentalk/styles.css) | Diubah | Menambahkan gaya `.hero-frame-overlay` (`object-fit: contain`, `--hf-dx/dy/dz` desktop & `--hf-mx/my/mz` mobile), `.hf-toggle`, `.hf-stage` (`cursor: grab/grabbing`), `.hf-bg-img`, `.hf-overlay-img`. **Sekaligus memperbaiki bug nyata audit sebelumnya:** mengganti `var(--space-7)` undefined pada baris `1914` menjadi `var(--space-8)` sehingga padding Hero tablet `768×1024` kembali `24px`. |
| [app.js](../../../digitalk_by_momentalk/js/app.js) | Diubah | Mengimplementasikan `applyHeroFrame()`, `renderHeroFrameEditorUI()`, `renderAdminHeroFrame()`, drag langsung pada stage `16:9` & `9:16`, slider ukuran/posisi independen, `Samakan dari Desktop`, `Reset Posisi`, toggle `enabled`, draf terpisah (`state.heroFrameDraft`), persist demo lokal (`localStorage` key `'digitalk-hero-frame'`), dan integrasi online ke `admin-manage` tanpa menyentuh `cover_settings` maupun `event_frames`. |
| [digitalk.test.mjs](../../../tests/digitalk.test.mjs) | Diubah | Menambahkan unit test `Hero Frame Editor` (total **26 unit tests**; seluruh 25 test lama dipertahankan). |
| [digitalk.spec.js](../../../tests/e2e/digitalk.spec.js) | Diubah | Menambahkan E2E test `Hero Frame Editor (demo lokal)` termasuk regression check padding tablet `768×1024` (total **24 E2E tests**; seluruh 22 test lama dipertahankan). |

Tidak ada dependency baru, tidak ada perubahan framework, dan fitur `event_frames` `4:5` untuk **Capture tamu** tidak diubah maupun dicampur dengan Hero Frame.

---

## 2. Desain Editor yang Diimplementasikan

`#hero-frame-editor` menggunakan kembali komponen dan bahasa visual **Hero Image Editor (`#cover-editor`)**:
- Card `.cover-editor` dengan toggle `Tampilkan bingkai hero di halaman publik` (`#hero-frame-enabled`).
- Thumbnail pratinjau checkerboard (`#admin-hero-frame-preview`) sehingga area transparan PNG terlihat jelas dan tidak berubah menjadi latar putih.
- Tab **Desktop (16:9)** dan **Mobile (9:16)** (`[data-hf-viewport="desktop|mobile"]`).
- Aksi cepat: **Samakan dari Desktop** (`#hf-sync-desktop-btn`) dan **Reset Posisi** (`#hf-reset-btn`).
- Preview ganda berdampingan (`16:9` dan `9:16`) menampilkan Hero Image aktual sebagai background, Hero Frame PNG transparan sebagai overlay di atasnya, scrim hangat, titik indikator posisi, serta contoh teks `The Wedding of / Nama Mempelai`.
- Tiga slider (`Ukuran frame`, `Posisi horizontal`, `Posisi vertikal`) yang otomatis membaca dan mengubah mode viewport yang sedang aktif.
- Tombol **Simpan bingkai hero** / **Simpan posisi frame**, **Batal**, dan **Hapus bingkai** (dengan `#confirm-dialog`).

---

## 3. Implementasi Preview Desktop & Mobile

- **Desktop (`16:9`):** `#hf-preview-desktop` menggunakan `.cover-stage-desktop` (`aspect-ratio: 16 / 9`). Pengaturan disimpan di `hero_frame.desktop` (`scale`, `position_x`, `position_y`).
- **Mobile (`9:16`):** `#hf-preview-mobile` menggunakan `.cover-stage-mobile` (`aspect-ratio: 9 / 16`). Pengaturan disimpan di `hero_frame.mobile` (`scale`, `position_x`, `position_y`).
- Perpindahan tab hanya mengganti `state.heroFrameViewport` dan indikator aktif, **tidak pernah menghapus** perubahan yang belum disimpan di `state.heroFrameDraft`.
- **Catatan aset (1 file vs 2 file):** Saat ini 1 file PNG transparan digunakan bersama untuk Desktop & Mobile dengan skala dan posisi independen (ideal untuk ornamen sudut, wreath, monogram, arch). Bila kelak dibutuhkan bingkai tepi penuh persegi panjang yang presisi mengikuti pinggir luar `16:9` *dan* `9:16`, diperlukan mekanisme upload 2 aset PNG terpisah (`desktop_image_path` & `mobile_image_path`).

---

## 4. Cara Kerja Pengaturan Ukuran & Posisi

- Setiap overlay (`#hero-frame-overlay` di publik, `#hf-frame-desktop-img` & `#hf-frame-mobile-img` di editor) memakai:
  - `width: 100%; height: 100%; object-fit: contain;` → **menjaga rasio asli PNG** tanpa pernah meregangkan/distorsi.
  - `left: <position_x>%; top: <position_y>%;` (`0–100%`).
  - `transform: translate(-50%, -50%) scale(<scale>);` (`0.25×` s.d. `2.50×`, step `0.05`).
- **Drag langsung pada area preview** memakai Pointer Events (`pointerdown` / `pointermove` / `pointerup` + `setPointerCapture`), langsung memperbarui `position_x` dan `position_y` secara real-time tanpa reload.
- **Samakan dari Desktop** menyalin `{ scale, position_x, position_y }` dari `desktop` ke `mobile` saja (tidak menyalin atau mengubah Hero Image).
- **Reset Posisi** mengembalikan hanya mode aktif ke default (`desktop`: `scale 1.00, x 50, y 50`; `mobile`: `scale 0.75, x 50, y 50`).
- Perubahan yang belum disimpan hanya berada di `state.heroFrameDraft` dan **tidak mengubah halaman publik** sampai Admin menekan Simpan.

---

## 5. Struktur Penyimpanan Konfigurasi (Backward-Compatible)

- **Supabase (`public.events`, migration lokal `20261223000200_hero_frame_settings.sql`):**
  - `hero_frame_path text NULL` (path Storage privat: `events/{eventId}/hero-frame/{uuid}.png`)
  - `hero_frame_enabled boolean NOT NULL DEFAULT false`
  - `hero_frame_settings jsonb NOT NULL DEFAULT`:
    ```json
    {
      "desktop": { "scale": 1, "position_x": 50, "position_y": 50 },
      "mobile": { "scale": 0.75, "position_x": 50, "position_y": 50 }
    }
    ```
- **Respons API (`get-public-gallery` & `admin-manage`):**
  - `event.cover_image_url` dan `event.cover_settings` **tidak berubah**.
  - Field baru terpisah `event.hero_frame`:
    ```json
    {
      "enabled": true,
      "image_url": "<signed-url-180s>",
      "desktop": { "scale": 1, "position_x": 50, "position_y": 50 },
      "mobile": { "scale": 0.75, "position_x": 50, "position_y": 50 }
    }
    ```
- **Mode Demo Lokal:** disimpan pada key terpisah `localStorage['digitalk-hero-frame']` (tidak menimpa `localStorage['digitalk-settings']`).

---

## 6. Integrasi dengan Hero Image & Isolasi Layer

- `#hero-cover-img` (Hero Image background) berada di dalam `#hero-photo-frame` (`z-index: 0`), dikendalikan hanya oleh `cover_settings` (`--cover-dx/dy/dz`, `--cover-mx/my/mz`).
- `#hero-frame-overlay` (Hero Frame PNG) berada sebagai **sibling** di `#hero-art` (`z-index: 1`, `pointer-events: none`), dikendalikan hanya oleh `hero_frame` (`--hf-dx/dy/dz`, `--hf-mx/my/mz`).
- Scrim `.hero::after` berada di atas background/frame dan `.hero-copy` berada di layer paling atas (`z-index: 2`) sehingga teks dan tombol CTA tetap jelas dan dapat diklik.
- Mengubah focal point/zoom Hero Image **tidak menggeser** posisi Hero Frame; menghapus Hero Frame **tidak menghapus** Hero Image.

---

## 7. Hasil Pengujian

### A. Unit Tests (`node --test tests/digitalk.test.mjs`)
- **Passed:** `26 / 26` (`0` gagal, `0` dilewati) — termasuk test baru `Hero Frame Editor`, validasi bebas duplikat ID `index.html`, bebas em dash (`—`), dan verifikasi `var(--space-7)` sudah tidak ada di `styles.css`.

### B. Playwright E2E (`npx playwright test --reporter=list`)
- Pada run penuh pertama (berjalan bersamaan dengan `node --test` & capture script): `23 / 24` lulus; 1 tes existing (`Multi-event cover isolation` di `desktop-chromium`) sempat timeout `5s` saat menunggu hidrasi CDN Supabase.
- Diulang terisolasi (`-g "Multi-event cover isolation"`): **2 / 2 lulus** (`desktop-chromium` `4.2s`, `mobile-chromium` `5.8s`).
- Tes baru `Hero Frame Editor (demo lokal)` **lulus** pada `desktop-chromium` (`6.0s`) **dan** `mobile-chromium` (`7.2s`), memverifikasi: penolakan JPG & PNG solid, editor `16:9`/`9:16`, perpindahan tab menjaga draf, `Samakan dari Desktop`, `Reset Posisi`, draf tidak mengubah Beranda sebelum Simpan, persist setelah reload, padding tablet `768×1024 >= 20px` (terukur aktual **`24px`**), dan penghapusan Hero Frame tidak menghapus Hero Image.

### C. Pengujian Visual Multi-Viewport
- **Desktop `1440×900`:** Hero Image + Hero Frame tampil selaras tanpa distorsi, teks & tombol jelas.
- **Tablet `768×1024`:** Bug `padding: 0px` (`var(--space-7)`) **terkonfirmasi sudah teratasi** (`paddingLeft: 24px`), Hero Frame proporsional tanpa distorsi.
- **Mobile `390×844`:** Hero Frame memakai skala & posisi mobile independen (`0.85×, 50%, 45%`), tanpa horizontal overflow.

---

## 8. Screenshot Kedua Mode Editor & Halaman Publik

Tersimpan di direktori artefak lokal (tidak mengotori repo):
- **Mode Editor Desktop (16:9):** [editor-desktop.png](<LOCAL_ARTIFACT>/hero-frame-shots/editor-desktop.png) (`Ukuran frame 1.00×`, `X 50%`, `Y 48%`)
- **Mode Editor Mobile (9:16):** [editor-mobile.png](<LOCAL_ARTIFACT>/hero-frame-shots/editor-mobile.png) (`Ukuran frame 0.85×`, `X 50%`, `Y 45%`)
- **Halaman Publik Desktop `1440×900`:** [public-desktop-1440x900.png](<LOCAL_ARTIFACT>/hero-frame-shots/public-desktop-1440x900.png)
- **Halaman Publik Tablet `768×1024`:** [public-tablet-768x1024.png](<LOCAL_ARTIFACT>/hero-frame-shots/public-tablet-768x1024.png)
- **Halaman Publik Mobile `390×844`:** [public-mobile-390x844.png](<LOCAL_ARTIFACT>/hero-frame-shots/public-mobile-390x844.png)

*(Catatan visual: pada screenshot demo lokal, toast `"Hero Frame berhasil disimpan."` tampil sementara selama 3.6 detik setelah menekan simpan, lalu menghilang otomatis. Pada Desktop `scale 1.00×` dengan `Y 48%`, sisi paling atas PNG ter-crop ~2% oleh `overflow: hidden` kartu rounded `24px`; Admin dapat menurunkan skala mis. `0.90–0.95×` atau menyetel `Y 50%` langsung dari editor.)*

---

## 9. Daftar Masalah yang Belum Selesai

1. **Belum dideploy ke Supabase Staging (`<STAGING_PROJECT_REF>`):** migration lokal `20261223000200_hero_frame_settings.sql`, Edge Function `admin-manage` terbaru, dan `get-public-gallery` terbaru baru ada di lokal.
2. **Belum ada pengujian upload asli end-to-end dengan akun Admin MFA `aal2` di Staging** maupun asset PNG ornamen pernikahan final dari tim desain.
3. **1 aset bersama vs 2 aset terpisah:** bingkai dekoratif tepi penuh yang bentuknya berbeda untuk `16:9` dan `9:16` akan membutuhkan 2 file PNG terpisah jika nanti diinginkan.
4. **Inspeksi piksel alpha PNG di backend Edge Runtime** masih berbasis metadata (`colorType 4/6` / `tRNS`), sedangkan pengecekan piksel nyata dilakukan di frontend.

---

## 10. Rekomendasi Deployment Staging (Menunggu Persetujuan)

Urutan deployment khusus **Staging (`<STAGING_PROJECT_REF>`)** setelah Anda menyetujui (jangan menyentuh Production `<PROD_PROJECT_REF>`):

```powershell
# 1. Dry-run migration baru dulu
.\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --dry-run

# 2. Terapkan migration 20261223000200_hero_frame_settings.sql ke Staging
.\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --yes

# 3. Deploy admin-manage (WAJIB tanpa --no-verify-jwt agar verify_jwt = true)
.\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api --yes

# 4. Deploy get-public-gallery (endpoint publik dengan rate limit DB & CORS allowlist)
.\node_modules\.bin\supabase.cmd functions deploy get-public-gallery --remote=<STAGING_PROJECT_REF> --use-api --no-verify-jwt --yes
```

*(Berhenti di sini dan menunggu persetujuan eksplisit Anda sebelum melakukan deployment.)*
