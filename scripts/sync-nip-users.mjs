import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const envPath = path.join(process.cwd(), '.env.local');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('NEXT_PUBLIC_SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum ada di .env.local');
  process.exit(1);
}

const resetPassword = process.argv.includes('--reset');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const [{ data: employees, error: empErr }, { data: allProfiles }] = await Promise.all([
  supabase.from('employees').select('id, nipp_nrp, nama_lengkap, jabatan, is_active').not('nipp_nrp', 'is', null),
  supabase.from('profiles').select('id, email, role, nipp_petugas'),
]);

if (empErr) {
  console.error('Gagal membaca tabel employees:', empErr.message);
  process.exit(1);
}

const profileByNip = new Map();
for (const p of allProfiles || []) {
  const pn = String(p.nipp_petugas || '').replace(/\s+/g, '').trim();
  if (pn) profileByNip.set(pn, p);
}

const existingUsers = new Map();
let page = 1;
while (true) {
  const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) {
    console.error('Gagal membaca auth.users:', error.message);
    process.exit(1);
  }
  const users = data?.users || [];
  for (const u of users) {
    if (u.email) existingUsers.set(u.email.toLowerCase(), u.id);
  }
  if (users.length < 1000) break;
  page++;
}

let created = 0;
let updated = 0;
let skipped = 0;
const seenNip = new Set();

for (const emp of employees || []) {
  const nip = String(emp.nipp_nrp || '').replace(/\s+/g, '').trim();
  if (!nip || nip === '-' || seenNip.has(nip)) continue;
  seenNip.add(nip);

  if (nip.length < 6) {
    console.log(`[SKIP <6 char] ${emp.nama_lengkap} (${nip})`);
    skipped++;
    continue;
  }

  const email = `${nip.toLowerCase()}@tpk-pontianak.local`;
  const existingByNip = profileByNip.get(nip);
  let userId = existingByNip?.id || existingUsers.get(email.toLowerCase());

  if (!userId) {
    const { data: createdRes, error: createErr } = await supabase.auth.admin.createUser({
      email,
      password: nip,
      email_confirm: true,
      user_metadata: { name: emp.nama_lengkap, nip },
    });
    if (createErr || !createdRes?.user) {
      console.log(`[GAGAL] ${emp.nama_lengkap} (${nip}): ${createErr?.message || 'unknown error'}`);
      skipped++;
      continue;
    }
    userId = createdRes.user.id;
    existingUsers.set(email.toLowerCase(), userId);
    created++;
  } else if (resetPassword) {
    await supabase.auth.admin.updateUserById(userId, { password: nip });
    updated++;
  }

  if (!existingByNip && !allProfiles?.some((p) => p.id === userId)) {
    await supabase.from('profiles').insert({
      id: userId,
      name: emp.nama_lengkap,
      email,
      jabatan: emp.jabatan || 'Petugas FTW',
      role: 'petugas',
      nipp_petugas: nip,
      is_active: emp.is_active !== false,
    });
  } else {
    await supabase
      .from('profiles')
      .update({
        name: emp.nama_lengkap,
        jabatan: emp.jabatan || 'Petugas FTW',
        nipp_petugas: nip,
      })
      .eq('id', userId);
  }
}

console.log(`Selesai! Baru dibuat: ${created}, Reset password: ${updated}, Dilewati: ${skipped}`);
