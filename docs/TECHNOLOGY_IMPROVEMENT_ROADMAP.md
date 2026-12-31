# ROADMAP TECHNOLOGY IMPROVEMENT — Digitalk by Momentalk

**Tanggal Penyusunan:** 21 Desember 2026  
**Dasar:** [TECHNOLOGY_STACK_AUDIT.md](TECHNOLOGY_STACK_AUDIT.md)  
**Mode:** Read-Only Analysis & Documentation Only (tidak ada instalasi dependency, perubahan kode, perubahan database/Supabase, maupun perubahan Production).  
**Baseline Wajib:** **23 unit tests** di `tests/digitalk.test.mjs` tetap utuh dan wajib lulus pada setiap tahap.  
**Lingkungan Awal:** Seluruh implementasi tahap berikutnya wajib dimulai dari **Staging** (tidak langsung ke Production).

---

## 1. Ringkasan Eksekutif & Rekomendasi Utama

Saat ini **Digitalk by Momentalk** menggunakan arsitektur yang sangat ringan dan sehat untuk skala produknya: **Vanilla HTML5/CSS3/JS + Supabase Edge Functions (Deno v2 + TypeScript) + PostgreSQL + Supabase Auth MFA (`aal2`) + Supabase Storage privat + Vercel**.

**Jawaban tegas atas pertanyaan prioritas (Vite, TypeScript, Playwright):**

> **Jangan menambahkan ketiganya sekaligus secara seragam.**  
> **Urutan yang paling aman dan bernilai tinggi:**
> 1. **Prioritas 1 — Playwright (E2E Testing):** Tambahkan **pertama**. Dampak risiko **nol** terhadap 23 baseline unit tests maupun `vercel.json`, langsung menguji alur nyata tamu/admin di browser (Desktop + Mobile viewport).
> 2. **Prioritas 2 — TypeScript Bertahap (`tsc --noEmit` + `allowJs`/`checkJs` + JSDoc):** Tambahkan **kedua** secara *type-checking only* tanpa build step. Dampak terhadap runtime & 23 baseline unit tests **nol**, tetapi langsung menangkap bug nyata (contoh temuan audit di `digitalk_by_momentalk/js/app.js` baris 573 & 588: variabel `name` di luar scope `showView()`).
> 3. **Prioritas 3 — Vite (Build Tool):** **Tunda hingga ada kebutuhan nyata** (misalnya mulai memecah `app.js` menjadi banyak modul ES, mengadopsi bundler asset/cache-busting hash, atau bermigrasi ke React). Memasang Vite sekarang **langsung berbenturan dengan 3 aturan pengujian baseline** di `tests/digitalk.test.mjs` (`type="module"`, `outputDirectory: 'digitalk_by_momentalk'`, dan path `<script defer src="/js/...">`) dengan manfaat yang masih kecil untuk aplikasi 3 file JS statis.
> 4. **React & Next.js:** **JANGAN diimplementasikan sekarang** (*HOLD / Conditional*). Tunggu sampai kondisi pemicu konkret terpenuhi (lihat Bagian 7).

---

## 2. Kendala Arsitektur & Baseline yang Wajib Dipertahankan

Berdasarkan pemeriksaan `tests/digitalk.test.mjs`, terdapat **23 unit tests** aktif. Tiga pengujian kritis secara eksplisit mengunci bentuk arsitektur frontend saat ini:

1. **Test #11 (`tests/digitalk.test.mjs:195-218`):**
   - `assert.doesNotMatch(html, /type="module"/);` — menolak `<script type="module">` di `index.html`.
   - `assert.equal(vercelJson.outputDirectory, 'digitalk_by_momentalk');` — mengunci output Vercel ke folder `digitalk_by_momentalk`.
   - Memastikan penggunaan `uploadToSignedUrl()`, tanpa `service_role`/`sb_secret`, dan fitur aksesibilitas (`skip-link`, `<dialog>`, `:focus-visible`, `prefers-reduced-motion`, `font-size: 16px`).
2. **Test #12 (`tests/digitalk.test.mjs:220-229`):**
   - Mengunci path aset *root-relative* persis di `index.html`: `/styles.css`, `/assets/logo-momentalk.png`, `/assets/wedding-couple-illustration.png`, `/config.js`, `/js/zip.js`, `/js/frames.js`, `/js/app.js`.
3. **Test #23 (`tests/digitalk.test.mjs:609+`):**
   - Mengunci mekanisme *fail-closed* `scripts/generate-config.mjs` dan `digitalk_by_momentalk/config.js` yang diabaikan Git.

Selain itu, proyek saat ini **belum memiliki `.git/` lokal** maupun pipeline CI/CD `.github/`. Sebelum melangkah ke perubahan kode atau staging automation, inisialisasi Git & branch protection adalah prasyarat operasional yang sangat disarankan (di luar scope instalasi teknologi frontend).

---

## 3. Analisis Kompatibilitas, Manfaat, Risiko, Biaya, dan Dampak

| Teknologi | Kompatibilitas dengan Arsitektur Saat Ini | Manfaat Utama | Risiko Utama | Estimasi Biaya Migrasi | Dampak ke 23 Baseline Unit Tests | Rekomendasi |
| --- | --- | --- | --- | --- | --- | --- |
| **Playwright** | **Sangat Tinggi (100%)** — Bekerja sebagai test runner eksternal terhadap server statis lokal & Staging URL. Tidak menyentuh kode aplikasi maupun `vercel.json`. | Menguji alur nyata *end-to-end*: `/e/:slug`, upload foto berbingkai, validasi form, tampilan mobile 320–430px, pencarian album, moderasi & login admin MFA. | Pengujian kamera/mic fisik di headless browser membutuhkan mock media stream (`--use-fake-device-for-media-stream`); pengujian `aal2` di Staging butuh akun test khusus & secret TOTP test yang aman. | **Rendah** (1–2 hari setup awal + skenario inti). | **Aman (0 konflik)** | **PRIORITAS 1 (Lakukan Pertama)** |
| **TypeScript Bertahap (`checkJs` + JSDoc, lalu opsional `.ts`)** | **Sangat Tinggi (95%)** — Backend Edge Functions & Deno v2 sudah memakai TypeScript; Node.js `v24.13.1` juga sudah mendukung *type-stripping* `.ts`. Fase `checkJs` tidak mengubah output JS browser. | Menangkap bug runtime lebih awal (mis. typo ID DOM, salah tipe payload Edge Function, variabel di luar scope seperti `name` di `resetCaptureStage()` & `showCapturedRaw()`), autocomplete IDE jauh lebih baik, kontrak tipe frontend–backend lebih jelas. | Fase konversi ke `.ts` fisik membutuhkan build step (Vite/esbuild), sedangkan fase `checkJs` + `tsc --noEmit` bebas build step tetapi agak verbose untuk komentar JSDoc. | **Rendah** untuk `checkJs` (1–2 hari); **Sedang** untuk konversi file ke `.ts` penuh. | **Aman (0 konflik)** pada fase `checkJs`/`tsc --noEmit`. | **PRIORITAS 2 (Mode `checkJs` Tanpa Build Step)** |
| **Vite** | **Sedang (60%)** — Kompatibel dengan Vercel dan Vanilla JS, tetapi **berkonflik langsung** dengan format script non-module (`<script defer>`), `outputDirectory: 'digitalk_by_momentalk'`, dan kontrak `scripts/generate-config.mjs` (perlu memindahkan/menyalin `config.js` ke `public/` atau pakai `import.meta.env`). | HMR super cepat saat dev, *cache busting* otomatis (`assets/app.[hash].js`), minifikasi & bundling CSS/JS, fondasi siap untuk `.ts` fisik dan React. | **Mengganggu baseline test #11 & #12** (`type="module"`, `outputDirectory`, nama file script); menambah kompleksitas build & risiko salah konfigurasi `config.js` / `env` Staging vs Production di Vercel. | **Sedang** (2–4 hari termasuk adaptasi `vercel.json`, `generate-config.mjs`, & verifikasi ulang test). | **Konflik langsung** pada Test #11 & #12 (wajib ada persetujuan penyesuaian test berbasis output `dist/`). | **PRIORITAS 3 (Tunda sampai ada kebutuhan ES modules/bundling/React)** |
| **React** | **Rendah–Sedang (45%)** — Kompatibel sebagai SPA di Vercel dan bisa memanggil Edge Functions Supabase yang sama, tetapi menuntut **rewrite penuh** `index.html` + `app.js` (1651 baris) dan wajib bundler (Vite). | Manajemen UI & state kompleks jadi jauh lebih terstruktur (dashboard multi-acara, filter lanjutan, reusable components, drag-and-drop frame editor, manajemen form bertingkat). | Risiko regresi tinggi pada UX/aksesibilitas WCAG yang sudah lulus audit, effort rewrite besar, bundle JS lebih besar di HP tamu berjaringan lambat, bertentangan dengan aturan proyek saat ini. | **Tinggi** (2–4 minggu rewrite + QA penuh + migrasi E2E/unit tests). | **Konflik besar** pada Test #11 & #12; seluruh test frontend perlu ditulis ulang/diadaptasi. | **HOLD (Opsi Kondisional)** |
| **Next.js** | **Rendah (30%)** — Mengubah model deployment dari *static site* menjadi SSR/hybrid framework di Vercel; tumpang tindih dengan Edge Functions Supabase untuk layer API, dan rewrite penuh seluruh frontend. | SSR & **dynamic Open Graph metadata** (`og:title`, `og:image`, `og:description`) per `/e/:slug` untuk pratinjau tautan WhatsApp/sosial media yang menampilkan nama mempelai & foto sampul asli; SEO publik bila suatu saat butuh landing page marketing dinamis. | Kompleksitas operasional meningkat drastis (Server Components vs Client Components, hydration, env vars `NEXT_PUBLIC_*`, potensi cold start / batas fungsi serverless Vercel, penyesuaian ulang CORS & `ALLOWED_ORIGINS`). | **Sangat Tinggi** (4–6+ minggu termasuk penyesuaian arsitektur & deployment). | **Konflik total** pada struktur frontend, `vercel.json`, dan test #11/#12/#23. | **HOLD (Opsi Kondisional)** |

> **Catatan Arsitektural Penting (Dynamic Open Graph tanpa Next.js):**  
> Jika nanti kebutuhan satu-satunya adalah preview link WhatsApp (`og:title`, `og:image`) untuk `/e/:slug`, Anda **tidak wajib** langsung bermigrasi ke Next.js. Alternatif jauh lebih ringan di Vercel adalah menambahkan 1 Vercel Serverless/Edge Middleware ringan hanya untuk menyuntikkan `<meta property="og:*">` ke `index.html` pada rute `/e/:slug` sambil mempertahankan SPA Vanilla JS (bisa dievaluasi terpisah saat fitur tersebut dibutuhkan).

---

## 4. Urutan Prioritas Implementasi

| Urutan | Teknologi / Tahap | Alasan Penempatan Prioritas | Risiko |
| --- | --- | --- | --- |
| **0 (Prasyarat Opsional)** | Inisialisasi Git + CI lokal (`node --test`) | Agar setiap tahap punya *rollback point* aman sebelum menyentuh Staging. | Rendah |
| **1** | **Playwright (E2E Testing)** | Mengamankan jaring pengaman (*safety net*) perilaku nyata tamu & admin **sebelum** ada perubahan tooling frontend apa pun. | Sangat Rendah |
| **2** | **TypeScript Bertahap (`tsc --noEmit` + `checkJs` + JSDoc)** | Meningkatkan keamanan kode frontend & berbagi kontrak tipe dengan `supabase/functions/`, tanpa mengubah satu baris pun output runtime browser atau `vercel.json`. | Rendah |
| **3 (Kondisional)** | **Vite (Build Tool)** | Hanya dilakukan jika aplikasi mulai membutuhkan pemecahan modul ES, *asset hashing*, atau sebelum masuk ke React. | Sedang |
| **4 (Kondisional)** | **React** | Hanya jika kompleksitas UI/state melampaui kenyamanan Vanilla JS. | Tinggi |
| **5 (Kondisional)** | **Next.js** | Hanya jika butuh SSR penuh, multi-page platform SaaS, atau dynamic OG yang tidak cukup ditangani solusi ringan. | Sangat Tinggi |

---

## 5. Dependency yang Diperlukan per Tahap *(Jangan Diinstal Sekarang)*

> Daftar ini hanya referensi perencanaan — **belum ada package yang diinstal**.

| Tahap | Package (`devDependencies`) | Keterangan |
| --- | --- | --- |
| **Tahap 1 — Playwright** | `@playwright/test` (+ `npx playwright install chromium` untuk lokal/CI) | Ditaruh di `devDependencies` root; tidak pernah masuk ke browser tamu. |
| **Tahap 2 — TypeScript (`checkJs`)** | `typescript` | Hanya untuk menjalankan `npx tsc --noEmit` menggunakan `tsconfig.checkjs.json`. Tidak mengubah runtime. *(Opsional tambahan jika ingin type definition lengkap SDK CDN: `@types/node` untuk test/scripts.)* |
| **Tahap 3 — Vite (Jika Diperlukan)** | `vite` | Ditaruh di `devDependencies`. Untuk integrasi penuh dengan `generate-config.mjs` dan `vercel.json`, tidak membutuhkan plugin framework jika tetap Vanilla JS/TS. |
| **Tahap 4 — React (Jika Memenuhi Trigger)** | `react`, `react-dom` (runtime), `@vitejs/plugin-react`, `@types/react`, `@types/react-dom` (dev) | Hanya jika Tahap 3 (Vite) sudah selesai dan trigger React terpenuhi. |
| **Tahap 5 — Next.js (Jika Memenuhi Trigger)** | `next`, `react`, `react-dom` (runtime), `@types/react`, `@types/react-dom`, `@types/node`, `typescript` (dev) | Hanya jika kebutuhan SSR penuh benar-benar terkonfirmasi. |

---

## 6. Tahapan Migrasi Aman & Kriteria Keberhasilan (Exit Criteria)

Seluruh tahap di bawah ini **wajib** diuji di **Staging** dan dijalankan dengan mempertahankan **23 unit tests** di `tests/digitalk.test.mjs`.

### Tahap 1 — Jaring Pengaman E2E dengan Playwright *(Disarankan Pertama)*
- **Ruang Lingkup:**
  - Tambahkan konfigurasi `playwright.config.ts` / `.mjs` di root dengan target baseURL Staging lokal (server statis `0.0.0.0`/`127.0.0.1:3000` yang melayani `digitalk_by_momentalk/` + rewrite `/e/:slug`).
  - Buat skenario pengujian baca/UI awal yang **tidak merusak data Staging**:
    1. Akses `/` dan `/e/<slug-staging>` — tidak ada `console.error`, tidak ada asset 404 (CSS/JS/gambar), root-relative paths bekerja.
    2. Navigasi 5 view (`Beranda`, `Digital Album`, `Cara Kerja`, `Capture`, `Kelola Album`), keyboard navigation pada `#frame-picker` (`radiogroup`), dan modal `<dialog>`.
    3. Validasi form kosong pada halaman kirim kenangan (muncul pesan error aksesibel `aria-invalid="true"`).
    4. Pencarian album & responsiveness di viewport mobile (`320px`, `375px`, `390px`) tanpa horizontal overflow.
    5. Mock media stream (`getUserMedia`) untuk memastikan alur buka kamera → ambil snapshot → preview bingkai tidak crash.
    6. Opsional Staging khusus: alur submit kenangan uji & login admin Staging (dengan akun uji terpisah dan pembersihan data uji setelah selesai).
- **Perubahan pada Kode Aplikasi:** **Tidak ada.**
- **Kriteria Keberhasilan:**
  - `node --test tests/digitalk.test.mjs` tetap **23/23 lulus**.
  - `npx playwright test` lulus 100% pada Desktop Chromium dan Mobile viewport di Staging.
  - Tidak ada file `digitalk_by_momentalk/`, `supabase/`, atau `vercel.json` yang berubah.
  - Screenshot/trace kegagalan otomatis tersimpan (dan diabaikan di `.gitignore`: `test-results/`, `playwright-report/`).

### Tahap 2 — TypeScript Bertahap Tanpa Build Step (`checkJs` + JSDoc)
- **Ruang Lingkup:**
  - Tambahkan file konfigurasi khusus `tsconfig.json` (atau `jsconfig.json`) dengan `"allowJs": true`, `"checkJs": true`, `"noEmit": true`, `"strict": false` di awal (lalu naikkan bertahap ke `"strictNullChecks": true` dsb.).
  - Buat file deklarasi tipe lokal `types/digitalk.d.ts` yang mendeskripsikan:
    - `window.DIGITALK_CONFIG`
    - `window.DigitalkFrames`, `window.DigitalkZip`, `window.supabase`
    - Bentuk response API Edge Functions (`EventDTO`, `FrameDTO`, `MemoryDTO`, `UploadIntentResponse`).
  - Tambahkan anotasi JSDoc bertahap di `digitalk_by_momentalk/js/zip.js` → `frames.js` → `app.js`.
  - Perbaiki temuan bug nyata dari audit statis (seperti pengecekan `name !== 'capture'` di `resetCaptureStage()` dan `showCapturedRaw()` setelah diverifikasi) dengan persetujuan eksplisit.
  - Opsional: jalankan `tsc --noEmit` juga untuk memverifikasi tipe bersama di `supabase/functions/_shared/*.ts` (tetap sesuai konvensi Deno v2).
- **Perubahan pada Build/Deployment:** **Tidak ada** (`digitalk_by_momentalk/` tetap statis murni tanpa `type="module"`).
- **Kriteria Keberhasilan:**
  - `node --test tests/digitalk.test.mjs` tetap **23/23 lulus**.
  - `npx playwright test` tetap **100% lulus** di Staging.
  - `npx tsc --noEmit` menghasilkan **0 error** untuk file yang diaktifkan `checkJs`.
  - Tidak ada perubahan visual, tidak ada perubahan payload API, dan tidak ada perubahan konfigurasi Supabase/Production.

### Tahap 3 *(Kondisional)* — Adopsi Vite sebagai Build Tool
- **Prasyarat Masuk:** Hanya dimulai bila minimal satu kondisi berikut terjadi:
  - `app.js` perlu dipecah menjadi >5 modul ES (`import`/`export`), atau
  - Anda siap mengonversi file frontend menjadi `.ts` fisik, atau
  - Anda memutuskan menggunakan cache-busting hash / optimasi bundling aset, atau
  - Anda bersiap pindah ke React (Tahap 4).
- **Ruang Lingkup Aman (berbasis Staging):**
  - Pastikan `scripts/generate-config.mjs` tetap *fail-closed* dan menghasilkan konfigurasi **runtime** yang tidak membekukan secret ke bundle publik (mis. tetap tulis `public/config.js` atau gunakan env `VITE_DIGITALK_SUPABASE_URL` / `VITE_DIGITALK_SUPABASE_PUBLISHABLE_KEY` dengan guard penolakan `sb_secret_`/`service_role` yang setara).
  - Pastikan `@supabase/supabase-js` `2.49.4` dapat dibundel lokal dari npm (menghilangkan ketergantungan ke CDN jsDelivr saat build).
  - Update `vercel.json` di **branch Staging** (`buildCommand` & `outputDirectory: "dist"`), dengan rewrite `/e/:slug` → `/index.html` dan seluruh security headers tetap identik.
  - Pertahankan dukungan `DigitalkZip` dan `DigitalkFrames` agar tetap kompatibel dengan `tests/digitalk.test.mjs`.
  - Adaptasi secara eksplisit 2 pengujian struktur statis (Test #11 & #12) untuk memvalidasi **hasil build `dist/index.html`** (path root-relative, tanpa `service_role`, aksesibilitas, `uploadToSignedUrl`) **hanya setelah** mendapatkan persetujuan Anda.
- **Kriteria Keberhasilan:**
  - `vite build` menghasilkan bundle bersih tanpa warning/error kritis dan tanpa string `service_role`/`sb_secret`.
  - `vite preview` + **Staging Vercel Preview** lulus seluruh pengujian **Playwright E2E** (termasuk akses `/e/<slug-staging>`, reload langsung `/e/<slug-staging>`, kamera/mic, upload foto, unduh ZIP, dan login admin MFA).
  - Seluruh **23 logika pengujian baseline** tetap terverifikasi lulus (baik secara langsung maupun versi hasil adaptasi ke output `dist/`).
  - Lighthouse mobile performance & accessibility tidak mengalami regresi dibanding baseline Vanilla.

### Tahap 4 *(Opsional / HOLD)* — Migrasi ke React (di atas Vite)
- Tidak direkomendasikan untuk kondisi sekarang. Dilakukan hanya bila *Trigger Conditions* di Bagian 7 terpenuhi.
- Migrasi aman dilakukan **di branch terpisah pada Staging** dengan tetap mempertahankan **kontrak Edge Functions, skema DB, dan desain CSS tokens** (`:root` di `styles.css`).

### Tahap 5 *(Opsional / HOLD)* — Migrasi ke Next.js
- Tidak direkomendasikan untuk kondisi sekarang. Dilakukan hanya bila *Trigger Conditions* di Bagian 7 terpenuhi.
- Sebelum rewrite penuh ke Next.js, wajib evaluasi alternatif ringan terlebih dahulu (mis. Vercel Middleware untuk inject meta Open Graph `/e/:slug`).

---

## 7. Kondisi Pemicu (Trigger Conditions) untuk React atau Next.js

### Kapan Boleh Mempertimbangkan **React**?
Pertimbangkan migrasi ke React **hanya jika ≥2 kondisi berikut terjadi secara bersamaan**:
1. **Kompleksitas Ruang Admin meningkat pesat:** menjadi dashboard multi-tenant untuk puluhan klien/WO sekaligus, dengan role/hak akses bertingkat, analitik grafik, bulk moderation, atau kalender event.
2. **Interaktivitas UI kompleks:** misalnya editor bingkai foto drag-and-drop/resize/teks kustom langsung di browser, crop manual dengan gesture pinch-zoom, atau wizard pemesanan/pembayaran multi-langkah.
3. **Skala kode Vanilla JS sulit dirawat:** file `app.js` tumbuh jauh di atas ~2.500–3.000 baris dengan banyak state saling bergantung yang sering memicu bug sinkronisasi DOM.
4. **Tim pengembang bertambah (>1–2 developer frontend)** yang membutuhkan standar komponen reusable, ekosistem testing komponen, dan konvensi bersama.

*Selama produk masih fokus pada alur Guestbook (Beranda, Capture, Album, Success, dan Admin Kelola Acara), Vanilla JS + `checkJs`/TypeScript sudah jauh lebih cepat, murah dirawat, dan ringan di HP tamu.*

### Kapan Boleh Mempertimbangkan **Next.js**?
Pertimbangkan migrasi ke Next.js **hanya jika kebutuhan berikut bersifat wajib dan tidak memadai ditangani arsitektur statis + Vercel Middleware ringan**:
1. **Dynamic Open Graph / Social Preview penuh per acara (`/e/:slug`)** untuk WhatsApp/Instagram/X/Telegram (menampilkan judul nama mempelai, tanggal, dan foto sampul acara saat tautan dibagikan) **plus** kebutuhan rendering server untuk halaman dinamis lain.
2. **Kebutuhan SEO publik / Marketplace / Multi-page SaaS** (landing page pemasaran, blog, halaman paket harga, direktori vendor/portofolio acara publik, dashboard klien terintegrasi).
3. **Kebutuhan Backend-for-Frontend (BFF) Node/Edge di luar Supabase Edge Functions** (misalnya webhook payment gateway kompleks, generator PDF/ZIP sisi server berukuran besar, atau orkestrasi multi-layanan).

---

## 8. Risiko & Strategi Mitigasi Umum

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Mengubah build pipeline sebelum ada E2E tests | Regresi UI/upload di HP tamu tidak terdeteksi | Jalankan **Tahap 1 (Playwright)** sebelum perubahan tooling apa pun. |
| Konflik dengan 23 baseline tests (terutama Test #11 & #12) | CI/verifikasi gagal atau pemeriksaan keamanan melemah | Jangan melompat ke Vite/React sebelum disetujui; tetap jaga *zero-regression* pada seluruh assertion keamanan (`service_role`, `uploadToSignedUrl`, root-relative paths, `fail-closed` config). |
| Perbedaan konfigurasi Staging vs Production | Salah kirim data atau Origin ditolak CORS | Semua tahap dieksekusi di **Staging** terlebih dahulu; jangan pernah menyalin file `config.js` antar environment. |
| Ketiadaan Git lokal | Sulit rollback jika terjadi kesalahan | Disarankan inisialisasi repositori Git lokal (mengikuti `.gitignore` aman yang sudah diverifikasi Test #21) sebelum memulai Tahap 1. |
| Bug laten di mode kamera/rekam (`app.js` baris 573 & 588) | Potensi `ReferenceError` / perilaku tak terduga saat reset stage/show captured photo | Akan otomatis tertangkap & dibereskan saat Tahap 2 (`checkJs` + `tsc --noEmit`) dengan persetujuan terpisah. |

---

## 9. Keputusan Akhir (Ringkas)

1. **Tambahkan sekarang (Tahap 1 & 2):** **Playwright** terlebih dahulu, diikuti **TypeScript bertahap (`checkJs` + `tsc --noEmit`)** tanpa mengubah runtime Vanilla JS.
2. **Tunda (Tahap 3):** **Vite** — baru dipasang jika sudah ada kebutuhan ES modules/bundling/React dan siap menyesuaikan Test #11 & #12 ke output `dist/`.
3. **Tahan (Tahap 4 & 5):** **React** dan **Next.js** — tidak diperlukan untuk kebutuhan Digitalk saat ini; evaluasi ulang hanya saat kondisi pemicu di Bagian 7 benar-benar muncul.
4. **Status Eksekusi:** **Belum ada perubahan apa pun yang dilakukan.** Menunggu instruksi Anda untuk memilih tahap mana yang akan dieksekusi pertama di lingkungan Staging.
