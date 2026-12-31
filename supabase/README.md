# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

## Bootstrap Admin Database Baru (Privat)

Migrasi `migrations/20261219013837_register_initial_admins.sql` sengaja menggunakan email placeholder `@example.invalid` di repository publik agar tidak mengekspos email admin asli (nomor versi migrasi tetap dipertahankan untuk konsistensi riwayat).

Untuk mendaftarkan akun admin pada database baru secara aman:
1. Buat minimal 2 akun user melalui **Supabase Dashboard → Authentication → Users → Add user**.
2. Daftarkan UUID masing-masing user ke `public.admin_profiles` langsung lewat **SQL Editor** Supabase Dashboard (jangan pernah commit email atau UUID admin asli ke Git).
3. Panduan lengkap tersedia di [docs/02_TAHAP_1_2_EXECUTION_GUIDE.md](docs/02_TAHAP_1_2_EXECUTION_GUIDE.md) (bagian 1.3).

[Supabase](https://supabase.com) is an open source Postgres development platform.
