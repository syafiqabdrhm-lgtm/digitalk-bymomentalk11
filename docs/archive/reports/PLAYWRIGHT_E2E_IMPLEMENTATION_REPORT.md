# LAPORAN IMPLEMENTASI — TAHAP 1: PLAYWRIGHT E2E TESTING

**Tanggal:** 21 Desember 2026  
**Lingkungan Uji:** Localhost (`http://localhost:3000`) terhubung *read-only* ke **Supabase Staging** (bukan Production).  
**Status Kode Aplikasi & Backend:** **Tidak diubah** (0 file `digitalk_by_momentalk/`, `supabase/`, maupun `vercel.json` dimodifikasi; 0 data Supabase dibuat/diubah/dihapus; 0 secret/API key dicetak).

---

## 1. Dependency Baru yang Ditambahkan

| Package | Versi | Lokasi | Keterangan |
| --- | --- | --- | --- |
| `@playwright/test` | `^1.66.1` (terkunci `1.66.1`) | `devDependencies` (`package.json`) | Test runner E2E Playwright (ditambah transitive `playwright`, `playwright-core`; total `added 3 packages, 0 vulnerabilities`). |
| **Chromium Browser Binaries** (`npx playwright install chromium`) | Chrome for Testing `161.0.8219.4` (v1260), Headless Shell v1260, FFmpeg v1013, Winldd v1007 | `%LOCALAPPDATA%\ms-playwright\` | Di luar repositori proyek; tidak membebani bundle website maupun Vercel. |

*Catatan: Vite, React, TypeScript, dan bundler lainnya **tidak** diinstal pada tahap ini.*

---

## 2. File yang Ditambahkan atau Diubah

### Ditambahkan
- `playwright.config.js` — konfigurasi Playwright (`testDir: './tests/e2e'`, `baseURL: 'http://localhost:3000'`, proyek `desktop-chromium` & `mobile-chromium`, `webServer` otomatis menjalankan `node tests/e2e/static-server.mjs`, `screenshot: 'only-on-failure'`, `trace: 'retain-on-failure'`, reporter `list` + `html`).
- `tests/e2e/static-server.mjs` — server statis lokal Node.js (`node:http`) yang menyajikan `digitalk_by_momentalk/` pada port `3000` dengan rewrite `/e/:slug` → `/index.html` (terpisah penuh dari runtime website).
- `tests/e2e/digitalk.spec.js` — 7 skenario pengujian E2E *read-only* (berjalan di 2 proyek = **14 eksekusi test**) lengkap dengan pagar pengaman `page.route` yang **memblokir semua request ke Production** dan **memblokir semua Edge Function mutasi** (`create-guest-upload`, `submit-memory`, `admin-manage`, `cleanup-expired-events`).
- `docs/PLAYWRIGHT_E2E_IMPLEMENTATION_REPORT.md` — laporan ini.

### Diubah
- `package.json` & `package-lock.json` — penambahan `devDependency` `@playwright/test`.

### Tidak Diubah
- Seluruh file di `digitalk_by_momentalk/` (termasuk `index.html`, `styles.css`, `js/app.js`, `js/frames.js`, `js/zip.js`, `config.js`, `assets/`).
- `tests/digitalk.test.mjs` (seluruh 23 baseline unit tests tetap utuh).
- `vercel.json`, `scripts/generate-config.mjs`, `.gitignore`, dan seluruh `supabase/` (migrations, RLS, Edge Functions, Storage, secrets).

---

## 3. Hasil 23 Baseline Unit Tests

Perintah: `node --test tests/digitalk.test.mjs`

| Metrik | Hasil |
| --- | --- |
| Total Tests | **23** |
| Passed | **23** |
| Failed | **0** |
| Skipped / Cancelled | **0** |
| Durasi | `2239.928 ms` (verifikasi awal: `1836.863 ms`) |

Seluruh 23 pengujian baseline **lulus 100%** setelah instalasi `@playwright/test` dan pembuatan suite E2E.

---

## 4. Hasil Playwright E2E Tests

Perintah akhir: `npx playwright test --reporter=list`

| Metrik | Hasil Final |
| --- | --- |
| Total Eksekusi | **14** (7 skenario × 2 proyek Chromium) |
| Passed | **14** |
| Failed | **0** |
| Skipped | **0** |
| Durasi | `2.0m` |

### Rincian per Skenario (Lulus di `desktop-chromium` & `mobile-chromium`)
1. **1–2. Homepage & aset (`HTTP 200`):** `/` terbuka dengan HTTP 200, judul sesuai, aset `/styles.css`, `/config.js`, `/js/zip.js`, `/js/frames.js`, `/js/app.js`, `/assets/logo-momentalk.png`, `/assets/wedding-couple-illustration.png` seluruhnya HTTP 200, dan seluruh `<img>` (`complete === true`, `naturalWidth > 0`).
2. **3. Route `/e/:slug`:** `/e/acara-uji-playwright` mengembalikan HTTP 200 (`#view-home` & `#home-title` tampil) dan seluruh aset root-relative tetap HTTP 200.
3. **4. Bebas `pageerror` (dengan koneksi CDN aktif):** Navigasi `Beranda` → `Capture` → `Digital Album` → `Kelola Album` → `Beranda` tanpa unhandled runtime error.
4. **5. Navigasi & elemen UI utama (read-only):** Brand header, seluruh tombol navigasi (`home`, `album`, `how`, `admin`), `#hero-couple`, `#mode-badge`, `#confirm-dialog`, `#toast`, form capture (`#frame-picker`, `#start-camera`, `#upload-trigger`, `#guest-name`, `#guest-wish`, `#record-button`), album (`#album-search`, `#download-album-btn`), serta panel login admin (`#admin-auth-panel` visible, `#admin-workspace` attached) terverifikasi.
5. **6–7. Responsivitas & horizontal overflow:** `scrollWidth <= innerWidth + 1` lulus di seluruh 3 view (`Beranda`, `Capture`, `Digital Album`) pada 5 viewport.
6. **8. Verifikasi konfigurasi Staging (tanpa mencetak secret/key):** Pengecekan boolean mengonfirmasi `hasUrl: true`, `hasKey: true`, `isHttps: true`, `isStaging: true`, `isProduction: false`, `keyLooksSecret: false`, `blockedUrls: []`, dan tidak ada request browser menuju host Production.
7. **Tahap D (Reproduksi Bug `window.name`):** Terkonfirmasi pada kedua proyek browser bahwa bug terjadi secara deterministik (detail di Bagian 6).

---

## 5. Browser dan Viewport yang Diuji

| Proyek | Engine / Device Preset | Viewport |
| --- | --- | --- |
| `desktop-chromium` | Chromium `161.0.8219.4` (Desktop Chrome) | `1280×720` |
| `mobile-chromium` | Chromium `161.0.8219.4` (Pixel 5) | `390×844` |
| **Uji Overflow Eksplisit (di kedua proyek)** | Chromium | `320×640`, `375×667`, `390×844`, `430×932`, `1280×720` |

---

## 6. Error yang Ditemukan Selama Proses Pengujian

1. **Run #1 (Di dalam Sandbox Offline tanpa akses CDN):**
   - **Test #4 gagal (`pageerror`):** `Cannot read properties of null (reading 'auth')` (menemukan Bug Aplikasi #2 di bawah — didokumentasikan, tidak diperbaiki).
   - **Test #5 gagal:** `#frame-picker` terdeteksi `hidden` karena tanpa akses jaringan ke Staging `get-public-gallery`, container `<div id="frame-picker">` kosong (`height: 0px`).
   - Artefak screenshot & trace run gagal tersimpan oleh Playwright di `test-results/`.
2. **Run #2 (Akses Jaringan Aktif, sebelum perbaikan selector test):**
   - **12 passed, 2 failed** (hanya Test #5 pada `desktop-chromium` & `mobile-chromium`).
   - **Penyebab (murni pada kode test, bukan aplikasi):** strict-mode violation pada `locator('#admin-auth-panel, #admin-workspace').toBeAttached()` karena kedua elemen sama-sama ada di DOM (`#admin-auth-panel` visible, `#admin-workspace` hidden).
   - **Tindakan:** Selector di `tests/e2e/digitalk.spec.js` diperbarui menjadi assertion terpisah (`#admin-auth-panel` `toBeVisible()` dan `#admin-workspace` `toBeAttached()`).
3. **Run #3 (Final):**
   - **14 passed, 0 failed, 0 skipped.**

---

## 7. Potensi Bug Aplikasi yang Ditemukan *(Belum Diperbaiki)*

> Sesuai aturan keamanan tahap ini, **tidak ada file aplikasi yang diubah**. Seluruh bug berikut didokumentasikan untuk ditangani setelah ada persetujuan Anda.

### Bug #1 (Terverifikasi & Tereproduksi oleh E2E Test) — `resetCaptureStage()` & `showCapturedRaw()` membaca global `window.name`
- **Lokasi:** `digitalk_by_momentalk/js/app.js` baris **571–575** (`resetCaptureStage`) dan **586–590** (`showCapturedRaw`).
- **Kode saat ini:**
  ```js
  if (name !== 'capture') {
    stopRecorderIfActive();
  }
  ```
- **Apakah benar bug?** **Ya, bug logika nyata.**
- **Akar masalah:** Di dalam kedua fungsi tersebut tidak ada parameter atau variabel lokal `name`. Karena itu, JavaScript resolving `name` ke properti global **`window.name`** (default bernilai `""` pada tab baru). Karena `"" !== 'capture'` selalu bernilai `true`, tidak muncul `ReferenceError`, melainkan `stopRecorderIfActive()` **selalu dipanggil secara diam-diam**.
- **Kondisi pemicu & dampak nyata:**
  1. Tamu merekam pesan suara (`recorder.state === 'recording'`).
  2. Sebelum menekan *Selesai*, tamu mengambil foto (`#take-shot`), mengunggah foto (`#photo-file`), atau menekan *Ulangi foto* (`#retake-shot`).
  3. Rekaman suara langsung terhenti otomatis tanpa diminta pengguna.
  4. Sebaliknya, jika `window.name` kebetulan bernilai `'capture'`, `stopRecorderIfActive()` justru **tidak** dipanggil — perilaku tidak konsisten.
- **Bukti reproduksi (`tests/e2e/digitalk.spec.js` test Tahap D):**
  - Saat `window.name === ''` lalu unggah foto → `recorder.stop()` terpanggil **1×**.
  - Saat rekam ulang lalu klik *Ulangi foto* → `recorder.stop()` terpanggil **2×**.
  - Saat `window.name = 'capture'` lalu unggah foto → `recorder.stop()` **tidak** terpanggil (tetap 2×).
- **Saran perbaikan (menunggu izin):** Hapus baris `if (name !== 'capture') { stopRecorderIfActive(); }` dari `resetCaptureStage()` dan `showCapturedRaw()` (penghentian rekaman saat pindah halaman sudah ditangani di `showView(name)` baris 449–451).

### Bug #2 (Temuan Baru dari Run Sandbox Offline) — Unhandled `TypeError` di `openAdminView()` saat `config_error` / CDN gagal
- **Lokasi:** `digitalk_by_momentalk/js/app.js` baris **1077–1098** (`openAdminView`).
- **Akar masalah:** `openAdminView()` hanya memeriksa `if (state.mode === 'demo')`, tidak memeriksa `if (state.mode === 'config_error' || !supabaseClient)`.
- **Kondisi pemicu & dampak nyata:** Jika CDN jsDelivr (`@supabase/supabase-js`) gagal dimuat atau `config.js` tidak lengkap/tidak valid, lalu pengguna menekan tombol **Kelola Album**, baris 1097 (`await supabaseClient.auth.getSession()`) melempar *unhandled `TypeError: Cannot read properties of null (reading 'auth')`*.
- **Saran perbaikan (menunggu izin):** Tambahkan guard `if (state.mode === 'config_error' || !supabaseClient)` di awal `openAdminView()` untuk menampilkan pesan error di `#admin-alert` dan berhenti dengan aman.

---

## 8. Hal yang Belum Diuji (Sengaja Ditunda — Read-Only Safety)

- Login akun admin Staging dan verifikasi kunci ganda MFA TOTP (`aal2`).
- Alur tulis end-to-end: membuat/menghapus acara, mengunggah bingkai PNG 4:5, mengirim foto + ucapan + rekaman audio, moderasi sembunyikan/tampilkan/hapus kiriman.
- Akses kamera dan mikrofon fisik pada HP Android/iOS melalui HTTPS (termasuk behavior iOS Safari auto-zoom & `MediaRecorder` codec `audio/mp4`).
- Pengujian lintas engine browser tambahan: **Firefox** dan **WebKit (Safari)**.
- Pengujian unduh file `.zip` dengan data foto nyata dan ekspor JSON admin.

---

## 9. Rekomendasi Langkah Berikutnya *(Menunggu Instruksi)*

1. **Perbaikan 2 bug teridentifikasi** (`app.js` baris 573/588 dan guard `openAdminView()` baris 1077–1098), lalu perbarui test Tahap D untuk memverifikasi perilaku yang sudah benar.
2. **Rapikan `.gitignore`:** Tambahkan `test-results/` dan `playwright-report/` (hasil keluaran Playwright) agar tidak ikut ter-commit saat Git diinisialisasi nanti.
3. **Lanjut ke Tahap 2 Roadmap (`TypeScript` bertahap `checkJs` + JSDoc + `tsc --noEmit`)** tanpa build step — agar bug variabel global semacam `window.name` dan akses properti nullable (`supabaseClient`) langsung tertangkap otomatis sebelum runtime.
4. *(Opsional)* Setelah ada akun test khusus & event Staging terisolasi, rancang suite E2E mutasi terpisah (`tests/e2e/staging-write.spec.js`) dengan *teardown* otomatis yang hanya berjalan di Staging.
