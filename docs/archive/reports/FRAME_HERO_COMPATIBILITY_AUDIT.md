# Audit Final Kompatibilitas Frame dengan Hero Image — Digitalk by Momentalk

Tanggal: 2026-12-23
Mode: **READ-ONLY AUDIT** (tidak ada perubahan source code, migration, deploy Edge Function, database, Storage, secrets, Vercel, maupun Git).
Target Backend: **Supabase Staging (`<STAGING_PROJECT_REF>`)** saja (Production `<PROD_PROJECT_REF>` **tidak disentuh**).

---

## 1. Ringkasan Hasil Audit

| Area Pemeriksaan | Status | Ringkasan Bukti |
|---|---|---|
| **Frame PNG sebagai overlay di atas Hero Image (`#view-home .hero`)** | **FAIL** | **Fitur belum diimplementasikan.** `event_frames` saat ini hanya terhubung ke halaman **Capture / Photobooth tamu** (`#view-capture`), bukan ke Hero Image publik (`#view-home .hero`). Tidak ada elemen overlay frame di HTML Hero, tidak ada kolom `hero_frame_id` / `cover_frame_path` di `public.events`, dan tidak ada pratinjau frame di `#cover-editor`. |
| **Proporsi foto Hero Image (`#hero-cover-img`) tanpa distorsi** | **PASS** | Menggunakan `object-fit: cover` (`width: 100%; height: 100%`) di ketiga ukuran layar (`390×844`, `768×1024`, `1440×900`) dan ketiga rasio (`2:3`, `1:1`, `16:9`). Tidak ada peregangan gambar; pemotongan alami sesuai rasio kontainer. |
| **Focal point & zoom Hero Image** | **PASS** | `--cover-dx/dy/dz` (desktop) dan `--cover-mx/my/mz` (mobile) hanya diterapkan pada `#hero-cover-img`, bukan pada kontainer `#hero-photo-frame` (`frameTransform: "none"` pada desktop & mobile). Terpisah rapi jika nanti layer frame ditambahkan sebagai sibling. |
| **Kompatibilitas rasio Frame `4:5` terhadap kontainer Hero** | **FAIL** | Kontainer `#hero-photo-frame` berubah rasio drastis lintas layar: Mobile **`0.504:1`**, Tablet **`1.000:1`**, Desktop **`1.696:1`**. Frame tunggal `4:5` (`0.80:1`) tidak dapat menutupi Hero desktop (`1.696:1`) tanpa pemotongan ~53% (`cover`), ruang kosong ~53% (`contain`), atau distorsi >2× (`fill`). |
| **Padding `.hero.has-photo .hero-copy` pada Tablet (`561px–900px`)** | **FAIL** | **Bug CSS nyata tertangkap audit visual:** `styles.css:1914` memakai `var(--space-7)` yang **tidak terdefinisi** di `:root`, sehingga seluruh deklarasi `padding` shorthand menjadi tidak valid dan dikomputasi menjadi `0px` pada semua sisi di lebar tablet `768×1024`. |
| **Overlay Frame `4:5` pada halaman Capture (`#view-capture`)** | **PASS** | `#capture-stage` mengunci rasio `4:5` (`0.80:1`); `#raw-photo-preview` (`object-fit: cover`) dan `#frame-overlay-preview` (`object-fit: contain`) sejajar sempurna di mobile (`314×393`), tablet (`398×498`), dan desktop (`398×498`). |
| **Aset PNG Frame di repositori & Staging** | **NOT VERIFIED** | Tidak ada file asset bingkai statis di repo (hanya `logo-momentalk.png` dan `wedding-couple-illustration.png`). Di Staging `public.event_frames` berisi **`0` baris** (`frame_objects: 0`). |
| **Backend Staging, RLS, & Bucket Private** | **PASS** | Bucket `digitalk-media` berstatus `public = false` (`10485760` bytes); seluruh policy `events`, `event_frames`, dan `memories` terkunci `authenticated` + `RESTRICTIVE require aal2`; `anon` tanpa akses langsung. |
| **Sinkronisasi `admin-manage` lokal vs Staging** | **FAIL** | `admin-manage` di Staging masih **v2** (hash `b6a2322ef699...`), tertinggal dari perbaikan lokal (`isValidFramePathForEvent`, `ALLOWED_FRAME_MIMES`, `inspectImageHeader`, `replace_frame_id`, `delete_frame` mutable check). |
| **Efek gerakan visual ringan CSS (slow zoom / parallax / soft light)** | **NOT APPLICABLE** | Belum diterapkan pada Hero saat ini (sesuai `DESIGN.md` dial `MOTION 1`); tidak ada AI image-to-video maupun upload video. |

---

## 2. Daftar File Frontend yang Diperiksa

| File | Baris Kunci yang Diperiksa | Peran Terkait Hero & Frame |
|---|---|---|
| [index.html](../../../digitalk_by_momentalk/index.html) | `51-55` (`#hero-art`, `#hero-photo-frame`, `#hero-cover-img`, `#hero-fallback-img`), `124-129` (`#capture-stage`, `#frame-overlay-preview`), `345-432` (`#cover-editor`), `436-475` (`#admin-frames-panel`) | Hero tidak memiliki elemen `<img>` untuk Frame PNG; overlay frame hanya ada di `#view-capture`. |
| [styles.css](../../../digitalk_by_momentalk/styles.css) | `25-39` (`:root` spacing tokens tanpa `--space-7`), `317-509` (`.hero`, `.hero.has-photo`, `.hero-copy`, `.hero-art`, `.hero-photo-frame`, `.hero-cover-photo`), `891-927` (`.capture-stage`, `.frame-overlay`), `1870-2000` (responsive `@media max-width: 900px` & `560px`) | Mengatur Hero full-bleed rounded `24px`, focal vars `--cover-dx/dy/dz` & `--cover-mx/my/mz`, dan overlay Capture `4:5`. Ditemukan bug `var(--space-7)` di baris `1914`. |
| [app.js](../../../digitalk_by_momentalk/js/app.js) | `18-52` (`normalizeCoverSettings`), `410-480` (`refreshPublicData`), `517-562` (`applyHeroCover`), `568-780` (`renderCoverEditorUI`, `applyEventHeader`), `835-935` (`getSelectedFrame`, `updateFrameOverlay`, `renderFramePicker`), `1640-2560` (Admin cover & frame handlers) | `applyHeroCover()` hanya menerapkan `cover_image_url` dan `cover_settings`. `state.frames` hanya dipakai oleh `renderFramePicker()` dan `updateFrameOverlay()` pada `#view-capture`. |
| [upload.js](../../../digitalk_by_momentalk/js/upload.js) | Seluruh modul `DigitalkUpload` | Validasi terpadu Hero (`JPG/PNG/WebP`, maks. 10 MB, header check) dan Frame (`PNG` asli, chunk `IHDR`/`IEND`, transparansi metadata, rasio `4:5`). |
| [frames.js](../../../digitalk_by_momentalk/js/frames.js) | `buildDemoFrames`, `validatePngFrameFile`, `compositeFramedPhoto` | Demo frames dihasilkan dinamis `800×1000` (`4:5`) dengan area tengah transparan dan badge bawah `728×139` pada `y=825`. |

---

## 3. Daftar Asset Frame & Gambar di Repositori

Hasil inspeksi biner seluruh file gambar di `digitalk_by_momentalk/assets/` (tidak ada asset lain di luar `node_modules` / `test-results`):

| File | Format | Ukuran | Dimensi | Aspect Ratio | Bit Depth / Color Type | Transparansi Alpha | Cocok sebagai Frame `4:5`? |
|---|---|---|---|---|---|---|---|
| [logo-momentalk.png](../../../digitalk_by_momentalk/assets/logo-momentalk.png) | PNG | `49.130` B | `640 × 640` px | `1.0000:1` | 8-bit, colorType `6` (RGBA) | Ya | **Tidak** (logo merek, rasio `1:1`) |
| [wedding-couple-illustration.png](../../../digitalk_by_momentalk/assets/wedding-couple-illustration.png) | PNG | `1.637.490` B | `1295 × 1215` px | `1.0658:1` | 8-bit, colorType `6` (RGBA) | Ya | **Tidak** (ilustrasi fallback Hero, rasio `1.07:1`) |

- **Asset PNG bingkai statis di repositori:** **0 file** (tidak tersedia).
- **Demo frame runtime (`buildDemoFrames`):** `800 × 1000` px (`0.80:1`, `4:5`), PNG transparan dengan bingkai tepi `26px`, garis dalam `3px`, dan kotak nama/tanggal `728 × 139` px di `y=825..964`.
- **Risiko jika `buildDemoFrames` / bingkai `4:5` diletakkan di atas Hero:** badge bawah (`y=825..964`, `13.9%` bawah bingkai) akan bertabrakan dengan `.hero-copy` (judul `The Wedding of ...`, tombol pill, dan `.hero-note`) yang duduk di bagian bawah Hero!

---

## 4. Hasil Pemeriksaan Backend & Supabase Staging (`<STAGING_PROJECT_REF>`)

### A. Migration & Skema Tabel (Read-Only Query)
- **8 migration** tercatat tersinkron di Staging (termasuk `20261223000100_hero_cover_focal_settings.sql`).
- Kolom `public.events` (18 kolom): `id`, `slug`, `couple_names`, `event_date`, `welcome_message`, `status`, `cover_image_path`, `created_at`, `updated_at`, `completed_at`, `purge_at`, `purged_at`, `cover_desktop_x`, `cover_desktop_y`, `cover_desktop_zoom`, `cover_mobile_x`, `cover_mobile_y`, `cover_mobile_zoom`.
  - **Temuan:** tidak ada kolom penghubung Hero ke Frame (seperti `hero_frame_id`, `cover_frame_path`, atau `hero_frame_desktop_path`).
- Kolom `public.event_frames` (7 kolom): `id`, `event_id`, `label`, `image_path`, `sort_order`, `is_active`, `created_at`.
  - **Temuan:** tidak ada kolom penanda fungsi (`usage`: `'capture' | 'hero'`), varian rasio (`desktop`/`mobile`), atau pengaturan posisi/inset frame.

### B. Data & Storage Bucket (Read-Only Query)
- `storage.buckets` (`digitalk-media`): `public = false`, `file_size_limit = 10485760` (10 MB), `allowed_mime_types`: `image/jpeg`, `image/png`, `image/webp`, `audio/webm`, `audio/mp4`, `audio/mpeg`, `audio/ogg`.
- Data Staging saat ini (agregat hitung saja, tanpa PII):
  - `events_count = 1`, `events_with_cover = 1`
  - `total_frames = 0`, `active_frames = 0`
  - `storage.objects`: `cover_objects = 1`, `frame_objects = 0`, `submission_objects = 1`.

### C. Edge Functions & Otorisasi
- `admin-manage`: remote Staging **`ACTIVE` v2** (`verify_jwt: true`, `ezbr_sha256: b6a2322ef699...`) — **belum sinkron** dengan perubahan lokal terbaru. Guard runtime `requireAdminAal2(req)` aktif.
- `get-public-gallery`: remote Staging **`ACTIVE` v2** (`verify_jwt: false`, `ezbr_sha256: 2202c45addc4...`) — sudah menandatangani `cover_image_path` (TTL 180 detik) dan mengembalikan `cover_settings` serta array `frames` (tanpa menandakan frame mana untuk Hero).
- RLS (`pg_policies`): `events`, `event_frames`, dan `memories` seluruhnya tanpa policy `anon`, dibatasi `TO authenticated` + `RESTRICTIVE` `require aal2 for ...`. Tidak ada policy akses langsung `storage.objects` untuk publik.

---

## 5. Hasil Pengujian Visual (Read-Only Playwright Chromium)

Dijalankan terhadap `http://localhost:3000/e/audit-preview` (read-only mocked `get-public-gallery`, tanpa menyentuh Production maupun mutating Edge Functions).

### A. Hero Image pada 3 Ukuran Layar × 3 Rasio Foto

| Viewport | Rasio Foto | `#hero-photo-frame` (px) | Rasio Kontainer | `scrollWidth` | `object-fit` | `object-position` | Overlay Frame di Hero? | Status |
|---|---|---|---|---|---|---|---|---|
| Mobile `390×844` | Portrait `800×1200` (`0.67`) | `356 × 707` | `0.504:1` | `390` | `cover` | `50% 22%` | **`0`** | **FAIL** (tanpa frame overlay) |
| Mobile `390×844` | Square `1000×1000` (`1.00`) | `356 × 707` | `0.504:1` | `390` | `cover` | `50% 22%` | **`0`** | **FAIL** (tanpa frame overlay) |
| Mobile `390×844` | Landscape `1600×900` (`1.78`) | `356 × 707` | `0.504:1` | `390` | `cover` | `50% 22%` | **`0`** | **FAIL** (tanpa frame overlay) |
| Tablet `768×1024` | Portrait `800×1200` (`0.67`) | `718 × 718` | `1.000:1` | `768` | `cover` | `50% 22%` | **`0`** | **FAIL** (tanpa frame + **padding `0px` bug**) |
| Tablet `768×1024` | Square `1000×1000` (`1.00`) | `718 × 718` | `1.000:1` | `768` | `cover` | `50% 22%` | **`0`** | **FAIL** (tanpa frame + **padding `0px` bug**) |
| Tablet `768×1024` | Landscape `1600×900` (`1.78`) | `718 × 718` | `1.000:1` | `768` | `cover` | `50% 22%` | **`0`** | **FAIL** (tanpa frame + **padding `0px` bug**) |
| Desktop `1440×900` | Portrait `800×1200` (`0.67`) | `1150 × 678` | `1.696:1` | `1440` | `cover` | `50% 22%` | **`0`** | **FAIL** (tanpa frame overlay) |
| Desktop `1440×900` | Square `1000×1000` (`1.00`) | `1150 × 678` | `1.696:1` | `1440` | `cover` | `50% 22%` | **`0`** | **FAIL** (tanpa frame overlay) |
| Desktop `1440×900` | Landscape `1600×900` (`1.78`) | `1150 × 678` | `1.696:1` | `1440` | `cover` | `50% 22%` | **`0`** | **FAIL** (tanpa frame overlay) |

### B. Uji Penggantian Focal Point & Zoom Independen
- Desktop (`1440×900`, `dx=25, dy=10, dz=1.5`):
  - `#hero-photo-frame`: `transform: none`
  - `#hero-cover-img`: `object-position: 25% 10%`, `transform: matrix(1.5, 0, 0, 1.5, 0, 0)`, `transform-origin: 287.5px 67.8px`
- Mobile (`390×844`, `mx=75, my=15, mz=1.3`):
  - `#hero-photo-frame`: `transform: none`
  - `#hero-cover-img`: `object-position: 75% 15%`, `transform: matrix(1.3, 0, 0, 1.3, 0, 0)`, `transform-origin: 267px 106.043px`
- **Kesimpulan:** transformasi focal point/zoom terisolasi hanya pada `#hero-cover-img` (**PASS**).

### C. Uji Overlay Frame `4:5` pada Halaman Capture (`#view-capture`)
- Mobile `390×844`: stage `316×395` (`0.80`), raw `314×393` (`0.799`), overlay `314×393` (`0.799`) → **PASS**.
- Tablet `768×1024`: stage `400×500` (`0.80`), raw `398×498` (`0.799`), overlay `398×498` (`0.799`) → **PASS**.
- Desktop `1440×900`: stage `400×500` (`0.80`), raw `398×498` (`0.799`), overlay `398×498` (`0.799`) → **PASS**.

### D. Bukti Tangkapan Layar (direktori scratch audit)
- Mobile Hero Landscape: `hero-mobile-390x844-landscape.png` (foto ter-crop kiri/kanan karena rasio `1.78` ke `0.504`, tanpa frame overlay, tanpa overflow).
- Mobile Hero Portrait: `hero-mobile-390x844-portrait.png` (proporsional, tanpa frame overlay; catatan: tinggi header + hero `~889px` sedikit melewati fold `844px`, bukan terpotong `overflow: hidden`).
- Tablet Hero Portrait: `hero-tablet-768x1024-portrait.png` (membuktikan bug nyata teks `.hero-copy` menempel ke tepi kiri `0px` akibat `var(--space-7)` undefined).
- Desktop Hero Portrait & Landscape: `hero-desktop-1440x900-portrait.png`, `hero-desktop-1440x900-landscape.png` (scrim terbaca baik, proporsi foto terjaga, tanpa frame overlay).
- Capture View Desktop & Mobile: `capture-desktop-1440x900.png`, `capture-mobile-390x844.png` (overlay frame `4:5` sejajar presisi di atas foto).

---

## 6. Daftar Masalah yang Ditemukan

1. **[HIGH — Architectural Gap]** **Frame PNG belum terintegrasi ke Hero Image publik maupun `#cover-editor`.** Sistem saat ini memperlakukan `event_frames` eksklusif sebagai overlay Capture/Photobooth `4:5`, bukan overlay Hero.
2. **[HIGH — Aspect Ratio Conflict]** **Rasio Frame tunggal `4:5` tidak kompatibel dengan Hero responsif full-bleed.** Hero berubah dari `0.504:1` (mobile) → `1.000:1` (tablet) → `1.696:1` (desktop). Satu PNG `4:5` pasti terpotong parah di desktop (`cover`), tidak penuh (`contain`), atau melar (`fill`).
3. **[HIGH — Text Overlap Risk]** **Area visual frame `4:5` bagian bawah bertabrakan dengan `.hero-copy`.** Pada desain full-bleed Hero saat ini, teks judul, tombol pill, dan catatan berada di sisi bawah (`y ≈ 60%–95%`), sama seperti zona teks/badge frame photobooth (`y = 82.5%–96.4%`).
4. **[MEDIUM — Real CSS Bug]** **`var(--space-7)` tidak terdefinisi pada `styles.css:1914`.** Menyebabkan `.hero.has-photo .hero-copy` pada breakpoint tablet (`561px–900px`) kehilangan seluruh padding (`0px` pada semua sisi).
5. **[MEDIUM — Deployment Drift]** **`admin-manage` Staging masih v2.** Perubahan standarisasi upload bingkai dan hero (`isValidFramePathForEvent`, `inspectImageHeader`, `replace_frame_id`, dll.) baru ada di lokal.
6. **[LOW — Empty Staging Test Data]** **Staging belum memiliki frame PNG nyata (`total_frames = 0`).** Pengujian end-to-end dengan PNG bingkai sungguhan belum pernah dilakukan di Staging.

---

## 7. File dan Bagian Kode yang Perlu Diperbaiki

1. **[styles.css](../../../digitalk_by_momentalk/styles.css#L1912-L1915)** (wajib, bug nyata):
   - Ganti `var(--space-7)` (undefined) menjadi token valid, misalnya `var(--space-8)` (`32px`) atau definisikan `--space-7: 28px` di `:root` baris `25-39`.
2. **Jika memang diinginkan Frame PNG tampil di atas Hero Image (membutuhkan keputusan desain/arsitektur):**
   - **Database (migration baru khusus Staging):** tambahkan referensi terpisah agar tidak mencampur bingkai Capture `4:5` dengan bingkai Hero (mis. `hero_frame_desktop_path`, `hero_frame_mobile_path` atau tabel/kolom `hero_frame_id` + `usage = 'hero' | 'capture'` pada `event_frames`).
   - **[index.html](../../../digitalk_by_momentalk/index.html#L51-L55):** tambahkan elemen `<img id="hero-frame-overlay" class="hero-frame-overlay hidden" alt="">` sebagai **sibling** di luar `#hero-cover-img` (dengan `pointer-events: none`) agar focal point/zoom foto tidak menggeser bingkai.
   - **[styles.css](../../../digitalk_by_momentalk/styles.css#L475-L496):** atur layer z-index (`#hero-cover-img` → `#hero-frame-overlay` → scrim `::after` atau di atas scrim tergantung kebutuhan kontras → `.hero-copy`), serta pilih strategi responsif:
     - **Opsi A (Direkomendasikan untuk full-bleed Hero):** sediakan **2 aset PNG transparan** terpisah untuk Hero (Desktop `16:9` / `1.7:1` dan Mobile `9:16` / `4:5`) atau **bingkai CSS responsif** (border/ornamen sudut SVG/PNG terpisah 4 sudut) sehingga tidak pernah terpotong atau melar.
     - **Opsi B (Paling sederhana, tetap `4:5`):** tampilkan kartu foto berbingkai `4:5` (bukan full-bleed) di sisi kanan/atas Hero sehingga rasio kontainer selalu `4:5` dan sama persis dengan PNG bingkai. *(Mengubah desain Hero Full-Bleed yang sudah disetujui, jadi butuh persetujuan user.)*
   - **[app.js](../../../digitalk_by_momentalk/js/app.js#L517-L562)** & `#cover-editor`: render `#hero-frame-overlay` di Beranda maupun di pratinjau desktop/mobile Admin.
   - **[admin-manage/index.ts](../../../supabase/functions/admin-manage/index.ts)** & **[get-public-gallery/index.ts](../../../supabase/functions/get-public-gallery/index.ts):** validasi path/rasio Hero frame dan tanda tangani URL-nya sebagai signed URL bertempo pendek (`180` detik).

---

## 8. Daftar Edge Function yang Perlu Diperbarui

- **Untuk standarisasi upload existing (Hero & Frame Capture terpisah):**
  - Hanya **`admin-manage`** yang perlu dideploy ulang ke Staging (`<STAGING_PROJECT_REF>`) dengan `verify_jwt = true` (tanpa `--no-verify-jwt`).
- **Jika nanti menambahkan fitur *Hero Frame Overlay* baru:**
  - Keduanya (`admin-manage` dan `get-public-gallery`) perlu diperbarui dan dideploy ulang ke Staging, disertai migration baru.

*(Tidak ada deployment yang dijalankan pada tahap audit ini.)*

---

## 9. Risiko Keamanan

- **Status saat ini aman (`PASS`):**
  - Bucket `digitalk-media` tetap **PRIVATE** (`public = false`).
  - Tidak ada akses `anon` langsung ke `events`, `event_frames`, `memories`, maupun `storage.objects`.
  - Seluruh aksi admin dijaga `verify_jwt = true` + `requireAdminAal2(req)` + `RESTRICTIVE` RLS `aal2`.
- **Risiko jika fitur Hero Frame diimplementasikan sembarangan (perlu dicegah saat implementasi):**
  - Path frame Hero wajib tetap diisolasi per `event_id` (`events/{eventId}/hero-frame/...` atau `events/{eventId}/frames/...`) dan di-serve via signed URL TTL pendek (jangan jadikan bucket public).
  - Validasi magic bytes + struktur PNG + transparansi wajib tetap berjalan di frontend dan backend.
  - Jangan melemahkan validasi `4:5` untuk bingkai **Capture** tamu saat menambahkan dukungan rasio Desktop/Mobile untuk bingkai **Hero**.

---

## 10. Rekomendasi Langkah Selanjutnya

1. **Putuskan arsitektur Hero Frame sebelum mengubah kode:**
   - **Pilihan 1 (Pertahankan desain saat ini):** biarkan `event_frames` `4:5` khusus untuk **Capture / Photobooth tamu** (sudah PASS & presisi), perbaiki bug CSS `var(--space-7)` di `styles.css:1914`, lalu deploy `admin-manage` v3 ke Staging dan uji upload bingkai asli.
   - **Pilihan 2 (Tambahkan Frame Overlay khusus di atas Hero):** buat dukungan terpisah (disarankan: **2 file PNG transparan Hero Desktop + Mobile**, atau **ornamen sudut SVG/PNG responsif** di luar `#hero-cover-img`), perbaiki bug `var(--space-7)`, lalu perbarui DB migration, `admin-manage`, `get-public-gallery`, `#cover-editor`, dan `#view-home .hero`.
2. **Perbaiki bug `styles.css:1914` (`var(--space-7)`)** agar tampilan tablet (`561px–900px`) kembali memiliki padding nyaman.
3. **Setelah keputusan Anda:** deploy `admin-manage` ke Staging (`<STAGING_PROJECT_REF>`) tanpa `--no-verify-jwt` dan lakukan uji upload nyata PNG bingkai transparan dengan akun Admin MFA `aal2`.

---

## 11. Jawaban Tegas atas 8 Kesimpulan Wajib

1. **Apakah Frame saat ini sudah bisa mengikuti Hero Image?**
   **TIDAK.** Frame PNG saat ini sama sekali tidak dipasang atau dirender di atas Hero Image (`#view-home .hero`); Frame hanya dipakai pada area foto Capture (`#view-capture`).
2. **Apakah bingkai tetap proporsional ketika ukuran layar berubah?**
   - Pada **`#view-capture`**: **YA** (kontainer dikunci `4:5`, `object-fit: contain`).
   - Pada **`#view-home .hero`**: **TIDAK / BELUM ADA**, dan satu PNG `4:5` akan bentrok rasio dengan Hero (`0.504:1` mobile, `1.000:1` tablet, `1.696:1` desktop).
3. **Apakah focal point Hero Image bekerja dengan benar?**
   **YA (PASS).** Focal point dan zoom terpisah untuk desktop dan mobile, serta hanya menggeser/menskalakan `#hero-cover-img` tanpa menggeser kontainer `#hero-photo-frame`.
4. **Apakah frame dan foto tampil konsisten di halaman publik?**
   **TIDAK.** Di Beranda publik hanya tampil foto Hero tanpa frame; frame baru tampil di halaman Capture tamu. Di layar tablet `768×1024`, teks Hero juga terkena bug `padding: 0px` (`var(--space-7)` undefined).
5. **Apakah frontend dan backend sudah sinkron?**
   **TIDAK.** Kode lokal `admin-manage` dan `_shared/media.ts` lebih baru dibandingkan versi v2 yang saat ini aktif di Staging. (Untuk `get-public-gallery`, sudah sinkron.)
6. **Apakah deployment `admin-manage` diperlukan agar fitur bekerja?**
   **YA.** Diperlukan agar perbaikan standarisasi upload bingkai & Hero (`isValidFramePathForEvent`, `inspectImageHeader`, `replace_frame_id`, dll.) aktif di Staging. *(Namun deploy `admin-manage` saja **tidak** otomatis memunculkan overlay Frame di Hero karena kodenya belum dibangun.)*
7. **Apakah masih diperlukan perbaikan source code?**
   **YA.** Minimal perbaikan bug CSS `styles.css:1914` (`var(--space-7)`), dan tambahan implementasi frontend + backend + migration jika memang ingin menampilkan Frame PNG overlay di atas Hero Image.
8. **Apakah fitur sudah layak diuji oleh pengguna di Staging?**
   - Untuk **upload Hero Image + focal point & upload Bingkai Capture `4:5` terpisah**: **Belum sampai** bug `var(--space-7)` diperbaiki dan `admin-manage` v3 dideploy ke Staging (lalu diisi min. 1 frame uji).
   - Untuk **Frame PNG sebagai overlay di atas Hero Image publik**: **BELUM LAYAK** karena fiturnya belum diimplementasikan.
