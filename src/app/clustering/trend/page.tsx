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

type TrendStatusFilter = 'ALL' | 'Membaik' | 'Stabil' | 'Memburuk';

const riskBadgeCls = (label: string) =>
  label.includes('Tinggi')
    ? 'bg-rose-100 text-rose-800 border border-rose-200'
    : label.includes('Sedang')
    ? 'bg-amber-100 text-amber-800 border border-amber-200'
    : label.includes('Sangat Rendah')
    ? 'bg-sky-100 text-sky-800 border border-sky-200'
    : 'bg-emerald-100 text-emerald-800 border border-emerald-200';

export default function ClusteringTrendPage() {
  const supabase = useMemo(() => createClient(), []);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<FitToWorkLog[]>([]);
  const [userRole, setUserRole] = useState<'super_admin' | 'admin' | 'petugas' | null>(null);
  const [loading, setLoading] = useState(true);

  const [periodeAwal, setPeriodeAwal] = useState('');
  const [periodeAkhir, setPeriodeAkhir] = useState('');
  const [k, setK] = useState(3);
  const [minCek, setMinCek] = useState(1);
  const [statusFilter, setStatusFilter] = useState<TrendStatusFilter>('ALL');
  const [search, setSearch] = useState('');

  const isSuperAdmin = userRole === 'super_admin';
  const effectiveK = isSuperAdmin ? k : 3;
  const effectiveMinCek = isSuperAdmin ? minCek : 1;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [empRes, authRes] = await Promise.all([
          supabase.from('employees').select('*').order('nama_lengkap'),
          supabase.auth.getUser(),
        ]);
        if (cancelled) return;
        setEmployees((empRes.data || []) as Employee[]);

        if (authRes.data?.user?.id) {
          const { data: prof } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', authRes.data.user.id)
            .maybeSingle();
          if (!cancelled) {
            const r = prof?.role;
            setUserRole(r === 'super_admin' || r === 'admin' || r === 'petugas' ? r : 'admin');
          }
        } else if (!cancelled) {
          setUserRole('admin');
        }

        const allLogs: FitToWorkLog[] = [];
        let from = 0;
        const step = 1000;
        while (true) {
          const { data, error } = await supabase
            .from('fit_to_work_logs')
            .select('*')
            .eq('status_kehadiran', 'Hadir')
            .order('tanggal', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + step - 1);
          if (cancelled) return;
          if (error) {
            console.error('Error fetch fit_to_work_logs (trend):', error);
            break;
          }
          if (!data || data.length === 0) break;
          allLogs.push(...(data as FitToWorkLog[]));
          if (data.length < step) break;
          from += step;
        }
        if (cancelled) return;
        setLogs(allLogs);

        const empPerMonth = new Map<string, Set<number>>();
        for (const l of allLogs) {
          if (!(l.sistolik > 0) || !(l.diastolik > 0) || !l.tanggal) continue;
          const m = l.tanggal.slice(0, 7);
          const s = empPerMonth.get(m) || new Set<number>();
          s.add(l.employee_id);
          empPerMonth.set(m, s);
        }

        const allMonths = Array.from(new Set(allLogs.map((l) => l.tanggal.slice(0, 7))))
          .filter(Boolean)
          .sort()
          .reverse();
        const qualifiedMonths = allMonths.filter((m) => (empPerMonth.get(m)?.size || 0) >= 3);
        const pick = qualifiedMonths.length >= 2 ? qualifiedMonths : allMonths;

        if (pick.length >= 2) {
          setPeriodeAkhir(pick[0]);
          setPeriodeAwal(pick[1]);
        } else if (pick.length === 1) {
          setPeriodeAkhir(pick[0]);
          setPeriodeAwal(pick[0]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const availableMonths = useMemo(
    () =>
      Array.from(new Set(logs.map((l) => (l.tanggal || '').slice(0, 7))))
        .filter(Boolean)
        .sort()
        .reverse(),
    [logs]
  );

  const comparison = useMemo(() => {
    if (!periodeAwal || !periodeAkhir || periodeAwal === periodeAkhir) return null;
    const rA = runKMeansAnalysis(employees, logs, periodeAwal, effectiveK, effectiveMinCek);
    const rB = runKMeansAnalysis(employees, logs, periodeAkhir, effectiveK, effectiveMinCek);
    if (!rA.success) return { error: `Periode Awal (${periodeAwal}): ${rA.message}` };
    if (!rB.success) return { error: `Periode Akhir (${periodeAkhir}): ${rB.message}` };

    const mapA = new Map<number, { cid: number; label: string; map: number; unfit: number }>();
    rA.data.dataset.forEach((row, i) => {
      const p = rA.data.kmeans.cluster_profiles[rA.data.kmeans.assignments[i]];
      mapA.set(row.employee_id, {
        cid: p.cluster_id,
        label: p.cluster_label,
        map: row.mean_map,
        unfit: row.rasio_tidak_fit,
      });
    });

    const migrations: Array<{
      id: number;
      nama: string;
      nip: string;
      grup: string;
      fromC: number;
      fromL: string;
      toC: number;
      toL: string;
      deltaMap: number;
      status: 'Membaik' | 'Stabil' | 'Memburuk';
    }> = [];

    let membaik = 0;
    let stabil = 0;
    let memburuk = 0;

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

    const rank = { Memburuk: 0, Stabil: 1, Membaik: 2 };
    migrations.sort(
      (a, b) => rank[a.status] - rank[b.status] || b.deltaMap - a.deltaMap || a.nama.localeCompare(b.nama)
    );

    return { migrations, membaik, stabil, memburuk, total: migrations.length };
  }, [employees, logs, periodeAwal, periodeAkhir, effectiveK, effectiveMinCek]);

  const filteredMigrations = useMemo(() => {
    if (!comparison || 'error' in comparison) return [];
    const kw = search.trim().toLowerCase();
    return comparison.migrations.filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (!kw) return true;
      return `${m.nama} ${m.nip} ${m.grup} ${m.fromL} ${m.toL}`.toLowerCase().includes(kw);
    });
  }, [comparison, statusFilter, search]);

  const handleSelectCard = (next: TrendStatusFilter) => {
    setStatusFilter((prev) => (next !== 'ALL' && prev === next ? 'ALL' : next));
    document.getElementById('trend-detail-table')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border p-8 text-center text-xs text-slate-500">
        Memuat data tren perubahan risiko...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-navy-900">
            {isSuperAdmin ? 'Tren Perpindahan Klaster Antar Bulan' : 'Tren Perubahan Risiko Antar Bulan'}
          </h2>
          <p className="text-xs text-slate-500">
            Pemantauan perubahan tingkat risiko kesehatan pekerja antar bulan
          </p>
        </div>
        <div className="flex items-center gap-2">
          {comparison && !('error' in comparison) && (
            <button
              type="button"
              onClick={() =>
                exportTrendMultiSheetExcel({
                  periodeAwal,
                  periodeAkhir,
                  k: effectiveK,
                  summary: comparison,
                  migrations: comparison.migrations,
                })
              }
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              {isSuperAdmin ? 'Export Tren (4 Sheet Excel)' : 'Unduh Laporan Tren (Excel)'}
            </button>
          )}
          <Link
            href="/klasterisasi"
            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold"
          >
            ← Kembali ke Klasterisasi
          </Link>
        </div>
      </div>

      <div
        className={`bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 ${
          isSuperAdmin ? 'sm:grid-cols-4' : 'sm:grid-cols-2'
        } gap-3`}
      >
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Periode Awal</label>
          <select
            value={periodeAwal}
            onChange={(e) => setPeriodeAwal(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Periode Akhir</label>
          <select
            value={periodeAkhir}
            onChange={(e) => setPeriodeAkhir(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        {isSuperAdmin && (
          <>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Jumlah Klaster (K)
              </label>
              <select
                value={k}
                onChange={(e) => setK(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                {[2, 3, 4].map((v) => (
                  <option key={v} value={v}>
                    K = {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Min. Pemeriksaan</label>
              <input
                type="number"
                min={1}
                max={30}
                value={minCek}
                onChange={(e) => setMinCek(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              />
            </div>
          </>
        )}
      </div>

      {!comparison ? (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-4 text-xs">
          Pilih dua bulan yang berbeda antara Periode Awal dan Periode Akhir.
        </div>
      ) : 'error' in comparison ? (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-4 text-xs">
          {comparison.error}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => handleSelectCard('ALL')}
              className={`text-left bg-white rounded-xl border border-slate-200 p-4 shadow-xs hover:shadow-md transition cursor-pointer ${
                statusFilter === 'ALL' ? 'ring-2 ring-[#003B73]/30 border-[#003B73]' : ''
              }`}
            >
              <p className="text-xs text-slate-500 font-semibold">Dibandingkan</p>
              <p className="text-2xl font-extrabold text-navy-900 mt-1">{comparison.total}</p>
              <p className="text-[11px] text-slate-400 mt-1">Klik tampilkan semua →</p>
            </button>

            <button
              type="button"
              onClick={() => handleSelectCard('Membaik')}
              className={`text-left bg-emerald-50 rounded-xl border border-emerald-200 p-4 shadow-xs hover:shadow-md transition cursor-pointer ${
                statusFilter === 'Membaik' ? 'ring-2 ring-emerald-500 border-emerald-500' : ''
              }`}
            >
              <p className="text-xs text-emerald-700 font-semibold">Membaik</p>
              <p className="text-2xl font-extrabold text-emerald-800 mt-1">{comparison.membaik}</p>
              <p className="text-[11px] text-emerald-700/80 mt-1">Klik lihat daftar pekerja →</p>
            </button>

            <button
              type="button"
              onClick={() => handleSelectCard('Stabil')}
              className={`text-left bg-sky-50 rounded-xl border border-sky-200 p-4 shadow-xs hover:shadow-md transition cursor-pointer ${
                statusFilter === 'Stabil' ? 'ring-2 ring-sky-500 border-sky-500' : ''
              }`}
            >
              <p className="text-xs text-sky-700 font-semibold">Stabil</p>
              <p className="text-2xl font-extrabold text-sky-800 mt-1">{comparison.stabil}</p>
              <p className="text-[11px] text-sky-700/80 mt-1">Klik lihat daftar pekerja →</p>
            </button>

            <button
              type="button"
              onClick={() => handleSelectCard('Memburuk')}
              className={`text-left bg-rose-50 rounded-xl border border-rose-200 p-4 shadow-xs hover:shadow-md transition cursor-pointer ${
                statusFilter === 'Memburuk' ? 'ring-2 ring-rose-500 border-rose-500' : ''
              }`}
            >
              <p className="text-xs text-rose-700 font-semibold">Memburuk</p>
              <p className="text-2xl font-extrabold text-rose-800 mt-1">{comparison.memburuk}</p>
              <p className="text-[11px] text-rose-700/80 mt-1">Klik lihat daftar pekerja →</p>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <h3 className="font-bold text-navy-900 text-sm mb-3">Proporsi Status Tren</h3>
              <div className="h-56">
                <Doughnut
                  data={{
                    labels: ['Membaik', 'Stabil', 'Memburuk'],
                    datasets: [
                      {
                        data: [comparison.membaik, comparison.stabil, comparison.memburuk],
                        backgroundColor: ['#10B981', '#0284C7', '#E11D48'],
                      },
                    ],
                  }}
                  options={{ responsive: true, maintainAspectRatio: false }}
                />
              </div>
            </div>

            <div
              id="trend-detail-table"
              className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 overflow-hidden scroll-mt-20"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-navy-900 text-sm">
                    {isSuperAdmin ? 'Detail Perpindahan Klaster' : 'Detail Perubahan Risiko Pekerja'}
                  </span>
                  {statusFilter !== 'ALL' && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        statusFilter === 'Membaik'
                          ? 'bg-emerald-100 text-emerald-800'
                          : statusFilter === 'Stabil'
                          ? 'bg-sky-100 text-sky-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      Filter: {statusFilter} ({filteredMigrations.length})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari nama / Group..."
                    className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs w-44 focus:border-navy-800 focus:outline-none"
                  />
                  {statusFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setStatusFilter('ALL')}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                    >
                      Tampilkan Semua
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] border-b sticky top-0">
                    <tr>
                      <th className="px-3 py-2.5">Karyawan</th>
                      <th className="px-3 py-2.5 text-center">{periodeAwal}</th>
                      <th className="px-3 py-2.5 text-center">{periodeAkhir}</th>
                      <th className="px-3 py-2.5 text-center">
                        {isSuperAdmin ? 'Δ MAP' : 'Selisih Tekanan Darah'}
                      </th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMigrations.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          {comparison.migrations.length === 0
                            ? 'Tidak ada karyawan yang sama di kedua periode tersebut.'
                            : 'Tidak ada karyawan yang cocok dengan filter atau pencarian ini.'}
                        </td>
                      </tr>
                    ) : (
                      filteredMigrations.map((m) => (
                        <tr key={m.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-bold text-slate-800">
                            <Link
                              href={`/dashboard/karyawan/${m.id}?from=klasterisasi`}
                              className="hover:underline"
                            >
                              {m.nama}
                            </Link>{' '}
                            <span className="font-normal text-slate-500">(Group {m.grup})</span>
                          </td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${riskBadgeCls(m.fromL)}`}>
                              {isSuperAdmin ? `C${m.fromC} • ${m.fromL}` : m.fromL}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${riskBadgeCls(m.toL)}`}>
                              {isSuperAdmin ? `C${m.toC} • ${m.toL}` : m.toL}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-center font-mono">
                            {m.deltaMap > 0 ? `+${m.deltaMap}` : m.deltaMap}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                m.status === 'Memburuk'
                                  ? 'bg-rose-100 text-rose-800'
                                  : m.status === 'Membaik'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {m.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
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
