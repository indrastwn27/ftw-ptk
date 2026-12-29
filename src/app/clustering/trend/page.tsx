'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  Chart as ChartJS,
  ArcElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { Doughnut } from 'react-chartjs-2';
import { createClient } from '@/lib/supabase/client';
import { Employee, FitToWorkLog } from '@/lib/types';
import { runKMeansAnalysis } from '@/lib/clustering';
import { exportTrendMultiSheetExcel } from '@/lib/export-excel';

ChartJS.register(ArcElement, Tooltip, Legend);

export default function ClusteringTrendPage() {
  const supabase = useMemo(() => createClient(), []);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<FitToWorkLog[]>([]);
  const [loading, setLoading] = useState(true);

  const [periodeAwal, setPeriodeAwal] = useState('');
  const [periodeAkhir, setPeriodeAkhir] = useState('');
  const [k, setK] = useState(3);
  const [minCek, setMinCek] = useState(3);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data: empData } = await supabase.from('employees').select('*').order('nama_lengkap');
      setEmployees((empData || []) as Employee[]);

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

      const months = Array.from(new Set(allLogs.map((l) => l.tanggal.slice(0, 7)))).sort().reverse();
      if (months.length >= 2) {
        setPeriodeAkhir(months[0]);
        setPeriodeAwal(months[1]);
      } else if (months.length === 1) {
        setPeriodeAkhir(months[0]);
        setPeriodeAwal(months[0]);
      }
      setLoading(false);
    })();
  }, [supabase]);

  const availableMonths = useMemo(
    () => Array.from(new Set(logs.map((l) => l.tanggal.slice(0, 7)))).sort().reverse(),
    [logs]
  );

  const comparison = useMemo(() => {
    if (!periodeAwal || !periodeAkhir || periodeAwal === periodeAkhir) return null;
    const rA = runKMeansAnalysis(employees, logs, periodeAwal, k, minCek);
    const rB = runKMeansAnalysis(employees, logs, periodeAkhir, k, minCek);
    if (!rA.success || !rB.success) return { error: !rA.success ? rA.message : rB.message };

    const mapA = new Map<number, { cid: number; label: string; map: number; unfit: number }>();
    rA.data.dataset.forEach((row, i) => {
      const p = rA.data.kmeans.cluster_profiles[rA.data.kmeans.assignments[i]];
      mapA.set(row.employee_id, { cid: p.cluster_id, label: p.cluster_label, map: row.mean_map, unfit: row.rasio_tidak_fit });
    });

    const migrations: Array<{
      id: number; nama: string; nip: string; grup: string;
      fromC: number; fromL: string; toC: number; toL: string;
      deltaMap: number; status: 'Membaik' | 'Stabil' | 'Memburuk';
    }> = [];

    let membaik = 0, stabil = 0, memburuk = 0;
    rB.data.dataset.forEach((row, i) => {
      const prev = mapA.get(row.employee_id);
      if (!prev) return;
      const pB = rB.data.kmeans.cluster_profiles[rB.data.kmeans.assignments[i]];
      const delta = pB.cluster_id - prev.cid;
      const status = delta < 0 ? 'Membaik' : delta > 0 ? 'Memburuk' : 'Stabil';
      if (status === 'Membaik') membaik++;
      else if (status === 'Memburuk') memburuk++;
      else stabil++;
      migrations.push({
        id: row.employee_id,
        nama: row.nama,
        nip: row.nip,
        grup: row.grup,
        fromC: prev.cid,
        fromL: prev.label,
        toC: pB.cluster_id,
        toL: pB.cluster_label,
        deltaMap: Math.round((row.mean_map - prev.map) * 100) / 100,
        status,
      });
    });

    return { migrations, membaik, stabil, memburuk, total: migrations.length };
  }, [employees, logs, periodeAwal, periodeAkhir, k, minCek]);

  if (loading) {
    return <div className="bg-white rounded-2xl border p-8 text-center text-xs text-slate-500">Memuat data tren...</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-navy-900">Tren Perpindahan Klaster Antar Bulan</h2>
          <p className="text-xs text-slate-500">Pemantauan migrasi profil risiko kesehatan karyawan</p>
        </div>
        <div className="flex items-center gap-2">
          {comparison && !("error" in comparison) && (
            <button
              type="button"
              onClick={() => exportTrendMultiSheetExcel({ periodeAwal, periodeAkhir, k, summary: comparison, migrations: comparison.migrations })}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              Export Tren (4 Sheet Excel)
            </button>
          )}
          <Link href="/klasterisasi" className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold">
          ← Kembali ke Klasterisasi
          </Link>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Periode Awal</label>
          <select value={periodeAwal} onChange={(e) => setPeriodeAwal(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            {availableMonths.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Periode Akhir</label>
          <select value={periodeAkhir} onChange={(e) => setPeriodeAkhir(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            {availableMonths.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Jumlah Klaster (K)</label>
          <select value={k} onChange={(e) => setK(Number(e.target.value))} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
            {[2, 3, 4].map((v) => <option key={v} value={v}>K = {v}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Min. Cek</label>
          <input type="number" min={1} max={30} value={minCek} onChange={(e) => setMinCek(Number(e.target.value))} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
        </div>
      </div>

      {!comparison ? (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-4 text-xs">
          Pilih dua bulan yang berbeda antara Periode Awal dan Periode Akhir.
        </div>
      ) : 'error' in comparison ? (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-4 text-xs">{comparison.error}</div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border p-4"><p className="text-xs text-slate-500 font-semibold">Dibandingkan</p><p className="text-2xl font-extrabold text-navy-900 mt-1">{comparison.total}</p></div>
            <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-4"><p className="text-xs text-emerald-700 font-semibold">Membaik</p><p className="text-2xl font-extrabold text-emerald-800 mt-1">{comparison.membaik}</p></div>
            <div className="bg-sky-50 rounded-xl border border-sky-200 p-4"><p className="text-xs text-sky-700 font-semibold">Stabil</p><p className="text-2xl font-extrabold text-sky-800 mt-1">{comparison.stabil}</p></div>
            <div className="bg-rose-50 rounded-xl border border-rose-200 p-4"><p className="text-xs text-rose-700 font-semibold">Memburuk</p><p className="text-2xl font-extrabold text-rose-800 mt-1">{comparison.memburuk}</p></div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="bg-white rounded-2xl border p-5">
              <h3 className="font-bold text-navy-900 text-sm mb-3">Proporsi Status Tren</h3>
              <div className="h-56">
                <Doughnut
                  data={{
                    labels: ['Membaik', 'Stabil', 'Memburuk'],
                    datasets: [{ data: [comparison.membaik, comparison.stabil, comparison.memburuk], backgroundColor: ['#10B981', '#0284C7', '#E11D48'] }],
                  }}
                  options={{ responsive: true, maintainAspectRatio: false }}
                />
              </div>
            </div>

            <div className="lg:col-span-2 bg-white rounded-2xl border overflow-hidden">
              <div className="px-5 py-3.5 border-b font-bold text-navy-900 text-sm">Detail Perpindahan Klaster</div>
              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] border-b sticky top-0">
                    <tr>
                      <th className="px-3 py-2.5">Karyawan</th>
                      <th className="px-3 py-2.5 text-center">{periodeAwal}</th>
                      <th className="px-3 py-2.5 text-center">{periodeAkhir}</th>
                      <th className="px-3 py-2.5 text-center">Δ MAP</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {comparison.migrations.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-bold text-slate-800">{m.nama} <span className="font-normal text-slate-500">({m.grup})</span></td>
                        <td className="px-3 py-2 text-center">C{m.fromC}</td>
                        <td className="px-3 py-2 text-center">C{m.toC}</td>
                        <td className="px-3 py-2 text-center font-mono">{m.deltaMap > 0 ? `+${m.deltaMap}` : m.deltaMap}</td>
                        <td className="px-3 py-2 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            m.status === 'Memburuk' ? 'bg-rose-100 text-rose-800'
                            : m.status === 'Membaik' ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-sky-100 text-sky-800'
                          }`}>{m.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
