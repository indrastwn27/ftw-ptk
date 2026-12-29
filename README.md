# E-FIT TPK Pontianak (Next.js + Supabase)

Versi modern berbasis **Next.js (App Router, TypeScript, Tailwind CSS)** dan **Supabase (PostgreSQL + Storage)** yang terpisah dari proyek Laravel lokal `ftw-tpk-pontianak`. Seluruh ambang batas klinis (Tekanan Darah, SpO₂, Denyut Nadi, Suhu Tubuh) dan referensi acuan 100% dinamis mengikuti tabel `ftw_settings`.

## Cara Menjalankan di macOS

1. **Ekstrak file ZIP** ini ke dalam folder `~/Documents` sehingga lokasinya menjadi:
   `~/Documents/ftw-tpk-nextjs`

2. **Setup Database di Supabase:**
   - Buka dashboard Supabase project `ftw-tpk-pontianak`.
   - Buka menu **SQL Editor** → **New query**.
   - Buka file `supabase/schema.sql`, *copy* seluruh isinya, lalu klik **Run** di Supabase.

3. **Isi Environment Variables:**
   Buka terminal macOS, masuk ke folder proyek, lalu salin file contoh `.env.local`:
   ```bash
   cd ~/Documents/ftw-tpk-nextjs
   cp .env.local.example .env.local
   ```
   Buka `.env.local` lalu isi `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` dari menu **Project Settings → API** di Supabase.

4. **Install Dependency & Jalankan Aplikasi:**
   ```bash
   npm install
   npm run dev
   ```
   Buka browser di **http://localhost:3000**.
