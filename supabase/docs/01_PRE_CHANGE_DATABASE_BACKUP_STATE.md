# Dokumentasi Kondisi Database Sebelum Perubahan (Pre-Change Snapshot & Backup Guide)

- **Project:** `digitalk-production` (`project_ref`: `<PROD_PROJECT_REF>`)
- **Tanggal Audit Snapshot:** 2026-12-10
- **Sumber Data:** Verifikasi read-only via MCP `supabase-digitalk-audit` (`list_tables`, `list_storage_buckets`, `list_migrations`, `get_advisors`, dan `SELECT` pada katalog PostgreSQL).
- **Status:** **READ-ONLY SNAPSHOT** — Belum ada perubahan yang diterapkan ke database production.

---

## 1. Prosedur Backup Fisik Sebelum Menjalankan Migrasi (Wajib)

Sebelum Product Owner menyetujui penerapan migrasi apa pun ke `digitalk-production`:
1. **Dashboard Backup / PITR:** Pastikan backup harian / Point-in-Time Recovery di Supabase Dashboard (`Database > Backups`) telah menghasilkan restore point terbaru sebelum eksekusi.
2. **Logical Schema + Data Dump (`pg_dump` lokal):**
   ```bash
   # Backup schema saja (public & storage policies)
   supabase db dump --linked -f backup_schema_before_hardening.sql

   # Backup data tabel public (events, memories, admin_profiles)
   supabase db dump --linked --data-only --schema public -f backup_data_public_before_hardening.sql
   ```
3. **Export ACL & Policies Snapshot:** Simpan hasil `pg_class.relacl` dan `pg_policies` di dokumen ini sebagai referensi rollback exact.

---

## 2. Snapshot Struktur & Data Saat Ini

### 2.1 Ringkasan Jumlah Record (`SELECT COUNT(*)`)
| Tabel | Row Count Aktual | Estimasi `pg_class.reltuples` |
|---|---|---|
| `public.events` | `1` | `-1` |
| `public.memories` | `0` | `-1` |
| `public.admin_profiles` | `1` | `-1` |

*(Konten baris tidak diakses demi privasi dan keamanan.)*

### 2.2 Skema Tabel & Constraints
1. **`public.events`** (`rls_enabled = true`, `force_rls = false`, owner `postgres`):
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text)`
   - `couple_names text NOT NULL CHECK (char_length(couple_names) >= 2 AND char_length(couple_names) <= 120)`
   - `event_date date NULL`
   - `welcome_message text NOT NULL DEFAULT 'Every moment has a story, every guest has a word.'::text CHECK (char_length(welcome_message) <= 500)`
   - `status public.event_status NOT NULL DEFAULT 'draft'::event_status` (enum: `'draft'`, `'active'`, `'archived'`)
   - `cover_image_path text NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - `updated_at timestamptz NOT NULL DEFAULT now()`
   - Trigger: menggunakan `public.set_updated_at()` sebelum update.

2. **`public.memories`** (`rls_enabled = true`, `force_rls = false`, owner `postgres`):
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE` (`memories_event_id_fkey`)
   - `guest_name text NOT NULL CHECK (char_length(guest_name) >= 1 AND char_length(guest_name) <= 70)` (`memories_guest_name_length`)
   - `wish text NOT NULL CHECK (char_length(wish) >= 1 AND char_length(wish) <= 600)` (`memories_wish_length`)
   - **`photo_path text NOT NULL`** *(wajib — tidak boleh diubah menjadi nullable)*
   - **`audio_path text NULL`** *(opsional)*
   - `status public.memory_status NOT NULL DEFAULT 'pending'::memory_status` (enum: `'pending'`, `'approved'`, `'rejected'`)
   - `submitted_at timestamptz NOT NULL DEFAULT now()`
   - Index tercatat advisor: `memories_event_submitted_idx` pada `public.memories`.

3. **`public.admin_profiles`** (`rls_enabled = true`, `force_rls = false`, owner `postgres`):
   - `user_id uuid PRIMARY KEY REFERENCES auth.users(id)` (`admin_profiles_user_id_fkey`)
   - `display_name text NOT NULL DEFAULT 'Momentalk Admin'::text`
   - `created_at timestamptz NOT NULL DEFAULT now()`

### 2.3 Table Privileges (`pg_class.relacl`)
Semua ketiga tabel saat ini memiliki ACL identik:
`{postgres=arwdDxtm/postgres,anon=Dxtm/postgres,authenticated=Dxtm/postgres,service_role=Dxtm/postgres}`

- `anon`: `SELECT=false`, `INSERT=false`, `UPDATE=false`, `DELETE=false`, **`TRUNCATE=true`**
- `authenticated`: `SELECT=false`, `INSERT=false`, `UPDATE=false`, `DELETE=false`, **`TRUNCATE=true`**
- `service_role`: `SELECT=false`, `INSERT=false`, `UPDATE=false`, `DELETE=false`, **`TRUNCATE=true`** *(namun `rolbypassrls=true`)*

### 2.4 RLS Policies Saat Ini (`pg_policies` schema `public`)
1. `public.admin_profiles`: `"admin reads own profile"` — `PERMISSIVE`, `SELECT`, `{authenticated}`, `USING (user_id = auth.uid())`, `WITH CHECK null`.
2. `public.events`: `"admins manage events"` — `PERMISSIVE`, `ALL`, `{authenticated}`, `USING is_digitalk_admin()`, `WITH CHECK is_digitalk_admin()`.
3. `public.events`: `"public reads active events"` — `PERMISSIVE`, `SELECT`, `{anon,authenticated}`, `USING (status = 'active'::event_status)`, `WITH CHECK null`.
4. `public.memories`: `"admins manage memories"` — `PERMISSIVE`, `ALL`, `{authenticated}`, `USING is_digitalk_admin()`, `WITH CHECK is_digitalk_admin()`.
5. `public.memories`: `"public reads approved memories for active events"` — `PERMISSIVE`, `SELECT`, `{anon,authenticated}`, `USING ((status = 'approved'::memory_status) AND (EXISTS (SELECT 1 FROM events e WHERE ((e.id = memories.event_id) AND (e.status = 'active'::event_status)))))`, `WITH CHECK null`.
- **Celah:** Tidak ada policy `INSERT` untuk `anon` pada `public.memories`.

### 2.5 Storage Bucket & Policies
- Bucket `digitalk-media`: `public = false`, `file_size_limit = 10485760` (10 MB), `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg']`.
- `storage.objects`: `rls_enabled = true`, **0 policy**.
- `storage.buckets`: `rls_enabled = true`, **0 policy**.

### 2.6 Functions & Security Advisors
- `public.is_digitalk_admin()`: `SECURITY DEFINER`, `SET search_path TO 'public'`, `EXECUTE` terbuka ke `PUBLIC` (`anon=true`, `authenticated=true`, `service_role=true`).
- `public.set_updated_at()`: `SECURITY INVOKER`, `search_path` mutable (`null`), `EXECUTE` terbuka ke `PUBLIC` (`anon=true`, `authenticated=true`, `service_role=true`).
- `list_migrations`: `[]` (kosong).
- **Advisors aktif:** `0011_function_search_path_mutable` (`set_updated_at`), `0028_anon_security_definer_function_executable` (`is_digitalk_admin`), `0029_authenticated_security_definer_function_executable` (`is_digitalk_admin`), `auth_leaked_password_protection`, `0003_auth_rls_initplan` (`admin_profiles`), `0006_multiple_permissive_policies` (`events`, `memories`), `0005_unused_index` (`memories_event_submitted_idx`).
