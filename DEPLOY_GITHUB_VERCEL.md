# Panduan Upload ke GitHub & Tayang di Vercel

Setelah **Tahap 1–3** di Supabase selesai, ikuti langkah ini agar website **digitalk by momentalk** tayang online dengan alamat aman (HTTPS) sehingga kamera dan mikrofon di HP tamu berjalan lancar.

---

## 1. Simpan Proyek ke GitHub

1. Buat repositori baru di GitHub (misalnya `digitalk-by-momentalk`).
2. Di folder proyek komputer Anda, jalankan:
   ```powershell
   git init
   git add .
   git commit -m "Digitalk v2.3: database, edge functions, frames, album zip, and admin MFA"
   git branch -M main
   git remote add origin https://github.com/<USERNAME_GITHUB>/digitalk-by-momentalk.git
   git push -u origin main
   ```
   *(File rahasia `.env`, `digitalk_by_momentalk/config.js`, `supabase/.temp/`, dan `supabase/backups/` otomatis diabaikan oleh `.gitignore`. Jangan pernah memasukkan `sb_secret_`, `service_role`, access token, atau password database ke Git.)*

---

## 2. Tayangkan di Vercel

1. Masuk ke [Vercel](https://vercel.com), pilih **Add New → Project**, lalu pilih repositori `digitalk-by-momentalk`.
2. Biarkan **Root Directory** di root proyek (`.`) — Vercel otomatis membaca [vercel.json](vercel.json) untuk menyajikan folder `digitalk_by_momentalk`.
3. Masuk ke **Environment Variables** pada proyek Vercel, lalu tambahkan:
   - `DIGITALK_SUPABASE_URL` = `https://<PROD_PROJECT_REF>.supabase.co`
   - `DIGITALK_SUPABASE_PUBLISHABLE_KEY` = *(salin Publishable Key dari Supabase Dashboard → Settings → API Keys)*
   - *(Opsional)* `DIGITALK_DEFAULT_EVENT_SLUG` = *(slug acara utama jika ingin halaman awal langsung memuat acara tertentu)*
4. Klik **Deploy**.

---

## 3. Sambungkan Domain Vercel ke Supabase

1. Setelah mendapat alamat Vercel (misal `https://digitalk-by-momentalk.vercel.app`), perbarui secret `ALLOWED_ORIGINS` di Supabase:
   ```powershell
   npx supabase secrets set ALLOWED_ORIGINS="https://digitalk-by-momentalk.vercel.app"
   ```
2. Di **Supabase Dashboard → Authentication → URL Configuration**, masukkan alamat Vercel ke **Site URL** dan **Redirect URLs**.
3. Format tautan QR tamu yang bisa langsung dipakai:
   - `https://digitalk-by-momentalk.vercel.app/?event=nama-acara`
   - atau `https://digitalk-by-momentalk.vercel.app/e/nama-acara`
