'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshIcon } from '@/components/UiIcons';
import { createClient } from '@/lib/supabase/client';
import type { Employee, Profile } from '@/lib/types';

const SOURCE_LABELS: Record<string, string> = {
  daily_input: 'Input Harian',
  daily_bulk: 'Aksi Massal FTW',
  excel_import: 'Import Excel',
  master_ftw: 'Master Data FTW',
  master_karyawan: 'Master Karyawan',
  master_rentang: 'Master Rentang',
  manajemen_akun: 'Manajemen Akun',
};

const ACTION_BADGE: Record<string, { label: string; cls: string }> = {
  status_override: { label: 'OVERRIDE', cls: 'bg-rose-600 text-white' },
  deleted: { label: 'HAPUS', cls: 'bg-slate-800 text-white' },
  updated: { label: 'EDIT', cls: 'bg-amber-100 text-amber-800' },
  created: { label: 'INPUT', cls: 'bg-emerald-100 text-emerald-800' },
  imported: { label: 'IMPORT', cls: 'bg-violet-100 text-violet-800' },
  bulk_saved: { label: 'MASSAL', cls: 'bg-sky-100 text-sky-800' },
};

const FIELD_LABELS: Record<string, string> = {
  status_kehadiran: 'Kehadiran',
  status_final: 'Status',
  sistolik: 'Sistolik',
  diastolik: 'Diastolik',
  nadi: 'Nadi',
  saturasi: 'SpO₂',
  suhu_badan: 'Suhu',
  berat_badan: 'Berat Badan',
  catatan_petugas: 'Catatan',
  shift: 'Shift',
};

const formatDisplayVal = (val: unknown): string => {
  if (val === null || val === undefined || val === '') return '-';
  const s = String(val);
  if (s === 'Hijau') return 'Fit';
  if (s === 'Kuning') return 'Observasi';
  if (s === 'Merah') return 'Unfit';
  if (s === 'Tidak Cek') return 'Tidak Diperiksa';
  if (typeof val === 'object') return JSON.stringify(val);
  return s;
};

export default function AuditLogsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [logs, setLogs] = useState<any[]>([]);
  const [empMap, setEmpMap] = useState<Record<number, Employee>>({});
  const [profMap, setProfMap] = useState<Record<string, Profile>>({});
  const [sourceFilter, setSourceFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [grupFilter, setGrupFilter] = useState('all');
  const [dari, setDari] = useState('');
  const [sampai, setSampai] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detailLog, setDetailLog] = useState<any | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const [auditRes, empRes, profRes] = await Promise.all([
      supabase.from('ftw_audit_logs').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('employees').select('id, nama_lengkap, nipp_nrp, group_regu'),
      supabase.from('profiles').select('id, name, email, jabatan, role'),
    ]);

    if (auditRes.error) {
      setErrorMsg(auditRes.error.message);
      setLogs([]);
    } else {
      setLogs(auditRes.data || []);
    }

    const eMap: Record<number, Employee> = {};
    for (const e of (empRes.data || []) as Employee[]) eMap[e.id] = e;
    setEmpMap(eMap);

    const pMap: Record<string, Profile> = {};
    for (const p of (profRes.data || []) as Profile[]) pMap[p.id] = p;
    setProfMap(pMap);

    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const stats = useMemo(
    () => ({
      total: logs.length,
      updated: logs.filter((l) => l.action === 'updated').length,
      override: logs.filter((l) => l.is_override || l.action === 'status_override').length,
      deleted: logs.filter((l) => l.action === 'deleted').length,
    }),
    [logs]
  );

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (sourceFilter !== 'all' && (l.source || '') !== sourceFilter) return false;
      if (actionFilter === 'override_only' && !l.is_override && l.action !== 'status_override') return false;
      if (actionFilter !== 'all' && actionFilter !== 'override_only' && l.action !== actionFilter) return false;
      if (grupFilter !== 'all') {
        const g = (l.grup || (l.employee_id ? empMap[l.employee_id]?.group_regu : '') || '').toUpperCase();
        const targetG = grupFilter.toUpperCase();
        if (targetG === 'NON-SHIFT') {
          if (!g.includes('NON')) return false;
        } else if (g !== targetG) {
          return false;
        }
      }
      const logDate = (l.tanggal || l.created_at || '').slice(0, 10);
      if (dari && logDate && logDate < dari) return false;
      if (sampai && logDate && logDate > sampai) return false;
      if (!kw) return true;
      const empName = l.employee_id ? empMap[l.employee_id]?.nama_lengkap || '' : '';
      const userName = l.user_id ? profMap[l.user_id]?.name || '' : '';
      return `${empName} ${userName} ${l.note || ''} ${l.source || ''} ${l.grup || ''}`
        .toLowerCase()
        .includes(kw);
    });
  }, [logs, empMap, profMap, sourceFilter, actionFilter, grupFilter, dari, sampai, search]);

  const getTargetTitle = (a: any) => {
    if (a.employee_id && empMap[a.employee_id]) return empMap[a.employee_id].nama_lengkap;
    const nv = a.new_values || a.old_values || {};
    if (nv.nama_lengkap) return String(nv.nama_lengkap);
    if (nv.name) return String(nv.name);
    if (a.source === 'master_rentang') return 'Master Rentang & Referensi';
    if (a.source === 'excel_import') return 'Batch Import Excel';
    if (a.source === 'daily_bulk') return `Aksi Massal Group ${a.grup || '-'}`;
    return a.employee_id ? `ID #${a.employee_id}` : 'Sistem';
  };

  const resetFilters = () => {
    setSourceFilter('all');
    setActionFilter('all');
    setGrupFilter('all');
    setDari('');
    setSampai('');
    setSearch('');
  };

  return (
    <div>
      {errorMsg && (
        <div className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-800">
          Gagal memuat Jejak Audit: {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-[#003B73]">
          <p className="text-xs font-semibold text-slate-500">Total Aktivitas Tercatat</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">{stats.total}</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-amber-500">
          <p className="text-xs font-semibold text-slate-500">Perubahan / Edit Data</p>
          <p className="text-2xl font-extrabold text-amber-600 mt-1">{stats.updated}</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-rose-600">
          <p className="text-xs font-semibold text-slate-500">Override Status Manual</p>
          <p className="text-2xl font-extrabold text-rose-600 mt-1">{stats.override}</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-slate-700">
          <p className="text-xs font-semibold text-slate-500">Penghapusan Data</p>
          <p className="text-2xl font-extrabold text-slate-800 mt-1">{stats.deleted}</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Modul</label>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              <option value="all">Semua Modul</option>
              <option value="daily_input">Input Harian FTW</option>
              <option value="daily_bulk">Aksi Massal FTW</option>
              <option value="excel_import">Import Excel</option>
              <option value="master_ftw">Master Data FTW</option>
              <option value="master_karyawan">Master Karyawan</option>
              <option value="master_rentang">Master Rentang</option>
              <option value="manajemen_akun">Manajemen Akun</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Jenis Aksi</label>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              <option value="all">Semua Aktivitas</option>
              <option value="override_only">Override Status Saja</option>
              <option value="updated">Edit Data</option>
              <option value="deleted">Hapus Data</option>
              <option value="created">Input Baru</option>
              <option value="imported">Import Excel</option>
              <option value="bulk_saved">Aksi Massal</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Group Regu</label>
            <select
              value={grupFilter}
              onChange={(e) => setGrupFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              <option value="all">Semua Group</option>
              {['A', 'B', 'C', 'D', 'NON-SHIFT'].map((g) => (
                <option key={g} value={g}>
                  Group {g}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Dari Tanggal</label>
            <input
              type="date"
              value={dari}
              onChange={(e) => setDari(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Sampai Tanggal</label>
            <input
              type="date"
              value={sampai}
              onChange={(e) => setSampai(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Cari Nama / Petugas</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nama karyawan / petugas..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={loadLogs}
              className="flex-1 bg-navy-800 hover:bg-navy-900 text-white font-bold py-2 px-3 rounded-xl text-xs cursor-pointer inline-flex items-center justify-center gap-1"
            >
              <RefreshIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={resetFilters}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Waktu & Sumber</th>
                <th className="px-4 py-3">Petugas</th>
                <th className="px-4 py-3 text-center">Aksi</th>
                <th className="px-4 py-3">Personel & Jadwal</th>
                <th className="px-4 py-3">Detail Perubahan (Sebelum → Sesudah)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    Memuat jejak audit...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-400">
                    Belum ada catatan jejak audit yang sesuai filter.
                  </td>
                </tr>
              ) : (
                filtered.map((a) => {
                  const prof = a.user_id ? profMap[a.user_id] : null;
                  const act = ACTION_BADGE[a.action] || {
                    label: String(a.action || 'AKSI').toUpperCase(),
                    cls: 'bg-slate-200 text-slate-700',
                  };
                  const oldEntries =
                    a.old_values && typeof a.old_values === 'object' ? Object.entries(a.old_values) : [];

                  return (
                    <tr key={a.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-bold text-slate-800">
                          {new Date(a.created_at).toLocaleString('id-ID')}
                        </div>
                        {a.ip_address && (
                          <div className="text-[10px] text-slate-400 font-mono">IP: {a.ip_address}</div>
                        )}
                        <div className="text-[10px] text-slate-400">
                          {SOURCE_LABELS[a.source] || a.source || 'Sistem'}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-bold text-navy-900">{prof?.name || 'Sistem'}</div>
                        {prof?.jabatan && (
                          <div className="text-[10px] text-slate-400 max-w-[180px] truncate">{prof.jabatan}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${act.cls}`}>
                          {act.label}
                        </span>
                        {a.is_override && (a.system_status || a.final_status) && (
                          <div className="text-[10px] text-rose-700 font-bold mt-1">
                            {formatDisplayVal(a.system_status)} → {formatDisplayVal(a.final_status)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-800">{getTargetTitle(a)}</div>
                        {(a.grup || a.shift || a.tanggal) && (
                          <div className="text-[11px] text-slate-500">
                            Group {a.grup || '-'} • Shift {a.shift || '-'} • {a.tanggal || '-'}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 space-y-1.5">
                        {a.note && <div className="text-slate-700 font-medium">{a.note}</div>}

                        {a.action === 'created' && a.new_values && typeof a.new_values === 'object' ? (
                          <div className="text-[11px] text-slate-500">
                            Kehadiran: <strong>{formatDisplayVal(a.new_values.status_kehadiran)}</strong>
                            {a.new_values.status_kehadiran === 'Hadir' && (
                              <>
                                {' '}• Tensi {a.new_values.sistolik ?? 0}/{a.new_values.diastolik ?? 0}
                                {' '}• Suhu {a.new_values.suhu_badan ?? 0}°C
                                {' '}• Status: <strong>{formatDisplayVal(a.new_values.status_final)}</strong>
                              </>
                            )}
                          </div>
                        ) : oldEntries.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {oldEntries.slice(0, 6).map(([field, oldVal]) => {
                              const label = FIELD_LABELS[field] || field;
                              const newVal = a.new_values ? a.new_values[field] : null;
                              return (
                                <span
                                  key={field}
                                  className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-700"
                                >
                                  {label}:{' '}
                                  <span className="line-through text-rose-600">{formatDisplayVal(oldVal)}</span>
                                  {a.action !== 'deleted' && (
                                    <>
                                      {' '}→ <strong className="text-emerald-700">{formatDisplayVal(newVal)}</strong>
                                    </>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        ) : null}

                        {(a.old_values || a.new_values) && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setDetailLog(a)}
                              className="text-[10px] font-semibold text-sky-700 hover:underline cursor-pointer"
                            >
                              Lihat detail lengkap →
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {detailLog && (
        <div
          onClick={(e) => e.target === e.currentTarget && setDetailLog(null)}
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-4 flex justify-between items-center">
              <div>
                <h3 className="font-bold text-sm">Detail Perubahan Data</h3>
                <p className="text-[11px] text-slate-300">{detailLog.note}</p>
              </div>
              <button type="button" onClick={() => setDetailLog(null)} className="text-xl text-slate-300 cursor-pointer">
                ×
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[70vh] overflow-y-auto text-xs">
              <div>
                <h4 className="font-bold text-slate-600 mb-1.5">Data Sebelumnya</h4>
                <pre className="bg-slate-50 border rounded-xl p-3 text-[11px] overflow-x-auto whitespace-pre-wrap">
                  {detailLog.old_values ? JSON.stringify(detailLog.old_values, null, 2) : '(Tidak ada / Data Baru)'}
                </pre>
              </div>
              <div>
                <h4 className="font-bold text-slate-600 mb-1.5">Data Baru</h4>
                <pre className="bg-emerald-50/50 border border-emerald-200 rounded-xl p-3 text-[11px] overflow-x-auto whitespace-pre-wrap">
                  {detailLog.new_values ? JSON.stringify(detailLog.new_values, null, 2) : '(Data Dihapus)'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
