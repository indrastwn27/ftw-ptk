'use client';

import Link from 'next/link';
import { RefreshIcon, DownloadIcon } from '@/components/UiIcons';
import { exportUnfitBreakdownExcel } from '@/lib/export-excel';
import { exportRecapLaravelExcel } from '@/lib/laravel-excel';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  calcAge,
  DEFAULT_FTW_SETTING,
  Employee,
  FitToWorkLog,
  FtwSetting,
} from '@/lib/types';
import {
  analyzeObservationAndUnfit,
  buildFtwFrequencyClusters,
  ClinicalPersonel,
} from '@/lib/analytics';
import { FtwReferenceModal } from '@/components/FtwReferenceModal';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const GROUPS = ['A', 'B', 'C', 'D', 'Non Shift', 'Billing'];
const SHIFTS = ['I', 'II', 'III'];

function toYmd(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fmtDmy(ymd: string) {
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : ymd;
}

interface ClinicalModalState {
  nama: string;
  grup: string;
  kategori: string;
  level: 'unfit' | 'observasi';
  periode: string;
  jumlah_kali: number;
  employee_id: number | null;
  items: ClinicalPersonel['riwayat_detail'];
}

export default function DashboardPage() {
  const supabase = useMemo(() => createClient(), []);
  const now = useMemo(() => new Date(), []);
  const defaultStart = useMemo(
    () => toYmd(new Date(now.getFullYear(), now.getMonth(), 1)),
    [now]
  );
  const defaultEnd = useMemo(() => toYmd(now), [now]);

  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [grup, setGrup] = useState('ALL');
  const [shift, setShift] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Hijau' | 'Kuning' | 'Merah'>('ALL');
  const [filtersReady, setFiltersReady] = useState(false);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<FitToWorkLog[]>([]);
  const [setting, setSetting] = useState<FtwSetting>(DEFAULT_FTW_SETTING);
  const [loading, setLoading] = useState(true);

  const [refModalOpen, setRefModalOpen] = useState(false);
  const [historyModal, setHistoryModal] = useState<ClinicalModalState | null>(null);

  const dailyChartRef = useRef<any>(null);
  const ageChartRef = useRef<any>(null);

  const loadData = useCallback(async (isCancelled?: () => boolean) => {
    setLoading(true);
    try {
      const [empRes, setRes] = await Promise.all([
        supabase.from('employees').select('*').eq('is_active', true).order('nama_lengkap'),
        supabase.from('ftw_settings').select('*').limit(1).maybeSingle(),
      ]);

      if (isCancelled?.()) return;
      const empList = (empRes.data || []) as Employee[];
      setEmployees(empList);
      if (setRes.data) setSetting(setRes.data as FtwSetting);

      const empMap = new Map<number, Employee>();
      empList.forEach((e) => empMap.set(e.id, e));

      // Ambil semua log dalam rentang tanggal (pagination 1000 baris agar tidak terpotong)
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
          console.error('Error fetch fit_to_work_logs (dashboard):', error);
          break;
        }
        if (!data || data.length === 0) break;
        for (const row of data) {
          const emp = empMap.get(row.employee_id);
          allLogs.push({ ...(row as FitToWorkLog), employee: emp });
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
      const qStatus = params.get('status');

      if (qStart || qEnd || qGrup || qShift || qStatus) {
        if (isYmd(qStart)) setStartDate(qStart);
        if (isYmd(qEnd)) setEndDate(qEnd);
        if (qGrup) setGrup(qGrup);
        if (qShift) setShift(qShift);
        if (qStatus === 'ALL' || qStatus === 'Hijau' || qStatus === 'Kuning' || qStatus === 'Merah') {
          setStatusFilter(qStatus);
        }
      } else {
        const saved = sessionStorage.getItem('ftw_dashboard_filters_v1');
        if (saved) {
          const p = JSON.parse(saved);
          if (isYmd(p.startDate)) setStartDate(p.startDate);
          if (isYmd(p.endDate)) setEndDate(p.endDate);
          if (typeof p.grup === 'string' && p.grup) setGrup(p.grup);
          if (typeof p.shift === 'string' && p.shift) setShift(p.shift);
          if (p.statusFilter === 'ALL' || p.statusFilter === 'Hijau' || p.statusFilter === 'Kuning' || p.statusFilter === 'Merah') {
            setStatusFilter(p.statusFilter);
          }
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
        'ftw_dashboard_filters_v1',
        JSON.stringify({ startDate, endDate, grup, shift, statusFilter })
      );
      const params = new URLSearchParams();
      params.set('start', startDate);
      params.set('end', endDate);
      if (grup !== 'ALL') params.set('grup', grup);
      if (shift !== 'ALL') params.set('shift', shift);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      window.history.replaceState(null, '', window.location.pathname + '?' + params.toString());
    } catch {
      // Abaikan jika browser membatasi history/storage
    }
  }, [filtersReady, startDate, endDate, grup, shift, statusFilter]);

  useEffect(() => {
    if (!filtersReady) return;
    let cancelled = false;
    loadData(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [filtersReady, loadData]);

  const periodeRingkas = `${fmtDmy(startDate)} – ${fmtDmy(endDate)}`;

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

  const kpi = useMemo(() => {
    const total_cek = hadirLogs.length;
    const hijau = hadirLogs.filter((l) => l.status_final === 'Hijau').length;
    const kuning = hadirLogs.filter((l) => l.status_final === 'Kuning').length;
    const merah = hadirLogs.filter((l) => l.status_final === 'Merah').length;
    const persen_fit = total_cek > 0 ? Math.round(((hijau + kuning) / total_cek) * 1000) / 10 : 0;
    return { total_cek, hijau, kuning, merah, persen_fit };
  }, [hadirLogs]);

  const { observasiBreakdown, unfitBreakdown } = useMemo(
    () => analyzeObservationAndUnfit(hadirLogs, setting),
    [hadirLogs, setting]
  );

  const ftwClusters = useMemo(
    () => buildFtwFrequencyClusters(filteredEmployees, hadirLogs),
    [filteredEmployees, hadirLogs]
  );

  const leaderboard = useMemo(() => {
    if (startDate === endDate) return [];
    return [...ftwClusters.employees]
      .filter((e) => e.total_cek > 0)
      .sort(
        (a, b) =>
          b.total_fit + b.total_kuning - (a.total_fit + a.total_kuning) ||
          b.total_fit - a.total_fit ||
          b.total_cek - a.total_cek
      )
      .slice(0, 10);
  }, [ftwClusters.employees, startDate, endDate]);

  const dailyTrend = useMemo(() => {
    const map = new Map<string, { tanggal: string; hijau: number; kuning: number; merah: number }>();
    for (const l of hadirLogs) {
      const t = l.tanggal.slice(0, 10);
      const cur = map.get(t) || { tanggal: t, hijau: 0, kuning: 0, merah: 0 };
      if (l.status_final === 'Hijau') cur.hijau++;
      else if (l.status_final === 'Kuning') cur.kuning++;
      else if (l.status_final === 'Merah') cur.merah++;
      map.set(t, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  }, [hadirLogs]);

  const ageSegmentation = useMemo(() => {
    const buckets = [
      { key: '<30', label: '< 30 Tahun', total: 0, hijau: 0, kuning: 0, merah: 0 },
      { key: '30-40', label: '30–40 Tahun', total: 0, hijau: 0, kuning: 0, merah: 0 },
      { key: '41-50', label: '41–50 Tahun', total: 0, hijau: 0, kuning: 0, merah: 0 },
      { key: '>50', label: '> 50 Tahun', total: 0, hijau: 0, kuning: 0, merah: 0 },
    ];
    for (const l of hadirLogs) {
      const age = calcAge(l.employee?.tanggal_lahir);
      if (age === null) continue;
      const idx = age < 30 ? 0 : age <= 40 ? 1 : age <= 50 ? 2 : 3;
      buckets[idx].total++;
      if (l.status_final === 'Hijau') buckets[idx].hijau++;
      else if (l.status_final === 'Kuning') buckets[idx].kuning++;
      else if (l.status_final === 'Merah') buckets[idx].merah++;
    }
    return buckets.map((b) => ({
      ...b,
      persen_fit: b.total > 0 ? Math.round(((b.hijau + b.kuning) / b.total) * 1000) / 10 : 0,
      persen_risiko: b.total > 0 ? Math.round((b.merah / b.total) * 1000) / 10 : 0,
    }));
  }, [hadirLogs]);

  const tableLogs = useMemo(() => {
    const list =
      statusFilter === 'ALL'
        ? hadirLogs
        : hadirLogs.filter((l) => l.status_final === statusFilter);
    return [...list]
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.id - a.id)
      .slice(0, 50);
  }, [hadirLogs, statusFilter]);

  const downloadChartWithKop = (chartRef: any, title: string, filename: string) => {
    const sourceCanvas: HTMLCanvasElement | undefined = chartRef?.current?.canvas;
    if (!sourceCanvas) return;

    const logoImg = new Image();
    logoImg.crossOrigin = 'anonymous';
    logoImg.src = '/images/logo-pelindo.png';

    const render = (withLogo: boolean) => {
      const out = document.createElement('canvas');
      out.width = 1200;
      out.height = 680;
      const ctx = out.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, out.width, out.height);

      let textX = 40;
      if (withLogo && logoImg.naturalWidth > 0) {
        const logoH = 54;
        const logoW = (logoImg.naturalWidth / logoImg.naturalHeight) * logoH;
        ctx.drawImage(logoImg, 40, 26, logoW, logoH);
        textX = 40 + logoW + 16;
      }

      ctx.fillStyle = '#07213A';
      ctx.font = 'bold 15px Arial';
      ctx.fillText('PT PELABUHAN INDONESIA (PERSERO)', textX, 42);
      ctx.fillStyle = '#003B73';
      ctx.font = 'bold 13px Arial';
      ctx.fillText('IPC TPK PONTIANAK - DIVISI HSSE', textX, 60);
      ctx.fillStyle = '#64748B';
      ctx.font = '11px Arial';
      ctx.fillText('Jl. Pak Kasih No. 11, Pontianak, Kalimantan Barat', textX, 76);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#07213A';
      ctx.font = 'bold 16px Arial';
      ctx.fillText(title.toUpperCase(), 1160, 44);
      ctx.fillStyle = '#475569';
      ctx.font = '12px Arial';
      ctx.fillText(`Periode: ${startDate} s/d ${endDate} | Group: ${grup} | Shift: ${shift}`, 1160, 64);
      ctx.fillStyle = '#64748B';
      ctx.font = '11px Arial';
      ctx.fillText(`Dicetak: ${new Date().toLocaleString('id-ID')} WIB`, 1160, 81);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#059669';
      ctx.fillRect(40, 102, 1120, 3);
      ctx.drawImage(sourceCanvas, 40, 122, 1120, 500);
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(40, 636, 1120, 1);
      ctx.fillStyle = '#64748B';
      ctx.font = '11px Arial';
      ctx.fillText('Dokumen Resmi Internal HSSE - IPC TPK Pontianak', 40, 656);

      const link = document.createElement('a');
      link.download = filename;
      link.href = out.toDataURL('image/png');
      link.click();
    };

    logoImg.onload = () => render(true);
    logoImg.onerror = () => render(false);
  };

  const resetFilter = () => {
    setStartDate(defaultStart);
    setEndDate(defaultEnd);
    setGrup('ALL');
    setShift('ALL');
    setStatusFilter('ALL');
  };

  return (
    <div>
      {/* Panel Filter Analitik */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Panel Filter Analitik & Pemantauan Kesehatan
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={resetFilter}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
            >
              Reset Filter
            </button>
            <Link
              href="/rekapitulasi"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition"
            >
              Rekap & Rekomendasi
            </Link>
            <button
              type="button"
              onClick={() => exportRecapLaravelExcel({ startDate, endDate, employees: filteredEmployees, hadirLogs, setting })}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer"
            >
              <DownloadIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Export Excel Lengkap</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Dari Tanggal</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Sampai Tanggal</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Group Regu</label>
            <select
              value={grup}
              onChange={(e) => setGrup(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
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
            <label className="block text-xs font-semibold text-slate-600 mb-1">Shift Kerja</label>
            <select
              value={shift}
              onChange={(e) => setShift(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
            >
              <option value="ALL">Semua Shift</option>
              {SHIFTS.map((s) => (
                <option key={s} value={s}>Shift {s}</option>
              ))}
            </select>
          </div>
          <div>
            <button
              type="button"
              onClick={() => { void loadData(); }}
              className="inline-flex items-center justify-center gap-1.5 bg-navy-800 hover:bg-navy-900 text-white font-semibold py-2 px-3.5 rounded-xl text-xs shadow-xs transition cursor-pointer"
            >
              <RefreshIcon className="w-3.5 h-3.5 shrink-0" /><span>{loading ? 'Memuat...' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Banner Ringkasan Cepat */}
      <div className="bg-emerald-50/70 border border-emerald-200/80 border-l-4 border-l-emerald-600 rounded-xl px-4 py-3 mb-5 text-xs text-slate-700 leading-relaxed">
        <strong className="text-navy-900">Ringkasan Cepat ({periodeRingkas}):</strong> Total pemeriksaan kesehatan tercatat sebanyak{' '}
        <strong>{kpi.total_cek} pemeriksaan</strong> dengan tingkat kesiapan kerja (Fit to Work: Fit + Observasi) mencapai{' '}
        <strong className="text-emerald-700">{kpi.persen_fit}%</strong> (<strong>{kpi.hijau} Fit</strong>,{' '}
        <strong>{kpi.kuning} Observasi</strong>, dan <strong>{kpi.merah} Unfit</strong>).
      </div>

      {/* 5 Kartu KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <button
          type="button"
          onClick={() => setStatusFilter('ALL')}
          className={`text-left bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-[#003B73] shadow-xs hover:shadow-md transition ${
            statusFilter === 'ALL' ? 'ring-2 ring-[#003B73]/25' : ''
          }`}
        >
          <p className="text-xs font-semibold text-slate-500">Total Pemeriksaan</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">{kpi.total_cek.toLocaleString('id-ID')} <span className="text-xs font-semibold text-slate-500">Pemeriksaan</span></p>
          <p className="text-[11px] text-slate-400 mt-1">Akumulasi log pemeriksaan</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Hijau')}
          className={`text-left bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-emerald-500 shadow-xs hover:shadow-md transition ${
            statusFilter === 'Hijau' ? 'ring-2 ring-emerald-500/30' : ''
          }`}
        >
          <p className="text-xs font-semibold text-slate-500">Status Fit</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">{kpi.hijau.toLocaleString('id-ID')} <span className="text-xs font-semibold text-slate-500">Pemeriksaan</span></p>
          <p className="text-[11px] text-emerald-600 font-medium mt-1">Siap bekerja normal</p>
        </button>

        <a
          href="#rincian-observasi"
          className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-amber-500 shadow-xs hover:shadow-md transition block"
        >
          <p className="text-xs font-semibold text-slate-500">Status Observasi</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">{kpi.kuning.toLocaleString('id-ID')} <span className="text-xs font-semibold text-slate-500">Pemeriksaan</span></p>
          <p className="text-[11px] text-amber-600 font-medium mt-1">Klik lihat penyebab & daftar orang</p>
        </a>

        <a
          href="#rincian-unfit"
          className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-rose-600 shadow-xs hover:shadow-md transition block"
        >
          <p className="text-xs font-semibold text-slate-500">Status Unfit</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">{kpi.merah.toLocaleString('id-ID')} <span className="text-xs font-semibold text-slate-500">Pemeriksaan</span></p>
          <p className="text-[11px] text-rose-600 font-medium mt-1">Klik lihat penyebab & daftar orang</p>
        </a>

        <a
          href="#klaster-ftw"
          className="bg-white rounded-xl p-4 border border-slate-200 border-l-4 border-l-teal-600 shadow-xs hover:shadow-md transition block"
        >
          <p className="text-xs font-semibold text-slate-500">Rasio Kesiapan (%)</p>
          <p className="text-2xl font-extrabold text-navy-900 mt-1">{kpi.persen_fit}%</p>
          <p className="text-[11px] text-teal-600 font-medium mt-1">Fit + Observasi • Lihat klaster</p>
        </a>
      </div>

      {/* Rincian Penyebab Unfit (Merah) */}
      <div id="rincian-unfit" className="bg-white rounded-2xl shadow-xs border border-rose-200 p-5 mb-6 scroll-mt-20">
        <div className="flex flex-wrap items-start justify-between gap-2 mb-4 pb-3 border-b border-rose-100">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
              <h3 className="font-bold text-rose-950 text-sm">Rincian Penyebab Status Unfit & Daftar Personel</h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Faktor klinis kritis: Sistolik ≥ {setting.sistolik_unfit_min} mmHg, SpO₂ ≤ {setting.spo2_unfit_max}%, Demam ≥ {setting.suhu_unfit_high_min}°C, atau Nadi Darurat.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('Merah')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-rose-50 text-rose-800 border border-rose-200 transition"
            >
              Filter Tabel Log Unfit
            </button>
            <button
              type="button"
              onClick={() => exportUnfitBreakdownExcel({ startDate, endDate, hadirLogs, setting })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition cursor-pointer"
            >
              <DownloadIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Unduh Rincian di Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setRefModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 transition cursor-pointer"
            >
              ⓘ Acuan & Referensi
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {unfitBreakdown.map((unf) => (
            <div key={unf.kode} className="border border-rose-200 bg-rose-50/30 rounded-xl p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <h4 className="font-bold text-rose-950 text-xs">{unf.judul}</h4>
                    <p className="text-[11px] text-slate-500">Kriteria: {unf.kriteria}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-block px-2.5 py-1 rounded-full text-xs font-extrabold bg-rose-600 text-white">
                      {unf.jumlah_orang} Orang
                    </span>
                    <div className="text-[10px] text-rose-700 font-semibold mt-0.5">{unf.jumlah_kejadian}x kejadian</div>
                  </div>
                </div>

                {unf.personel.length === 0 ? (
                  <div className="bg-emerald-50/60 border border-dashed border-emerald-200 rounded-lg px-4 py-6 text-center mb-3">
                    <span className="text-xs font-semibold text-emerald-700 block">Nihil</span>
                    <span className="text-[11px] text-emerald-600/80">Aman — tidak ditemukan kejadian pada periode terpilih.</span>
                  </div>
                ) : (
                  <div className="bg-white border border-rose-200/80 rounded-lg divide-y divide-slate-100 max-h-52 overflow-y-auto mb-3">
                    {unf.personel.map((p) => (
                      <button
                        key={p.employee_id}
                        type="button"
                        onClick={() =>
                          setHistoryModal({
                            nama: p.nama,
                            grup: p.grup,
                            kategori: unf.judul,
                            level: 'unfit',
                            periode: periodeRingkas,
                            jumlah_kali: p.jumlah_kali,
                            employee_id: p.employee_id,
                            items: p.riwayat_detail,
                          })
                        }
                        className="w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-rose-50/60 transition cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-slate-800 hover:text-rose-700 underline decoration-rose-200 underline-offset-2 truncate block">
                            {p.nama}
                          </span>
                          <span className="text-[10px] text-slate-500">Group {p.grup} • {periodeRingkas}</span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 font-bold text-[11px]">
                            {unf.is_bp ? `${p.jumlah_kali}x kejadian` : p.nilai_terakhir}
                          </span>
                          <div className="text-[10px] text-rose-600 font-medium mt-0.5">
                            {unf.is_bp ? 'Lihat riwayat →' : `${p.jumlah_kali}x dalam periode`}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="text-[11px] text-slate-700 bg-white/95 border border-rose-200/70 rounded-lg px-3 py-2">
                <strong className="text-rose-800">Rekomendasi HSSE:</strong> {unf.rekomendasi}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rincian Penyebab Observasi (Kuning) */}
      <div id="rincian-observasi" className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6 scroll-mt-20">
        <div className="flex flex-wrap items-start justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
              <h3 className="font-bold text-navy-900 text-sm">Rincian Penyebab Status Observasi & Daftar Personel</h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Faktor Observasi: Sistolik {setting.sistolik_normal_max + 1}–{setting.sistolik_unfit_min - 1} mmHg (atau {'<'} {setting.sistolik_normal_min} mmHg), SpO₂ {setting.spo2_unfit_max + 1}%–{setting.spo2_normal_min - 1}%, Suhu, dan Nadi.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('Kuning')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-amber-50 text-amber-800 border border-amber-200 transition"
            >
              Filter Tabel Log Observasi
            </button>
            <button
              type="button"
              onClick={() => setRefModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 transition cursor-pointer"
            >
              ⓘ Acuan & Referensi
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {observasiBreakdown.map((obs) => (
            <div key={obs.kode} className="border border-amber-200/80 bg-amber-50/25 rounded-xl p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <h4 className="font-bold text-navy-900 text-xs">{obs.judul}</h4>
                    <p className="text-[11px] text-slate-500">Kriteria: {obs.kriteria}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-block px-2.5 py-1 rounded-full text-xs font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                      {obs.jumlah_orang} Orang
                    </span>
                    <div className="text-[10px] text-slate-500 mt-0.5">{obs.jumlah_kejadian}x kejadian</div>
                  </div>
                </div>

                {obs.personel.length === 0 ? (
                  <div className="bg-slate-50/80 border border-dashed border-slate-200 rounded-lg px-4 py-6 text-center mb-3">
                    <span className="text-xs font-semibold text-slate-600 block">Nihil</span>
                    <span className="text-[11px] text-slate-400">Tidak ditemukan kejadian pada periode terpilih.</span>
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200/80 rounded-lg divide-y divide-slate-100 max-h-52 overflow-y-auto mb-3">
                    {obs.personel.map((p) => (
                      <button
                        key={p.employee_id}
                        type="button"
                        onClick={() =>
                          setHistoryModal({
                            nama: p.nama,
                            grup: p.grup,
                            kategori: obs.judul,
                            level: 'observasi',
                            periode: periodeRingkas,
                            jumlah_kali: p.jumlah_kali,
                            employee_id: p.employee_id,
                            items: p.riwayat_detail,
                          })
                        }
                        className="w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-amber-50/60 transition cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-slate-800 hover:text-amber-800 underline decoration-amber-200 underline-offset-2 truncate block">
                            {p.nama}
                          </span>
                          <span className="text-[10px] text-slate-500">Group {p.grup} • {periodeRingkas}</span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="px-2 py-0.5 rounded bg-amber-100/90 text-amber-900 font-bold text-[11px]">
                            {obs.is_bp ? `${p.jumlah_kali}x kejadian` : p.nilai_terakhir}
                          </span>
                          <div className="text-[10px] text-amber-700 font-medium mt-0.5">
                            {obs.is_bp ? 'Lihat riwayat →' : `${p.jumlah_kali}x dalam periode`}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="text-[11px] text-slate-700 bg-white/90 border border-amber-200/60 rounded-lg px-3 py-2">
                <strong className="text-amber-800">Rekomendasi HSSE:</strong> {obs.rekomendasi}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Grafik Tren Harian & Top 10 Leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <div className="lg:col-span-2 bg-white rounded-2xl shadow-xs border border-slate-200 p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="font-bold text-navy-900 text-sm">Tren Status Fit to Work Harian</h3>
              <p className="text-xs text-slate-500">Distribusi hasil pemeriksaan Fit, Observasi, dan Unfit per hari</p>
            </div>
            <button
              type="button"
              onClick={() => downloadChartWithKop(dailyChartRef, 'Tren Status Fit to Work Harian', 'Tren_Harian_FTW.png')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition"
            >
              Unduh PNG
            </button>
          </div>
          <div className="h-72">
            <Bar
              ref={dailyChartRef}
              data={{
                labels: dailyTrend.map((d) => d.tanggal),
                datasets: [
                  { label: 'Fit', data: dailyTrend.map((d) => d.hijau), backgroundColor: '#10B981', borderRadius: 4 },
                  { label: 'Observasi', data: dailyTrend.map((d) => d.kuning), backgroundColor: '#F59E0B', borderRadius: 4 },
                  { label: 'Unfit', data: dailyTrend.map((d) => d.merah), backgroundColor: '#E11D48', borderRadius: 4 },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                  x: { stacked: true, grid: { display: false } },
                  y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } },
                },
              }}
            />
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-navy-900 text-sm">Top Kepatuhan Fit to Work</h3>
              <p className="text-xs text-slate-500">Peringkat konsistensi siap kerja (Fit + Observasi)</p>
            </div>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              TOP 10
            </span>
          </div>
          <div className="divide-y divide-slate-100 flex-1 overflow-y-auto max-h-80">
            {leaderboard.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">Nihil</div>
            ) : (
              leaderboard.map((emp, idx) => (
                <Link
                  key={emp.id}
                  href={`/dashboard/karyawan/${emp.id}?from=analitik`}
                  className="flex items-center justify-between px-5 py-3 hover:bg-slate-50 transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        idx === 0 ? 'bg-amber-400 text-navy-900' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="truncate">
                      <div className="text-xs font-bold text-slate-800 truncate">{emp.nama_lengkap}</div>
                      <div className="text-[11px] text-slate-500">Group {emp.group_regu} • {emp.jabatan}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 ml-2">
                    <span className="text-xs font-bold text-emerald-600">{emp.total_fit + emp.total_kuning}x Fit</span>
                    <div className="text-[10px] text-slate-400">dari {emp.total_cek} pemeriksaan</div>
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Monitoring Kepatuhan 3 Kategori */}
      <div id="klaster-ftw" className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6 scroll-mt-20">
        <div className="flex flex-wrap items-start justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-bold text-navy-900 text-sm">Monitoring Kepatuhan Fit to Work (3 Kategori)</h3>
            <p className="text-xs text-slate-500">
              Pemetaan seluruh personel aktif: <strong className="text-emerald-700">Sering ({'>'} 9x)</strong> •{' '}
              <strong className="text-amber-700">Jarang (1–9x)</strong> •{' '}
              <strong className="text-rose-700">Tidak Patuh (0x)</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportRecapLaravelExcel({ startDate, endDate, employees: filteredEmployees, hadirLogs, setting })}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
          >
            Ekspor Klaster ke Excel
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[
            { title: '1. Sering Fit to Work', sub: 'Frekuensi pemeriksaan > 9x (≥ 10x)', list: ftwClusters.sering, wrap: 'border-emerald-200 bg-emerald-50/30', head: 'text-emerald-900', pill: 'bg-emerald-600 text-white', badge: 'bg-emerald-100 text-emerald-800' },
            { title: '2. Jarang Fit to Work', sub: 'Frekuensi pemeriksaan 1 – 9x', list: ftwClusters.jarang, wrap: 'border-amber-200 bg-amber-50/30', head: 'text-amber-900', pill: 'bg-amber-500 text-white', badge: 'bg-amber-100 text-amber-900' },
            { title: '3. Tidak Patuh Fit to Work', sub: 'Frekuensi pemeriksaan 0x (belum pernah diperiksa)', list: ftwClusters.tidak_patuh, wrap: 'border-rose-200 bg-rose-50/25', head: 'text-rose-900', pill: 'bg-rose-600 text-white', badge: 'bg-rose-100 text-rose-800' },
          ].map((col) => (
            <div key={col.title} className={`border ${col.wrap} rounded-xl p-4 flex flex-col`}>
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h4 className={`font-bold ${col.head} text-xs`}>{col.title}</h4>
                  <p className="text-[11px] text-slate-600">{col.sub}</p>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold ${col.pill}`}>
                  {col.list.length} Orang
                </span>
              </div>
              <div className="bg-white border border-slate-200/80 rounded-lg divide-y divide-slate-100 max-h-64 overflow-y-auto flex-1">
                {col.list.length === 0 ? (
                  <div className="p-6 text-center text-xs font-semibold text-slate-400">Nihil</div>
                ) : (
                  col.list.map((emp) => (
                    <Link
                      key={emp.id}
                      href={`/dashboard/karyawan/${emp.id}?from=analitik`}
                      className="px-3 py-2 flex items-center justify-between text-xs hover:bg-slate-50"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-bold text-slate-800 truncate">{emp.nama_lengkap}</div>
                        <div className="text-[10px] text-slate-500">Group {emp.group_regu}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${col.badge}`}>
                          {emp.total_cek}x
                        </span>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {emp.total_cek > 0 ? `${emp.rasio_fit}% Fit` : 'Tidak Patuh'}
                        </div>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Segmentasi Kelompok Umur */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6">
        <div className="flex flex-wrap items-start justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-bold text-navy-900 text-sm">Segmentasi Status Fit to Work Berdasarkan Kelompok Umur</h3>
            <p className="text-xs text-slate-500">Pemetaan rasio kesiapan kerja (Fit + Observasi) dan rasio risiko Unfit per rentang usia</p>
          </div>
          <button
            type="button"
            onClick={() => downloadChartWithKop(ageChartRef, 'Segmentasi Status FTW Berdasarkan Kelompok Umur', 'Segmentasi_Usia_FTW.png')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition"
          >
            Unduh PNG
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-5 h-56">
            <Bar
              ref={ageChartRef}
              data={{
                labels: ageSegmentation.map((d) => d.label),
                datasets: [
                  { label: 'Fit', data: ageSegmentation.map((d) => d.hijau), backgroundColor: '#10B981', borderRadius: 4 },
                  { label: 'Observasi', data: ageSegmentation.map((d) => d.kuning), backgroundColor: '#F59E0B', borderRadius: 4 },
                  { label: 'Unfit', data: ageSegmentation.map((d) => d.merah), backgroundColor: '#E11D48', borderRadius: 4 },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                  x: { stacked: true, grid: { display: false } },
                  y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } },
                },
              }}
            />
          </div>
          <div className="lg:col-span-7 overflow-x-auto">
            <table className="w-full text-xs text-left border border-slate-200 rounded-xl overflow-hidden">
              <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[11px] border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5">Kelompok Umur</th>
                  <th className="px-3 py-2.5 text-center">Total Pemeriksaan</th>
                  <th className="px-3 py-2.5 text-center text-emerald-700">Fit</th>
                  <th className="px-3 py-2.5 text-center text-amber-700">Observasi</th>
                  <th className="px-3 py-2.5 text-center text-rose-700">Unfit</th>
                  <th className="px-3 py-2.5 text-center text-teal-700">Rasio Fit</th>
                  <th className="px-3 py-2.5 text-center text-rose-700">Rasio Risiko</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ageSegmentation.map((seg) => (
                  <tr key={seg.key} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-bold text-slate-800 whitespace-nowrap">{seg.label}</td>
                    <td className="px-3 py-2.5 text-center font-semibold text-slate-700">{seg.total}</td>
                    <td className="px-3 py-2.5 text-center font-bold text-emerald-700">{seg.hijau}</td>
                    <td className="px-3 py-2.5 text-center font-bold text-amber-600">{seg.kuning}</td>
                    <td className="px-3 py-2.5 text-center font-bold text-rose-600">{seg.merah}</td>
                    <td className="px-3 py-2.5 text-center">
                      {seg.total > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                          {seg.persen_fit}%
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      {seg.total > 0 ? (
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          seg.persen_risiko >= 5
                            ? 'bg-rose-100 text-rose-800'
                            : seg.persen_risiko > 0
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {seg.persen_risiko}%
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Tabel Log Pemeriksaan */}
      <div id="tabel-log" className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden scroll-mt-20">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-navy-900 text-sm">
              Matriks Log Pemeriksaan Fit to Work
              {statusFilter !== 'ALL' && (
                <span className="ml-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs">
                  Filter: {statusFilter === 'Hijau' ? 'Fit' : statusFilter === 'Kuning' ? 'Observasi' : statusFilter === 'Merah' ? 'Unfit' : statusFilter}
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500">Menampilkan {tableLogs.length} catatan pemeriksaan terbaru sesuai filter</p>
          </div>
          <div className="flex items-center gap-2">
            {statusFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setStatusFilter('ALL')}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
              >
                Reset Filter Status
              </button>
            )}
            <Link
              href="/fit-to-work"
              className="bg-navy-800 hover:bg-navy-900 text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition"
            >
              + Input Pemeriksaan
            </Link>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Tanggal & Shift</th>
                <th className="px-4 py-3">Nama & Group</th>
                <th className="px-3 py-3 text-center">Usia</th>
                <th className="px-3 py-3 text-center">Tensi</th>
                <th className="px-3 py-3 text-center">Suhu</th>
                <th className="px-3 py-3 text-center">SpO₂</th>
                <th className="px-3 py-3 text-center">Nadi</th>
                <th className="px-3 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tableLogs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500 text-xs">
                    Tidak ada catatan pemeriksaan pada kategori ini.
                  </td>
                </tr>
              ) : (
                tableLogs.map((log) => {
                  const age = calcAge(log.employee?.tanggal_lahir);
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 text-xs font-medium text-slate-700">
                        {fmtDmy(log.tanggal)} (Shift {log.shift})
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-800 text-xs">{log.employee?.nama_lengkap ?? '-'}</div>
                        <div className="text-[11px] text-slate-500">
                          Group {log.grup || log.employee?.group_regu || '-'} • {log.employee?.jabatan ?? ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span className="px-2 py-0.5 rounded text-xs font-semibold bg-slate-100 text-slate-700">
                          {age !== null ? `${age} th` : '-'}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center font-semibold text-xs text-slate-700">
                        {log.sistolik > 0 && log.diastolik > 0 ? `${log.sistolik}/${log.diastolik}` : '-'}
                      </td>
                      <td className="px-3 py-3 text-center text-xs">{log.suhu_badan > 0 ? `${log.suhu_badan}°C` : '-'}</td>
                      <td className="px-3 py-3 text-center text-xs">{log.saturasi > 0 ? `${log.saturasi}%` : '-'}</td>
                      <td className="px-3 py-3 text-center text-xs">{log.nadi > 0 ? log.nadi : '-'}</td>
                      <td className="px-3 py-3 text-center">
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
                      </td>
                      <td className="px-4 py-3 text-center">
                        {log.employee && (
                          <Link
                            href={`/dashboard/karyawan/${log.employee.id}?from=analitik`}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700"
                          >
                            Tren
                          </Link>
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

      {/* Modal Riwayat Kejadian Klinis */}
      {historyModal && (
        <div
          onClick={(e) => e.target === e.currentTarget && setHistoryModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden flex flex-col max-h-[85vh]">
            <div
              className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${
                historyModal.level === 'unfit' ? 'border-rose-200 bg-rose-50/70' : 'border-amber-200 bg-amber-50/70'
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-extrabold text-navy-900">{historyModal.nama}</h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold text-white ${
                      historyModal.level === 'unfit' ? 'bg-rose-600' : 'bg-amber-500'
                    }`}
                  >
                    {historyModal.jumlah_kali}x kejadian
                  </span>
                </div>
                <p className="text-xs font-semibold text-slate-700 mt-0.5">{historyModal.kategori}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Group {historyModal.grup} • Periode {historyModal.periode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="text-slate-400 hover:text-slate-700 text-xl font-bold leading-none px-1 cursor-pointer"
              >
                ×
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1">
              <table className="w-full text-xs text-left border border-slate-200 rounded-xl overflow-hidden">
                <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-center w-10">No</th>
                    <th className="px-3 py-2">Tanggal</th>
                    <th className="px-3 py-2 text-center">Shift</th>
                    <th className="px-3 py-2 text-center">Hasil Pengukuran</th>
                    <th className="px-3 py-2">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyModal.items.map((item, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="px-3 py-2 text-center text-slate-400 font-semibold">{idx + 1}</td>
                      <td className="px-3 py-2 font-bold text-slate-800 whitespace-nowrap">{item.tanggal}</td>
                      <td className="px-3 py-2 text-center font-semibold text-slate-600">Shift {item.shift}</td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                            historyModal.level === 'unfit' ? 'bg-rose-100 text-rose-900' : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {item.nilai}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{item.catatan || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
              {historyModal.employee_id ? (
                <Link
                  href={`/dashboard/karyawan/${historyModal.employee_id}?from=analitik`}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-navy-800 hover:bg-navy-900 text-white transition"
                >
                  Lihat Grafik & Riwayat Lengkap Karyawan →
                </Link>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      <FtwReferenceModal open={refModalOpen} onClose={() => setRefModalOpen(false)} setting={setting} />
    </div>
  );
}