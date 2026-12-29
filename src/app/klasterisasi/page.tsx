'use client';

import Link from 'next/link';
import { DownloadIcon } from '@/components/UiIcons';
import { useEffect, useMemo, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar, Scatter } from 'react-chartjs-2';
import * as XLSX from 'xlsx';
import { createClient } from '@/lib/supabase/client';
import { DEFAULT_FTW_SETTING, Employee, FitToWorkLog, FtwSetting } from '@/lib/types';
import { runKMeansAnalysis } from '@/lib/clustering';
import { printMcuRiskProfilePdf } from '@/lib/print-pdf';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Tooltip, Legend);

const badgeCls = (label: string) =>
  label.includes('Tinggi')
    ? 'bg-rose-100 text-rose-800 border-rose-200'
    : label.includes('Sedang')
    ? 'bg-amber-100 text-amber-800 border-amber-200'
    : label.includes('Sangat Rendah')
    ? 'bg-sky-100 text-sky-800 border-sky-200'
    : 'bg-emerald-100 text-emerald-800 border-emerald-200';

const clusterColor = (label: string) =>
  label.includes('Tinggi') ? '#E11D48' : label.includes('Sedang') ? '#F59E0B' : label.includes('Sangat Rendah') ? '#0284C7' : '#10B981';

export default function KlasterisasiPage() {
  const supabase = useMemo(() => createClient(), []);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<FitToWorkLog[]>([]);
  const [setting, setSetting] = useState<FtwSetting>(DEFAULT_FTW_SETTING);
  const [loading, setLoading] = useState(true);

  const [periode, setPeriode] = useState('ALL');
  const [k, setK] = useState(3);
  const [minCek, setMinCek] = useState(3);
  const [activeTab, setActiveTab] = useState<'anggota' | 'profil' | 'norm' | 'excluded'>('anggota');
  const [search, setSearch] = useState('');
  const [clusterFilter, setClusterFilter] = useState('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [empRes, setRes] = await Promise.all([
        supabase.from('employees').select('*').order('nama_lengkap'),
        supabase.from('ftw_settings').select('*').limit(1).maybeSingle(),
      ]);
      setEmployees((empRes.data || []) as Employee[]);
      if (setRes.data) setSetting(setRes.data as FtwSetting);

      const allLogs: FitToWorkLog[] = [];
      let from = 0;
      while (true) {
        const { data } = await supabase
          .from('fit_to_work_logs')
          .select('*')
          .eq('status_kehadiran', 'Hadir')
          .range(from, from + 999);
        if (!data || data.length === 0) break;
        allLogs.push(...(data as FitToWorkLog[]));
        if (data.length < 1000) break;
        from += 1000;
      }
      setLogs(allLogs);
      setLoading(false);
    })();
  }, [supabase]);

  const availablePeriods = useMemo(() => {
    const set = new Set<string>();
    logs.forEach((l) => { if (l.tanggal) set.add(l.tanggal.slice(0, 7)); });
    return Array.from(set).sort().reverse();
  }, [logs]);

  const result = useMemo(
    () => runKMeansAnalysis(employees, logs, periode, k, minCek),
    [employees, logs, periode, k, minCek]
  );

  const handleDownloadMcuPdf = (empId: number, clusterLabel: string, clusterId: number | null, rekom: string) => {
    const emp = employees.find((e) => e.id === empId);
    if (!emp) return;
    const empLogs = logs.filter((l) => l.employee_id === empId && (periode === 'ALL' || l.tanggal.startsWith(periode)));
    const fotoUrl = emp.foto
      ? emp.foto.startsWith('http')
        ? emp.foto
        : supabase.storage.from('employee-photos').getPublicUrl(emp.foto).data.publicUrl
      : null;

    printMcuRiskProfilePdf({
      employee: emp,
      fotoUrl,
      periodeLabel: periode === 'ALL' ? 'Semua Periode Riwayat Data' : `Bulan ${periode}`,
      logs: empLogs,
      clusterLabel,
      clusterId,
      rekomendasiKlaster: rekom,
      k,
      minCek,
      setting,
    });
  };

  const exportExcel = () => {
    if (!result.success) return;
    const d = result.data;
    const rows = d.dataset.map((r, idx) => {
      const prof = d.kmeans.cluster_profiles[d.kmeans.assignments[idx]];
      return {
        No: idx + 1, NIP: r.nip, Nama: r.nama, Group: r.grup, Usia: r.usia, Jml_Cek: r.total_cek,
        Mean_MAP: r.mean_map, Std_MAP: r.std_map, Mean_Nadi: r.mean_nadi, Mean_Suhu: r.mean_suhu,
        Tidak_Fit_Persen: r.rasio_tidak_fit, Shift_Malam_Persen: r.proporsi_shift_malam,
        Klaster: `C${prof.cluster_id} - ${prof.cluster_label}`,
      };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Pemetaan K-Means');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.excluded), 'Dikecualikan');
    XLSX.writeFile(wb, `Klasterisasi_KMeans_${periode}_K${k}.xlsx`);
  };

  if (loading) {
    return <div className="bg-white rounded-2xl border p-8 text-center text-xs text-slate-500">Menghitung klasterisasi K-Means 7 fitur...</div>;
  }

  return (
    <div>
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Parameter K-Means & Pra-Pemrosesan Data</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {result.success && (
              <button type="button" onClick={exportExcel} className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer inline-flex items-center justify-center gap-1.5">
                <DownloadIcon className="w-3.5 h-3.5 shrink-0" /><span>Export Hasil & Normalisasi (Excel)</span>
              </button>
            )}
            <Link href="/clustering/trend" className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">
              Tren Antar Bulan
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Periode Data Pemeriksaan</label>
            <select value={periode} onChange={(e) => setPeriode(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm">
              <option value="ALL">Semua Periode Riwayat Data</option>
              {availablePeriods.map((p) => <option key={p} value={p}>Bulan {p}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Jumlah Klaster (K)</label>
            <select value={k} onChange={(e) => setK(Number(e.target.value))} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm">
              <option value={2}>K = 2 (Risiko Rendah & Tinggi)</option>
              <option value={3}>K = 3 (Rendah, Sedang, Tinggi)</option>
              <option value={4}>K = 4 (4 Tingkat Profil Risiko)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Ambang Minimal Cek (Hadir)</label>
            <select value={minCek} onChange={(e) => setMinCek(Number(e.target.value))} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm">
              {[1, 3, 5, 10].map((v) => <option key={v} value={v}>Minimal ≥ {v}x cek</option>)}
            </select>
          </div>
        </div>
      </div>

      {!result.success ? (
        <div className="bg-amber-50 border border-amber-200 border-l-4 border-l-amber-500 rounded-2xl p-6 text-sm text-amber-900">
          <h3 className="font-bold text-base mb-1">Data Pemeriksaan Belum Mencukupi</h3>
          <p className="text-xs">{result.message}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
            <div className="bg-white rounded-2xl border border-slate-200 border-t-4 border-t-[#003B73] p-5 shadow-xs">
              <h3 className="text-lg font-extrabold text-navy-900">Metrik Validasi (K = {k})</h3>
              <div className="grid grid-cols-2 gap-3 mt-4">
                <div className="rounded-xl bg-slate-50 p-3 border"><p className="text-[11px] text-slate-500 font-semibold">Silhouette</p><p className="text-xl font-extrabold text-navy-900">{result.data.kmeans.silhouette.toFixed(4)}</p></div>
                <div className="rounded-xl bg-slate-50 p-3 border"><p className="text-[11px] text-slate-500 font-semibold">DBI</p><p className="text-xl font-extrabold text-navy-900">{result.data.kmeans.dbi.toFixed(4)}</p></div>
                <div className="rounded-xl bg-slate-50 p-3 border"><p className="text-[11px] text-slate-500 font-semibold">SSE</p><p className="text-base font-bold text-slate-800">{result.data.kmeans.sse.toFixed(4)}</p></div>
                <div className="rounded-xl bg-slate-50 p-3 border"><p className="text-[11px] text-slate-500 font-semibold">Iterasi</p><p className="text-base font-bold text-slate-800">{result.data.kmeans.iterations}x</p></div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 border-t-4 border-t-emerald-600 p-5 shadow-xs">
              <h3 className="text-lg font-extrabold text-navy-900 mb-3">Sebaran Anggota Klaster</h3>
              <div className="space-y-3">
                {result.data.kmeans.cluster_profiles.map((prof) => {
                  const pct = result.data.total_samples > 0 ? Math.round((prof.member_count / result.data.total_samples) * 1000) / 10 : 0;
                  return (
                    <div key={prof.cluster_id}>
                      <div className="flex justify-between text-xs mb-1"><span className="font-bold text-slate-700">C{prof.cluster_id} • {prof.cluster_label}</span><span>{prof.member_count} org ({pct}%)</span></div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: clusterColor(prof.cluster_label) }} /></div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-navy-900 text-white rounded-2xl p-5 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-300">Uji Sensitivitas Otomatis</span>
                <h3 className="text-base font-bold mt-1">Perbandingan K = 2, 3, 4</h3>
                <div className="mt-3 space-y-2 text-xs">
                  {result.data.sensitivityRows.map((s) => (
                    <div key={s.k} className="flex items-center justify-between bg-white/10 rounded-xl px-3.5 py-2">
                      <span>K = {s.k}</span>
                      <span className="font-mono text-emerald-300">Sil: {s.silhouette.toFixed(3)} • DBI: {s.dbi.toFixed(3)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-[11px] text-slate-300 mt-4 pt-3 border-t border-white/10">{result.data.total_samples} terklaster • {result.data.total_excluded} dikecualikan</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
            <div className="bg-white rounded-2xl border p-5"><h3 className="font-bold text-navy-900 text-sm mb-3">Evaluasi K Optimal (SSE)</h3><div className="h-64"><Bar data={{ labels: result.data.sensitivityRows.map((r) => `K = ${r.k}`), datasets: [{ label: 'SSE (Elbow)', data: result.data.sensitivityRows.map((r) => r.sse), backgroundColor: '#003B73', borderRadius: 6 }] }} options={{ responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }} /></div></div>
            <div className="bg-white rounded-2xl border p-5"><h3 className="font-bold text-navy-900 text-sm mb-3">Sebaran Profil Risiko (MAP vs Tidak Fit)</h3><div className="h-64"><Scatter data={{ datasets: result.data.kmeans.cluster_profiles.map((prof, cIdx) => ({ label: `C${prof.cluster_id}: ${prof.cluster_label}`, backgroundColor: clusterColor(prof.cluster_label), pointRadius: 5, data: result.data.dataset.filter((_, i) => result.data.kmeans.assignments[i] === cIdx).map((e) => ({ x: e.mean_map, y: e.rasio_tidak_fit })) })) }} options={{ responsive: true, maintainAspectRatio: false }} /></div></div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 pt-4 border-b flex flex-wrap gap-2">
              {[
                { id: 'anggota', label: `1. Pemetaan Karyawan (${result.data.total_samples})` },
                { id: 'profil', label: '2. Karakteristik Centroid' },
                { id: 'norm', label: '3. Normalisasi Min-Max' },
                { id: 'excluded', label: `4. Dikecualikan (${result.data.total_excluded})` },
              ].map((t) => (
                <button key={t.id} type="button" onClick={() => setActiveTab(t.id as any)} className={`px-4 py-2.5 text-xs border-b-2 cursor-pointer ${activeTab === t.id ? 'border-navy-800 text-navy-900 font-bold' : 'border-transparent text-slate-500 font-semibold'}`}>{t.label}</button>
              ))}
            </div>

            {activeTab === 'anggota' && (
              <div>
                <div className="px-5 py-3 bg-slate-50 border-b flex flex-wrap gap-2">
                  <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama / NIPP..." className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs w-56" />
                  <select value={clusterFilter} onChange={(e) => setClusterFilter(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs">
                    <option value="">Semua Klaster</option>
                    {result.data.kmeans.cluster_profiles.map((p) => <option key={p.cluster_id} value={`C${p.cluster_id}`}>C{p.cluster_id} • {p.cluster_label}</option>)}
                  </select>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
                      <tr>
                        <th className="px-3 py-3 text-center">No</th>
                        <th className="px-3 py-3">Karyawan</th>
                        <th className="px-2 py-3 text-center">Usia</th>
                        <th className="px-2 py-3 text-center">Cek</th>
                        <th className="px-2 py-3 text-center">MAP</th>
                        <th className="px-2 py-3 text-center">Tdk Fit</th>
                        <th className="px-3 py-3 text-center">Klaster</th>
                        <th className="px-3 py-3 text-center">Profil MCU</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.data.dataset
                        .map((row, idx) => ({ row, prof: result.data.kmeans.cluster_profiles[result.data.kmeans.assignments[idx]] }))
                        .filter(({ row, prof }) => (!clusterFilter || `C${prof.cluster_id}` === clusterFilter) && (!search.trim() || `${row.nama} ${row.nip} ${row.jabatan}`.toLowerCase().includes(search.toLowerCase())))
                        .map(({ row, prof }, idx) => (
                          <tr key={row.employee_id} className="hover:bg-slate-50">
                            <td className="px-3 py-2.5 text-center text-slate-400">{idx + 1}</td>
                            <td className="px-3 py-2.5">
                              <Link href={`/dashboard/karyawan/${row.employee_id}`} className="font-bold text-slate-800 hover:underline">{row.nama}</Link>
                              <div className="text-[11px] text-slate-500">Group {row.grup} • {row.jabatan}</div>
                            </td>
                            <td className="px-2 py-2.5 text-center">{row.usia} th</td>
                            <td className="px-2 py-2.5 text-center font-semibold">{row.total_cek}x</td>
                            <td className="px-2 py-2.5 text-center">{row.mean_map}</td>
                            <td className="px-2 py-2.5 text-center font-semibold">{row.rasio_tidak_fit}%</td>
                            <td className="px-3 py-2.5 text-center"><span className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-bold border ${badgeCls(prof.cluster_label)}`}>C{prof.cluster_id} • {prof.cluster_label}</span></td>
                            <td className="px-3 py-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleDownloadMcuPdf(row.employee_id, prof.cluster_label, prof.cluster_id, prof.rekomendasi_klaster)}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                              >
                                Unduh PDF
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'profil' && (
              <div className="p-5 overflow-x-auto">
                <table className="w-full text-xs text-left border rounded-xl">
                  <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
                    <tr><th className="px-3 py-2.5">Klaster</th><th className="px-3 py-2.5 text-center">Anggota</th><th className="px-2 py-2.5 text-center">Usia</th><th className="px-2 py-2.5 text-center">MAP</th><th className="px-2 py-2.5 text-center">Tdk Fit</th><th className="px-3 py-2.5">Rekomendasi HSSE</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.data.kmeans.cluster_profiles.map((p) => (
                      <tr key={p.cluster_id}>
                        <td className="px-3 py-3"><span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${badgeCls(p.cluster_label)}`}>C{p.cluster_id} • {p.cluster_label}</span></td>
                        <td className="px-3 py-3 text-center font-bold">{p.member_count} Org</td>
                        <td className="px-2 py-3 text-center">{p.avg_features.usia} th</td>
                        <td className="px-2 py-3 text-center">{p.avg_features.mean_map}</td>
                        <td className="px-2 py-3 text-center">{p.avg_features.rasio_tidak_fit}%</td>
                        <td className="px-3 py-3 text-slate-600">{p.rekomendasi_klaster}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'norm' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left font-mono">
                  <thead className="bg-slate-50 text-slate-500 text-[11px] font-sans font-bold uppercase border-b">
                    <tr><th className="px-3 py-3">Nama</th><th className="px-2 py-3 text-center">Usia</th><th className="px-2 py-3 text-center">MAP</th><th className="px-2 py-3 text-center">Std MAP</th><th className="px-2 py-3 text-center">Nadi</th><th className="px-2 py-3 text-center">Suhu</th><th className="px-2 py-3 text-center">Tdk Fit</th><th className="px-2 py-3 text-center">Shift III</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.data.dataset.map((r) => (
                      <tr key={r.employee_id}>
                        <td className="px-3 py-2 font-sans font-semibold text-slate-800">{r.nama}</td>
                        <td className="px-2 py-2 text-center">{r.norm_assoc.usia.toFixed(4)}</td>
                        <td className="px-2 py-2 text-center">{r.norm_assoc.mean_map.toFixed(4)}</td>
                        <td className="px-2 py-2 text-center">{r.norm_assoc.std_map.toFixed(4)}</td>
                        <td className="px-2 py-2 text-center">{r.norm_assoc.mean_nadi.toFixed(4)}</td>
                        <td className="px-2 py-2 text-center">{r.norm_assoc.mean_suhu.toFixed(4)}</td>
                        <td className="px-2 py-2 text-center">{r.norm_assoc.rasio_tidak_fit.toFixed(4)}</td>
                        <td className="px-2 py-2 text-center">{r.norm_assoc.proporsi_shift_malam.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'excluded' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
                    <tr><th className="px-3 py-3 text-center">No</th><th className="px-3 py-3">NIPP / Nama</th><th className="px-3 py-3">Group</th><th className="px-3 py-3 text-center">Cek Valid</th><th className="px-3 py-3 text-center">Profil MCU</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.data.excluded.map((ex, i) => (
                      <tr key={ex.employee_id}>
                        <td className="px-3 py-2.5 text-center text-slate-400">{i + 1}</td>
                        <td className="px-3 py-2.5 font-bold text-slate-800">{ex.nama} <span className="font-normal text-slate-500">({ex.nip})</span></td>
                        <td className="px-3 py-2.5">{ex.grup}</td>
                        <td className="px-3 py-2.5 text-center">{ex.total_cek}x</td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleDownloadMcuPdf(ex.employee_id, `Belum Terklaster (< ${minCek}x Cek)`, null, `Karyawan memiliki ${ex.total_cek} pemeriksaan valid pada periode ini. Lanjutkan pemantauan FTW rutin.`)}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-600 hover:bg-slate-700 text-white cursor-pointer"
                          >
                            Unduh PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
