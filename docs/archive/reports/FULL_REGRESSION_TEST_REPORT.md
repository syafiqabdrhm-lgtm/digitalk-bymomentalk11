# Laporan Full Regression Test — Digitalk by Momentalk

Tanggal: 24 Desember 2026
Lingkup: **Pengujian lokal & read-only Staging** setelah perubahan penyembunyian navigasi Admin pada URL acara (`/e/:slug` dan `/?event=...`).
Source code aplikasi: **TIDAK diubah** selama regression test ini.
Supabase Staging/Production, Migration, Edge Functions, Storage, secrets, Vercel, dan Git: **TIDAK disentuh.**

---

## 1. Kondisi Aplikasi Sebelum Pengujian

- **Workspace:** `<REPO_ROOT>`
- **`package.json`:** tidak memiliki blok `"scripts"`; berisi `devDependencies`: `@playwright/test` (`^1.66.1`) dan `supabase` (`^3.6.0`).
- **`playwright.config.js`:**
  - `baseURL`: `http://localhost:3000`
  - `workers: 1`, `retries: 0`, `trace: 'retain-on-failure'`, `screenshot: 'only-on-failure'`
  - Projects: `desktop-chromium` (`1280×720`) dan `mobile-chromium` (`390×844`, `Pixel 5`)
  - `webServer`: `node tests/e2e/static-server.mjs` (`reuseExistingServer: true`)
- **Port `3000` sebelum test:** tidak sedang berjalan (`netstat` kosong), sehingga Playwright menyalakan server uji secara otomatis tanpa duplikat.
- **Pagar keamanan test (`attachSafetyGuards`):** memblokir seluruh request ke Production (`<PROD_PROJECT_REF>`) dan seluruh fungsi mutasi (`create-guest-upload`, `submit-memory`, `admin-manage`, `cleanup-expired-events`). Seluruh pengujian yang memodifikasi data berjalan murni di mode demo lokal (`config.js` di-mock ke `{}`) atau route mock read-only.

---

## 2. Daftar Test Suite yang Dijalankan

| Suite | Perintah Aktual | Status |
|---|---|---|
| JavaScript syntax checks (5 file) | `node --check` pada `config.js`, `js/app.js`, `js/frames.js`, `js/upload.js`, `js/zip.js` | **PASS** |
| Unit & static contract tests | `node --test tests/digitalk.test.mjs` | **PASS** |
| Full Playwright E2E suite (run sandboxed) | `npx playwright test --reporter=list` *(tanpa jaringan keluar)* | **FAIL** *(lingkungan sandbox tanpa internet)* |
| Full Playwright E2E suite (run jaringan read-only) | `npx playwright test --reporter=list` | **PASS (`30 / 30`)** |
| Visual & DOM regression script (lokal murni, ephemeral server) | `node .../scratch/regression-shots.cjs` | **PASS** *(9 screenshot + cek DOM/Album/Capture)* |

---

## 3. Jumlah Unit Tests

- **Total:** `28`
- **Pass:** **`28`**
- **Fail:** `0`
- **Skipped / Todo:** `0`
- **Durasi:** `1.19s`
- Catatan minor: peringatan kosmetik `[MODULE_TYPELESS_PACKAGE_JSON]` pada `supabase/functions/_shared/media.ts` (tidak memengaruhi hasil test).

---

## 4. Jumlah E2E Tests

- **Total:** `30` (`15` `desktop-chromium` + `15` `mobile-chromium`)
- **Pass:** **`30`**
- **Fail:** `0`
- **Durasi:** `2.2m`

*(Catatan run pertama di dalam sandbox tanpa akses jaringan keluar: 10 dari 30 test gagal karena CDN `supabase-js` dan endpoint read-only Staging tidak dapat dijangkau dari sandbox; saat dijalankan ulang dengan akses jaringan read-only dan pagar keamanan penuh, **30 / 30 PASS**.)*

---

## 5. Hasil Desktop (`desktop-chromium` + `1440×900`)

- **E2E suite:** **`15 / 15 PASS`**.
- **Viewport `1440×900` (`home-desktop` & `event-desktop`):** `overflow: 0`, tidak ada elemen bertumpuk, navigasi, tombol, slider, dan dialog berfungsi normal.
- **Status:** **`PASS`**.

---

## 6. Hasil Mobile & Tablet (`mobile-chromium` + `390×844` + `768×1024`)

- **E2E suite:** **`15 / 15 PASS`**.
- **Viewport `390×844` (`home-mobile` & `event-mobile`):** `overflow: 0`; pada URL acara hanya tampil `Beranda`, `Digital Album`, dan `Cara Kerja` dalam 1 baris rapi.
- **Viewport `768×1024` (`event-tablet` + regression test):** `overflow: 0`, padding Hero tablet `>= 20px` (bug `var(--space-7)` undefined tidak terulang).
- **Multi-viewport E2E (320, 375, 390, 430, desktop):** seluruhnya **PASS** tanpa horizontal overflow.
- **Status:** **`PASS`**.

---

## 7. Hasil Navigasi Event URL

| Skenario | Desktop | Mobile | Bukti |
|---|---|---|---|
| `/` (root URL) menampilkan **Kelola Album** & **`#mode-badge`** | **PASS** | **PASS** | `homeDesktop/homeMobile`: `adminVisible: true, badgeVisible: true` + E2E #5 |
| `/e/:slug` menyembunyikan **Kelola Album** & **`#mode-badge`** | **PASS** | **PASS** | `eventDesktop`: `adminDisplay: "none", badgeDisplay: "none"` + E2E #3 & #14 |
| `/?event=:slug` menyembunyikan **Kelola Album** & **`#mode-badge`** | **PASS** | **PASS** | `queryEventUrl`: `adminDisplay: "none", badgeDisplay: "none"` + E2E #15 |
| Direct URL `/e/acara-uji#view-admin` & `/?event=acara-uji#view-admin` | **PASS** | **PASS** | `homeActive: true, adminActive: false` |
| Reload saat di `/e/acara-uji#view-admin` | **PASS** | **PASS** | `eventAfterReload`: tetap `display: "none"`, `adminActive: false` |
| Klik paksa `button[data-go="admin"]` di URL acara | **PASS** | **PASS** | E2E #15 / #30: tetap kembali ke `#view-home` |
| Tidak ada flash tombol Admin saat HTML pertama dirender | **PASS** | **PASS** | Skrip inline `<head>` memasang class `event-url` sebelum paint (`hasEventUrlClass: true` pada `domcontentloaded`). *(Catatan teknis: probe `waitUntil: 'commit'` terpicu sebelum `<head>` selesai di-parse.)* |
| Beranda, Digital Album, dan Cara Kerja tetap berfungsi di URL acara | **PASS** | **PASS** | E2E #3, #11, #14, #15 |

*(Catatan: penyembunyian navigasi frontend ini bukan pengganti keamanan backend; proteksi data tetap dijaga `verify_jwt = true` + `requireAdminAal2(req)` di Supabase.)*

---

## 8. Hasil Hero Image Editor

- Upload foto pasangan, pratinjau Desktop `16:9` & Mobile `9:16`, focal point horizontal/vertikal, zoom/crop, reset, simpan, reload persist (demo lokal), hapus kembali ke fallback, dan isolasi multi-event (`/e/acara-a` vs `/e/acara-b`): **`PASS`** (E2E #8, #9, #23, #24 + screenshot [hero-image-editor.png](../../e2e-regression-results/hero-image-editor.png)).
- Hero Frame Overlay tetap tidak ada di UI maupun response API lokal (`PASS`, E2E #12, #27 + unit test penjaga).

---

## 9. Hasil Bingkai Khusus Acara (`event_frames.transform_settings`)

- Validasi ketat PNG transparan `4:5`, penolakan JPG/WebP/disguised/opaque/non-4:5/corrupt/>10 MB, preview checkerboard, slider fokus horizontal (`26%`), vertikal (`47%`), zoom (`1.20x`), drag langsung pointer, reset posisi, simpan, reload persist, edit posisi tanpa unggah ulang (`Atur posisi`), isolasi antar-bingkai dalam event sama, serta isolasi multi-event: **`PASS`** (E2E #10, #11, #13, #14, #25, #26, #28, #29 + screenshot [event-frame-editor.png](../../e2e-regression-results/event-frame-editor.png)).

---

## 10. Hasil Capture Tamu

- Pemilihan foto, tampilan bingkai `4:5` sesuai transform (`left: 26%`, `top: 47%`, `scale(1.2)`), transparansi PNG terjaga, foto tamu tetap diam (`photoTransform: ""`), validasi nama & ucapan wajib tampil (`nameErrorVisible: true`, `wishErrorVisible: true`), serta submit demo lokal berhasil ke `#view-success`: **`PASS`** (screenshot [capture-tamu.png](../../e2e-regression-results/capture-tamu.png)).
- Rekaman/penghentian audio guard bug (`Tahap D`): **`PASS`** (E2E #7, #22).
- Preview kamera hardware fisik (`getUserMedia` izin kamera nyata): **`NOT VERIFIED`** (lingkungan headless tanpa kamera fisik).
- Submit memori online ke Supabase Staging: **`NOT VERIFIED`** (sengaja diblokir oleh pagar pengaman read-only).

---

## 11. Hasil Digital Album

- Album tampil dengan counter akurat (`"1 kenangan"`), foto hasil komposit Canvas menampilkan posisi & zoom bingkai `26% / 47% · 1.20x` yang persis sama dengan Capture, serta pencarian tidak cocok menampilkan `.empty` (`albumSearchEmpty: 1`): **`PASS`** (screenshot [digital-album.png](../../e2e-regression-results/digital-album.png)).
- *(Catatan skrip: properti `albumPopulated.cards` & `albumSearchMatch` bernilai `0` pada log JSON skrip karena skrip memakai selector `.memory`, padahal elemen kartu memori terlihat jelas di [digital-album.png](../../e2e-regression-results/digital-album.png).)*
- Pagination online (`has_more`, limit `200`) pada dataset besar Staging: **`NOT VERIFIED`** (kontrak kode terverifikasi unit test; belum diuji dengan >200 memori nyata).

---

## 12. Hasil Admin

- Workspace demo lokal (`Kelola Digital Album`), statistik (`0/0/0` sebelum submit), panel `Kiriman tamu`, `Pengaturan acara`, `Bingkai khusus acara`, dan tombol `← Lihat halaman`: **`PASS`** (screenshot [admin-dashboard.png](../../e2e-regression-results/admin-dashboard.png)).
- Login Admin online dengan akun nyata + kode MFA `aal2` + `Simpan posisi` + moderasi + logout di Staging: **`NOT VERIFIED`** (sengaja tidak menulis/mengubah akun Staging dalam regression test).

---

## 13. Daftar Test yang Gagal

- **Final E2E run (dengan akses jaringan read-only):** **`0` gagal (`30 / 30 PASS`)**.
- **Final unit tests:** **`0` gagal (`28 / 28 PASS`)**.
- **Run E2E awal di dalam sandbox terisolasi (tanpa internet):** `10 / 30` gagal karena sandbox memutus koneksi ke CDN/Staging (bukan bug aplikasi):
  - `desktop-chromium` & `mobile-chromium`: #3/#18 (`pageerror`), #4/#19 (`Navigasi dan elemen UI utama`), #9/#24 (`Multi-event cover isolation`), #11/#26 (`Multi-event frame isolation`), #14/#29 (`Multi-event frame transform isolation`).
  - Setelah dijalankan ulang dengan jaringan read-only, kesepuluh skenario tersebut seluruhnya **`PASS`**.
- **Skrip screenshot run 1 (kesalahan skrip test, bukan bug aplikasi):** `page.route('**/config.js', ...)` didaftarkan sebelum `page.route('**/*', ...)`, sehingga urutan LIFO Playwright memuat `config.js` asli. Setelah urutan dibalik, skrip selesai `exit code 0`.

---

## 14. Screenshot dan Trace

Tersimpan di `docs/e2e-regression-results/` (seluruh 9 bukti visual baru, tidak menimpa artefak lama):
- [home-desktop-1440x900.png](../../e2e-regression-results/home-desktop-1440x900.png)
- [home-mobile-390x844.png](../../e2e-regression-results/home-mobile-390x844.png)
- [event-desktop-1440x900.png](../../e2e-regression-results/event-desktop-1440x900.png)
- [event-mobile-390x844.png](../../e2e-regression-results/event-mobile-390x844.png)
- [hero-image-editor.png](../../e2e-regression-results/hero-image-editor.png)
- [event-frame-editor.png](../../e2e-regression-results/event-frame-editor.png)
- [capture-tamu.png](../../e2e-regression-results/capture-tamu.png)
- [digital-album.png](../../e2e-regression-results/digital-album.png)
- [admin-dashboard.png](../../e2e-regression-results/admin-dashboard.png)

*(Tidak ada trace failure baru pada final run `30 / 30 PASS`.)*

---

## 15. Daftar Bug / Catatan Visual yang Ditemukan

- **Bug fungsional / regresi baru:** **Tidak ditemukan.**
- **Catatan visual minor pre-existing (tidak memblokir fungsionalitas, tidak diubah pada sesi ini):**
  1. Pada [home-mobile-390x844.png](../../e2e-regression-results/home-mobile-390x844.png) dan [event-mobile-390x844.png](../../e2e-regression-results/event-mobile-390x844.png), teks eyebrow `Digital wedding keepsake` sedikit bersinggungan dengan bagian sepatu ilustrasi pasangan fallback di lebar `390px`.
  2. Pada [admin-dashboard.png](../../e2e-regression-results/admin-dashboard.png), tanda titik setelah `config.js` di banner mode demo turun ke baris sendiri.
  3. Pada [digital-album.png](../../e2e-regression-results/digital-album.png), kolom pencarian dan tombol `Unduh album (.zip)` di lebar `1440px` bertumpuk vertikal alih-alih sejajar horizontal.

---

## 16. Rekomendasi Perbaikan

1. *(Opsional / kosmetik)* Perbaiki 3 catatan visual minor di atas pada iterasi polish UI terpisah (jarak ilustrasi mobile fallback, `white-space: nowrap` untuk `config.js.`, dan alignment `.album-actions` di desktop).
2. *(Wajib sebelum rilis produksi)* Lakukan 1 kali uji manual end-to-end dengan akun Admin MFA `aal2` nyata di Staging (login → `Simpan posisi` pada Bingkai Khusus Acara → buka `/e/<slug>` di HP fisik → kirim 1 foto berbingkai → cek Digital Album → hapus memori uji → logout).
3. *(Opsional)* Tambahkan blok `"scripts"` (`test:unit`, `test:e2e`) di `package.json` agar perintah test lebih standar.

---

## 17. Keputusan Kesiapan Deployment Frontend

**KEPUTUSAN: `GO`** (untuk deployment frontend Staging / uji pengguna dengan syarat verifikasi manual login Admin MFA `aal2` dan kamera HP fisik dilakukan setelahnya).

Alasan:
- `5 / 5` JS syntax checks **`PASS`**.
- `28 / 28` unit tests **`PASS`**.
- `30 / 30` Playwright E2E tests (`15` desktop + `15` mobile) **`PASS`**.
- Seluruh 9 bukti screenshot terverifikasi visual; perubahan penyembunyian `Kelola Album` dan `#mode-badge` pada `/e/:slug` dan `/?event=...` bekerja konsisten tanpa regresi pada Hero Image Editor, Bingkai Khusus Acara, Capture, maupun Digital Album.
- Backend Staging (`admin-manage` v6, `get-public-gallery` v6, migration `20261223000300`) sudah sinkron dan siap.

*(Berhenti di sini sesuai instruksi. Tidak ada deployment Vercel, Edge Functions, maupun perubahan Supabase Production/Staging yang dilakukan.)*
