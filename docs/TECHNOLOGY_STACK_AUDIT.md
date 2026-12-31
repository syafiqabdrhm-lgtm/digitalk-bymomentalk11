# FULL TECHNOLOGY STACK AUDIT — Digitalk by Momentalk

**Tanggal Audit:** 21 Desember 2026 *(disinkronkan dengan kondisi kode terkini: 25 Desember 2026)*  
**Mode Audit:** Read-Only terhadap runtime (tidak ada file kode, dependency, database, secret, maupun konfigurasi runtime yang diubah).  
**Cakupan:** Seluruh struktur workspace `digitalk_by_momentalk_buka_mudah` (tanpa membaca atau menampilkan nilai rahasia dari `.env`, `digitalk_by_momentalk/config.js`, API keys, `service_role`, password, maupun `supabase/.temp/`).

---

## A. Executive Summary

**Digitalk by Momentalk** adalah aplikasi web **static SPA (Single-Page Application) tanpa framework frontend** (*zero-framework / Vanilla stack*) yang dipadukan dengan arsitektur **serverless Backend-as-a-Service (BaaS) berbasis Supabase**.

| Lapisan | Teknologi Utama | Status | Ringkasan |
| --- | --- | --- | --- |
| **Frontend** | HTML5 + CSS3 murni + Vanilla JavaScript (ES6+) | `ACTIVE` | 7 view SPA (`home`, `how`, `frame`, `capture`, `album`, `success`, `admin`). Tidak memakai React, Vue, Angular, Svelte, Next.js, Tailwind, Bootstrap, maupun bundler (Vite/Webpack). |
| **Tipografi** | Google Fonts (`Source Serif 4` & `Inter`) | `ACTIVE` | Di-preload via `<link>` di `index.html` dan dipakai melalui CSS variables `--serif` & `--sans` di `styles.css`. |
| **Client SDK** | `@supabase/supabase-js` `2.49.4` (UMD via jsDelivr CDN) | `ACTIVE` | Dipakai untuk autentikasi admin, MFA TOTP (`aal2`), dan upload ke signed URL Supabase Storage. |
| **Modul Utilitas Browser** | `DigitalkZip` (`js/zip.js`), `DigitalkUpload` (`js/upload.js`), `DigitalkFrames` (`js/frames.js`) | `ACTIVE` | Generator `.zip` murni, validasi header/magic bytes/rasio/audio, dan komposisi foto berbingkai 4:5 (Canvas API) tanpa library pihak ketiga. |
| **Backend** | Supabase Edge Functions (TypeScript di Deno v2 Runtime) | `ACTIVE` | 5 Edge Functions (`get-public-gallery`, `create-guest-upload`, `submit-memory`, `admin-manage`, `cleanup-expired-events`). |
| **Database** | PostgreSQL (konfigurasi CLI `major_version: 17`) di Supabase | `ACTIVE` | 2 skema (`public`, `private`), 10 file migrasi SQL (`20261210` s.d. `20261223`), RLS wajib `aal2`, RPC `service_role`, trigger retensi otomatis. |
| **Auth & Storage** | Supabase Auth (Email/Password + MFA TOTP) & Supabase Storage (bucket privat `digitalk-media`) | `ACTIVE` | Bucket privat dengan signed upload/download URLs berumur pendek dan validasi *magic bytes*. |
| **Testing & Tooling** | Node.js `v24.13.1`, npm `11.8.0`, Supabase CLI `^3.6.0`, `node:test`, Playwright (`@playwright/test` `^1.66.1`) | `ACTIVE` | Unit/static contract test (`tests/digitalk.test.mjs`) + E2E test desktop & mobile (`tests/e2e/digitalk.spec.js`). Satu-satunya script build adalah `scripts/generate-config.mjs`. |
| **Hosting & Routing** | Vercel (`vercel.json`) — static output + rewrite `/e/:slug` | `ACTIVE` | Konfigurasi produksi siap untuk Vercel; `.git/` dan `.github/` lokal belum ditemukan (`NOT FOUND`). |
| **Local Dev Server** | `tests/e2e/static-server.mjs` (`node:http`) | `ACTIVE` | Menyajikan `digitalk_by_momentalk/` + rewrite `/e/:slug` pada port `3000` (IPv4 `127.0.0.1` & IPv6 `::1`). |

---

## B. Frontend Technology Stack

| Teknologi | Versi | Fungsi dalam Digitalk | Lokasi File / Bukti Penggunaan | Status | Keyakinan |
| --- | --- | --- | --- | --- | --- |
| **HTML5** | Standar HTML5 (`<!doctype html>`) | Struktur semantik SPA **7 view** (`home`, `how`, `frame`, `capture`, `album`, `success`, `admin`), `<dialog>` native, skip link, atribut ARIA (`role="radiogroup"`, `role="tablist"`, `aria-live`, `aria-current`) | `digitalk_by_momentalk/index.html` (613 baris) | `ACTIVE` | Tinggi |
| **CSS3 (Custom Properties & Layout Murni)** | CSS3 modern | Sistem desain berbasis token (`:root`), Grid, Flexbox, `aspect-ratio`, `@media` responsif, keyframe animasi, dan editor posisi/zoom *Hero Cover* & *Event Frame* | `digitalk_by_momentalk/styles.css` (2.324 baris) | `ACTIVE` | Tinggi |
| **Google Fonts (`Inter` & `Source Serif 4`)** | CSS2 API (CDN) | Tipografi UI (`--sans`: Inter 400/500/600) dan heading/aksen (`--serif`: Source Serif 4 400 regular & italic) dengan fallback sistem | `digitalk_by_momentalk/index.html:9-11`, `digitalk_by_momentalk/styles.css:23-24` | `ACTIVE` | Tinggi |
| **Vanilla JavaScript (ES6+ / IIFE & UMD)** | ES2020+ (native browser) | Logika SPA, DOM manipulation, kamera depan/belakang, perekam suara, carousel bingkai, editor fokus/zoom *Hero Cover* & bingkai, validasi, state, networking, auth/MFA admin, dan ekspor ZIP | `js/app.js` (~2.990 baris kode / >3.280 baris total), `js/upload.js` (431 baris), `js/frames.js` (298 baris), `js/zip.js` (132 baris) | `ACTIVE` | Tinggi |
| **`@supabase/supabase-js` (UMD via jsDelivr CDN)** | `2.49.4` | Klien browser untuk `auth.signInWithPassword`, `auth.getSession`, `auth.signOut`, `auth.mfa.*`, dan `storage.from('digitalk-media').uploadToSignedUrl()` | `digitalk_by_momentalk/index.html` (`<script defer>` CDN), `digitalk_by_momentalk/js/app.js` | `ACTIVE` | Tinggi |
| **Client-Side Routing (DOM View Switching + URL Parsing)** | Native JS | Navigasi antar-view lewat `showView(name)` (toggle `.active` pada `.view` via `data-go`). Slug acara dibaca dari `?event=<slug>`, `/e/<slug>`, atau `defaultEventSlug`. Script inline di `<head>` menambahkan class `.event-url` untuk mencegah kedipan konten default | `digitalk_by_momentalk/index.html:13-24`, `digitalk_by_momentalk/js/app.js` (`resolveEventSlug`, `showView`) | `ACTIVE` | Tinggi |
| **State Management (In-Memory Plain Object)** | Native JS | Objek `state` tunggal di dalam closure IIFE tanpa Redux/Zustand/Pinia | `digitalk_by_momentalk/js/app.js` | `ACTIVE` | Tinggi |
| **Modul `DigitalkUpload` (Custom In-Repo)** | Custom (UMD) | Deteksi MIME & *magic bytes* gambar, inspeksi header PNG/alpha/rasio 4:5, validasi metadata file hero & bingkai (`MAX_PHOTO_BYTES = 10 MB`, `MAX_COVER_DIMENSION = 1200`), negosiasi MIME audio (`audio/webm;codecs=opus`, `audio/mp4`, dll.), dan penerjemah pesan error kamera/upload | `digitalk_by_momentalk/js/upload.js` (431 baris) | `ACTIVE` | Tinggi |
| **Modul `DigitalkFrames` (Custom In-Repo)** | Custom (UMD) | Crop proporsional `computeCoverCrop()`, validasi PNG transparan rasio 4:5, komposisi foto + bingkai ke JPEG (mendukung `mirrorHorizontal` dan `frameTransform` `{position_x, position_y, scale}`), serta generator bingkai demo via Canvas | `digitalk_by_momentalk/js/frames.js` (298 baris) | `ACTIVE` | Tinggi |
| **Modul `DigitalkZip` (Custom In-Repo)** | Custom (UMD) | Generator arsip PKZIP (metode `STORE` + tabel CRC-32 IEEE 802.3 + sanitasi nama file) murni di browser untuk **Unduh album (.zip)** | `digitalk_by_momentalk/js/zip.js` (132 baris) | `ACTIVE` | Tinggi |
| **Web APIs Bawaan Browser** | Standar HTML5/Web | `<dialog>`, `MediaDevices.getUserMedia`, `MediaRecorder` (maks 60 detik / 5 MB), Canvas 2D API, Fetch API, FileReader/Blob/ObjectURL, Clipboard, `crypto.randomUUID()`, `Intl` (`id-ID`), IndexedDB & `localStorage` (mode demo) | `digitalk_by_momentalk/js/app.js`, `frames.js`, `upload.js` | `ACTIVE` | Tinggi |
| **React / Vue / Angular / Svelte / Next.js / Tailwind / Bootstrap** | — | Tidak ditemukan di dependency, HTML, CSS, maupun JS | Pemeriksaan `package.json`, `index.html`, `styles.css` | `NOT FOUND` | Tinggi |

---

## C. Backend Technology Stack

Seluruh logika server dijalankan secara **serverless** melalui **Supabase Edge Functions** (TypeScript di runtime **Deno v2**) dengan pola **BFF / action RPC-style over HTTP JSON**.

| Teknologi | Versi | Fungsi dalam Digitalk | Lokasi File / Bukti Penggunaan | Status | Keyakinan |
| --- | --- | --- | --- | --- | --- |
| **Supabase Edge Functions (Edge Runtime)** | Deno v2 (`"deno_version": 2`) | Menjalankan 5 endpoint API HTTPS serverless tanpa server always-on | `supabase/functions/*/index.ts`, `supabase/config.jsonc` | `ACTIVE` | Tinggi |
| **`@supabase/supabase-js` (npm specifier di Deno)** | `2.49.4` | Klien server (`service_role` / `adminClient` & `userClient`) untuk query Postgres, RPC, Auth (`getClaims`/`getUser`), dan Storage signed URLs | `supabase/functions/deno.json`, `supabase/functions/_shared/supabase.ts` | `ACTIVE` | Tinggi |
| **Custom Shared Backend Modules** | Custom (TS) | `cors.ts` (~102 baris, strict origin allowlist), `keys.ts` (~48 baris, JSON dict/fallback resolver), `media.ts` (~420 baris, magic bytes, parser PNG, HMAC-SHA256 rate limit, extractor IP), `supabase.ts` (~131 baris, client factory & guard `requireAdminAal2`), `cleanup.ts` (~117 baris, orkestrasi Storage → DB) | `supabase/functions/_shared/*.ts` | `ACTIVE` | Tinggi |
| **Express / Fastify / NestJS / Hono / Django / Laravel** | — | Tidak ditemukan | Pemeriksaan `supabase/functions/` & `package.json` | `NOT FOUND` | Tinggi |

### Ringkasan 5 Edge Functions

| Edge Function | Baris (non-blank) | `verify_jwt` (Gateway) | Autentikasi Handler | Fungsi Utama |
| --- | ---: | :---: | :--- | :--- |
| `get-public-gallery` | ~174 | `false` | Publik (rate limit) | Memuat info acara `active` (termasuk signed URL foto sampul & pengaturan fokus desktop/mobile), bingkai aktif (termasuk `transform_settings`), kenangan `approved`, dan signed URL sementara. |
| `create-guest-upload` | ~171 | `false` | Publik (rate limit) | Memvalidasi acara & bingkai aktif, membuat tiket `upload_intent`, dan menerbitkan signed upload URL foto/audio. |
| `submit-memory` | ~222 | `false` | Publik + tiket `upload_intent` | Verifikasi *magic bytes* file asli di Storage lalu memanggil `rpc_commit_memory_submission` secara atomik (auto-publish `approved`, idempoten). |
| `admin-manage` | ~840 | `true` | JWT valid + `admin_profiles` + **MFA `aal2`** (`requireAdminAal2`) | Multi-action API (**15 actions**): `list_events`, `save_event`, `create_cover_upload_url`, `confirm_cover`, `update_cover_settings`, `delete_cover`, `list_frames`, `create_frame_upload_url`, `confirm_frame`, `update_frame_settings`, `delete_frame`, `list_memories`, `moderate_memory`, `export_event`, `delete_event`. |
| `cleanup-expired-events` | ~45 | `false` | Header `x-cleanup-secret` atau secret server | Menghapus file Storage acara kedaluwarsa & *orphan upload intents*, lalu memanggil `rpc_finalize_cleanup`. |

---

## D. Programming Languages and Runtime

| Bahasa / Runtime | Versi | Penggunaan | Lokasi File |
| --- | --- | --- | --- |
| **HTML5 / CSS3** | Standar | Markup SPA 7 view & desain token | `digitalk_by_momentalk/index.html`, `styles.css` |
| **JavaScript (Browser ES6+)** | Native browser | 4 modul frontend (`app.js`, `upload.js`, `frames.js`, `zip.js`) | `digitalk_by_momentalk/js/*.js` |
| **JavaScript (Node.js ESM/CJS)** | Node.js `v24.13.1` | Build script Vercel, unit test (`node:test`), Playwright spec & server statis lokal | `scripts/generate-config.mjs`, `tests/digitalk.test.mjs`, `tests/e2e/*` |
| **TypeScript (Deno)** | Bawaan Deno v2 | Seluruh Edge Functions & `_shared/*.ts` (tanpa `tsconfig.json` lokal) | `supabase/functions/**/*.ts` |
| **SQL / PL/pgSQL** | PostgreSQL (`major_version: 17`) | Skema, enum, trigger, RLS, GRANT/REVOKE, dan fungsi RPC | `supabase/migrations/*.sql` |
| **JSON / JSONC** | Standar | Konfigurasi package, Vercel, Supabase CLI, Deno import map | `package.json`, `vercel.json`, `supabase/config.jsonc`, `deno.json` |
| **Windows Batch (`.bat`)** | CMD Windows | Launcher legacy prototype `file://` | `digitalk_by_momentalk/JALANKAN_WEBSITE.bat` (`LEGACY`) |

---

## E. Database, Auth, Storage, and Security (Supabase)

- **PostgreSQL `major_version: 17`** dikelola tanpa ORM melalui **10 file migrasi berurutan** di `supabase/migrations/`:
  - Baseline & hardening (`20261210` s.d. `20261219` — 7 file)
  - `20261223000100_hero_cover_focal_settings.sql` — kolom `cover_desktop_{x,y,zoom}` & `cover_mobile_{x,y,zoom}` pada `public.events` + update `rpc_finalize_cleanup`
  - `20261223000200_hero_frame_settings.sql` — kolom `hero_frame_path`, `hero_frame_enabled`, `hero_frame_settings` pada `public.events` *(target staging/local; UI saat ini berfokus pada `event_frames`)*
  - `20261223000300_event_frame_transform_settings.sql` — kolom `transform_settings` jsonb `{position_x, position_y, scale}` pada `public.event_frames`
- **Skema `public`:** `admin_profiles`, `events`, `event_frames`, `memories` (enum `event_status`, `memory_status`).
- **Skema `private` (tertutup dari Data API):** `private.upload_intents`, `private.rate_limits`.
- **RLS & MFA:** Akses `anon` dicabut penuh; policy *restrictive* mewajibkan `aal2` + `admin_profiles` + non-anonymous.
- **RPC `service_role` only (`SECURITY INVOKER`, `SET search_path = ''`):** `rpc_check_rate_limit`, `rpc_create_upload_intent`, `rpc_get_upload_intent`, `rpc_commit_memory_submission`, `rpc_get_event_all_media_paths`, `rpc_get_due_cleanup_targets`, `rpc_finalize_cleanup`.
- **Supabase Storage:** Bucket privat `digitalk-media` (`public: false`, limit `10 MB`) diakses melalui signed URLs berumur pendek.
- **Scheduler (`pg_cron` + `pg_net` + Vault):** Terdokumentasi di `supabase/docs/03_TAHAP_3_EDGE_FUNCTIONS_AND_CRON.md` untuk pembersihan harian jam 03:00 WIB.

---

## F. Development Tools, Testing, and Deployment

| Tool | Versi | Fungsi | Bukti |
| --- | --- | --- | --- |
| **Node.js / npm** | `v24.13.1` / `11.8.0` | Build config, unit test, Playwright, Supabase CLI | `package.json`, `package-lock.json` |
| **Supabase CLI** | `^3.6.0` (`devDependency`) | Migrasi DB, secrets, deploy Edge Functions (`--use-api`) | `package.json` |
| **Node Test Runner (`node:test`)** | Built-in Node 24 | Tes unit JS & TS shared modules via native *type-stripping* + static contract tests | `tests/digitalk.test.mjs` (1.100 baris) |
| **Playwright (`@playwright/test`)** | `^1.66.1` (`devDependency`) | Pengujian E2E otomatis di `desktop-chromium` (`1280×720`) & `mobile-chromium` (`Pixel 5`, `390×844`) | `playwright.config.js`, `tests/e2e/digitalk.spec.js` (1.345 baris), `tests/e2e/static-server.mjs` (107 baris) |
| **Config Generator** | Custom ESM | Build command Vercel dengan validasi *fail-closed* (menolak kunci `sb_secret_` / `service_role`) | `scripts/generate-config.mjs` (85 baris) |
| **Vercel** | `vercel.json` | Hosting static output `digitalk_by_momentalk`, rewrite `/e/:slug`, security headers (`Permissions-Policy: camera=(self), microphone=(self)`, `X-Frame-Options: DENY`, dll.) | `vercel.json`, `DEPLOY_GITHUB_VERCEL.md` |
| **Git** | `2.53.0.windows.1` (OS) | Terinstal di mesin developer, **namun `.git/` dan `.github/` belum diinisialisasi di folder lokal** | `Test-Path .git` = `False` |

---

## G. Ringkasan Pembaruan sejak Audit 21 Des 2026

- Tipografi beralih dari `DM Sans` / `Playfair Display` ke **`Inter` & `Source Serif 4`**.
- View SPA bertambah dari 5 menjadi **7 view** (ditambah **`how`** dan **`frame`** carousel).
- Ditambahkan modul frontend **`digitalk_by_momentalk/js/upload.js`** (431 baris).
- **`admin-manage`** bertambah dari 10 menjadi **15 action** (dukungan penuh upload & pengaturan *Hero Cover* serta `transform_settings` bingkai).
- Migrasi database bertambah dari 7 menjadi **10 file migrasi**.
- Fitur **Hero Cover upload & editor titik fokus/zoom Desktop & Mobile** sudah terintegrasi (menggantikan ilustrasi statis sebagai default fallback saja).
- Pengujian E2E **Playwright** sudah aktif penuh dengan static server sendiri di `tests/e2e/static-server.mjs`.
- Dokumentasi perencanaan, laporan, dan deployment lama telah dirapikan ke **`docs/archive/`** (`plans/`, `reports/`, `deployments/`).

---

## H. Legacy or Unused Technologies

| Item | Lokasi | Status |
| --- | --- | --- |
| `JALANKAN_WEBSITE.bat` & `README.txt` | `digitalk_by_momentalk/` | `LEGACY` (sisa prototype offline `file://`) |
| Mode Demo Lokal (`IndexedDB` `digitalk-demo-db` & `localStorage`) | `digitalk_by_momentalk/js/app.js` | `LEGACY` (masih aktif sebagai fallback jika `config.js` kosong) |
| Ilustrasi `wedding-couple-illustration.png` (`1,6 MB`) | `digitalk_by_momentalk/assets/` | `ACTIVE` (kini berfungsi sebagai fallback bila foto sampul belum diunggah) |
| Enum `pending` & fungsi `is_digitalk_admin()` | Migrasi baseline `20261210` | `LEGACY` (sisa sebelum arsitektur auto-publish & `aal2`) |
| Konfigurasi default `supabase/config.jsonc` (`realtime`, `vector`, `local_smtp`, `s3_protocol`, `analytics`, `pgdelta`) | `supabase/config.jsonc` | `INSTALLED BUT UNUSED` |
| Arsip rencana, laporan, & catatan deployment historis | `docs/archive/` | `LEGACY` (arsip dokumentasi) |

---

## I. Overall Architecture Diagram

```mermaid
flowchart LR
  subgraph Client["Browser Tamu / Admin (Static SPA - Zero Framework)"]
    HTML["index.html + styles.css\n(7 views + Inter / Source Serif 4)"]
    JS["Vanilla JS\napp.js + upload.js + frames.js + zip.js"]
    SDK["@supabase/supabase-js 2.49.4\n(jsDelivr UMD CDN)"]
    DEMO["Mode Demo Lokal\n(IndexedDB + localStorage)"]
    HTML --> JS
    JS --> SDK
    JS -. "jika config kosong" .-> DEMO
  end

  subgraph Hosting["Hosting & Routing"]
    VERCEL["Vercel\n(vercel.json: /e/:slug -> /index.html)\nBuild: scripts/generate-config.mjs"]
  end

  subgraph Supabase["Supabase Platform"]
    AUTH["Supabase Auth\n(Email/Password + MFA TOTP aal2)"]
    subgraph EF["Edge Functions (Deno v2 / TypeScript)"]
      PUB["get-public-gallery\ncreate-guest-upload\nsubmit-memory"]
      ADM["admin-manage\n(verify_jwt + aal2, 15 actions)"]
      CRN["cleanup-expired-events\n(x-cleanup-secret)"]
    end
    DB[("PostgreSQL (major v17)\npublic + private schemas\n10 migrations + RLS + RPCs")]
    STG[("Supabase Storage\nbucket: digitalk-media\n(private, max 10 MB)")]
    CRON["pg_cron + pg_net + Vault\n(harian 03:00 WIB)"]
  end

  VERCEL -->|"Static HTML/CSS/JS + config.js"| Client
  SDK -->|"Auth & TOTP MFA"| AUTH
  JS -->|"HTTPS JSON (fetch + CORS allowlist)"| PUB
  JS -->|"HTTPS JSON + Bearer JWT aal2"| ADM
  SDK -->|"uploadToSignedUrl"| STG
  PUB --> DB
  PUB --> STG
  ADM --> DB
  ADM --> STG
  ADM --> AUTH
  CRON -->|"HTTP POST"| CRN
  CRN --> STG
  CRN --> DB
```
