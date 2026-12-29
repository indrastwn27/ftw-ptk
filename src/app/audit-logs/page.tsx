'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshIcon } from '@/components/UiIcons';
import { createClient } from '@/lib/supabase/client';
import type { Employee, Profile } from '@/lib/types';

const SOURCE_META: Record<string, { label: string; cls: string }> = {
  daily_input: { label: 'Input Harian', cls: 'bg-sky-100 text-sky-800' },
  daily_bulk: { label: 'Aksi Massal FTW', cls: 'bg-indigo-100 text-indigo-800' },
  excel_import: { label: 'Import Excel', cls: 'bg-violet-100 text-violet-800' },
  master_ftw: { label: 'Master FTW', cls: 'bg-blue-100 text-blue-800' },
  master_karyawan: { label: 'Master Karyawan', cls: 'bg-teal-100 text-teal-800' },
  master_rentang: { label: 'Master Rentang', cls: 'bg-amber-100 text-amber-800' },
  manajemen_akun: { label: 'Manajemen Akun', cls: 'bg-rose-100 text-rose-800' },
};

const ACTION_BADGE: Record<string, string> = {
  created: 'bg-emerald-100 text-emerald-800',
  updated: 'bg-amber-100 text-amber-800',
  deleted: 'bg-slate-800 text-white',
  status_override: 'bg-rose-600 text-white',
  imported: 'bg-violet-100 text-violet-800',
  bulk_saved: 'bg-sky-100 text-sky-800',
};

export default function AuditLogsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [logs, setLogs] = useState<any[]>([]);
  const [empMap, setEmpMap] = useState<Record<number, Employee>>({});
  const [profMap, setProfMap] = useState<Record<string, Profile>>({});
  const [sourceFilter, setSourceFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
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

  const stats = useMemo(() => ({
    total: logs.length,
    updated: logs.filter((l) => l.action === 'updated').length,
    override: logs.filter((l) => l.is_override || l.action === 'status_override').length,
    deleted: logs.filter((l) => l.action === 'deleted').length,
  }), [logs]);

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (sourceFilter !== 'all' && (l.source || '') !== sourceFilter) return false;
      if (actionFilter === 'override_only' && !l.is_override && l.action !== 'status_override') return false;
      if (actionFilter !== 'all' && actionFilter !== 'override_only' && l.action !== actionFilter) return false;
      if (!kw) return true;
      const empName = l.employee_id ? empMap[l.employee_id]?.nama_lengkap || '' : '';
      const userName = l.user_id ? profMap[l.user_id]?.name || '' : '';
      return `${empName} ${userName} ${l.note || ''} ${l.source || ''} ${l.grup || ''}`.toLowerCase().includes(kw);
    });
  }, [logs, empMap, profMap, sourceFilter, actionFilter, search]);

  const getTargetTitle = (a: any) => {
    if (a.employee_id && empMap[a.employee_id]) return empMap[a.employee_id].nama_lengkap;
    const nv = a.new_values || a.old_values || {};
    if (nv.nama_lengkap) return String(nv.nama_lengkap);
    if (nv.name) return String(nv.name);
    if (a.source === 'master_rentang') return 'Master Rentang & Referensi';
    if (a.source === 'excel_import') return 'Batch Import Excel';
    if (a.source === 'daily_bulk') return `Aksi Massal Group ${a.grup || '-'}`;
    return a.employee_id ? `Karyawan ID #${a.employee_id}` : 'Sistem';
  };

  return (
    <div>
      {errorMsg && (
        <div className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-800">
          Gagal memuat Jejak Audit: {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-[#003B73] shadow-xs"><p className="text-xs font-semibold text-slate-500">Total Aktivitas</p><p className="text-2xl font-extrabold text-navy-900 mt-1">{stats.total}</p></div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-amber-500 shadow-xs"><p className="text-xs font-semibold text-slate-500">Perubahan / Edit</p><p className="text-2xl font-extrabold text-amber-600 mt-1">{stats.updated}</p></div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-rose-600 shadow-xs"><p className="text-xs font-semibold text-slate-500">Override Status</p><p className="text-2xl font-extrabold text-rose-600 mt-1">{stats.override}</p></div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-slate-700 shadow-xs"><p className="text-xs font-semibold text-slate-500">Penghapusan Data</p><p className="text-2xl font-extrabold text-slate-800 mt-1">{stats.deleted}</p></div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-4 mb-5 flex flex-wrap gap-3 items-center">
        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white font-semibold">
          <option value="all">Semua Modul</option>
          <option value="daily_input">Input Harian FTW</option>
          <option value="daily_bulk">Aksi Massal FTW</option>
          <option value="excel_import">Import Excel</option>
          <option value="master_ftw">Master Data FTW</option>
          <option value="master_karyawan">Master Karyawan</option>
          <option value="master_rentang">Master Rentang</option>
          <option value="manajemen_akun">Manajemen Akun</option>
        </select>
        <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white font-semibold">
          <option value="all">Semua Aksi</option>
          <option value="created">Input / Tambah Baru</option>
          <option value="updated">Perubahan / Edit</option>
          <option value="deleted">Hapus Data</option>
          <option value="override_only">Override Status</option>
          <option value="imported">Import Excel</option>
          <option value="bulk_saved">Aksi Massal</option>
        </select>
        <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama, petugas, modul, catatan..." className="rounded-xl border border-slate-300 px-3 py-2 text-xs flex-1 min-w-[200px]" />
        <button type="button" onClick={loadLogs} className="px-4 py-2 rounded-xl bg-navy-800 hover:bg-navy-900 text-white text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5">
          <RefreshIcon className="w-3.5 h-3.5 shrink-0" /><span>Refresh</span>
        </button>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
              <tr>
                <th className="px-4 py-3">Waktu</th>
                <th className="px-4 py-3">Petugas</th>
                <th className="px-3 py-3 text-center">Modul</th>
                <th className="px-3 py-3 text-center">Aksi</th>
                <th className="px-4 py-3">Objek / Target</th>
                <th className="px-4 py-3">Catatan</th>
                <th className="px-3 py-3 text-center">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Memuat jejak audit...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-slate-400">Belum ada catatan jejak audit yang cocok.</td></tr>
              ) : filtered.map((a) => {
                const src = SOURCE_META[a.source] || { label: a.source || 'Sistem', cls: 'bg-slate-100 text-slate-700' };
                const prof = a.user_id ? profMap[a.user_id] : null;
                return (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-slate-600">{new Date(a.created_at).toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-navy-900">{prof?.name || 'Admin / Sistem'}</div>
                      {prof?.jabatan && <div className="text-[10px] text-slate-500">{prof.jabatan}</div>}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap ${src.cls}`}>{src.label}</span>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap ${ACTION_BADGE[a.action] || 'bg-slate-200 text-slate-700'}`}>
                        {String(a.action || '').toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-800">{getTargetTitle(a)}</div>
                      {(a.grup || a.shift || a.tanggal) && (
                        <div className="text-[11px] text-slate-500">
                          {a.grup ? `Group ${a.grup}` : ''}{a.shift ? ` • Shift ${a.shift}` : ''}{a.tanggal ? ` • ${a.tanggal}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs">{a.note || '-'}</td>
                    <td className="px-3 py-3 text-center">
                      {(a.old_values || a.new_values) ? (
                        <button type="button" onClick={() => setDetailLog(a)} className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer">
                          Lihat
                        </button>
                      ) : <span className="text-slate-300">-</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {detailLog && (
        <div onClick={(e) => e.target === e.currentTarget && setDetailLog(null)} className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-4 flex justify-between items-center">
              <div>
                <h3 className="font-bold text-sm">Detail Perubahan Data</h3>
                <p className="text-[11px] text-slate-300">{detailLog.note}</p>
              </div>
              <button type="button" onClick={() => setDetailLog(null)} className="text-xl text-slate-300">×</button>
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
