'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Employee, Profile } from '@/lib/types';
import { recordAuditLog } from '@/lib/audit';

interface FormState {
  name: string;
  nipp_petugas: string;
  email: string;
  jabatan: string;
  role: 'super_admin' | 'admin' | 'petugas';
  password: string;
  confirmPassword: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  nipp_petugas: '',
  email: '',
  jabatan: '',
  role: 'petugas',
  password: '',
  confirmPassword: '',
};

function getDisplayLogin(u: Profile) {
  if (u.role === 'super_admin') return u.email || '-';
  if (u.nipp_petugas) return u.nipp_petugas;
  if (u.email && u.email.endsWith('@tpk-pontianak.local')) {
    return u.email.replace('@tpk-pontianak.local', '');
  }
  return u.email || '-';
}

export default function PenggunaPage() {
  const supabase = useMemo(() => createClient(), []);
  const [users, setUsers] = useState<Profile[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [empQuery, setEmpQuery] = useState('');
  const [empDropdownOpen, setEmpDropdownOpen] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<'all' | 'super_admin' | 'admin' | 'petugas'>('all');
  const [search, setSearch] = useState('');

  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [modalErr, setModalErr] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    const [{ data: { user } }, profRes, empRes] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from('profiles').select('*').order('role').order('name'),
      supabase
        .from('employees')
        .select('id, nama_lengkap, nipp_nrp, jabatan, group_regu, is_active')
        .eq('is_active', true)
        .order('nama_lengkap'),
    ]);
    setCurrentUserId(user?.id ?? null);
    setUsers((profRes.data || []) as Profile[]);
    setEmployees((empRes.data || []) as Employee[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const filteredUsers = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!kw) return true;
      return `${u.name} ${getDisplayLogin(u)} ${u.jabatan || ''} ${u.nipp_petugas || ''}`
        .toLowerCase()
        .includes(kw);
    });
  }, [users, roleFilter, search]);

  const getToken = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token || '';
  };

  const openCreate = () => {
    setEditingUser(null);
    setSelectedEmpId('');
    setEmpQuery('');
    setEmpDropdownOpen(false);
    setForm(EMPTY_FORM);
    setModalErr(null);
    setModalMode('create');
  };

  const openEdit = (u: Profile) => {
    setEditingUser(u);
    setSelectedEmpId('');
    const cleanNip =
      u.nipp_petugas ||
      (u.email?.endsWith('@tpk-pontianak.local')
        ? u.email.replace('@tpk-pontianak.local', '')
        : '');
    setForm({
      name: u.name || '',
      nipp_petugas: cleanNip,
      email: u.email || '',
      jabatan: u.jabatan || '',
      role: u.role === 'super_admin' ? 'super_admin' : u.role === 'admin' ? 'admin' : 'petugas',
      password: '',
      confirmPassword: '',
    });
    setModalErr(null);
    setModalMode('edit');
  };

  const filteredEmployees = useMemo(() => {
    const kw = empQuery.trim().toLowerCase();
    if (!kw) return employees.slice(0, 30);
    return employees
      .filter((emp) =>
        `${emp.nama_lengkap} ${emp.nipp_nrp || ''} ${emp.jabatan || ''}`
          .toLowerCase()
          .includes(kw)
      )
      .slice(0, 30);
  }, [employees, empQuery]);

  const handleSelectEmployee = (empIdStr: string) => {
    setSelectedEmpId(empIdStr);
    const emp = employees.find((e) => String(e.id) === empIdStr);
    if (!emp) return;
    const cleanNip = (emp.nipp_nrp || '').replace(/\s+/g, '').trim();
    setEmpQuery(emp.nama_lengkap || '');
    setEmpDropdownOpen(false);
    setForm((prev) => ({
      ...prev,
      name: emp.nama_lengkap || '',
      nipp_petugas: cleanNip,
      jabatan: emp.jabatan || '',
      password: cleanNip,
      confirmPassword: cleanNip,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalErr(null);

    const isSuperAdminRole = form.role === 'super_admin';
    const cleanNip = form.nipp_petugas.replace(/\s+/g, '');

    if (isSuperAdminRole) {
      if (!form.email.trim() || !form.email.includes('@')) {
        setModalErr('Email login wajib diisi dengan format yang benar untuk Super Admin.');
        return;
      }
    } else {
      if (!cleanNip) {
        setModalErr('NIP wajib diisi sebagai username login.');
        return;
      }
    }

    if (modalMode === 'create' && form.password.length < 6) {
      setModalErr('Password minimal 6 karakter (bisa diisi NIP/NRP).');
      return;
    }
    if (form.password && form.password !== form.confirmPassword) {
      setModalErr('Konfirmasi password tidak cocok.');
      return;
    }

    const finalEmail = isSuperAdminRole
      ? form.email.trim().toLowerCase()
      : `${cleanNip.toLowerCase()}@tpk-pontianak.local`;

    setSaving(true);
    const token = await getToken();
    const isEdit = modalMode === 'edit' && editingUser;

    const res = await fetch('/api/admin/users', {
      method: isEdit ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        id: isEdit ? editingUser.id : undefined,
        name: form.name.trim(),
        nipp_petugas: cleanNip,
        email: finalEmail,
        jabatan: form.jabatan.trim(),
        role: form.role,
        password: form.password || undefined,
      }),
    });

    const json = await res.json();
    setSaving(false);

    if (!res.ok) {
      setModalErr(json.error || 'Gagal menyimpan data akun.');
      return;
    }

    await recordAuditLog(supabase, {
      action: isEdit ? 'updated' : 'created',
      source: 'manajemen_akun',
      old_values: isEdit
        ? {
            name: editingUser.name,
            login: getDisplayLogin(editingUser),
            role: editingUser.role,
            jabatan: editingUser.jabatan,
          }
        : null,
      new_values: {
        name: form.name.trim(),
        login: isSuperAdminRole ? finalEmail : cleanNip,
        role: form.role,
        jabatan: form.jabatan.trim(),
        nipp_petugas: cleanNip || null,
        password_changed: Boolean(form.password),
      },
      note: isEdit
        ? `Update profil${form.password ? ' & reset password' : ''} akun ${form.name.trim()}`
        : `Tambah akun pengguna baru ${form.name.trim()} (${form.role})`,
    });

    setModalMode(null);
    setFlash(
      isEdit
        ? `Profil akun ${form.name.trim()} berhasil diperbarui.`
        : `Akun baru ${form.name.trim()} berhasil ditambahkan.`
    );
    loadUsers();
  };

  const handleDelete = async (u: Profile) => {
    const loginId = getDisplayLogin(u);
    if (!confirm(`Hapus akun "${u.name}" (${loginId}) secara permanen?`)) return;
    const token = await getToken();
    const res = await fetch('/api/admin/users', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ id: u.id }),
    });
    const json = await res.json();
    if (!res.ok) {
      alert(json.error || 'Gagal menghapus akun.');
      return;
    }
    await recordAuditLog(supabase, {
      action: 'deleted',
      source: 'manajemen_akun',
      old_values: { name: u.name, login: loginId, role: u.role, jabatan: u.jabatan },
      note: `Hapus akun pengguna ${u.name} (${loginId})`,
    });
    setFlash(`Akun ${u.name} berhasil dihapus.`);
    loadUsers();
  };

  const totalAdmin = users.filter((u) => u.role === 'admin' || u.role === 'super_admin').length;
  const totalPetugas = users.filter((u) => u.role === 'petugas').length;
  const isSuperAdminForm = form.role === 'super_admin';

  return (
    <div>
      {flash && (
        <div className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center justify-between">
          <span>{flash}</span>
          <button
            type="button"
            onClick={() => setFlash(null)}
            className="text-emerald-600 font-bold cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-2xl p-4 border border-slate-200 border-l-4 border-l-[#003B73] shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Total Akun Terdaftar</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">
            {users.length} <span className="text-xs font-semibold text-slate-500">Akun</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Seluruh pengguna aktif sistem FTW</p>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 border-l-4 border-l-emerald-600 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Administrator HSSE</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">
            {totalAdmin} <span className="text-xs font-semibold text-slate-500">Akun</span>
          </p>
          <p className="text-[11px] text-emerald-600 font-medium mt-1">Akses penuh &amp; kelola pengguna</p>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 border-l-4 border-l-sky-500 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Petugas Pemeriksa / Medis</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">
            {totalPetugas} <span className="text-xs font-semibold text-slate-500">Akun</span>
          </p>
          <p className="text-[11px] text-sky-600 font-medium mt-1">Input pemeriksaan &amp; rekapitulasi</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-navy-900 text-sm">Daftar Akun Pengguna Sistem</h2>
            <p className="text-xs text-slate-500">
              Admin &amp; Petugas login menggunakan NIP • Super Admin login menggunakan Email
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | 'super_admin' | 'admin' | 'petugas')}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">Semua Role</option>
              <option value="super_admin">Super Admin</option>
              <option value="admin">Admin HSSE</option>
              <option value="petugas">Petugas Pemeriksa</option>
            </select>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, NIP, jabatan..."
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs w-52"
            />
            <button
              type="button"
              onClick={openCreate}
              className="px-4 py-2 rounded-xl bg-navy-800 hover:bg-navy-900 text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              + Tambah Akun Baru
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
              <tr>
                <th className="px-4 py-3 text-center w-12">No</th>
                <th className="px-4 py-3">Nama Lengkap</th>
                <th className="px-4 py-3">NIP / Email Login</th>
                <th className="px-4 py-3">Jabatan / Unit</th>
                <th className="px-3 py-3 text-center">Hak Akses (Role)</th>
                <th className="px-4 py-3 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Memuat data pengguna...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Tidak ada akun yang cocok.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u, i) => {
                  const isSelf = u.id === currentUserId;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3.5 text-center text-slate-400">{i + 1}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-800">{u.name}</span>
                          {isSelf && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                              Akun Anda
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-slate-700">
                        <span>{getDisplayLogin(u)}</span>
                        <span className="ml-1.5 text-[10px] font-sans text-slate-400">
                          {u.role === 'super_admin' ? '(Email)' : '(NIP)'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 max-w-xs">{u.jabatan || '-'}</td>
                      <td className="px-3 py-3.5 text-center">
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-[11px] font-bold ${
                            u.role === 'super_admin'
                              ? 'bg-indigo-100 text-indigo-800'
                              : u.role === 'admin'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {u.role === 'super_admin'
                            ? 'Super Admin'
                            : u.role === 'admin'
                            ? 'Admin HSSE'
                            : 'Petugas Pemeriksa'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <div className="flex justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-semibold transition cursor-pointer"
                          >
                            Edit / Reset
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => handleDelete(u)}
                              className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold transition cursor-pointer"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalMode && (
        <div
          onClick={(e) => e.target === e.currentTarget && setModalMode(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden max-h-[92vh] overflow-y-auto">
            <div className="bg-navy-900 text-white px-6 py-4 flex justify-between items-start sticky top-0">
              <div>
                <h3 className="font-bold text-sm">
                  {modalMode === 'edit' ? 'Edit Profil & Reset Password' : 'Tambah Akun Pengguna Baru'}
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  {modalMode === 'edit'
                    ? 'Kosongkan kolom password jika tidak ingin menggantinya'
                    : isSuperAdminForm
                    ? 'Super Admin menggunakan Email untuk login'
                    : 'Pilih karyawan dari Master Karyawan atau isi NIP secara manual'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="text-xl text-slate-300 hover:text-white cursor-pointer"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
              {modalErr && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 font-semibold text-rose-700">
                  {modalErr}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Hak Akses (Role) *</label>
                <select
                  value={form.role}
                  onChange={(e) => {
                    const nextRole = e.target.value as 'super_admin' | 'admin' | 'petugas';
                    setForm((prev) => ({ ...prev, role: nextRole }));
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold"
                >
                  <option value="petugas">Petugas Pemeriksa (Login NIP)</option>
                  <option value="admin">Admin HSSE (Login NIP)</option>
                  <option value="super_admin">Super Admin (Login Email)</option>
                </select>
              </div>

              {modalMode === 'create' && !isSuperAdminForm && (
                <div className="rounded-xl bg-sky-50/70 border border-sky-200 p-3.5">
                  <label className="block font-bold text-navy-900 mb-1">
                    Cari &amp; Pilih Karyawan (Isi Otomatis Nama, NIP, Jabatan &amp; Password)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={empQuery}
                      onFocus={() => setEmpDropdownOpen(true)}
                      onBlur={() => setTimeout(() => setEmpDropdownOpen(false), 150)}
                      onChange={(e) => {
                        setEmpQuery(e.target.value);
                        setSelectedEmpId('');
                        setEmpDropdownOpen(true);
                      }}
                      placeholder="Ketik nama, NIP, atau jabatan karyawan..."
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 pr-8 text-xs font-semibold text-slate-800 focus:border-navy-800 focus:outline-none"
                    />
                    {empQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setEmpQuery('');
                          setSelectedEmpId('');
                          setEmpDropdownOpen(true);
                        }}
                        className="absolute inset-y-0 right-2.5 text-slate-400 hover:text-slate-700 font-bold text-sm cursor-pointer"
                      >
                        ×
                      </button>
                    )}

                    {empDropdownOpen && (
                      <div className="absolute z-20 mt-1 w-full max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
                        {filteredEmployees.length === 0 ? (
                          <div className="px-3 py-3 text-center text-slate-400">
                            Karyawan tidak ditemukan.
                          </div>
                        ) : (
                          filteredEmployees.map((emp) => (
                            <button
                              key={emp.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleSelectEmployee(String(emp.id));
                              }}
                              className={`w-full text-left px-3 py-2 hover:bg-sky-50 transition cursor-pointer ${
                                selectedEmpId === String(emp.id) ? 'bg-sky-50' : ''
                              }`}
                            >
                              <div className="font-bold text-slate-800">{emp.nama_lengkap}</div>
                              <div className="text-[11px] text-slate-500">
                                NIP: <span className="font-mono">{emp.nipp_nrp || '-'}</span> •{' '}
                                {emp.jabatan || '-'}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Nama lengkap pengguna"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {isSuperAdminForm ? (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Email Login *</label>
                    <input
                      type="email"
                      required
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="superadmin@pelindo.co.id"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">NIP (Username Login) *</label>
                    <input
                      type="text"
                      required
                      value={form.nipp_petugas}
                      onChange={(e) => setForm({ ...form, nipp_petugas: e.target.value })}
                      placeholder="Masukkan NIP"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jabatan / Unit</label>
                  <input
                    type="text"
                    value={form.jabatan}
                    onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                    placeholder="Contoh: Paramedis Pos K3"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {modalMode === 'edit' ? 'Password Baru (Opsional)' : 'Password *'}
                  </label>
                  <input
                    type="password"
                    required={modalMode === 'create'}
                    minLength={6}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder={modalMode === 'edit' ? 'Biarkan kosong' : 'Minimal 6 karakter / NIP'}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Konfirmasi Password</label>
                  <input
                    type="password"
                    required={modalMode === 'create' || Boolean(form.password)}
                    value={form.confirmPassword}
                    onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                    placeholder="Ulangi password baru"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-navy-800 hover:bg-navy-900 disabled:bg-slate-300 text-white font-bold cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : modalMode === 'edit' ? 'Simpan Perubahan' : 'Buat Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
