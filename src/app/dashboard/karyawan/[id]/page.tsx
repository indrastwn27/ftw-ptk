'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { createClient } from '@/lib/supabase/client';
import { exportEmployeeLaravelExcel } from '@/lib/laravel-excel';
import { openLoadingPrintWindow, printEmployeeReportPdf } from '@/lib/print-pdf';
import {
  DEFAULT_FTW_SETTING,
  Employee,
  FitToWorkLog,
  FtwSetting,
} from '@/lib/types';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

function fmtDmy(ymd: string) {
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : ymd;
}

function fmtDm(ymd: string) {
  const [, m, d] = ymd.slice(0, 10).split('-');
  return d && m ? `${d}/${m}` : ymd;
}

const NON_HADIR_BADGE: Record<string, string> = {
  'Tidak Cek': 'bg-slate-200 text-slate-700 border border-slate-300',
  Sakit: 'bg-rose-100 text-rose-800 border border-rose-200',
  Izin: 'bg-amber-100 text-amber-800 border border-amber-200',
  Cuti: 'bg-sky-100 text-sky-800 border border-sky-200',
  Dinas: 'bg-indigo-100 text-indigo-800 border border-indigo-200',
};

export default function EmployeeDetailPage() {
  const params = useParams();
  const [backInfo, setBackInfo] = useState<{ href: string; label: string }>({
    href: '/',
    label: 'Kembali ke Ringkasan Analitik',
  });

  useEffect(() => {
    const map: Record<string, { href: string; label: string }> = {
      analitik: { href: '/', label: 'Kembali ke Ringkasan Analitik' },
      dashboard: { href: '/', label: 'Kembali ke Ringkasan Analitik' },
      rekapitulasi: { href: '/rekapitulasi', label: 'Kembali ke Rekapitulasi' },
      klasterisasi: { href: '/klasterisasi', label: 'Kembali ke Klasterisasi Risiko' },
      karyawan: { href: '/karyawan', label: 'Kembali ke Data Karyawan' },
    };
    try {
      const from = new URLSearchParams(window.location.search).get('from');
      if (from && map[from]) {
        setBackInfo(map[from]);
        return;
      }
      if (document.referrer) {
        const ref = new URL(document.referrer);
        if (ref.origin === window.location.origin) {
          if (ref.pathname.startsWith('/rekapitulasi')) setBackInfo(map.rekapitulasi);
          else if (ref.pathname.startsWith('/klasterisasi')) setBackInfo(map.klasterisasi);
          else if (ref.pathname.startsWith('/karyawan')) setBackInfo(map.karyawan);
          else if (ref.pathname === '/') setBackInfo(map.analitik);
        }
      }
    } catch {
      // Gunakan fallback default ke Ringkasan Analitik
    }
  }, []);
  const empId = Number(params?.id);
  const supabase = useMemo(() => createClient(), []);

  const [employee, setEmployee] = useState<Employee | null>(null);
  const [logs, setLogs] = useState<FitToWorkLog[]>([]);
  const [setting, setSetting] = useState<FtwSetting>(DEFAULT_FTW_SETTING);
  const [limit, setLimit] = useState<'10' | '15' | '25' | 'ALL'>('15');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!empId) return;
    (async () => {
      setLoading(true);
      const [empRes, logRes, setRes] = await Promise.all([
        supabase.from('employees').select('*').eq('id', empId).maybeSingle(),
        supabase
          .from('fit_to_work_logs')
          .select('*')
          .eq('employee_id', empId)
          .order('tanggal', { ascending: true })
          .order('shift', { ascending: true }),
        supabase.from('ftw_settings').select('*').limit(1).maybeSingle(),
      ]);
      if (empRes.data) setEmployee(empRes.data as Employee);
      setLogs((logRes.data || []) as FitToWorkLog[]);
      if (setRes.data) setSetting(setRes.data as FtwSetting);
      setLoading(false);
    })();
  }, [empId, supabase]);

  const hadirLogs = useMemo(
    () => logs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir'),
    [logs]
  );

  const summary = useMemo(() => {
    const total_cek = hadirLogs.length;
    const hijau = hadirLogs.filter((l) => l.status_final === 'Hijau').length;
    const kuning = hadirLogs.filter((l) => l.status_final === 'Kuning').length;
    const merah = hadirLogs.filter((l) => l.status_final === 'Merah').length;
    const persen_fit =
      total_cek > 0 ? Math.round(((hijau + kuning) / total_cek) * 1000) / 10 : 0;
    const persen_risiko =
      total_cek > 0 ? Math.round((merah / total_cek) * 1000) / 10 : 0;
    return { total_cek, hijau, kuning, merah, persen_fit, persen_risiko };
  }, [hadirLogs]);

  const sliced = useMemo(() => {
    if (limit === 'ALL') return hadirLogs;
    return hadirLogs.slice(-Number(limit));
  }, [hadirLogs, limit]);

  const labels = useMemo(
    () => sliced.map((l) => `${fmtDm(l.tanggal)} (S${l.shift})`),
    [sliced]
  );

  const historyDesc = useMemo(
    () => [...logs].sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.id - a.id),
    [logs]
  );

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
        Memuat detail riwayat kesehatan karyawan...
      </div>
    );
  }

  if (!employee) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-rose-600">
        Data karyawan tidak ditemukan.
      </div>
    );
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <Link href={backInfo.href} className="text-xs text-navy-800 hover:underline font-semibold">
            ← {backInfo.label}
          </Link>
          <h2 className="text-lg font-bold text-navy-900 mt-1">{employee.nama_lengkap}</h2>
          <p className="text-xs text-slate-500">
            NIP: <strong>{employee.nipp_nrp || '-'}</strong> • Goldar:{' '}
            <strong>{employee.golongan_darah || '-'}</strong> • {employee.jabatan} • Group{' '}
            {employee.group_regu}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportEmployeeLaravelExcel(employee, historyDesc)}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer"
          >
            Unduh Report HSSE (Excel)
          </button>
          <button
            type="button"
            onClick={async () => {
              const win = openLoadingPrintWindow();
              if (!win) return;
              const { data: profs } = await supabase.from('profiles').select('id, name');
              const petugasMap: Record<string, string> = {};
              (profs || []).forEach((p: { id: string; name?: string | null }) => { if (p.id && p.name) petugasMap[p.id] = p.name; });
              printEmployeeReportPdf({ employee, logs: historyDesc, petugasMap, targetWindow: win });
            }}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition cursor-pointer"
          >
            Cetak / PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-[#003B73] shadow-xs">
          <p className="text-xs text-slate-500 font-semibold">Total Pemeriksaan</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">{summary.total_cek}</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-emerald-500 shadow-xs">
          <p className="text-xs text-slate-500 font-semibold">Fit</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{summary.hijau}</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-amber-500 shadow-xs">
          <p className="text-xs text-slate-500 font-semibold">Observasi</p>
          <p className="text-2xl font-extrabold text-amber-700 mt-1">{summary.kuning}</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-rose-600 shadow-xs">
          <p className="text-xs text-slate-500 font-semibold">Unfit</p>
          <p className="text-2xl font-extrabold text-rose-700 mt-1">{summary.merah}</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-teal-600 shadow-xs">
          <p className="text-xs text-slate-500 font-semibold">Rasio Fit</p>
          <p className="text-2xl font-extrabold text-teal-700 mt-1">{summary.persen_fit}%</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-rose-500 shadow-xs">
          <p className="text-xs text-slate-500 font-semibold">Rasio Risiko</p>
          <p className="text-2xl font-extrabold text-rose-700 mt-1">{summary.persen_risiko}%</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 px-5 py-3.5 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-navy-900 text-sm">Grafik Tren Tanda Vital Individu</h3>
          <p className="text-xs text-slate-500">
            Menampilkan {sliced.length} dari total {hadirLogs.length} pemeriksaan Hadir
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-slate-600">Tampilkan:</label>
          <select
            value={limit}
            onChange={(e) => setLimit(e.target.value as any)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 focus:border-navy-800 focus:outline-none"
          >
            <option value="10">10 Cek Terakhir</option>
            <option value="15">15 Cek Terakhir</option>
            <option value="25">25 Cek Terakhir</option>
            <option value="ALL">Semua Pemeriksaan</option>
          </select>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6">
        <h3 className="font-bold text-navy-900 text-sm">Tren Tekanan Darah (Sistolik / Diastolik)</h3>
        <p className="text-xs text-slate-500 mb-3">
          Perbandingan hasil pengukuran tekanan darah sistolik dan diastolik (mmHg) per pemeriksaan
        </p>
        <div className="h-72">
          <Bar
            data={{
              labels,
              datasets: [
                {
                  label: 'Sistolik (mmHg)',
                  data: sliced.map((l) => (l.sistolik > 0 ? l.sistolik : null)),
                  backgroundColor: '#003B73',
                  borderRadius: 5,
                },
                {
                  label: 'Diastolik (mmHg)',
                  data: sliced.map((l) => (l.diastolik > 0 ? l.diastolik : null)),
                  backgroundColor: '#0284C7',
                  borderRadius: 5,
                },
              ],
            }}
            options={{ responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5">
          <h3 className="font-bold text-navy-900 text-sm">Tren Denyut Nadi (bpm)</h3>
          <p className="text-xs text-slate-500 mb-3">Riwayat denyut nadi per pemeriksaan</p>
          <div className="h-64">
            <Bar
              data={{
                labels,
                datasets: [
                  {
                    label: 'Denyut Nadi (bpm)',
                    data: sliced.map((l) => (l.nadi > 0 ? l.nadi : null)),
                    backgroundColor: '#F59E0B',
                    borderRadius: 5,
                  },
                ],
              }}
              options={{ responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }}
            />
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5">
          <h3 className="font-bold text-navy-900 text-sm">Tren Suhu Tubuh (°C)</h3>
          <p className="text-xs text-slate-500 mb-3">Riwayat suhu tubuh per pemeriksaan</p>
          <div className="h-64">
            <Bar
              data={{
                labels,
                datasets: [
                  {
                    label: 'Suhu Tubuh (°C)',
                    data: sliced.map((l) => (l.suhu_badan > 0 ? l.suhu_badan : null)),
                    backgroundColor: '#E11D48',
                    borderRadius: 5,
                  },
                ],
              }}
              options={{ responsive: true, maintainAspectRatio: false, scales: { y: { min: 33, suggestedMax: 39 } } }}
            />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6">
        <h3 className="font-bold text-navy-900 text-sm">Tren Saturasi Oksigen (SpO₂ %)</h3>
        <div className="flex flex-wrap items-center gap-3 mt-1 mb-3 text-[11px] font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            Aman (≥{setting.spo2_normal_min}%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            Observasi ({setting.spo2_unfit_max + 1}–{setting.spo2_normal_min - 1}%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
            Unfit (≤{setting.spo2_unfit_max}%)
          </span>
        </div>
        <div className="h-64">
          <Bar
            data={{
              labels,
              datasets: [
                {
                  label: 'SpO₂ (%)',
                  data: sliced.map((l) => (l.saturasi > 0 ? l.saturasi : null)),
                  backgroundColor: sliced.map((l) => {
                    if (!(l.saturasi > 0)) return '#CBD5E1';
                    if (l.saturasi <= setting.spo2_unfit_max) return '#E11D48';
                    if (l.saturasi < setting.spo2_normal_min) return '#F59E0B';
                    return '#10B981';
                  }),
                  borderRadius: 5,
                },
              ],
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: { y: { min: 85, max: 102 } },
            }}
          />
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-bold text-navy-900 text-sm">Riwayat Pengecekan Fit to Work</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-3 py-3 text-center">Shift</th>
                <th className="px-3 py-3 text-center">Suhu</th>
                <th className="px-3 py-3 text-center">SpO₂</th>
                <th className="px-3 py-3 text-center">Tensi</th>
                <th className="px-3 py-3 text-center">Nadi</th>
                <th className="px-3 py-3 text-center">Berat</th>
                <th className="px-3 py-3 text-center">Status</th>
                <th className="px-4 py-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {historyDesc.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500 text-xs">
                    Belum ada riwayat pengecekan.
                  </td>
                </tr>
              ) : (
                historyDesc.map((log) => {
                  const keh = log.status_kehadiran || 'Hadir';
                  const nonHadir = keh !== 'Hadir';
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-medium text-xs">{fmtDmy(log.tanggal)}</td>
                      <td className="px-3 py-3 text-center text-xs">{log.shift}</td>
                      <td className="px-3 py-3 text-center text-xs">{!nonHadir && log.suhu_badan > 0 ? log.suhu_badan : '-'}</td>
                      <td className="px-3 py-3 text-center text-xs">{!nonHadir && log.saturasi > 0 ? `${log.saturasi}%` : '-'}</td>
                      <td className="px-3 py-3 text-center font-semibold text-xs">
                        {!nonHadir && log.sistolik > 0 && log.diastolik > 0 ? `${log.sistolik}/${log.diastolik}` : '-'}
                      </td>
                      <td className="px-3 py-3 text-center text-xs">{!nonHadir && log.nadi > 0 ? log.nadi : '-'}</td>
                      <td className="px-3 py-3 text-center text-xs">{!nonHadir && log.berat_badan ? log.berat_badan : '-'}</td>
                      <td className="px-3 py-3 text-center">
                        {nonHadir ? (
                          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${NON_HADIR_BADGE[keh] || 'bg-slate-200 text-slate-700'}`}>
                            {keh === 'Tidak Cek' ? 'Tidak Diperiksa' : keh}
                          </span>
                        ) : (
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                              log.status_final === 'Hijau'
                                ? 'bg-emerald-100 text-emerald-800'
                                : log.status_final === 'Kuning'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-600 text-white'
                            }`}
                          >
                            {log.status_final === 'Hijau' ? 'Fit' : log.status_final === 'Kuning' ? 'Observasi' : log.status_final === 'Merah' ? 'Unfit' : log.status_final}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{log.catatan_petugas || log.catatan || '-'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
