'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { calcAge, Employee } from '@/lib/types';
import { parseEmployeeExcelFile } from '@/lib/employee-excel';
import { recordAuditLog } from '@/lib/audit';

const GROUPS = ['A', 'B', 'C', 'D', 'Non Shift', 'Billing'];
const GOLDARS = ['A', 'B', 'AB', 'O', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

function fmtDmy(ymd?: string | null) {
  if (!ymd) return '-';
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : ymd;
}

export default function KaryawanPage() {
  const supabase = useMemo(() => createClient(), []);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [grup, setGrup] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [flash, setFlash] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [saving, setSaving] = useState(false);
  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = useState<string | null>(null);
  const [hapusFoto, setHapusFoto] = useState(false);
  const [form, setForm] = useState({
    nipp_nrp: '',
    nama_lengkap: '',
    tanggal_lahir: '',
    golongan_darah: '',
    status_karyawan: 'TAD',
    jabatan: '',
    group_regu: 'A',
    is_active: true,
  });

  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from('employees')
      .select('*')
      .order('group_regu')
      .order('nama_lengkap');
    setEmployees((data || []) as Employee[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (grup !== 'ALL' && e.group_regu !== grup) return false;
      if (status !== 'ALL' && e.status_karyawan !== status) return false;
      if (!kw) return true;
      return `${e.nipp_nrp || ''} ${e.nama_lengkap} ${e.jabatan} ${e.status_karyawan}`
        .toLowerCase()
        .includes(kw);
    });
  }, [employees, grup, status, search]);

  const getFotoUrl = (foto?: string | null) => {
    if (!foto) return null;
    if (foto.startsWith('http')) return foto;
    return supabase.storage.from('employee-photos').getPublicUrl(foto).data.publicUrl;
  };

  const openModal = (emp?: Employee) => {
    setFotoFile(null);
    setHapusFoto(false);
    if (emp) {
      setEditing(emp);
      setFotoPreview(getFotoUrl(emp.foto));
      setForm({
        nipp_nrp: emp.nipp_nrp || '',
        nama_lengkap: emp.nama_lengkap,
        tanggal_lahir: emp.tanggal_lahir ? emp.tanggal_lahir.slice(0, 10) : '',
        golongan_darah: emp.golongan_darah || '',
        status_karyawan: emp.status_karyawan || 'TAD',
        jabatan: emp.jabatan || '',
        group_regu: emp.group_regu || 'A',
        is_active: emp.is_active,
      });
    } else {
      setEditing(null);
      setFotoPreview(null);
      setForm({
        nipp_nrp: '',
        nama_lengkap: '',
        tanggal_lahir: '',
        golongan_darah: '',
        status_karyawan: 'TAD',
        jabatan: '',
        group_regu: 'A',
        is_active: true,
      });
    }
    setModalOpen(true);
  };

  const handleFotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setFotoFile(file);
    setHapusFoto(false);
    if (file) {
      const reader = new FileReader();
      reader.onload = () => setFotoPreview(String(reader.result || ''));
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    let fotoPath: string | null = editing?.foto || null;

    if (hapusFoto && fotoPath && !fotoPath.startsWith('http')) {
      await supabase.storage.from('employee-photos').remove([fotoPath]);
      fotoPath = null;
    }

    if (fotoFile) {
      const ext = fotoFile.name.split('.').pop()?.toLowerCase() || 'jpg';
      const fileName = `emp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const up = await supabase.storage
        .from('employee-photos')
        .upload(fileName, fotoFile, { upsert: true });
      if (up.error) {
        setSaving(false);
        alert(`Gagal upload foto: ${up.error.message}`);
        return;
      }
      fotoPath = fileName;
    }

    const payload = {
      nipp_nrp: form.nipp_nrp.trim(),
      nama_lengkap: form.nama_lengkap.trim(),
      tanggal_lahir: form.tanggal_lahir || null,
      golongan_darah: form.golongan_darah || null,
      status_karyawan: form.status_karyawan,
      jabatan: form.jabatan.trim(),
      group_regu: form.group_regu,
      is_active: form.is_active,
      foto: fotoPath,
    };

    const res = editing
      ? await supabase.from('employees').update(payload).eq('id', editing.id).select().single()
      : await supabase.from('employees').insert(payload).select().single();

    setSaving(false);
    if (res.error) {
      alert(res.error.message);
      return;
    }
    await recordAuditLog(supabase, {
      action: editing ? 'updated' : 'created',
      source: 'master_karyawan',
      employee_id: (res.data as any)?.id ?? editing?.id ?? null,
      grup: payload.group_regu,
      old_values: editing ? (editing as unknown as Record<string, unknown>) : null,
      new_values: payload,
      note: editing
        ? `Update data karyawan ${payload.nama_lengkap}`
        : `Tambah karyawan baru ${payload.nama_lengkap}`,
    });
    setModalOpen(false);
    setFlash(editing ? 'Data karyawan berhasil diperbarui.' : 'Data karyawan berhasil ditambahkan.');
    loadData();
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    try {
      const parsed = await parseEmployeeExcelFile(importFile);
      let created = 0;
      let updated = 0;

      for (const row of parsed.rows) {
        let existing: Employee | undefined;
        if (row.nipp_nrp) {
          existing = employees.find((e) => (e.nipp_nrp || '').trim() === row.nipp_nrp);
        }
        if (!existing) {
          existing = employees.find(
            (e) => e.nama_lengkap.toUpperCase() === row.nama_lengkap.toUpperCase()
          );
        }

        if (existing) {
          const { error } = await supabase
            .from('employees')
            .update({
              nipp_nrp: row.nipp_nrp ?? existing.nipp_nrp,
              nama_lengkap: row.nama_lengkap,
              status_karyawan: row.status_karyawan,
              jabatan: row.jabatan,
              group_regu: row.group_regu,
              tanggal_lahir: row.tanggal_lahir ?? existing.tanggal_lahir,
              golongan_darah: row.golongan_darah ?? existing.golongan_darah,
            })
            .eq('id', existing.id);
          if (!error) updated++;
        } else {
          const { error } = await supabase.from('employees').insert({
            ...row,
            is_active: true,
          });
          if (!error) created++;
        }
      }

      await recordAuditLog(supabase, {
        action: 'imported',
        source: 'master_karyawan',
        new_values: { file: importFile.name, format: parsed.format, created, updated },
        note: `Import Excel Karyawan (${importFile.name}): ${created} baru, ${updated} diperbarui`,
      });
      setImportOpen(false);
      setImportFile(null);
      setFlash(
        `Import Master Karyawan berhasil (Format ${parsed.format} — Sheet: ${parsed.sheet}): ${created} baru ditambahkan, ${updated} diperbarui.`
      );
      loadData();
    } catch (err: any) {
      alert(err?.message || 'Gagal membaca file Excel.');
    } finally {
      setImporting(false);
    }
  };

  const handleDelete = async (emp: Employee) => {
    if (
      !confirm(
        `Hapus data karyawan ${emp.nama_lengkap} secara permanen? Seluruh log FTW terkait juga akan terhapus.`
      )
    )
      return;
    if (emp.foto && !emp.foto.startsWith('http')) {
      await supabase.storage.from('employee-photos').remove([emp.foto]);
    }
    await recordAuditLog(supabase, {
      action: 'deleted',
      source: 'master_karyawan',
      employee_id: null,
      grup: emp.group_regu,
      old_values: emp as unknown as Record<string, unknown>,
      note: `Hapus karyawan ${emp.nama_lengkap} (${emp.nipp_nrp || '-'})`,
    });
    await supabase.from('employees').delete().eq('id', emp.id);
    setFlash(`Data karyawan ${emp.nama_lengkap} berhasil dihapus.`);
    loadData();
  };

  return (
    <div>
      {flash && (
        <div className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex justify-between items-center">
          <span>{flash}</span>
          <button
            type="button"
            onClick={() => setFlash(null)}
            className="text-emerald-700 font-bold cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Panel Filter &amp; Manajemen Personel
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setGrup('ALL');
                setStatus('ALL');
                setSearch('');
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              Reset Filter
            </button>
            <button
              type="button"
              onClick={() => openModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer"
            >
              + Tambah Karyawan
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white shadow-xs transition cursor-pointer"
            >
              Import Excel
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Group Regu</label>
            <select
              value={grup}
              onChange={(e) => setGrup(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-navy-800 focus:outline-none"
            >
              <option value="ALL">Semua Group</option>
              {GROUPS.map((g) => (
                <option key={g} value={g}>
                  {['A', 'B', 'C', 'D'].includes(g) ? `Group ${g}` : g}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Status Karyawan
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-navy-800 focus:outline-none"
            >
              <option value="ALL">Semua Status</option>
              <option value="Organik">Organik</option>
              <option value="TAD">TAD</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Pencarian Cepat
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ketik NIPP/NRP, nama, jabatan, status..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-navy-800 focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center">
          <div>
            <h2 className="font-bold text-navy-900 text-sm">
              Daftar Master Karyawan ({filtered.length} Personel)
            </h2>
            <p className="text-xs text-slate-500">
              Data identitas, pas foto, status kepegawaian, dan penempatan grup operasional
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b border-slate-200">
              <tr>
                <th className="px-4 py-3.5 w-12">No</th>
                <th className="px-4 py-3.5">NIPP / NRP</th>
                <th className="px-4 py-3.5">Nama Lengkap</th>
                <th className="px-4 py-3.5">Tanggal Lahir</th>
                <th className="px-3 py-3 text-center">Goldar</th>
                <th className="px-3 py-3.5 text-center">Status Karyawan</th>
                <th className="px-4 py-3.5">Jabatan</th>
                <th className="px-3 py-3.5 text-center">Group Regu</th>
                <th className="px-3 py-3.5 text-center">Keaktifan</th>
                <th className="px-4 py-3.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-xs text-slate-500">
                    Memuat data...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-xs text-slate-500">
                    Tidak ada data karyawan yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                filtered.map((emp, idx) => {
                  const age = calcAge(emp.tanggal_lahir);
                  const fotoUrl = getFotoUrl(emp.foto);
                  const initials = emp.nama_lengkap
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase())
                    .join('');
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 text-slate-400 text-xs font-semibold">{idx + 1}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {emp.nipp_nrp || '-'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          {fotoUrl ? (
                            <img
                              src={fotoUrl}
                              alt={emp.nama_lengkap}
                              className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-slate-500 flex items-center justify-center text-[11px] font-bold shrink-0">
                              {initials || '?'}
                            </div>
                          )}
                          <span className="font-bold text-slate-800 text-xs">
                            {emp.nama_lengkap}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 text-xs whitespace-nowrap">
                        {emp.tanggal_lahir ? (
                          <>
                            {fmtDmy(emp.tanggal_lahir)}{' '}
                            <span className="text-[11px] text-slate-400">({age ?? '-'} th)</span>
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="px-3 py-3 text-center">
                        {emp.golongan_darah ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            {emp.golongan_darah}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span
                          className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                            emp.status_karyawan === 'Organik'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200/70'
                              : 'bg-amber-50 text-amber-700 border border-amber-200/70'
                          }`}
                        >
                          {emp.status_karyawan}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600 text-xs">{emp.jabatan}</td>
                      <td className="px-3 py-3 text-center font-semibold text-xs">
                        {emp.group_regu}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                            emp.is_active
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {emp.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <Link
                            href={`/dashboard/karyawan/${emp.id}?from=karyawan`}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition"
                          >
                            Detail
                          </Link>
                          <button
                            type="button"
                            onClick={() => openModal(emp)}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-100 hover:bg-amber-200 text-amber-800 transition cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(emp)}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-100 text-rose-700 hover:bg-rose-200 transition cursor-pointer"
                          >
                            Hapus
                          </button>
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

      {modalOpen && (
        <div
          onClick={(e) => e.target === e.currentTarget && setModalOpen(false)}
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
        >
          <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full overflow-hidden max-h-[92vh] overflow-y-auto">
            <div className="bg-navy-900 text-white px-5 py-4 flex justify-between items-center sticky top-0">
              <h3 className="font-bold text-sm">
                {editing ? 'Edit Data Karyawan' : 'Tambah Karyawan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-300 hover:text-white text-xl leading-none cursor-pointer"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="flex items-center gap-4 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="w-16 h-20 rounded-lg bg-white border border-slate-300 overflow-hidden flex items-center justify-center shrink-0">
                  {fotoPreview && !hapusFoto ? (
                    <img src={fotoPreview} alt="Preview Foto" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[10px] text-slate-400 text-center px-1 leading-tight">
                      Belum ada foto
                    </span>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Pas Foto Karyawan{' '}
                    <span className="font-normal text-slate-400">(Opsional, JPG/PNG maks 2 MB)</span>
                  </label>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleFotoChange}
                    className="block w-full text-xs text-slate-600 file:mr-2.5 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-navy-800 file:text-white hover:file:bg-navy-900 cursor-pointer"
                  />
                  {editing?.foto && (
                    <label className="inline-flex items-center gap-1.5 mt-2 text-[11px] text-rose-600 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hapusFoto}
                        onChange={(e) => setHapusFoto(e.target.checked)}
                        className="rounded border-slate-300 text-rose-600"
                      />
                      Hapus foto saat ini
                    </label>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">NIPP / NRP</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: 19810206663"
                    value={form.nipp_nrp}
                    onChange={(e) => setForm({ ...form, nipp_nrp: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Tanggal Lahir <span className="font-normal text-slate-400">(Opsional)</span>
                  </label>
                  <input
                    type="date"
                    value={form.tanggal_lahir}
                    onChange={(e) => setForm({ ...form, tanggal_lahir: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Golongan Darah <span className="font-normal text-slate-400">(Opsional)</span>
                </label>
                <select
                  value={form.golongan_darah}
                  onChange={(e) => setForm({ ...form, golongan_darah: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">-- Belum Diketahui --</option>
                  {GOLDARS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Abdul Basid"
                  value={form.nama_lengkap}
                  onChange={(e) => setForm({ ...form, nama_lengkap: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Status Karyawan
                  </label>
                  <select
                    required
                    value={form.status_karyawan}
                    onChange={(e) => setForm({ ...form, status_karyawan: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="Organik">Organik</option>
                    <option value="TAD">TAD</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Group Regu</label>
                  <select
                    required
                    value={form.group_regu}
                    onChange={(e) => setForm({ ...form, group_regu: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {['A', 'B', 'C', 'D'].includes(g) ? `Group ${g}` : g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Jabatan</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Supporting Operator RMGC"
                  value={form.jabatan}
                  onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {editing && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Status Keaktifan
                  </label>
                  <select
                    value={form.is_active ? '1' : '0'}
                    onChange={(e) => setForm({ ...form, is_active: e.target.value === '1' })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="1">Aktif (Tampil di Form Input Harian)</option>
                    <option value="0">Nonaktif (Disembunyikan dari Input Harian)</option>
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-navy-800 hover:bg-navy-900 text-white cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {importOpen && (
        <div
          onClick={(e) => e.target === e.currentTarget && setImportOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
        >
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Import Master Data Karyawan</h3>
                <p className="text-xs text-slate-500">
                  Mendukung file Excel ManPowerPlanning maupun daftar karyawan standar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold cursor-pointer"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleImportSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  File Excel (.xlsx / .xls)
                </label>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  required
                  onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 border border-slate-300 rounded-xl p-1.5 cursor-pointer"
                />
                <p className="mt-1.5 text-[11px] text-slate-500">
                  NIPP/NRP yang sudah ada tidak akan diduplikasi (jabatan, status, &amp; group regu
                  diperbarui otomatis).
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={importing || !importFile}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white shadow-xs transition cursor-pointer"
                >
                  {importing ? 'Mengimpor...' : 'Import Sekarang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
