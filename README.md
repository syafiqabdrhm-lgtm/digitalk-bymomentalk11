# digitalk by momentalk

**Digital Wedding Guestbook** — aplikasi web buku tamu pernikahan digital berbasis **static SPA *zero-framework*** (HTML5, CSS3, Vanilla JavaScript) dengan backend serverless **Supabase** (Edge Functions Deno v2, PostgreSQL 17, Auth MFA TOTP `aal2`, dan Storage privat).

> *Every moment has a story, every guest has a word.*

---

## Ringkasan Teknologi

| Lapisan | Teknologi |
| --- | --- |
| **Frontend** | HTML5, CSS3 (`styles.css`), Vanilla JS (ES6+) — tanpa React/Vue/Next.js/Tailwind |
| **Tipografi** | Google Fonts (`Source Serif 4` & `Inter`) |
| **Modul Frontend** | `app.js` (SPA & admin), `frames.js` (komposisi 4:5), `upload.js` (validasi media/audio), `zip.js` (ekspor `.zip`) |
| **Client SDK** | `@supabase/supabase-js` `2.49.4` (UMD via jsDelivr CDN) |
| **Backend API** | 5 Supabase Edge Functions (TypeScript di Deno v2 runtime) |
| **Database & Storage** | PostgreSQL (`major_version: 17`), RLS wajib `aal2`, bucket privat `digitalk-media` |
| **Testing** | Unit test (`node:test` di Node.js `v24+`) & E2E test (`@playwright/test`) |
| **Hosting & Build** | Vercel (`vercel.json` + `scripts/generate-config.mjs`) |

---

## Struktur Folder

```text
.
├── digitalk_by_momentalk/       # Frontend statis yang disajikan Vercel
│   ├── assets/                  # Logo & ilustrasi fallback mempelai
│   ├── js/                      # app.js, frames.js, upload.js, zip.js
│   ├── config.example.js        # Contoh konfigurasi publik frontend
│   ├── index.html               # SPA 7 view (home, how, frame, capture, album, success, admin)
│   └── styles.css               # Design tokens & layout responsif
├── supabase/
│   ├── functions/               # 5 Edge Functions + modul _shared/
│   ├── migrations/              # 10 file SQL migrasi berurutan
│   ├── docs/                    # Panduan setup & operasi Supabase
│   └── config.jsonc             # Konfigurasi lokal Supabase CLI
├── scripts/
│   └── generate-config.mjs      # Build script Vercel (fail-closed)
├── tests/
│   ├── digitalk.test.mjs        # Unit & static contract test (node:test)
│   └── e2e/                     # Spec & static server Playwright
├── docs/
│   ├── TECHNOLOGY_STACK_AUDIT.md
│   ├── TECHNOLOGY_IMPROVEMENT_ROADMAP.md
│   └── archive/                 # Arsip rencana, laporan, & deployment historis
├── DESIGN.md                    # Panduan sistem desain visual
├── DEPLOY_GITHUB_VERCEL.md      # Panduan deploy GitHub → Vercel
├── playwright.config.js
└── vercel.json
```

---

## Menjalankan Lokal & Pengujian

> Aplikasi membutuhkan HTTP server (bukan membuka `index.html` langsung via `file://`) agar akses kamera/mikrofon, rewrite `/e/:slug`, dan modul bekerja dengan benar.

1. **Siapkan konfigurasi lokal (opsional untuk terhubung ke Supabase):**
   ```powershell
   Copy-Item digitalk_by_momentalk/config.example.js digitalk_by_momentalk/config.js
   ```
   Isi `supabaseUrl` dan `supabasePublishableKey` (hanya *publishable key*, **bukan** `sb_secret_` atau `service_role`). File `digitalk_by_momentalk/config.js` sudah diabaikan oleh `.gitignore` — **jangan pernah di-commit ke Git**. Jika `config.js` tidak dibuat atau dikosongkan, aplikasi otomatis berjalan dalam **Mode Demo Lokal** (IndexedDB + `localStorage`).

2. **Jalankan server statis lokal (opsional untuk uji manual):**
   ```powershell
   node tests/e2e/static-server.mjs
   ```
   Lalu buka `http://localhost:3000/`.

3. **Jalankan unit test:**
   ```powershell
   node --test tests/digitalk.test.mjs
   ```

4. **Jalankan E2E test Playwright (Desktop & Mobile):**
   - **Local/Demo E2E (26 test, 100% offline tanpa `config.js` & tanpa Supabase):**
     ```powershell
     npx playwright test --grep "@local"
     ```
   - **Staging Integration E2E (8 test, membutuhkan `digitalk_by_momentalk/config.js` Staging lokal yang di-gitignore):**
     ```powershell
     npx playwright test --grep "@staging"
     ```
   - Menjalankan `npx playwright test` tanpa filter akan menjalankan kedua kategori sekaligus (membutuhkan `config.js` Staging lokal agar 8 test `@staging` tidak gagal).

> **Bootstrap Admin (Database Baru):** Migrasi `20261219013837_register_initial_admins.sql` di repository publik sengaja memakai placeholder `@example.invalid`. Untuk mendaftarkan akun admin asli pada database baru, ikuti prosedur privat di [supabase/docs/02_TAHAP_1_2_EXECUTION_GUIDE.md](supabase/docs/02_TAHAP_1_2_EXECUTION_GUIDE.md) (bagian 1.3).

---

## Dokumentasi Aktif

- [docs/TECHNOLOGY_STACK_AUDIT.md](docs/TECHNOLOGY_STACK_AUDIT.md) — audit lengkap arsitektur, teknologi, dan keamanan stack terkini.
- [docs/TECHNOLOGY_IMPROVEMENT_ROADMAP.md](docs/TECHNOLOGY_IMPROVEMENT_ROADMAP.md) — peta jalan peningkatan teknis proyek.
- [docs/APP_JS_REFACTOR_GUIDE.md](docs/APP_JS_REFACTOR_GUIDE.md) — panduan aman pemecahan `app.js` (UMD, peta ketergantungan, checklist & rollback Git).
- [docs/CLOUDFLARE_R2_MIGRATION_GUIDE.md](docs/CLOUDFLARE_R2_MIGRATION_GUIDE.md) — panduan migrasi Storage ke Cloudflare R2 (privat + presigned URL + `aws4fetch`).
- [DESIGN.md](DESIGN.md) — sistem desain, warna, tipografi, dan tata letak.
- [DEPLOY_GITHUB_VERCEL.md](DEPLOY_GITHUB_VERCEL.md) — panduan upload GitHub dan tayang di Vercel.
- [supabase/README.md](supabase/README.md) — ringkasan setup dan pengelolaan backend Supabase.
- [docs/archive/README.md](docs/archive/README.md) — indeks dokumen perencanaan, laporan, dan deployment lama.
