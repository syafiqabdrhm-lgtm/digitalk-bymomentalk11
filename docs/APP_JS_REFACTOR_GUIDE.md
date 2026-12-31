# Panduan Aman Pemecahan `digitalk_by_momentalk/js/app.js`

Panduan ini adalah *playbook* operasional untuk memecah [`digitalk_by_momentalk/js/app.js`](../digitalk_by_momentalk/js/app.js) (**3.294 baris**) menjadi modul-modul kecil yang mudah dirawat **tanpa bundler** (memakai pola **UMD + `<script defer>`** yang sama dengan `zip.js`, `upload.js`, dan `frames.js`).

> **Prinsip Utama:** Jangan pernah memecah seluruh file sekaligus dalam satu langkah. Lakukan **satu modul per commit** di branch Git terpisah, lalu jalankan unit test dan E2E test di setiap akhir tahap.

---

## 1. Aturan Emas Sebelum Mulai

1. **Selalu bekerja di branch terpisah dari `main`:**
   ```powershell
   git status
   git switch -c refactor/split-app-js
   ```
   Pastikan `git status` bersih sebelum mulai.
2. **Jangan mengubah perilaku fitur sambil memecah file:** Refactor berarti memindahkan kode persis seperti aslinya (tanpa sekalian redesign UI atau ganti logika). Kalau ada bug atau ide perbaikan, catat dan kerjakan di *commit* berbeda.
3. **Wajib periksa urutan `<script defer>` di `digitalk_by_momentalk/index.html`:** Modul baru harus dimuat **sebelum** `/js/app.js`.
4. **Jangan memindahkan UI helper ke modul data:** Contoh nyata di `app.js`: fungsi `setUploadFeedback` (`384`), `revokeFrameDraftPreview` (`403`), dan `clearFrameDraft` (`409`) berada di bawah komentar `LOCAL DEMO DB`, tetapi sebenarnya adalah **UI/draft helper** — biarkan di `app.js` (atau pindahkan ke `admin.js`).

---

## 2. Pola Standar Modul (UMD / Namespace Global)

Gunakan pola persis seperti `js/zip.js`, `js/upload.js`, dan `js/frames.js` agar bisa dipakai di **browser** sekaligus diuji langsung di **Node.js (`node:test`)**:

```js
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DigitalkDemoDb = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function openDb(dbName, storeName) {
    return new Promise((resolve, reject) => {
      // ...
    });
  }

  return { openDb };
});
```

### Aturan desain antar-modul (anti `ReferenceError`)
- **Oper *state* / konfigurasi lewat parameter atau fungsi `create...({ ... })`**, jangan biarkan modul helper membaca variabel privat milik `app.js` secara diam-diam.
- **Jangan duplikasi `state`:** Satu-satunya pemilik objek `state` tetap `js/app.js`.
- **Satu modul = satu tanggung jawab jelas.**

---

## 3. Peta Pemecahan & Ketergantungan Lintas Modul

| Tahap | File Baru | Sumber Baris `app.js` | Tanggung Jawab | Ketergantungan dari `app.js` | Kontrak Tes di `tests/digitalk.test.mjs` |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | `js/demo-db.js` (`DigitalkDemoDb`) | `306–383` *(kecuali baris `384–414`)* | `openDemoDb`, `demoGetAll`, `demoSaveMemory`, `demoDeleteMemory`, `loadDemoSettings`, `saveDemoFrames` | `DB_NAME`, `STORE_NAME`, `DEFAULTS`, `DEFAULT_COVER_SETTINGS`, `normalizeCoverSettings`, `normalizeFrameTransform` | Tidak ada |
| **2** | `js/album.js` (`DigitalkAlbum`) | `1657–1809` | Render galeri, pencarian, download tunggal & ZIP | `state.memories`, `state.event`, `DigitalkZip`, `escapeHtml`, `toast`, `formatDateTimeDisplay` | Baris `300–304` (`has_more`, `failedCount`, larangan `if (!res.ok) continue;`) |
| **3** | `js/hero-cover.js` (`DigitalkHeroCover`) | `573–819` *(bagian cover)* & `2879–3020` *(draft/drag)* | Apply cover, preview desktop 16:9 / mobile 9:16, drag fokus & zoom | `state.cover*`, `DEFAULT_COVER_SETTINGS`, `normalizeCoverSettings`, `DigitalkUpload`, `toast` | Tidak ada regex khusus, tapi ikut dicek larangan *Hero Frame Overlay* (`1024`) |
| **4** | `js/capture.js` (`DigitalkCapture`) | `894–1656` | Carousel bingkai, kamera depan/belakang, perekam audio 60s, validasi & submit kenangan | `state.camera*`, `state.audio*`, `state.frames`, `DigitalkFrames`, `DigitalkUpload`, `callEdgeFunction`, `uploadToSignedStorage` | Baris `304`, `487–488`, `1015`, `1094–1099` |
| **5** | `js/admin.js` (`DigitalkAdmin`) | `1810–3279` *(sisa admin)* | Login, MFA TOTP (`aal2`), CRUD acara, editor bingkai, moderasi, demo admin | `supabaseClient`, `state.admin*`, `state.frameDraft`, `callEdgeFunction`, `showConfirmDialog`, `toast` | Baris `489`, `1016` |
| **Inti** | `js/app.js` (sisa ~450–550 baris) | `1–305`, `384–572`, `820–893`, `3280–3294` | `evaluateClientConfig`, `state`, helper API (`callEdgeFunction`, `uploadToSignedStorage`), navigasi `showView`, `INIT` | — | Baris `208–210`, `490`, `680–681` |

> **Alternatif lebih ringkas untuk `api.js`:** Jika `callEdgeFunction` dan `uploadToSignedStorage` ikut dipisah ke `js/api.js` (~120 baris), perbarui juga tes baris `208–210` agar memeriksa gabungan semua file JS.

---

## 4. Urutan `<script defer>` yang Benar di `index.html`

Saat semua tahap selesai, urutan pemuatan di bagian bawah `digitalk_by_momentalk/index.html` menjadi:

```html
<script defer src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.min.js" crossorigin="anonymous"></script>
<script defer src="/config.js"></script>
<script defer src="/js/zip.js"></script>
<script defer src="/js/upload.js"></script>
<script defer src="/js/frames.js"></script>
<script defer src="/js/demo-db.js"></script>
<script defer src="/js/hero-cover.js"></script>
<script defer src="/js/album.js"></script>
<script defer src="/js/capture.js"></script>
<script defer src="/js/admin.js"></script>
<script defer src="/js/app.js"></script>
```

---

## 5. Cara Menyesuaikan `tests/digitalk.test.mjs` Secara Aman

Sebelum Tahap 2 dimulai, tambahkan helper kecil di `tests/digitalk.test.mjs` agar pemeriksaan teks keamanan dan kontrak tidak hanya membaca `app.js`, tetapi membaca **seluruh file** `digitalk_by_momentalk/js/*.js`:

```js
function readAllFrontendJs() {
  const jsDir = path.join(rootDir, 'digitalk_by_momentalk', 'js');
  return fs.readdirSync(jsDir)
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => fs.readFileSync(path.join(jsDir, f), 'utf8'))
    .join('\n');
}
```

Ganti pengecekan `appJs` di baris `199`, `300`, `486`, `679`, `1014`, dan `1093` sesuai kebutuhan:
- Aturan **larangan keamanan** (`service_role|sb_secret`, `putSignedUpload`, `if (!res.ok) continue;`, referensi *Hero Frame Overlay* di baris `616`, `896`, `1024`) **wajib tetap diperiksa di semua file JS** — bahkan lebih ketat dari sebelumnya.
- Tambahkan setiap file JS baru ke array daftar file pada tes baris `616`, `896`, dan `1024`.

---

## 6. Checklist Verifikasi di Setiap Akhir Tahap

Jalankan **setiap kali selesai memecah 1 modul**:

1. **Unit & contract test:**
   ```powershell
   node --test tests/digitalk.test.mjs
   ```
   Wajib **lulus semua (`fail 0`)**.
2. **E2E test browser (desktop & mobile Pixel 5):**
   ```powershell
   npx playwright test
   ```
   Wajib **lulus semua**.
3. **Cek perubahan dengan Git:**
   ```powershell
   git status
   git diff --stat
   ```
   Pastikan hanya file yang memang dimaksud tahap tersebut yang berubah.
4. **Cek tidak ada error di console browser** saat membuka `http://localhost:3000/` (`node tests/e2e/static-server.mjs`) untuk alur yang baru dipindahkan.
5. **Simpan *Save Point* per tahap:**
   ```powershell
   git add digitalk_by_momentalk/index.html digitalk_by_momentalk/js/ tests/digitalk.test.mjs
   git commit -m "refactor(js): extract demo-db.js from app.js"
   ```

---

## 7. Prosedur Darurat / *Rollback* Jika Terjadi Bug

Karena setiap tahap punya *commit* sendiri di branch `refactor/split-app-js`, Anda selalu aman:

- **Membatalkan perubahan yang belum di-*commit*:**
  ```powershell
  git restore digitalk_by_momentalk/ tests/digitalk.test.mjs
  ```
- **Membatalkan 1 *commit* tahap terakhir yang ternyata bermasalah (aman, tanpa menghapus riwayat):**
  ```powershell
  git revert HEAD
  ```
- **Kembali ke branch `main` yang 100% stabil:**
  ```powershell
  git switch main
  ```
- **Mencari tahap mana yang memunculkan bug:**
  ```powershell
  git log --oneline main..HEAD
  git diff <commit-lama>..<commit-baru>
  ```

---

## 8. Selesai & Penggabungan ke `main`

Setelah semua tahap lulus `node --test tests/digitalk.test.mjs` dan `npx playwright test`:

```powershell
git switch main
git merge --no-ff refactor/split-app-js
```

> Menggunakan `--no-ff` membuat satu penanda rapi di riwayat Git bahwa seluruh pemecahan `app.js` berasal dari satu rangkaian refactor yang teruji.
