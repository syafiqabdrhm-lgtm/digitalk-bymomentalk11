# Post-UI Audit Follow-Up — Phase 1: Environment Safety & Audit Verification

Tanggal: 24 Desember 2026
Lingkup: **Keamanan konfigurasi lokal & verifikasi audit (READ-ONLY terhadap remote).**
Database, migration, `db push`, deployment, RLS, Storage policies, Auth settings, Secrets, dan Production: **TIDAK diubah.**

---

## 1. Environment Safety Status

Status: **`SAFE / PROTECTED`**

- Workspace lokal kini terhubung ke **Supabase Staging (`digitalk-staging` / `<STAGING_PROJECT_REF>`)**, bukan lagi Production (`<PROD_PROJECT_REF>`).
- Seluruh referensi Production di `supabase/.temp/` (`project-ref`, `linked-project.json`, dan `pooler-url`) sudah dibersihkan secara lokal.
- File `digitalk_by_momentalk/config.js` sudah mengarah ke Staging (`https://<STAGING_PROJECT_REF>.supabase.co`, publishable key saja) dan masuk `.gitignore`.
- Seluruh Edge Functions (`supabase/functions/*/index.ts`) bebas dari hardcoded project ref Production maupun Staging.
- `supabase/.temp/` diabaikan oleh `.gitignore` sehingga tidak ikut ter-commit.

---

## 2. Project Ref Verification

### A. Temuan Sebelum Perbaikan
| Lokasi | Nilai Sebelumnya | Risiko |
|---|---|---|
| `supabase/.temp/project-ref` | `<PROD_PROJECT_REF>` (**Production**) | Perintah CLI dengan `--remote` (tanpa `=<ref>`) berisiko menargetkan Production secara tidak sengaja. |
| `supabase/.temp/linked-project.json` | `{"ref":"<PROD_PROJECT_REF>","name":"digitalk-production",...}` | Metadata linked project mengarah ke Production. |
| `supabase/.temp/pooler-url` | Mengandung `<PROD_PROJECT_REF>` (**Production**) | Pooler URL CLI mengarah ke database Production. |
| `digitalk_by_momentalk/config.js` | `https://<STAGING_PROJECT_REF>.supabase.co` (**Staging**) | Aman (publishable key saja, gitignored). |
| `tests/e2e/digitalk.spec.js` | `STAGING_REF` & `PRODUCTION_REF` | Aman (dipakai oleh pagar pemblokir Production). |
| MCP `supabase-digitalk-audit` | Tidak digunakan pada audit ini; **jangan mengasumsikan** target MCP tanpa memeriksa project ref secara eksplisit. | Seluruh verifikasi remote memakai `supabase.cmd ... --remote=<STAGING_PROJECT_REF>`. |

### B. Tindakan Lokal yang Dilakukan
Tanpa melakukan request mutasi ke Supabase maupun memanggil `supabase link` jarak jauh:
1. Mengubah isi lokal `supabase/.temp/project-ref` menjadi `<STAGING_PROJECT_REF>`.
2. Menghapus metadata Production usang `supabase/.temp/linked-project.json` dan `supabase/.temp/pooler-url`.

### C. Hasil Verifikasi Setelah Perbaikan
- Output `Get-Content supabase/.temp/project-ref`: **`<STAGING_PROJECT_REF>`**
- Output `supabase.cmd migration list --remote=<STAGING_PROJECT_REF>`: **`Target: project <STAGING_PROJECT_REF>`** *(tidak lagi berlabel `(not the linked project)`)*, **`10 / 10` migrations sinkron**.
- Output `supabase.cmd migration list` *(tanpa `--remote`)*:
  ```text
  Target: local stack (127.0.0.1:54322) · default; pass --remote for digitalk-staging (<STAGING_PROJECT_REF>)
  ```
  *(Gagal terhubung ke Postgres lokal karena Docker lokal tidak dijalankan — mengonfirmasi CLI default aman ke local stack, dan `--remote` merujuk ke `digitalk-staging (<STAGING_PROJECT_REF>)`, bukan Production.)*

### D. Rekomendasi Keamanan Workspace
- Tetap biasakan menyertakan `--remote=<STAGING_PROJECT_REF>` secara eksplisit pada perintah Staging.
- Jika kelak benar-benar siap menyentuh Production, lakukan melalui pipeline terpisah atau review eksplisit dengan `--remote=<PROD_PROJECT_REF>` (jangan menempelkan Production di `.temp/` selama pengembangan harian).

---

## 3. `ALLOWED_ORIGINS` Recommendation

- **Status saat ini di Staging (`<STAGING_PROJECT_REF>`):** `http://localhost:3000,http://127.0.0.1:3000,http://<LAN_IP>:3000` *(dipertahankan sementara, **tidak diubah** pada Phase 1 karena masih dipakai untuk pengujian langsung dari HP Anda).*
- **Alasan keberadaan `http://<LAN_IP>:3000`:** ditambahkan sementara atas persetujuan sebelumnya untuk mengatasi `Load failed` (CORS `403`) saat membuka server lokal laptop dari browser HP di jaringan Wi-Fi yang sama.
- **Konfigurasi akhir yang direkomendasikan setelah uji perangkat HP selesai:**
  - **Staging:** kembalikan ke `http://localhost:3000,http://127.0.0.1:3000` (tambahkan domain preview Staging Vercel bila nanti di-host di Vercel Staging).
    ```powershell
    .\node_modules\.bin\supabase.cmd secrets set ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000 --remote=<STAGING_PROJECT_REF> --yes
    ```
  - **Production:** **hanya** domain HTTPS produksi resmi (tanpa `localhost`, `127.0.0.1`, maupun IP LAN lokal).

---

## 4. Responsive Matrix Reconciliation (`41 / 41`)

Kenapa hasilnya **`41 / 41`** dan bukan `6 × 7 = 42`?

Pada [responsive-audit.cjs](<LOCAL_ARTIFACT>/scratch/responsive-audit.cjs), langkah `capWish` (panel **2. Ucapan & pesan suara** terpisah) **hanya ada pada breakpoint `≤ 900px`**. Pada desktop `1440px`, panel `Foto kenangan` dan `Ucapan & pesan suara` tampil **bersamaan dalam 1 halaman 2-kolom** (`capPhoto` + panel ucapan sekaligus), sehingga tidak ada state `capWish` terpisah:

| Viewport | `home` | `how` | `frame` | `capPhoto` | `capWish` | `album` | `admin` | Jumlah Diuji |
|---|---|---|---|---|---|---|---|---|
| `320px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | **7** |
| `375px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | **7** |
| `390px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | **7** |
| `430px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | **7** |
| `768px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | `0px` | **7** |
| `1440px` | `0px` | `0px` | `0px` | `0px` *(2 kolom sekaligus)* | *N/A (`> 900px`)* | `0px` | `0px` | **6** |
| **Total** | **6** | **6** | **6** | **6** | **5** | **6** | **6** | **`41 / 41`** |

- **Perhitungan tepat:** `(5 × 7) + (1 × 6) = 35 + 6 = 41` kombinasi valid.
- **Kombinasi valid yang terlewat:** **`0`**. Seluruh kombinasi valid bebas horizontal overflow (`0 px`).

---

## 5. Admin MFA Findings (Pemeriksaan Statis)

### A. Frontend ([app.js](../../../digitalk_by_momentalk/js/app.js#L1640-L1845))
- **Gate sesi:** `openAdminView()` memeriksa `supabaseClient.auth.getSession()`; bila kosong langsung menampilkan `#admin-login-box`.
- **Gate MFA `aal2`:** memeriksa `supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel()`:
  - Jika `aalErr` → kembali ke `login`.
  - Jika `currentLevel === 'aal2'` → membuka `#admin-workspace` dan memuat data lewat `admin-manage`.
  - Jika belum `aal2` → memeriksa `listFactors().totp`: jika sudah ada faktor `verified`, menampilkan `#admin-mfa-verify-box`; jika belum, memanggil `startTotpEnrollment()`.
- **Verifikasi kode 6 digit:** `submitTotpCode()` memvalidasi `/^\d{6}$/` lalu memanggil `mfa.challengeAndVerify(...)`, dan baru memanggil `openAdminView()` ulang setelah berhasil.
- **Fallback error:** jika `admin-manage` mengembalikan `mfa_required` atau `401`, frontend otomatis kembali memanggil `openAdminView()` agar user diminta login/verifikasi ulang.
- **Logout:** `supabaseClient.auth.signOut()` mengakhiri sesi.
- **Catatan pembatasan UI:** menyembunyikan tombol `Kelola Album` di URL acara hanya pembatasan navigasi frontend, **bukan** mekanisme otorisasi utama.

### B. Backend ([_shared/supabase.ts](../../../supabase/functions/_shared/supabase.ts#L72-L150)) & RLS
- `requireAdminAal2(req)` (dipanggil di awal `admin-manage/index.ts:123` sebelum seluruh aksi admin) memverifikasi **5 lapis secara berurutan**:
  1. Bearer token wajib ada (`401 unauthorized`).
  2. `userClient.auth.getClaims(token)` valid (`401 invalid_token`).
  3. `userClient.auth.getUser(token)` aktif dan `user.id === claims.sub` (`401 invalid_session`).
  4. Non-anonim (`claims.is_anonymous !== true && !user.is_anonymous`, `403 forbidden`).
  5. Terdaftar di tabel `public.admin_profiles` (`403 not_admin`).
  6. `claims.aal === 'aal2'` (`403 mfa_required`).
- **Gateway & Database:** `admin-manage` memiliki `verify_jwt = true` (`supabase/config.jsonc` & Staging v7); tabel `events`, `event_frames`, dan `memories` masing-masing memiliki restrictive/explicit policy `require aal2 for ...` di Postgres.

### C. Pengujian Manual MFA yang Masih Diperlukan
*(Tidak dilakukan pada Phase 1 agar tidak mengubah akun/sesi Staging)*
1. Login akun Admin di Staging (`http://localhost:3000`) → pastikan **tidak** langsung masuk dashboard sebelum memasukkan kode 6 digit TOTP.
2. Masukkan kode 6 digit salah → pastikan ditolak dengan pesan error jelas.
3. Masukkan kode 6 digit valid → pastikan dashboard terbuka dan aksi `Simpan posisi` / moderasi berhasil.
4. Uji logout (`Keluar admin`) → pastikan kembali ke layar login.
5. *(Opsional)* Uji login dengan akun non-admin terautentikasi → pastikan ditolak (`403 not_admin`).

---

## 6. File yang Berubah

| File | Perubahan |
|---|---|
| `supabase/.temp/project-ref` | Diubah lokal dari `<PROD_PROJECT_REF>` → `<STAGING_PROJECT_REF>` (gitignored). |
| `supabase/.temp/linked-project.json` | Dihapus lokal (metadata Production usang, gitignored). |
| `supabase/.temp/pooler-url` | Dihapus lokal (pooler URL Production usang, gitignored). |
| `POST_UI_FOLLOWUP_PHASE1_REPORT.md` | Laporan Phase 1 ini (file baru). |

**Tidak ada** file source code aplikasi (`digitalk_by_momentalk/`, `supabase/functions/`, `supabase/migrations/`, `tests/`) yang diubah.

---

## 7. Bukti Tidak Ada Perubahan Production

- Tidak ada perintah `db push`, `migration`, `functions deploy`, `secrets set`, `storage`, `auth`, maupun `link` yang dijalankan terhadap `<PROD_PROJECT_REF>`.
- Satu-satunya perintah CLI jaringan pada Phase 1 adalah `supabase.cmd migration list` (read-only) yang mengonfirmasi target **`<STAGING_PROJECT_REF>` (Staging)** dengan `10 / 10` migrations sinkron.

---

## 8. Next Recommended Phase

**Phase 2 (setelah Anda menyetujui):**
1. Implementasi tombol **Ganti kamera depan / belakang (`user` ↔ `environment`)** pada `#view-capture`.
2. Deteksi eksplisit `MediaRecorder.isTypeSupported(...)` untuk kompatibilitas rekaman audio di **iOS Safari** (`audio/mp4` vs `audio/webm`).
3. Dilanjutkan uji manual HP fisik + login Admin MFA `aal2` di Staging, lalu pembersihan sementara `http://<LAN_IP>:3000` dari `ALLOWED_ORIGINS` Staging sebelum `READY FOR PRODUCTION REVIEW`.

*(Berhenti di sini sesuai instruksi. Tidak ada implementasi kamera/audio maupun perubahan remote yang dimulai.)*
