# Laporan Implementasi: Couple Hero Cover - Admin Upload Integration

Tanggal: 2026-12-23
Target backend: **Staging (`<STAGING_PROJECT_REF>`)** saja. Tidak ada perubahan, migration, maupun deployment ke **Production (`<PROD_PROJECT_REF>`)** atau **Vercel**.

---

## 1. Audit Schema Existing (`cover_image_path`)

- Kolom `public.events.cover_image_path` (`text NULL`) **sudah ada** sejak baseline (`20261210000100_baseline_schema.sql`).
- `get-public-gallery` **sudah** membaca `cover_image_path` berdasarkan `slug` event aktif, menandatanganinya (signed URL TTL 180 detik) dari bucket private `digitalk-media`, lalu mengembalikannya sebagai `event.cover_image_url`.
- `rpc_get_event_all_media_paths`, `rpc_get_due_cleanup_targets`, dan `rpc_finalize_cleanup` **sudah** menyertakan `e.cover_image_path` untuk pembersihan Storage dan penghapusan acara.
- **Yang belum ada sebelum tahap ini:**
  1. Kolom penyimpanan titik fokus & zoom terpisah untuk desktop dan mobile pada `public.events`.
  2. Aksi upload/konfirmasi/update/hapus cover pada Edge Function `admin-manage` (`list_events` sebelumnya juga belum mengembalikan `cover_image_url`).
  3. Antarmuka Admin untuk pratinjau sebelum simpan, pengaturan focal point (drag/slider), zoom/crop, serta pratinjau desktop & mobile.

Karena itu, **tidak** dibuat kolom duplikat untuk path gambar; migration baru hanya menambahkan 6 kolom numerik terbatas untuk focal point & zoom desktop/mobile serta constraint panjang pada `cover_image_path`.

---

## 2. Daftar File yang Diubah / Ditambahkan

| File | Perubahan |
|---|---|
| `supabase/migrations/20261223000100_hero_cover_focal_settings.sql` | **Baru.** Menambahkan `cover_desktop_x`, `cover_desktop_y`, `cover_desktop_zoom`, `cover_mobile_x`, `cover_mobile_y`, `cover_mobile_zoom` dengan constraint `CHECK`, constraint panjang `cover_image_path`, dan memperbarui `rpc_finalize_cleanup` agar mereset keenam kolom tersebut saat acara arsip di-purge. |
| `supabase/functions/_shared/media.ts` | Menambahkan `CoverSettings`, `DEFAULT_COVER_SETTINGS`, `isValidCoverPathForEvent()`, `parseCoverSettings()`, dan `extractCoverSettingsFromRow()`. |
| `supabase/functions/admin-manage/index.ts` | Memperluas `list_events` dan `save_event` agar mengembalikan `cover_image_url` (signed TTL 180 detik) dan `cover_settings`; menambahkan 4 aksi terproteksi MFA `aal2` (`create_cover_upload_url`, `confirm_cover`, `update_cover_settings`, `delete_cover`) lengkap dengan validasi magic bytes, prefix path per `event_id`, batas 10 MB, dan pembersihan file lama milik event yang sama. |
| `supabase/functions/get-public-gallery/index.ts` | Mengambil 6 kolom focal/zoom bersama `cover_image_path` dan mengembalikan `event.cover_settings` tanpa mengekspos `cover_image_path` mentah ataupun membuat bucket public. |
| `digitalk_by_momentalk/index.html` | Menambahkan UI `#cover-editor` di dalam panel `Pengaturan acara` (tab `Desktop (16:9)` / `Mobile (9:16)`, pratinjau ganda dengan scrim & contoh teks, slider fokus X/Y & zoom, tombol `Simpan foto sampul` / `Simpan posisi` / `Batal`, `Samakan dari desktop`, dan `Reset posisi`). Semua ID lama dipertahankan. |
| `digitalk_by_momentalk/styles.css` | Menghubungkan `#hero-cover-img` dengan CSS custom properties `--cover-dx/dy/dz` (desktop) dan `--cover-mx/my/mz` (mobile), serta menambahkan gaya responsif untuk `#cover-editor`. Desain Hero Full-Bleed Rounded 24px tidak diubah. |
| `digitalk_by_momentalk/js/app.js` | Menambahkan alur pratinjau-sebelum-simpan (`state.coverDraft`), drag/klik langsung & slider focal/zoom terpisah desktop/mobile, integrasi online ke `admin-manage` + `uploadToSignedUrl` ke bucket private `digitalk-media`, mode demo lokal persisten (`localStorage`), isolasi ketat saat berpindah `event_id`, dan perbaikan agar pratinjau yang belum disimpan tidak hilang saat render ulang event yang sama. |
| `tests/digitalk.test.mjs` | Memperbaiki `Tahap 3C.0b` agar memeriksa migration `20261219090000_*` secara eksplisit (bukan sekadar file terakhir secara alfabetis) dan menambahkan unit test `Hero Cover Admin Integration`. |
| `tests/e2e/digitalk.spec.js` | Menyesuaikan alur tes `Hero cover photo (demo lokal)` dengan mekanisme pratinjau-sebelum-simpan (`#cover-save-btn`) dan menambahkan tes `Multi-event cover isolation` (`/e/acara-a`, `/e/acara-b`, dan `/e/acara-c-kosong`). |

Tidak ada dependency baru dan tidak ada perubahan framework.

---

## 3. Keamanan Storage, RLS & Privasi

- **Bucket `digitalk-media` tetap PRIVATE (`public = false`)**. Tidak ada pemanggilan `getPublicUrl()` pada `admin-manage` maupun `get-public-gallery`.
- **Signed URL bertempo pendek:** `cover_image_url`, bingkai, foto tamu, dan audio tamu seluruhnya memakai signed URL TTL 180 detik.
- **Isolasi antar acara (`event_id`):**
  - Path unggah dibentuk di server: `events/{event_id}/cover/{uuid}.{jpg|png|webp}` dengan `upsert: false`.
  - `isValidCoverPathForEvent()` menolak path lintas acara, path traversal (`..`), path media tamu (`memories/`), path bingkai (`frames/`), dan ekstensi non-gambar (`.svg`, dll.).
  - Penggantian/penghapusan file lama di Storage hanya berjalan jika path lama lolos `isValidCoverPathForEvent(eventId, oldPath)`.
- **Validasi isi file asli:** `confirm_cover` mengunduh file yang baru diunggah, memeriksa magic bytes (`image/jpeg`, `image/png`, `image/webp`) dan ukuran `<= 10 MB`; file yang tidak valid langsung dihapus dari Storage.
- **Otorisasi Admin & RLS:** seluruh aksi `admin-manage` tetap dijaga `verify_jwt = true` + `requireAdminAal2(req)` + `ensureEventMutable()`. Policy RLS existing (`require aal2 for events`) tidak dilemahkan; `anon` tetap tidak memiliki akses langsung ke tabel maupun Storage.
- **Kerahasiaan media tamu:** foto dan audio kenangan tamu tidak pernah terekspos ke path publik ataupun terhapus oleh aksi cover.
- **Cleanup & Arsip:** `rpc_finalize_cleanup` tetap `SECURITY INVOKER`, `SET search_path = ''`, dan `GRANT EXECUTE` hanya untuk `service_role`.

---

## 4. Hasil Pengujian

### A. Unit Test (`node --test tests/digitalk.test.mjs`)
- **24 / 24 LULUS** (`0` gagal).
- Seluruh 23 unit test baseline tetap lulus ditambah 1 test baru:
  - `Hero Cover Admin Integration: path isolation, focal/zoom bounds, migration, dan private Storage` (termasuk pengujian path lintas acara, traversal, batas focal `0..100` & zoom `1..3`, isi migration tidak membuka bucket public, dan keberadaan 4 aksi cover pada `admin-manage`).

### B. Playwright E2E (`npx playwright test --reporter=list` pada `http://localhost:3000`)
- **18 / 18 LULUS** (`desktop-chromium` + `mobile-chromium`).
- Seluruh 16 tes baseline lulus ditambah 2 pengujian isolasi multi-event (desktop & mobile):
  - **Pratinjau sebelum simpan (demo lokal):** unggah PNG menampilkan `#cover-editor` & `#cover-save-btn` tanpa langsung mengubah Beranda; setelah klik `Simpan foto sampul`, foto tampil full-bleed `24px` di Beranda, bertahan setelah reload, aman di `390px`, dan saat dihapus kembali ke ilustrasi fallback.
  - **Isolasi multi-event (mocked read-only Staging):**
    - `/e/acara-a`: menampilkan `Raka & Dinda` dengan `coverA` dan CSS vars `dx: 32%, dy: 18%, dz: 1.25, mx: 45%, my: 12%, mz: 1.1`.
    - `/e/acara-b`: menampilkan `Bima & Sari` dengan `coverB` dan CSS vars `dx: 70%, dy: 28%, dz: 1.4, mx: 58%, my: 22%, mz: 1.2`.
    - `/e/acara-c-kosong`: menampilkan `Adi & Lina` dengan fallback ilustrasi (`#hero-fallback-img` tampil, `#hero-photo-frame` tersembunyi).

### C. Pemeriksaan Anti-Slop Copy
- `0` karakter em dash pada `digitalk_by_momentalk/index.html`, `styles.css`, dan `js/app.js`.

---

## 5. Temuan & Langkah yang Belum Selesai (Wajib Ditindaklanjuti di Staging)

1. **Migration & Edge Functions belum diterapkan ke remote Staging (`<STAGING_PROJECT_REF>`):**
   - Audit menemukan bahwa `supabase/.temp/project-ref` dan koneksi MCP `supabase-digitalk-audit` pada environment ini menunjuk ke **Production (`<PROD_PROJECT_REF>`)**, dan binary `supabase` CLI belum terpasang di `PATH`.
   - Sesuai aturan keamanan, **tidak ada** query DDL maupun deploy Edge Function yang dijalankan terhadap koneksi tersebut.
   - **Langkah manual di terminal lokal yang terhubung ke Staging:**
     1. Pastikan CLI terpasang dan ter-link **khusus ke Staging** (`<STAGING_PROJECT_REF>`), bukan Production.
     2. Jalankan migration `20261223000100_hero_cover_focal_settings.sql` ke Staging.
     3. Deploy ulang `admin-manage` (dengan `verify_jwt = true`, tanpa `--no-verify-jwt`) dan `get-public-gallery` (dengan `--no-verify-jwt`) ke Staging.
     4. Uji upload asli dua acara berbeda di dashboard Admin Staging (dengan login + MFA `aal2`), lalu verifikasi `/e/slug-a` vs `/e/slug-b` di browser.
2. **Pengujian upload asli end-to-end dengan akun Admin MFA Staging:**
   - Pengujian multi-event otomatis pada tahap ini mem-mock response `get-public-gallery` agar tetap read-only tanpa kredensial Admin MFA; verifikasi upload file nyata ke bucket private Staging perlu dilakukan setelah migration & Edge Functions Staging diterapkan.
3. **Bug lama `Tahap D` (`window.name`):** tidak diubah karena berada di luar cakupan tahap ini; tes dokumentasinya tetap lulus dan dipertahankan.
4. **Warning Node module type:** `[MODULE_TYPELESS_PACKAGE_JSON]` masih muncul sebagai peringatan kosmetik bawaan repo.
