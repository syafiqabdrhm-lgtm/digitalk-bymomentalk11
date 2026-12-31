# Laporan Penyelarasan Sistem Upload Frame/Bingkai & Couple Hero Image

Tanggal: 2026-12-23
Target backend: **Staging (`<STAGING_PROJECT_REF>`)** saja. Tidak ada perubahan, migration baru, maupun deployment ke **Production (`<PROD_PROJECT_REF>`)** atau **Vercel**.

---

## 1. Perbandingan Aturan Upload Sebelumnya (Audit Awal)

| Aspek | Couple Hero Image (Sebelum) | Frame / Bingkai (Sebelum) | Temuan Gap |
|---|---|---|---|
| **Format yang diizinkan** | `image/jpeg`, `image/png`, `image/webp` | Hanya `image/png` | Sudah sesuai kebutuhan bisnis; aturan berbeda wajib dipertahankan. |
| **Batas ukuran file** | 10 MB (`10485760` bytes) di frontend & backend | 10 MB (`10485760` bytes) di frontend & backend | Sudah sama, namun belum memakai konstanta/helper bersama. |
| **Dimensi / Rasio** | Pratinjau frontend diskalakan ke maks. `1200 px` (tanpa batas rasio); backend belum memeriksa struktur header gambar selain 12 byte magic bytes | Rasio wajib `4:5` (`Math.abs(w/h - 0.8) <= 0.005`) di frontend (`Image`) & backend (`IHDR`) | Perlu pengecekan struktur header ringan untuk Hero & pengerasan chunk PNG (urutan `IHDR`, batas chunk, `IEND`, batas dimensi `8000 px`) untuk Bingkai. |
| **Validasi MIME type** | Frontend: `ALLOWED_COVER_MIMES.has(file.type)`; backend: `ALLOWED_PHOTO_MIMES.has(mime)` | Frontend (`js/frames.js`): kondisi `file.type && file.type !== 'image/png' && !/\.png$/i.test(file.name)` menggunakan `&&` sehingga file JPG/WebP yang diberi ekstensi `.png` bisa lolos validasi awal | **Bug nyata:** perlu validasi MIME ketat + ekstensi + magic bytes. |
| **Validasi magic bytes** | Frontend: **belum ada**; Backend (`confirm_cover`): `detectMediaMimeFromBytes(bytes)` | Frontend: **belum ada**; Backend (`confirm_frame`): `detectMediaMimeFromBytes(bytes) === 'image/png'` + `inspectPngFrame` | Keduanya belum memeriksa magic bytes di frontend sebelum pratinjau. |
| **Transparansi PNG** | Tidak diwajibkan | Frontend: cek piksel `alpha < 250` via canvas; Backend: cek `colorType === 4 || 6 || tRNS` | Dipertahankan; pratinjau Admin bingkai belum memakai latar checkerboard sehingga transparansi sulit diperiksa. |
| **Pratinjau sebelum simpan** | Ya (`#cover-editor`, `#cover-save-btn`, `#cover-cancel-btn`); Beranda tidak berubah sebelum simpan | **Tidak ada** (langsung mengunggah saat klik `#upload-frame-btn`) | Tidak konsisten dengan standar Hero. |
| **UI pilih file & info file** | Tombol pill `#cover-upload-btn` + input `sr-only`, tanpa info nama/ukuran file | Input file mentah `<input type="file">`, tanpa info file yang dipilih | Perlu disamakan dan dilengkapi info nama, ukuran, dimensi, serta rasio/status transparansi. |
| **Indikator proses / error inline** | `#cover-error` (`role="alert"`) + label tombol `Memproses...` / `Menyimpan...` | Hanya toast tanpa `#admin-frame-error` atau teks status inline | Tidak konsisten; perlu inline error & status `role="status"` untuk keduanya. |
| **Penggantian & penghapusan** | `Ganti foto` + `Hapus foto` (`#confirm-dialog`); backend menghapus file cover lama setelah DB update berhasil | Tidak ada aksi **Ganti bingkai**; hanya unggah baru & `Hapus bingkai` (`#confirm-dialog`) | Perlu dukungan ganti bingkai end-to-end (frontend + backend `replace_frame_id`). |
| **Penanganan koneksi putus & double-submit** | Pesan error generik; beberapa tombol cover belum ikut disabled saat `cover-save-btn` berjalan | Pesan toast generik; tanpa mutex boolean & tanpa guard `event_id` pasca-`await` | Perlu helper error koneksi & mutex `coverBusy`/`frameBusy` + snapshot `eventId`. |
| **Isolasi path Storage** | Strict regex `isValidCoverPathForEvent(eventId, imagePath)` (`events/{eventId}/cover/{uuid}.{jpg|png|webp}`) | Lemah: hanya `imagePath.startsWith('events/' + eventId + '/frames/')` | **Gap keamanan:** rawan path traversal/ekstensi salah/ketidaksesuaian `frameId`. |
| **Mode demo lokal** | Mendukung upload, preview, simpan, & hapus via `localStorage` | Form upload bingkai disembunyikan di mode demo | Menghambat verifikasi manual & Playwright E2E lokal alur bingkai. |

---

## 2. Aturan Upload Setelah Penyelarasan

Kedua fitur kini menggunakan fondasi bersama di [upload.js](../../../digitalk_by_momentalk/js/upload.js) (`window.DigitalkUpload`) dan pola UI/handler yang seragam di [app.js](../../../digitalk_by_momentalk/js/app.js):

1. **Tombol pilih file terstandar** (`input.sr-only` + tombol pill `Unggah foto`/`Ganti foto` dan `Pilih file PNG`/`Ganti file`).
2. **Informasi format & batas ukuran** ditampilkan jelas tepat di area upload.
3. **Validasi langsung saat file dipilih**, termasuk magic bytes dan integritas struktur header sebelum file ditampilkan sebagai pratinjau.
4. **Pratinjau sebelum simpan** (`state.coverDraft` & `state.frameDraft`): perubahan tidak langsung masuk ke halaman publik atau daftar aktif sebelum Admin menekan tombol Simpan.
5. **Informasi file terpilih** (`#cover-file-meta` dan `#admin-frame-file-meta`): menampilkan nama file, ukuran (KB/MB), dimensi piksel, dan khusus bingkai menyertakan rasio (`4:5`) serta status `Transparan valid`.
6. **Indikator proses bertahap** (`#cover-status` & `#admin-frame-status`, `role="status" aria-live="polite"`): validasi, pembuatan tautan unggah aman, unggah ke Storage privat, dan verifikasi server.
7. **Pesan error inline (`role="alert"`) + toast persisten** untuk kegagalan, serta toast singkat untuk keberhasilan.
8. **Kemampuan mengganti & menghapus dengan konfirmasi** (`#confirm-dialog`), dengan pembersihan file Storage lama hanya setelah pembaruan database berhasil.
9. **Penanganan koneksi terputus** melalui `describeUploadError()` yang mendeteksi `navigator.onLine === false`, `AbortError`, `Failed to fetch`, `NetworkError`, dan timeout; draf pratinjau tetap dipertahankan agar Admin bisa mencoba simpan ulang tanpa memilih file lagi.
10. **Pencegahan pengiriman ganda & isolasi perpindahan event** dengan flag mutex `state.coverBusy` / `state.frameBusy`, menonaktifkan tombol/input terkait selama operasi berlangsung, serta memeriksa kecocokan `eventId` sebelum dan sesudah `await`.

---

## 3. Perbedaan Aturan Khusus Hero Image vs Frame/Bingkai

| Aturan | Couple Hero Image | Frame / Bingkai |
|---|---|---|
| **Format diizinkan** | `image/jpeg`, `image/png`, `image/webp` | **Hanya `image/png`** (JPG & WebP ditolak di frontend & backend) |
| **Transparansi** | Tidak diwajibkan | **Wajib** (frontend: cek piksel `alpha < 250` via canvas; backend: `colorType === 4 || 6 || tRNS`) |
| **Kualitas pratinjau** | Preview diskalakan maks. `1200 px`; file asli tetap diunggah di mode online | Preview via `URL.createObjectURL(file)` & demo `FileReader` PNG mentah (tanpa re-encode JPEG/latar putih), ditampilkan di atas pola checkerboard `.frame-thumb-checker`; file asli diunggah di mode online |
| **Rasio & Dimensi** | Bebas rasio, maks. `8000 px` per sisi di header check | **Wajib rasio `4:5`** (toleransi `±0.005`), maks. `8000 px` per sisi |
| **Pengaturan tampilan** | Focal point X/Y & zoom terpisah Desktop/Mobile (`#cover-editor`) | Tidak ada focal/zoom; overlay penuh proporsional `4:5` |
| **Integrasi publik** | Hero Full-Bleed Rounded `24px` (tidak diubah) | Picker & overlay bingkai di Capture view |
| **Prefix Storage privat** | `events/{eventId}/cover/{uuid}.{jpg|png|webp}` | `events/{eventId}/frames/{frameId}.png` |

---

## 4. Daftar File yang Diubah / Ditambahkan

| File | Jenis | Ringkasan Perubahan |
|---|---|---|
| [upload.js](../../../digitalk_by_momentalk/js/upload.js) | **Baru** | Helper UMD terpusat tanpa dependency (`DigitalkUpload`): konstanta 10 MB/8000 px, magic bytes, inspeksi header gambar & PNG chunk, validasi Hero/Frame, deteksi alpha piksel, formatter ukuran/rasio, dan `describeUploadError()`. |
| [frames.js](../../../digitalk_by_momentalk/js/frames.js) | Diubah | `validatePngFrameFile()` kini memakai `DigitalkUpload` (memperbaiki bug `&&` MIME/ekstensi), mewajibkan magic bytes PNG asli, struktur PNG, rasio `4:5`, dan piksel transparan nyata. |
| [index.html](../../../digitalk_by_momentalk/index.html) | Diubah | Memuat `/js/upload.js`, menambahkan `#cover-file-meta` dan `#cover-status`, serta menyelaraskan UI `#admin-frames-panel` (pratinjau checkerboard, `#frame-pick-btn`, `#frame-cancel-btn`, `#frame-replace-banner`, `#admin-frame-file-meta`, `#admin-frame-status`, `#admin-frame-error`). Seluruh ID unik (bebas duplikat dengan `#frame-error` di Capture view). |
| [styles.css](../../../digitalk_by_momentalk/styles.css) | Diubah | Menambahkan gaya bersama `.upload-file-meta`, `.upload-status`, serta `.frame-settings`, `.frame-thumb-checker`, `.frame-preview-box`, `.frame-preview-img`, `.frame-row-thumb`, dan `#frame-replace-banner`. Desain Hero publik tidak diubah. |
| [app.js](../../../digitalk_by_momentalk/js/app.js) | Diubah | Integrasi `DigitalkUpload`, `setUploadFeedback()`, mutex `coverBusy`/`frameBusy`, pratinjau-sebelum-simpan & ganti bingkai (`state.frameDraft`), dukungan penyimpanan lokal demo `digitalk-demo-frames`, error koneksi terputus, guard `eventId` lintas `await`, serta penghapusan konfirmasi untuk kedua fitur. |
| [media.ts](../../../supabase/functions/_shared/media.ts) | Diubah | Menambahkan `ALLOWED_FRAME_MIMES`, `MAX_IMAGE_DIMENSION`, `isValidFramePathForEvent(eventId, imagePath, expectedFrameId?)`, `inspectImageHeader()`, dan memperketat `inspectPngFrame()` (`IHDR` wajib chunk pertama, panjang chunk valid, `IEND` wajib ada, valid `colorType`, batas dimensi `<= 8000 px`). |
| [index.ts](../../../supabase/functions/admin-manage/index.ts) | Diubah | Memakai `inspectImageHeader()` di `confirm_cover`, `ALLOWED_FRAME_MIMES` & `isValidFramePathForEvent()` di `create_frame_upload_url`/`confirm_frame`/`delete_frame`, dukungan penggantian bingkai aman via `replace_frame_id` (terikat `event_id` yang sama), serta `ensureEventMutable()` + pembersihan Storage setelah DB delete pada `delete_frame`. |
| [digitalk.test.mjs](../../../tests/digitalk.test.mjs) | Diubah | Menambahkan unit test `Standardized Upload (Hero & Frame)` (termasuk verifikasi bebas ID duplikat di `index.html` dan bebas em dash). Seluruh 24 test lama dipertahankan. |
| [digitalk.spec.js](../../../tests/e2e/digitalk.spec.js) | Diubah | Menambahkan helper PNG biner valid (`zlib.deflateSync`), test `Frame upload standardization (demo lokal)` (mencakup edge case Hero & seluruh aturan Frame), dan test `Multi-event frame isolation`. Seluruh 18 test lama dipertahankan. |

Tidak ada dependency baru, tidak ada perubahan framework, dan **tidak diperlukan migration SQL baru** karena kolom `public.event_frames` existing sudah mencukupi.

---

## 5. Ringkasan Perubahan Frontend & Backend

- **Frontend:**
  - Validasi dilakukan saat pemilihan file (`change`) dan ulang sebelum upload (`click` Simpan), memakai satu sumber logika (`DigitalkUpload` + `validatePngFrameFile`).
  - Memperbaiki bug nyata yang tertangkap Playwright saat pengujian: ID `#frame-error` sempat bertabrakan dengan `#frame-error` di panel Capture publik; seluruh ID feedback bingkai Admin kini memakai prefiks unik `#admin-frame-*` (`#admin-frame-error`, `#admin-frame-status`, `#admin-frame-file-meta`).
  - Pratinjau bingkai menggunakan pola checkerboard agar transparansi terlihat jelas dan tidak berubah menjadi latar putih; seluruh file PNG disimpan dan diunggah mentah tanpa konversi canvas/JPEG.
- **Backend (`admin-manage` & `_shared/media.ts`):**
  - `confirm_cover` menolak file yang rusak/terpotong secara header selain magic bytes dan ukuran `<= 10 MB`.
  - `create_frame_upload_url` & `confirm_frame` menolak non-PNG, memverifikasi `isValidFramePathForEvent(eventId, imagePath, frameId)`, menolak rasio non-`4:5`, menolak tanpa metadata transparansi, dan menghapus file Storage jika validasi atau insert/update DB gagal.
  - Penggantian bingkai (`replace_frame_id`) memperbarui `label` dan `image_path` baris bingkai milik `event_id` yang sama (menjaga referensi `memories.frame_id` tetap utuh) lalu menghapus file lama hanya setelah update DB sukses.
  - `delete_frame` memverifikasi status mutable acara (`ensureEventMutable`) dan membatasi penghapusan hanya pada path yang lolos `isValidFramePathForEvent`.

---

## 6. Keamanan Supabase & Storage

- Bucket **`digitalk-media`** tetap **PRIVATE** (`public = false`); tidak ada pemanggilan `getPublicUrl()`.
- Seluruh path unggah dibuat di server dengan `upsert: false` dan diisolasi ketat per `event_id`:
  - Hero: `events/{eventId}/cover/{uuid}.{jpg|png|webp}`
  - Frame: `events/{eventId}/frames/{frameId}.png`
- Seluruh aksi Admin tetap dijaga `verify_jwt = true` + `requireAdminAal2(req)` + `ensureEventMutable()`.
- Tidak ada perubahan RLS policy, Storage policy, secrets, maupun Production.

---

## 7. Hasil Unit Tests (`node --test tests/digitalk.test.mjs`)

- **Passed:** `25` / `25` (seluruh 24 baseline lulus + 1 test baru `Standardized Upload (Hero & Frame)`)
- **Failed:** `0`
- **Skipped:** `0`
- Catatan minor bawaan: warning kosmetik `[MODULE_TYPELESS_PACKAGE_JSON]` tetap muncul.

Sintaks seluruh file JS yang diubah (`upload.js`, `frames.js`, `app.js`) juga lulus `node --check`.

---

## 8. Hasil Playwright E2E (`npx playwright test --reporter=list`)

Dijalankan terhadap server lokal `http://localhost:3000` dengan safety guard read-only (memblokir Production `<PROD_PROJECT_REF>` dan seluruh mutating Edge Functions):

- **Passed:** `22` / `22` (11 `desktop-chromium` + 11 `mobile-chromium`; seluruh 18 tes baseline tetap lulus + 4 tes baru lulus)
- **Failed:** `0`
- **Skipped:** `0`
- Cakupan verifikasi baru:
  - Hero Image: format palsu (magic bytes), file rusak/terpotong, ukuran `> 10 MB`, info file sebelum simpan, penggantian draf, batal.
  - Bingkai: JPG ditolak, WebP ditolak, JPG disamarkan `.png` ditolak, PNG tanpa transparansi ditolak, PNG rasio `1:1` ditolak, PNG rusak ditolak, PNG `> 10 MB` ditolak, pratinjau checkerboard + info file (`40×50 px (4:5)`, `Transparan valid`) sebelum simpan, responsif `390px`, simpan ke daftar Admin & Capture picker, ganti bingkai (`Simpan pengganti`), hapus dengan `#confirm-dialog`.
  - Isolasi multi-event read-only: `/e/acara-a` hanya memuat `Bingkai Khusus Raka` dan `/e/acara-b` hanya memuat `Bingkai Khusus Bima`.

---

## 9. Temuan yang Belum Selesai & Tindak Lanjut

1. **Deployment Edge Function `admin-manage` terbaru ke Staging (`<STAGING_PROJECT_REF>`) belum dijalankan:**
   - Perubahan lokal pada `supabase/functions/_shared/media.ts` dan `supabase/functions/admin-manage/index.ts` belum dideploy ke remote Staging agar tidak melakukan mutasi remote tanpa persetujuan eksplisit (dan mengingat `supabase/.temp/project-ref` lokal menunjuk ke Production `<PROD_PROJECT_REF>`).
   - Perintah deploy **khusus Staging** (setelah persetujuan):
     ```powershell
     .\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api --yes
     ```
     *(Tanpa `--no-verify-jwt`, sehingga `verify_jwt = true` tetap terjaga.)*
2. **Pengujian upload asli end-to-end dengan akun Admin MFA `aal2` di Staging:**
   - Setelah `admin-manage` versi baru dideploy ke Staging, lakukan uji manual upload, ganti, hapus bingkai PNG 4:5 transparan dan foto Hero untuk dua acara berbeda, serta simulasi putus koneksi saat upload.
3. **Keterbatasan inspeksi piksel alpha PNG di backend Edge Runtime:**
   - Backend `inspectPngFrame` memeriksa metadata transparansi (`colorType 4/6` atau chunk `tRNS`), struktur chunk, dan `IEND` tanpa menambah dependency decoder PNG; oleh karena itu PNG `RGBA` (colorType `6`) yang seluruh pikselnya solid (`alpha = 255`) akan tertolak di frontend (canvas pixel check) tetapi lolos inspeksi header backend jika diunggah langsung melewati frontend. Jika nanti diperlukan validasi piksel di backend, perlu evaluasi decoder PNG ringan (`DecompressionStream('deflate')` + unfilter scanline) tanpa merusak test kompatibilitas header minimal.
4. **Bug lama `Tahap D` (`window.name`)** di alur rekam audio Capture tidak diubah karena di luar cakupan tugas ini; tes reproduksinya tetap lulus.
