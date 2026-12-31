# Laporan Implementasi Lokal: Editor Posisi & Zoom Bingkai Khusus Acara

Tanggal: 23 Desember 2026
Lingkup: **Lokal saja** (tidak ada perubahan database Staging/Production, Edge Function remote, Storage remote, secrets, Vercel, atau Git commit/push).

---

## Ringkasan Eksekutif

Fitur **Posisi dan Zoom** telah berhasil diintegrasikan langsung ke panel **Bingkai Khusus Acara** (`event_frames`) di Dashboard Admin Digitalk by Momentalk menggunakan pola interaksi yang sama dengan Hero Image Editor. Pengaturan `{ position_x, position_y, scale }` tersimpan independen per bingkai, menerapkan validasi PNG transparan `4:5` (maks. 10 MB), dan tersinkronisasi **identik pixel-for-pixel** antara:
1. Pratinjau editor Admin (`#admin-frame-stage`)
2. Thumbnail baris daftar bingkai Admin (`.frame-row-thumb-wrap`)
3. Thumbnail pemilih bingkai Capture (`.frame-thumb`)
4. Overlay kamera/foto live Capture (`#frame-overlay-preview`)
5. Hasil komposit akhir Canvas (`DigitalkFrames.compositeFramedPhoto`)

Foto tamu di belakang bingkai **tidak ikut bergeser** saat pengaturan bingkai diubah.

---

## 1. File yang Dibuat dan Diubah

### File Baru (Lokal)
- `supabase/migrations/20261223000300_event_frame_transform_settings.sql`
  Menambahkan kolom `transform_settings jsonb NOT NULL DEFAULT '{"position_x":50,"position_y":50,"scale":1}'::jsonb` dan constraint `event_frames_transform_settings_object` (`CHECK (jsonb_typeof(transform_settings) = 'object')`) pada `public.event_frames`. **Belum diterapkan ke remote.**
- `docs/EVENT_FRAME_POSITION_EDITOR_REPORT.md` (laporan ini).

### File Diubah (Lokal)
- `digitalk_by_momentalk/index.html`
  Mengganti pratinjau kecil `88×110` di `#admin-frames-panel` menjadi `#admin-frame-editor` dengan stage `4:5` berpola checkerboard, titik indikator posisi `#admin-frame-dot`, tombol `Reset Posisi`, slider `#frame-pos-x`, `#frame-pos-y`, `#frame-zoom`, serta tombol aksi `#upload-frame-btn` / `#frame-cancel-btn`.
- `digitalk_by_momentalk/styles.css`
  Menyamakan aturan positioning centered absolute (`left: 50%; top: 50%; width: 100%; height: 100%; object-fit: contain; transform: translate(-50%, -50%) scale(1); transform-origin: center center`) pada `.frame-thumb img`, `.frame-overlay`, `.frame-transform-img`, dan `.frame-row-thumb-wrap img.frame-row-thumb`, serta menambahkan style `.frame-editor-card`, `.frame-stage` (`touch-action: none; user-select: none;`), `.frame-stage-dot`, dan `.frame-row-thumb-wrap`.
- `digitalk_by_momentalk/js/frames.js`
  Menambahkan dan mengekspor `DEFAULT_FRAME_TRANSFORM`, `normalizeFrameTransform(raw)`, `applyFrameTransformStyle(imgEl, rawTransform)`, dan menerapkan transform yang sama persis di `compositeFramedPhoto(sourceEl, frameImageUrl, options)`.
- `digitalk_by_momentalk/js/app.js`
  Menghubungkan `state.frameDraft` (termasuk `editFrameId` untuk edit posisi tanpa unggah ulang PNG), normalisasi `transform_settings` pada mode demo maupun online, drag pointer pada `#admin-frame-stage`, listener slider & `Reset Posisi`, tombol `Atur posisi` (`data-edit-frame`) di daftar bingkai Admin, integrasi `applyFrameTransformStyle` pada seluruh thumbnail/overlay Capture & Admin, serta pengiriman `frameTransform` ke `compositeFramedPhoto`.
- `supabase/functions/_shared/media.ts`
  Menambahkan `FrameTransformSettings`, `DEFAULT_FRAME_TRANSFORM`, `parseFrameTransformSettings(raw, base)`, dan `extractFrameTransform(raw)`. **Belum dideploy.**
- `supabase/functions/admin-manage/index.ts`
  `list_frames` memilih dan mengembalikan `transform_settings` ternormalisasi; `confirm_frame` memvalidasi dan menyimpan `transform_settings` pada insert maupun replace; menambahkan action `update_frame_settings` (terproteksi `requireAdminAal2(req)` dan `ensureEventMutable`). **Belum dideploy.**
- `supabase/functions/get-public-gallery/index.ts`
  Memilih dan mengembalikan `transform_settings` ternormalisasi untuk setiap item pada `frames[]`. **Belum dideploy.**
- `tests/digitalk.test.mjs`
  Menambah 1 unit test komprehensif (`Event Frame Position & Zoom Editor`). Total: **27 unit tests**.
- `tests/e2e/digitalk.spec.js`
  Menambah 2 E2E tests baru (`Event Frame Position & Zoom Editor` dan `Multi-event frame transform isolation`) yang dijalankan pada `desktop-chromium` dan `mobile-chromium` (+4 skenario test). Total: **28 Playwright E2E tests**.

---

## 2. Desain Editor Baru

Terintegrasi langsung di dalam panel **Bingkai khusus acara** (`#admin-frames-panel`) tanpa menambah halaman baru:
- Input **Nama bingkai** (`#frame-label-input`).
- Area pilih **File bingkai PNG transparan** (`#frame-pick-btn`, validasi magic bytes, struktur PNG, transparansi, rasio `4:5`, maks. 10 MB).
- Kartu editor **Pratinjau Bingkai (4:5)** (`#admin-frame-editor`) mengikuti gaya visual `#cover-editor`:
  - Tombol **Reset Posisi** (`#frame-reset-btn`) di sudut kanan atas.
  - Stage pratinjau `4:5` (`min(100%, 280px)`) di atas checkerboard CSS (`.frame-thumb-checker`) agar transparansi alpha terlihat jelas tanpa mengubah gambar asli.
  - Tiga kontrol slider di bawah pratinjau: **Fokus horizontal**, **Fokus vertikal**, dan **Zoom / crop**.
  - Tombol dinamis: **Simpan bingkai** (bingkai baru), **Simpan pengganti** (ganti file PNG), atau **Simpan posisi** (edit posisi bingkai yang sudah ada tanpa upload ulang file).
- Daftar bingkai di bawah editor menampilkan thumbnail checkerboard yang sudah menerapkan transformasi, ringkasan posisi (`26% / 47% · 1.20x`), tombol **Atur posisi**, **Ganti**, dan **Hapus bingkai** (untuk bingkai non-demo).

---

## 3. Cara Kerja Horizontal, Vertikal, dan Zoom

Seluruh kontrol bekerja independen dan memperbarui pratinjau secara real-time tanpa reload:

| Kontrol | ID Elemen | Rentang | Step | Default | Format Tampilan |
|---|---|---|---|---|---|
| Fokus horizontal | `#frame-pos-x` | `0` sampai `100` | `1` | `50` | `50%` |
| Fokus vertikal | `#frame-pos-y` | `0` sampai `100` | `1` | `50` | `50%` |
| Zoom / crop | `#frame-zoom` | `0.5` sampai `3` | `0.05` | `1` | `1.00x` |

Nilai dinormalisasi oleh `normalizeFrameTransform()` (frontend) dan `parseFrameTransformSettings()` (backend) agar selalu aman dan konsisten:
- `position_x`: `0..100` (titik pusat horizontal relatif terhadap wadah `4:5`).
- `position_y`: `0..100` (titik pusat vertikal relatif terhadap wadah `4:5`).
- `scale`: `0.5..3` (pembesaran proporsional tanpa distorsi; rasio gambar asli tetap dipertahankan).
- **Reset Posisi** mengembalikan nilai aktif ke `{ position_x: 50, position_y: 50, scale: 1 }`.
- Saat tidak ada pratinjau gambar atau selama `state.frameBusy === true`, seluruh slider, tombol reset, dan drag otomatis dinonaktifkan.

---

## 4. Mekanisme Drag pada Preview

Drag diimplementasikan menggunakan **Pointer Events** pada `#admin-frame-stage`:
- Mendukung mouse dan sentuhan layar (mobile) melalui `pointerdown`, `pointermove`, `pointerup`, `pointercancel`, dan `setPointerCapture`.
- CSS `.frame-stage` menerapkan `touch-action: none` dan `user-select: none`, sementara `pointerdown` memanggil `ev.preventDefault()` agar halaman tidak ikut bergulir atau memicu drag gambar bawaan browser.
- Posisi pointer dipetakan langsung ke persentase `[0..100]` relatif terhadap `getBoundingClientRect()`, memperbarui `#frame-pos-x`, `#frame-pos-y`, titik indikator `#admin-frame-dot`, dan posisi bingkai secara real-time.

---

## 5. Struktur Penyimpanan Pengaturan

- **Database (migration lokal, belum dipush):** kolom `transform_settings jsonb NOT NULL DEFAULT '{"position_x":50,"position_y":50,"scale":1}'::jsonb` pada `public.event_frames`:
  ```json
  {
    "position_x": 26,
    "position_y": 47,
    "scale": 1.2
  }
  ```
- **Mode Demo lokal:** tersimpan per bingkai di `localStorage['digitalk-demo-frames']` dengan key `transform_settings`.
- **Mode Online (kontrak siap pakai):**
  - `list_frames` & `get-public-gallery` mengembalikan `transform_settings` ternormalisasi per bingkai.
  - `confirm_frame` menerima dan memvalidasi `transform_settings` saat tambah/ganti bingkai.
  - `update_frame_settings` memperbarui `transform_settings` (dan opsional `label`) untuk satu `frame_id` dalam `event_id` tertentu tanpa perlu unggah ulang PNG, tetap dilindungi `requireAdminAal2(req)` dan `ensureEventMutable`.
- **Isolasi & kompatibilitas:**
  - Setiap record `event_frames` memiliki `transform_settings` sendiri; bingkai lain dalam event yang sama maupun event berbeda tidak saling memengaruhi.
  - Bingkai lama tanpa konfigurasi otomatis fallback ke `{ position_x: 50, position_y: 50, scale: 1 }`.
  - Kolom `cover_settings` (Hero Image) dan kebijakan private `digitalk-media` tidak diubah.

---

## 6. Integrasi dengan Capture Tamu

Formula transformasi disatukan antara CSS dan Canvas 2D sehingga hasil komposit akhir cocok dengan pratinjau Admin dan overlay Capture:

- **CSS (`applyFrameTransformStyle`):**
  ```css
  left: <position_x>%;
  top: <position_y>%;
  width: 100%;
  height: 100%;
  object-fit: contain;
  transform: translate(-50%, -50%) scale(<scale>);
  transform-origin: center center;
  ```
- **Canvas (`compositeFramedPhoto`):**
  ```js
  const fx = (frameTransform.position_x / 100) * targetW;
  const fy = (frameTransform.position_y / 100) * targetH;
  ctx.save();
  ctx.translate(fx, fy);
  ctx.scale(frameTransform.scale, frameTransform.scale);
  ctx.drawImage(frameImg, -targetW / 2, -targetH / 2, targetW, targetH);
  ctx.restore();
  ```

Verifikasi aktual pada halaman Capture (`COMPOSITE_CHECK` dari Chromium lokal):
- `overlayLeft`: `"26%"`
- `overlayTop`: `"47%"`
- `overlayTransform`: `"translate(-50%, -50%) scale(1.2)"`
- `photoTransform`: `""` (foto tamu tidak bergeser)
- `outWidth × outHeight`: `400×500` (rasio `4:5` terjaga), output JPEG `10304` byte.

Transparansi PNG tetap utuh sepanjang pratinjau dan proses compositing sebelum diekspor ke JPEG akhir untuk upload tamu. Checkerboard hanya berupa background CSS preview.

---

## 7. Pengujian dan Hasilnya

| Pengujian | Status | Keterangan |
|---|---|---|
| Syntax check `frames.js` & `app.js` (`node --check`) | PASS | Exit code 0, tanpa error sintaks. |
| Unit tests (`node --test tests/digitalk.test.mjs`) | PASS | **27/27 pass** (termasuk test baru `Event Frame Position & Zoom Editor`, validasi upload PNG/Hero, isolasi path, migration contract, zero duplicate ID, zero em dash). |
| Playwright full suite (`npx playwright test --reporter=list`) | PASS* | Run penuh pertama: **27/28 pass** (seluruh 26 test regresi + desktop E2E baru pass; 1 test mobile baru gagal karena smooth-scroll saat drag sebelum `boundingBox()`). Setelah perbaikan `scrollIntoView({ behavior: 'instant', block: 'center' })` pada test, run ulang `Event Frame Position & Zoom Editor` lulus **2/2 pass** (desktop `9.9s`, mobile `8.2s`). |
| Upload PNG baru + preview real-time | PASS | Diverifikasi E2E desktop & mobile. |
| Atur horizontal (`26%`), vertikal (`47%`), zoom (`1.20x`) | PASS | Label dan CSS `left/top/transform` cocok tepat. |
| Drag bingkai langsung di preview | PASS | Pointer drag desktop & mobile memperbarui nilai slider & preview. |
| Reset Posisi | PASS | Mengembalikan ke `50%`, `50%`, `1.00x`. |
| Simpan & reload halaman | PASS | Tersimpan di `localStorage['digitalk-demo-frames']` dan bertahan setelah `page.reload()`. |
| Edit posisi tanpa unggah ulang PNG (`Atur posisi`) | PASS | Tombol berubah menjadi `Simpan posisi`, mengubah bingkai A ke `30% / 45% · 1.15x`. |
| Dua bingkai berbeda dalam satu event | PASS | Mengubah bingkai A tidak mengubah bingkai B (`70% / 35% · 0.85x`). |
| Dua event berbeda (`/e/acara-a` vs `/e/acara-b`) | PASS | Mocked read-only `get-public-gallery`: `26%, 47%, 1.2x` terisolasi dari `72%, 60%, 0.9x`. |
| Capture live overlay & komposit Canvas | PASS | Overlay cocok exact, `photoTransform` kosong, output `400×500` sesuai visual screenshot. |
| Responsif mobile `390×844` tanpa horizontal overflow | PASS | `scrollWidth <= innerWidth + 1` terverifikasi. |
| Eksekusi online end-to-end dengan Supabase Staging | NOT VERIFIED | Sesuai batasan keamanan, migration & Edge Functions belum diterapkan ke Staging. |
| Validasi touch gesture fisik pada perangkat HP asli | NOT VERIFIED | Diuji menggunakan `mobile-chromium` (`390×844`) dengan Pointer Events, belum diuji langsung di HP fisik. |

---

## 8. Screenshot Form Editor Sebelum dan Sesudah

- **Sebelum perubahan (Desktop Admin):** [before-admin-frames.png](<LOCAL_ARTIFACT>/event-frame-shots/before-admin-frames.png)
- **Sesudah perubahan (Desktop Admin, posisi `26% / 47% · 1.20x`):** [after-admin-frames-desktop.png](<LOCAL_ARTIFACT>/event-frame-shots/after-admin-frames-desktop.png)
- **Sesudah perubahan (Mobile `390×844` Admin, posisi `26% / 47% · 1.20x`):** [after-admin-frames-mobile.png](<LOCAL_ARTIFACT>/event-frame-shots/after-admin-frames-mobile.png)

---

## 9. Screenshot Hasil Capture

- **Halaman Capture (live overlay di atas foto tamu):** [after-capture-overlay.png](<LOCAL_ARTIFACT>/event-frame-shots/after-capture-overlay.png)
- **Output akhir Canvas (`compositeFramedPhoto`, `400×500` JPEG):** [after-composited-output.jpg](<LOCAL_ARTIFACT>/event-frame-shots/after-composited-output.jpg)

---

## 10. Daftar Kekurangan / Risiko yang Belum Terselesaikan

1. **Belum terintegrasi ke Staging (NOT VERIFIED secara online):** Migration `20261223000300_event_frame_transform_settings.sql` dan perubahan pada `admin-manage`, `get-public-gallery`, serta `_shared/media.ts` masih lokal. Jika frontend baru diarahkan ke Staging sebelum backend dideploy, action `update_frame_settings` akan ditolak dan `transform_settings` tidak tersimpan ke DB.
2. **Bundled local changes di Edge Functions:** Source code lokal `admin-manage`, `get-public-gallery`, dan `_shared/media.ts` saat ini memuat **dua** perubahan yang belum dideploy: (a) penghapusan fitur Hero Frame Overlay sebelumnya, dan (b) penambahan `transform_settings` Bingkai Khusus Acara. Deployment Staging nanti akan membawa kedua perubahan tersebut sekaligus.
3. **Skala kecil (`scale < 1.00x`) menampilkan tepi transparan:** Karena `compositeFramedPhoto` mengisi latar Canvas dengan `#f7f1e8` lalu menggambar foto tamu `cover` penuh sebelum bingkai, bingkai yang diperkecil (`0.50x–0.95x`) akan tampak sedikit menjorok ke dalam foto tamu. Ini memang sesuai desain agar foto tamu tetap penuh dan tidak terpotong background kotak-kotak.
4. **Input `file` & batasan `localStorage` di mode demo:** Di mode demo lokal, jika pengguna mengedit `transform_settings` pada bingkai demo bawaan, seluruh 4 bingkai demo diserialisasi sebagai data URL PNG ke `localStorage['digitalk-demo-frames']`. Pengelolaan produksi tetap menggunakan Storage privat Supabase (`digitalk-media`).
5. **Pengujian touch pada HP fisik belum dilakukan:** Pointer Events + `touch-action: none` sudah diverifikasi di `mobile-chromium` dan sesuai standar W3C, tetapi disarankan diuji sekali di perangkat Safari iOS / Chrome Android asli setelah Staging siap.

---

## 11. Rekomendasi Deployment Staging (Jangan Dijalankan Tanpa Persetujuan)

Target wajib eksplisit **Staging (`<STAGING_PROJECT_REF>`)**. **DILARANG** menyentuh Production (`<PROD_PROJECT_REF>`).

Urutan deployment yang direkomendasikan setelah Anda menyetujui:
1. **Dry-run migration** ke Staging:
   ```powershell
   .\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --dry-run
   ```
   Pastikan hanya `20261223000300_event_frame_transform_settings.sql` yang pending.
2. **Apply migration** (setelah dry-run diverifikasi):
   ```powershell
   .\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --yes
   ```
3. **Deploy Edge Functions** (wajib tanpa `--no-verify-jwt` untuk `admin-manage` agar `verify_jwt = true` dan `requireAdminAal2(req)` tetap terjaga):
   ```powershell
   .\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api --yes
   .\node_modules\.bin\supabase.cmd functions deploy get-public-gallery --remote=<STAGING_PROJECT_REF> --use-api --yes
   ```
4. **Verifikasi online Staging** (admin AAL2 login → unggah PNG `4:5` → atur posisi/zoom → simpan → reload → `update_frame_settings` tanpa unggah ulang → cek halaman Capture & hasil submit).
5. **Deployment Frontend / Vercel** dilakukan terpisah hanya setelah verifikasi Staging selesai.
