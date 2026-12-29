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
  console.error('Error: NEXT_PUBLIC_SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum ada di .env.local');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TARGET_USERS = [
  {
    name: 'Agus Arniza',
    email: 'agus.arniza@tpkpontianak.co.id',
    jabatan: 'Supporting Administrator Pelaporan Kinerja Terminal & Administrasi HSSE',
    role: 'admin',
    nipManual: '',
  },
  {
    name: 'Deddy Pitono Arie Yanto',
    email: 'deddy.pitono@tpkpontianak.co.id',
    jabatan: 'Officer Pelaporan Kinerja Terminal & Administrasi HSSE',
    role: 'admin',
    nipManual: '',
  },
  {
    name: 'M. Indra Gunawan',
    email: 'indra.gunawan@tpkpontianak.co.id',
    jabatan: 'Supervisor HSSE & Kinerja Operasi',
    role: 'admin',
    nipManual: '',
  },
  {
    name: 'Mochammad Loutfie Hidayat',
    email: 'loutfie.hidayat@tpkpontianak.co.id',
    jabatan: 'Terminal Head',
    role: 'admin',
    nipManual: '',
  },
  {
    name: 'Roland Sondang Frando Sianturi',
    email: 'roland.sianturi@tpkpontianak.co.id',
    jabatan: 'Manager Operasi',
    role: 'admin',
    nipManual: '',
  },
  {
    name: 'Andrya Mirza',
    email: 'andrya.mirza@tpkpontianak.co.id',
    jabatan: 'Supporting Operation Traffic Safety Capacity Control',
    role: 'petugas',
    nipManual: '',
  },
  {
    name: 'Nugraha Dwijaya',
    email: 'nugraha.dwijaya@tpkpontianak.co.id',
    jabatan: 'Supporting Operation Traffic Safety Capacity Control',
    role: 'petugas',
    nipManual: '',
  },
  {
    name: 'Suherman',
    email: 'suherman@tpkpontianak.co.id',
    jabatan: 'Supporting Operation Traffic Safety Capacity Control',
    role: 'petugas',
    nipManual: '',
  },
];

const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

const { data: employees, error: empErr } = await supabase
  .from('employees')
  .select('nama_lengkap, nipp_nrp');

if (empErr) {
  console.error('Gagal membaca employees:', empErr.message);
  process.exit(1);
}

const existingUsers = new Map();
let page = 1;
while (true) {
  const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) {
    console.error('Gagal membaca auth.users:', error.message);
    process.exit(1);
  }
  const list = data?.users || [];
  for (const u of list) {
    if (u.email) existingUsers.set(u.email.toLowerCase(), u.id);
  }
  if (list.length < 1000) break;
  page++;
}

function findNipInEmployees(targetName) {
  const t = norm(targetName);
  const exact = (employees || []).find((e) => norm(e.nama_lengkap) === t);
  if (exact?.nipp_nrp) return String(exact.nipp_nrp).replace(/\s+/g, '').trim();

  const words = t.split(' ').filter((w) => w.length >= 3);
  const partial = (employees || []).find((e) => {
    const en = norm(e.nama_lengkap);
    return words.length > 0 && words.every((w) => en.includes(w));
  });
  return partial?.nipp_nrp ? String(partial.nipp_nrp).replace(/\s+/g, '').trim() : '';
}

console.log('=== Sinkronisasi 8 Akun Pengelola & Petugas HSSE ===\n');

for (const u of TARGET_USERS) {
  const nip = (u.nipManual || findNipInEmployees(u.name)).replace(/\s+/g, '').trim();
  if (!nip || nip === '-') {
    console.log(`[BELUM ADA NIP] ${u.name} (${u.email}) -> Tidak ditemukan di Master Karyawan. Isi nipManual di script lalu jalankan ulang.`);
    continue;
  }
  if (nip.length < 6) {
    console.log(`[NIP < 6 CHAR] ${u.name} (${nip}) -> Supabase mewajibkan password minimal 6 karakter.`);
    continue;
  }

  let userId = existingUsers.get(u.email.toLowerCase());
  if (!userId) {
    const { data: res, error } = await supabase.auth.admin.createUser({
      email: u.email,
      password: nip,
      email_confirm: true,
      user_metadata: { name: u.name, nip },
    });
    if (error || !res?.user) {
      console.log(`[GAGAL] ${u.name}: ${error?.message || 'unknown error'}`);
      continue;
    }
    userId = res.user.id;
    console.log(`[BARU]    ${u.name} | Role: ${u.role.padEnd(7)} | Login NIP & Pass: ${nip}`);
  } else {
    const { error } = await supabase.auth.admin.updateUserById(userId, { password: nip });
    if (error) {
      console.log(`[GAGAL UPDATE PASS] ${u.name}: ${error.message}`);
      continue;
    }
    console.log(`[UPDATED] ${u.name} | Role: ${u.role.padEnd(7)} | Login NIP & Pass: ${nip}`);
  }

  await supabase.from('profiles').upsert(
    {
      id: userId,
      name: u.name,
      email: u.email,
      jabatan: u.jabatan,
      role: u.role,
      nipp_petugas: nip,
      is_active: true,
    },
    { onConflict: 'id' }
  );
}

console.log('\nSelesai! Akun di atas sekarang bisa login di /login menggunakan NIP sebagai Username dan Password.');
