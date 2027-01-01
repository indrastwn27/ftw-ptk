'use client';

import Link from 'next/link';
import { RefreshIcon } from '@/components/UiIcons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { exportRecapLaravelExcel } from '@/lib/laravel-excel';
import { printRecapPdf } from '@/lib/print-pdf';
import { createClient } from '@/lib/supabase/client';
import {
  DEFAULT_FTW_SETTING,
  Employee,
  FitToWorkLog,
  FtwSetting,
} from '@/lib/types';
import { buildFtwFrequencyClusters } from '@/lib/analytics';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const GROUPS = ['A', 'B', 'C', 'D', 'Non Shift', 'Billing'];
const SHIFTS = ['I', 'II', 'III'];

function toYmd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function RekapitulasiPage() {
  const supabase = useMemo(() => createClient(), []);
  const now = useMemo(() => new Date(), []);
  const defaultStart = useMemo(() => toYmd(new Date(now.getFullYear(), now.getMonth(), 1)), [now]);
  const defaultEnd = useMemo(() => toYmd(now), [now]);

  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [grup, setGrup] = useState('ALL');
  const [shift, setShift] = useState('ALL');
  const [topLimit, setTopLimit] = useState<number>(10);
  const [clusterFilter, setClusterFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [filtersReady, setFiltersReady] = useState(false);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<FitToWorkLog[]>([]);
  const [setting, setSetting] = useState<FtwSetting>(DEFAULT_FTW_SETTING);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async (isCancelled?: () => boolean) => {
    setLoading(true);
    try {
      const [empRes, setRes] = await Promise.all([
        supabase.from('employees').select('*').order('nama_lengkap'),
        supabase.from('ftw_settings').select('*').limit(1).maybeSingle(),
      ]);
      if (isCancelled?.()) return;
      const empList = (empRes.data || []) as Employee[];
      setEmployees(empList);
      if (setRes.data) setSetting(setRes.data as FtwSetting);

      const empMap = new Map<number, Employee>();
      empList.forEach((e) => empMap.set(e.id, e));

      const allLogs: FitToWorkLog[] = [];
      let from = 0;
      const step = 1000;
      while (true) {
        let q = supabase
          .from('fit_to_work_logs')
          .select('*')
          .gte('tanggal', startDate)
          .lte('tanggal', endDate)
          .order('tanggal', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + step - 1);
        if (shift !== 'ALL') q = q.eq('shift', shift);
        const { data, error } = await q;
        if (isCancelled?.()) return;
        if (error) {
          console.error('Error fetch fit_to_work_logs (rekapitulasi):', error);
          break;
        }
        if (!data || data.length === 0) break;
        for (const r of data) {
          allLogs.push({ ...(r as FitToWorkLog), employee: empMap.get(r.employee_id) });
        }
        if (data.length < step) break;
        from += step;
      }
      if (isCancelled?.()) return;
      setLogs(allLogs);
    } finally {
      if (!isCancelled?.()) setLoading(false);
    }
  }, [supabase, startDate, endDate, shift]);

  useEffect(() => {
    const isYmd = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    try {
      const params = new URLSearchParams(window.location.search);
      const qStart = params.get('start');
      const qEnd = params.get('end');
      const qGrup = params.get('grup');
      const qShift = params.get('shift');
      const qTop = params.get('top');
      const qCluster = params.get('cluster');
      const qSearch = params.get('q');

      if (qStart || qEnd || qGrup || qShift || qTop || qCluster || qSearch) {
        if (isYmd(qStart)) setStartDate(qStart);
        if (isYmd(qEnd)) setEndDate(qEnd);
        if (qGrup) setGrup(qGrup);
        if (qShift) setShift(qShift);
        if (qTop && Number(qTop) > 0) setTopLimit(Number(qTop));
        if (qCluster) setClusterFilter(qCluster);
        if (qSearch !== null) setSearch(qSearch);
      } else {
        const saved = sessionStorage.getItem('ftw_rekap_filters_v1');
        if (saved) {
          const p = JSON.parse(saved);
          if (isYmd(p.startDate)) setStartDate(p.startDate);
          if (isYmd(p.endDate)) setEndDate(p.endDate);
          if (typeof p.grup === 'string' && p.grup) setGrup(p.grup);
          if (typeof p.shift === 'string' && p.shift) setShift(p.shift);
          if (typeof p.topLimit === 'number' && p.topLimit > 0) setTopLimit(p.topLimit);
          if (typeof p.clusterFilter === 'string' && p.clusterFilter) setClusterFilter(p.clusterFilter);
          if (typeof p.search === 'string') setSearch(p.search);
        }
      }
    } catch {
      // Abaikan jika URL/storage tidak dapat dibaca
    } finally {
      setFiltersReady(true);
    }
  }, []);

  useEffect(() => {
    if (!filtersReady) return;
    try {
      sessionStorage.setItem(
        'ftw_rekap_filters_v1',
        JSON.stringify({ startDate, endDate, grup, shift, topLimit, clusterFilter, search })
      );
      const params = new URLSearchParams();
      params.set('start', startDate);
      params.set('end', endDate);
      if (grup !== 'ALL') params.set('grup', grup);
      if (shift !== 'ALL') params.set('shift', shift);
      if (topLimit !== 10) params.set('top', String(topLimit));
      if (clusterFilter !== 'ALL') params.set('cluster', clusterFilter);
      if (search.trim()) params.set('q', search);
      window.history.replaceState(null, '', window.location.pathname + '?' + params.toString());
    } catch {
      // Abaikan jika browser membatasi history/storage
    }
  }, [filtersReady, startDate, endDate, grup, shift, topLimit, clusterFilter, search]);

  useEffect(() => {
    if (!filtersReady) return;
    let cancelled = false;
    loadData(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [filtersReady, loadData]);

  const filteredEmployees = useMemo(
    () => (grup === 'ALL' ? employees : employees.filter((e) => e.group_regu === grup)),
    [employees, grup]
  );

  const hadirLogs = useMemo(() => {
    return logs.filter((l) => {
      if ((l.status_kehadiran || 'Hadir') !== 'Hadir') return false;
      if (grup !== 'ALL') {
        const g = l.grup || l.employee?.group_regu || '';
        if (g !== grup) return false;
      }
      return true;
    });
  }, [logs, grup]);

  const isDailyMode = useMemo(() => {
    const diff = (new Date(endDate).getTime() - new Date(startDate).getTime()) / (1000 * 3600 * 24);
    return diff <= 45;
  }, [startDate, endDate]);

  const periodUnitLabel = isDailyMode ? 'per Hari' : 'per Bulan';

  const monthlyRecap = useMemo(() => {
    const map = new Map<string, FitToWorkLog[]>();
    for (const l of hadirLogs) {
      const key = isDailyMode ? l.tanggal.slice(0, 10) : l.tanggal.slice(0, 7);
      const arr = map.get(key) || [];
      arr.push(l);
      map.set(key, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, items]) => ({
        key,
        total: items.length,
        td_rendah: items.filter((l) => l.sistolik > 0 && l.sistolik < setting.sistolik_normal_min).length,
        td_normal: items.filter((l) => l.sistolik >= setting.sistolik_normal_min && l.sistolik <= setting.sistolik_normal_max).length,
        td_obs: items.filter((l) => l.sistolik > setting.sistolik_normal_max && l.sistolik < setting.sistolik_unfit_min).length,
        td_unfit: items.filter((l) => l.sistolik >= setting.sistolik_unfit_min).length,
        suhu_rendah: items.filter((l) => l.suhu_badan > 0 && l.suhu_badan < setting.suhu_normal_min).length,
        suhu_normal: items.filter((l) => l.suhu_badan >= setting.suhu_normal_min && l.suhu_badan <= setting.suhu_normal_max).length,
        suhu_tinggi: items.filter((l) => l.suhu_badan > setting.suhu_normal_max).length,
        spo2_normal: items.filter((l) => l.saturasi >= setting.spo2_normal_min).length,
        spo2_obs: items.filter((l) => l.saturasi > setting.spo2_unfit_max && l.saturasi < setting.spo2_normal_min).length,
        spo2_merah: items.filter((l) => l.saturasi > 0 && l.saturasi <= setting.spo2_unfit_max).length,
        spo2_kosong: items.filter((l) => !l.saturasi || l.saturasi === 0).length,
      }));
  }, [hadirLogs, isDailyMode, setting]);

  const ftwClusters = useMemo(
    () => buildFtwFrequencyClusters(filteredEmployees, hadirLogs),
    [filteredEmployees, hadirLogs]
  );

  const topFtw = useMemo(() => {
    return [...ftwClusters.employees]
      .filter((e) => e.total_cek > 0)
      .sort((a, b) => b.total_cek - a.total_cek || b.total_fit - a.total_fit)
      .slice(0, topLimit);
  }, [ftwClusters.employees, topLimit]);

  const visibleTable = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return ftwClusters.employees.filter((e) => {
      if (clusterFilter !== 'ALL' && e.cluster_key !== clusterFilter) return false;
      if (!kw) return true;
      return (
        e.nama_lengkap.toLowerCase().includes(kw) ||
        (e.nipp_nrp || '').toLowerCase().includes(kw) ||
        (e.jabatan || '').toLowerCase().includes(kw)
      );
    });
  }, [ftwClusters.employees, clusterFilter, search]);

  const handleExportExcel = () => {
    exportRecapLaravelExcel({
      startDate,
      endDate,
      grup,
      shift,
      employees: filteredEmployees,
      hadirLogs,
      setting,
    });
  };

  const chartLabels = monthlyRecap.map((m) => m.key);

  return (
    <div>
      {/* Panel Filter */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Panel Filter Rekapitulasi & Ekspor Laporan Excel
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => { setStartDate(defaultStart); setEndDate(defaultEnd); setGrup('ALL'); setShift('ALL'); }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
            >
              Reset Filter
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer"
            >
              Export Laporan Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => printRecapPdf({ startDate, endDate, grup, shift, employees: filteredEmployees, hadirLogs, setting })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition cursor-pointer"
            >
              <span>Cetak / PDF</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Dari Tanggal</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Sampai Tanggal</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Group Regu</label>
            <select value={grup} onChange={(e) => setGrup(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="ALL">Semua Group</option>
              {GROUPS.map((g) => (
                <option key={g} value={g}>{['A', 'B', 'C', 'D'].includes(g) ? `Group ${g}` : g}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Shift Kerja</label>
            <select value={shift} onChange={(e) => setShift(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="ALL">Semua Shift</option>
              {SHIFTS.map((s) => <option key={s} value={s}>Shift {s}</option>)}
            </select>
          </div>
          <div>
            <button type="button" onClick={() => { void loadData(); }} className="bg-navy-800 hover:bg-navy-900 text-white font-semibold py-2 px-4 rounded-xl text-xs inline-flex items-center justify-center gap-1.5">
              <RefreshIcon className="w-3.5 h-3.5 shrink-0" /><span>{loading ? 'Memuat...' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Grafik Rekapitulasi Dinamis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5">
          <h3 className="font-bold text-navy-900 text-sm">Jumlah Pemeriksaan {periodUnitLabel}</h3>
          <p className="text-xs text-slate-500 mb-3">Total volume pemeriksaan kesehatan personel</p>
          <div className="h-64">
            <Bar
              data={{
                labels: chartLabels,
                datasets: [{ label: 'Total Pemeriksaan', data: monthlyRecap.map((m) => m.total), backgroundColor: '#003B73', borderRadius: 6 }],
              }}
              options={{ responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }}
            />
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5">
          <h3 className="font-bold text-navy-900 text-sm">Rekap Tekanan Darah {periodUnitLabel}</h3>
          <p className="text-xs text-slate-500 mb-3">
            Sistolik: Rendah ({'<'}{setting.sistolik_normal_min}), Normal ({setting.sistolik_normal_min}–{setting.sistolik_normal_max}), Observasi ({setting.sistolik_normal_max + 1}–{setting.sistolik_unfit_min - 1}), Unfit (≥{setting.sistolik_unfit_min} mmHg)
          </p>
          <div className="h-64">
            <Bar
              data={{
                labels: chartLabels,
                datasets: [
                  { label: `Rendah (<${setting.sistolik_normal_min})`, data: monthlyRecap.map((m) => m.td_rendah), backgroundColor: '#0284C7', borderRadius: 4 },
                  { label: `Normal (${setting.sistolik_normal_min}–${setting.sistolik_normal_max})`, data: monthlyRecap.map((m) => m.td_normal), backgroundColor: '#10B981', borderRadius: 4 },
                  { label: `Observasi (${setting.sistolik_normal_max + 1}–${setting.sistolik_unfit_min - 1})`, data: monthlyRecap.map((m) => m.td_obs), backgroundColor: '#F59E0B', borderRadius: 4 },
                  { label: `Unfit (≥${setting.sistolik_unfit_min})`, data: monthlyRecap.map((m) => m.td_unfit), backgroundColor: '#E11D48', borderRadius: 4 },
                ],
              }}
              options={{ responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }}
            />
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5">
          <h3 className="font-bold text-navy-900 text-sm">Rekap Suhu Tubuh {periodUnitLabel}</h3>
          <p className="text-xs text-slate-500 mb-3">
            Rendah ({'<'}{setting.suhu_normal_min}°C), Normal ({setting.suhu_normal_min}–{setting.suhu_normal_max}°C), Tinggi ({'>'}{setting.suhu_normal_max}°C)
          </p>
          <div className="h-64">
            <Bar
              data={{
                labels: chartLabels,
                datasets: [
                  { label: `Rendah (<${setting.suhu_normal_min}°C)`, data: monthlyRecap.map((m) => m.suhu_rendah), backgroundColor: '#0284C7', borderRadius: 4 },
                  { label: `Normal (${setting.suhu_normal_min}–${setting.suhu_normal_max}°C)`, data: monthlyRecap.map((m) => m.suhu_normal), backgroundColor: '#10B981', borderRadius: 4 },
                  { label: `Tinggi (>${setting.suhu_normal_max}°C)`, data: monthlyRecap.map((m) => m.suhu_tinggi), backgroundColor: '#E11D48', borderRadius: 4 },
                ],
              }}
              options={{ responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }}
            />
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5">
          <h3 className="font-bold text-navy-900 text-sm">Rekap Saturasi Oksigen {periodUnitLabel}</h3>
          <p className="text-xs text-slate-500 mb-3">
            Aman (≥{setting.spo2_normal_min}%), Observasi ({setting.spo2_unfit_max + 1}–{setting.spo2_normal_min - 1}%), Unfit (≤{setting.spo2_unfit_max}%), Tanpa Data (0)
          </p>
          <div className="h-64">
            <Bar
              data={{
                labels: chartLabels,
                datasets: [
                  { label: `Aman (≥${setting.spo2_normal_min}%)`, data: monthlyRecap.map((m) => m.spo2_normal), backgroundColor: '#10B981', borderRadius: 4 },
                  { label: `Observasi (${setting.spo2_unfit_max + 1}–${setting.spo2_normal_min - 1}%)`, data: monthlyRecap.map((m) => m.spo2_obs), backgroundColor: '#F59E0B', borderRadius: 4 },
                  { label: `Unfit (≤${setting.spo2_unfit_max}%)`, data: monthlyRecap.map((m) => m.spo2_merah), backgroundColor: '#E11D48', borderRadius: 4 },
                  { label: 'Tanpa Data (0)', data: monthlyRecap.map((m) => m.spo2_kosong), backgroundColor: '#94A3B8', borderRadius: 4 },
                ],
              }}
              options={{ responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }}
            />
          </div>
        </div>
      </div>

      {/* Top 5/10/20 */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="font-bold text-navy-900 text-sm">Top {topLimit} Total Fit to Work</h3>
            <p className="text-xs text-slate-500">Peringkat personel berdasarkan frekuensi pemeriksaan FTW</p>
          </div>
          <select
            value={topLimit}
            onChange={(e) => setTopLimit(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900"
          >
            <option value={5}>Top 5 Personel</option>
            <option value={10}>Top 10 Personel</option>
            <option value={20}>Top 20 Personel</option>
          </select>
        </div>
        <div className="h-72">
          <Bar
            data={{
              labels: topFtw.map((e) => e.nama_lengkap),
              datasets: [{ label: 'Total Pemeriksaan FTW', data: topFtw.map((e) => e.total_cek), backgroundColor: '#059669', borderRadius: 6 }],
            }}
            options={{ responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }}
          />
        </div>
      </div>

      {/* Matriks Rekapitulasi Per Karyawan */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-navy-900 text-sm">Matriks Rekapitulasi Per Karyawan, Klaster FTW & Rekomendasi</h3>
            <p className="text-xs text-slate-500">
              Sering: {ftwClusters.sering.length} • Jarang: {ftwClusters.jarang.length} • Tidak Patuh: {ftwClusters.tidak_patuh.length}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={clusterFilter}
              onChange={(e) => setClusterFilter(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Semua Kategori ({ftwClusters.employees.length})</option>
              <option value="sering">Sering ({ftwClusters.sering.length})</option>
              <option value="jarang">Jarang ({ftwClusters.jarang.length})</option>
              <option value="tidak_patuh">Tidak Patuh ({ftwClusters.tidak_patuh.length})</option>
            </select>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari NIP, nama, jabatan..."
              className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs w-56"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b border-slate-200">
              <tr>
                <th className="px-4 py-3.5 w-12">No</th>
                <th className="px-4 py-3.5">NIP & Nama</th>
                <th className="px-3 py-3.5 text-center">Group</th>
                <th className="px-3 py-3.5 text-center">Cek</th>
                <th className="px-3 py-3.5 text-center text-emerald-700">Fit</th>
                <th className="px-3 py-3.5 text-center text-amber-700">Observasi</th>
                <th className="px-3 py-3.5 text-center text-rose-700">Unfit</th>
                <th className="px-3 py-3.5 text-center">Kepatuhan</th>
                <th className="px-3 py-3.5 text-center">Rasio Fit</th>
                <th className="px-3 py-3.5 text-center">Kategori FTW</th>
                <th className="px-4 py-3.5">Rekomendasi</th>
                <th className="px-4 py-3.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleTable.map((emp, idx) => (
                <tr key={emp.id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-3 text-slate-400 text-xs font-semibold">{idx + 1}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-800 text-xs">{emp.nama_lengkap}</div>
                    <div className="text-[11px] text-slate-500">{emp.nipp_nrp ? `${emp.nipp_nrp} • ` : ''}{emp.jabatan}</div>
                  </td>
                  <td className="px-3 py-3 text-center text-xs">{emp.group_regu}</td>
                  <td className="px-3 py-3 text-center font-bold text-xs">{emp.total_cek}</td>
                  <td className="px-3 py-3 text-center text-emerald-700 font-bold text-xs">{emp.total_fit}</td>
                  <td className="px-3 py-3 text-center text-amber-700 font-bold text-xs">{emp.total_kuning}</td>
                  <td className="px-3 py-3 text-center text-rose-700 font-bold text-xs">{emp.total_merah}</td>
                  <td className="px-3 py-3 text-center font-bold text-xs text-navy-800">{emp.rasio_kepatuhan}%</td>
                  <td className="px-3 py-3 text-center font-bold text-xs text-teal-700">{emp.total_cek > 0 ? `${emp.rasio_fit}%` : '-'}</td>
                  <td className="px-3 py-3 text-center">
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${
                      emp.cluster_key === 'sering' ? 'bg-emerald-100 text-emerald-800'
                      : emp.cluster_key === 'jarang' ? 'bg-amber-100 text-amber-900'
                      : 'bg-rose-100 text-rose-800'
                    }`}>
                      {emp.cluster_label}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[11px] text-slate-700 max-w-xs">{emp.rekomendasi_tindak}</td>
                  <td className="px-4 py-3 text-center">
                    <Link href={`/dashboard/karyawan/${emp.id}?from=rekapitulasi`} className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700">
                      Tren
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
