'use client';

import Link from 'next/link';
import { DownloadIcon } from '@/components/UiIcons';
import { useEffect, useMemo, useState } from 'react';
import {
  Chart as ChartJS,
  ArcElement,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  type ChartOptions,
} from 'chart.js';
import { Bar, Doughnut, Scatter } from 'react-chartjs-2';
import * as XLSX from 'xlsx';
import { createClient } from '@/lib/supabase/client';
import { DEFAULT_FTW_SETTING, Employee, FitToWorkLog, FtwSetting } from '@/lib/types';
import { runKMeansAnalysis } from '@/lib/clustering';
import { openLoadingPrintWindow, printMcuRiskProfilePdf } from '@/lib/print-pdf';
import { exportOperationalRiskExcel } from '@/lib/export-excel';

ChartJS.register(
  ArcElement,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend
);

interface ScatterRiskPoint {
  x: number;
  y: number;
  nama: string;
  grup: string;
  totalCek: number;
  meanMap: number;
  rasioTidakFit: number;
  clusterLabel: string;
}

function fmtDmy(ymd: string): string {
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : ymd;
}

const badgeCls = (label: string) =>
  label.includes('Tinggi')
    ? 'bg-rose-100 text-rose-800 border-rose-200'
    : label.includes('Sedang')
    ? 'bg-amber-100 text-amber-800 border-amber-200'
    : label.includes('Sangat Rendah')
    ? 'bg-sky-100 text-sky-800 border-sky-200'
    : 'bg-emerald-100 text-emerald-800 border-emerald-200';

const clusterColor = (label: string) =>
  label.includes('Tinggi')
    ? '#E11D48'
    : label.includes('Sedang')
    ? '#F59E0B'
    : label.includes('Sangat Rendah')
    ? '#0284C7'
    : '#10B981';

const cardBorderCls = (label: string) =>
  label.includes('Tinggi')
    ? 'border-l-rose-600'
    : label.includes('Sedang')
    ? 'border-l-amber-500'
    : label.includes('Sangat Rendah')
    ? 'border-l-sky-600'
    : 'border-l-emerald-600';

const cardActiveCls = (label: string) =>
  label.includes('Tinggi')
    ? 'ring-2 ring-rose-500 bg-rose-50/40'
    : label.includes('Sedang')
    ? 'ring-2 ring-amber-400 bg-amber-50/40'
    : label.includes('Sangat Rendah')
    ? 'ring-2 ring-sky-500 bg-sky-50/40'
    : 'ring-2 ring-emerald-500 bg-emerald-50/40';

const riskRank = (label: string) =>
  label.includes('Tinggi')
    ? 4
    : label.includes('Sedang')
    ? 3
    : label.includes('Sangat Rendah')
    ? 1
    : 2;

function buildShortReason(
  meanMap: number,
  rasioTidakFit: number,
  proporsiMalam: number,
  totalCek: number,
  clusterLabel: string
): string {
  const parts: string[] = [];
  if (meanMap >= 107) parts.push('Tekanan darah cenderung tinggi');
  else if (meanMap >= 100) parts.push('Tekanan darah perlu dipantau');

  if (rasioTidakFit >= 50) parts.push('Sering tidak fit');
  else if (rasioTidakFit >= 20) parts.push('Pernah beberapa kali tidak fit');

  if (proporsiMalam >= 50) parts.push('Dominan shift malam');

  if (parts.length === 0) {
    if (totalCek === 1) return 'Baru 1x pemeriksaan, pantau berkala';
    if (clusterLabel.includes('Tinggi')) return 'Kombinasi faktor usia & tanda vital';
    if (clusterLabel.includes('Sedang')) return 'Perlu pemantauan rutin berkala';
    return 'Tanda vital relatif stabil';
  }
  return parts.slice(0, 2).join(' • ');
}

export default function KlasterisasiPage() {
  const supabase = useMemo(() => createClient(), []);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<FitToWorkLog[]>([]);
  const [setting, setSetting] = useState<FtwSetting>(DEFAULT_FTW_SETTING);
  const [userRole, setUserRole] = useState<'super_admin' | 'admin' | 'petugas' | null>(null);
  const [loading, setLoading] = useState(true);

  // Filter operasional (tersedia untuk ADMIN & SUPER_ADMIN)
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [grup, setGrup] = useState('ALL');
  const [riskFilter, setRiskFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [onlySelected, setOnlySelected] = useState(false);
  const [sortBy, setSortBy] = useState<
    | 'prioritas'
    | 'pemeriksaan_desc'
    | 'pemeriksaan_asc'
    | 'grup_asc'
    | 'nama_asc'
    | 'tekanan_desc'
    | 'tidak_fit_desc'
    | 'usia_desc'
  >('prioritas');

  // Kontrol khusus SUPER_ADMIN
  const [pageTab, setPageTab] = useState<'peta' | 'metodologi'>('peta');
  const [k, setK] = useState(3);
  const [minCek, setMinCek] = useState(1);
  const [techTab, setTechTab] = useState<'centroid' | 'norm' | 'excluded'>('centroid');

  const isSuperAdmin = userRole === 'super_admin';
  const effectiveK = isSuperAdmin ? k : 3;
  const effectiveMinCek = isSuperAdmin ? minCek : 1;
  const [filtersReady, setFiltersReady] = useState(false);

  useEffect(() => {
    const isYmd = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    try {
      const params = new URLSearchParams(window.location.search);
      const qStart = params.get('start');
      const qEnd = params.get('end');
      const qGrup = params.get('grup');
      const qRisk = params.get('risk');
      const qSearch = params.get('q');

      if (qStart || qEnd || qGrup || qRisk || qSearch) {
        if (isYmd(qStart)) setStartDate(qStart);
        if (isYmd(qEnd)) setEndDate(qEnd);
        if (qGrup) setGrup(qGrup);
        if (qRisk !== null) setRiskFilter(qRisk);
        if (qSearch !== null) setSearch(qSearch);
      } else {
        const saved = sessionStorage.getItem('ftw_klasterisasi_filters_v1');
        if (saved) {
          const p = JSON.parse(saved);
          if (isYmd(p.startDate)) setStartDate(p.startDate);
          if (isYmd(p.endDate)) setEndDate(p.endDate);
          if (typeof p.grup === 'string' && p.grup) setGrup(p.grup);
          if (typeof p.riskFilter === 'string') setRiskFilter(p.riskFilter);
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
        'ftw_klasterisasi_filters_v1',
        JSON.stringify({ startDate, endDate, grup, riskFilter, search })
      );
      const params = new URLSearchParams();
      if (startDate) params.set('start', startDate);
      if (endDate) params.set('end', endDate);
      if (grup !== 'ALL') params.set('grup', grup);
      if (riskFilter) params.set('risk', riskFilter);
      if (search.trim()) params.set('q', search);
      const qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
    } catch {
      // Abaikan jika browser membatasi history/storage
    }
  }, [filtersReady, startDate, endDate, grup, riskFilter, search]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [empRes, setRes, authRes] = await Promise.all([
          supabase.from('employees').select('*').order('nama_lengkap'),
          supabase.from('ftw_settings').select('*').limit(1).maybeSingle(),
          supabase.auth.getUser(),
        ]);

        if (cancelled) return;
        setEmployees((empRes.data || []) as Employee[]);
        if (setRes.data) setSetting(setRes.data as FtwSetting);

        if (authRes.data?.user?.id) {
          const { data: prof } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', authRes.data.user.id)
            .maybeSingle();
          if (!cancelled) {
            const r = prof?.role;
            setUserRole(
              r === 'super_admin' || r === 'admin' || r === 'petugas' ? r : 'admin'
            );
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
            console.error('Error fetch fit_to_work_logs (klasterisasi):', error);
            break;
          }
          if (!data || data.length === 0) break;
          allLogs.push(...(data as FitToWorkLog[]));
          if (data.length < step) break;
          from += step;
        }
        if (!cancelled) setLogs(allLogs);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const dateBounds = useMemo(() => {
    let min = '';
    let max = '';
    for (const l of logs) {
      const t = (l.tanggal || '').slice(0, 10);
      if (!t) continue;
      if (!min || t < min) min = t;
      if (!max || t > max) max = t;
    }
    return { min, max };
  }, [logs]);

  const availableGroups = useMemo(() => {
    const s = new Set<string>();
    employees.forEach((e) => {
      const g = (e.group_regu || '').trim();
      if (g) s.add(g);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [employees]);

  const invalidRange = Boolean(startDate && endDate && startDate > endDate);

  const periodeLabel = useMemo(() => {
    if (startDate && endDate) return `${fmtDmy(startDate)} – ${fmtDmy(endDate)}`;
    if (startDate) return `Sejak ${fmtDmy(startDate)}`;
    if (endDate) return `Sampai ${fmtDmy(endDate)}`;
    return 'Semua Periode Riwayat Data';
  }, [startDate, endDate]);

  const result = useMemo(() => {
    if (invalidRange) return null;
    const periodeToken = startDate || endDate ? 'CUSTOM' : 'ALL';
    return runKMeansAnalysis(
      employees,
      logs,
      periodeToken,
      effectiveK,
      effectiveMinCek,
      {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      }
    );
  }, [employees, logs, startDate, endDate, invalidRange, effectiveK, effectiveMinCek]);

  const clusterProfiles = useMemo(
    () => (result && result.success ? result.data.kmeans.cluster_profiles : []),
    [result]
  );

  // Semua anggota terpetakan, diurutkan dari Risiko Tinggi → Tidak Fit tertinggi
  const allMappedMembers = useMemo(() => {
    if (!result || !result.success) return [];
    const d = result.data;
    return d.dataset
      .map((row, idx) => ({
        row,
        prof: d.kmeans.cluster_profiles[d.kmeans.assignments[idx]],
      }))
      .sort(
        (a, b) =>
          riskRank(b.prof.cluster_label) - riskRank(a.prof.cluster_label) ||
          b.row.rasio_tidak_fit - a.row.rasio_tidak_fit ||
          b.row.mean_map - a.row.mean_map ||
          a.row.nama.localeCompare(b.row.nama)
      );
  }, [result]);

  const groupMembers = useMemo(
    () =>
      grup === 'ALL'
        ? allMappedMembers
        : allMappedMembers.filter((m) => m.row.grup === grup),
    [allMappedMembers, grup]
  );

  const groupExcluded = useMemo(() => {
    if (!result || !result.success) return [];
    return grup === 'ALL'
      ? result.data.excluded
      : result.data.excluded.filter((ex) => ex.grup === grup);
  }, [result, grup]);

  const profileCounts = useMemo(() => {
    const counts = new Map<string, number>();
    clusterProfiles.forEach((p) => counts.set(p.cluster_label, 0));
    groupMembers.forEach(({ prof }) => {
      counts.set(prof.cluster_label, (counts.get(prof.cluster_label) || 0) + 1);
    });
    return clusterProfiles.map((p) => {
      const count = counts.get(p.cluster_label) || 0;
      const pct =
        groupMembers.length > 0
          ? Math.round((count / groupMembers.length) * 1000) / 10
          : 0;
      return { ...p, count, pct };
    });
  }, [clusterProfiles, groupMembers]);

  const orderedCardsDesc = useMemo(
    () => [...profileCounts].reverse(),
    [profileCounts]
  );

  const tableMembers = useMemo(() => {
    const kw = search.trim().toLowerCase();
    const filtered = groupMembers.filter(({ row, prof }) => {
      if (onlySelected && !selectedIds.includes(row.employee_id)) {
        return false;
      }
      if (riskFilter && riskFilter !== 'EXCLUDED' && prof.cluster_label !== riskFilter) {
        return false;
      }
      if (kw && !`${row.nama} ${row.nip} ${row.jabatan} ${row.grup}`.toLowerCase().includes(kw)) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'pemeriksaan_desc':
          return (
            b.row.total_cek - a.row.total_cek ||
            riskRank(b.prof.cluster_label) - riskRank(a.prof.cluster_label) ||
            a.row.nama.localeCompare(b.row.nama)
          );
        case 'pemeriksaan_asc':
          return (
            a.row.total_cek - b.row.total_cek ||
            riskRank(b.prof.cluster_label) - riskRank(a.prof.cluster_label) ||
            a.row.nama.localeCompare(b.row.nama)
          );
        case 'grup_asc':
          return (
            a.row.grup.localeCompare(b.row.grup) ||
            riskRank(b.prof.cluster_label) - riskRank(a.prof.cluster_label) ||
            a.row.nama.localeCompare(b.row.nama)
          );
        case 'nama_asc':
          return a.row.nama.localeCompare(b.row.nama);
        case 'tekanan_desc':
          return b.row.mean_map - a.row.mean_map || a.row.nama.localeCompare(b.row.nama);
        case 'tidak_fit_desc':
          return (
            b.row.rasio_tidak_fit - a.row.rasio_tidak_fit ||
            b.row.total_cek - a.row.total_cek ||
            a.row.nama.localeCompare(b.row.nama)
          );
        case 'usia_desc':
          return b.row.usia - a.row.usia || a.row.nama.localeCompare(b.row.nama);
        default:
          return (
            riskRank(b.prof.cluster_label) - riskRank(a.prof.cluster_label) ||
            b.row.rasio_tidak_fit - a.row.rasio_tidak_fit ||
            b.row.mean_map - a.row.mean_map ||
            a.row.nama.localeCompare(b.row.nama)
          );
      }
    });
  }, [groupMembers, riskFilter, search, onlySelected, selectedIds, sortBy]);

  const toggleSelectId = (empId: number) => {
    setSelectedIds((prev) => {
      const next = prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId];
      if (next.length === 0) setOnlySelected(false);
      return next;
    });
  };

  const allVisibleSelected =
    tableMembers.length > 0 &&
    tableMembers.every(({ row }) => selectedIds.includes(row.employee_id));

  const toggleSelectAllVisible = () => {
    const visibleIds = tableMembers.map(({ row }) => row.employee_id);
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = prev.filter((id) => !visibleIds.includes(id));
        if (next.length === 0) setOnlySelected(false);
        return next;
      });
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const tableExcluded = useMemo(() => {
    const kw = search.trim().toLowerCase();
    const filtered = groupExcluded.filter(
      (ex) => !kw || `${ex.nama} ${ex.nip} ${ex.jabatan} ${ex.grup}`.toLowerCase().includes(kw)
    );
    return [...filtered].sort((a, b) => {
      if (sortBy === 'grup_asc') return a.grup.localeCompare(b.grup) || a.nama.localeCompare(b.nama);
      if (sortBy === 'pemeriksaan_desc') return b.total_cek - a.total_cek || a.nama.localeCompare(b.nama);
      if (sortBy === 'pemeriksaan_asc') return a.total_cek - b.total_cek || a.nama.localeCompare(b.nama);
      return a.nama.localeCompare(b.nama);
    });
  }, [groupExcluded, search, sortBy]);

  const handleDownloadMcuPdf = async (
    empId: number,
    clusterLabel: string,
    clusterId: number | null,
    rekom: string
  ) => {
    const cachedEmp = employees.find((e) => e.id === empId);
    if (!cachedEmp) return;
    const win = openLoadingPrintWindow();
    if (!win) return;

    let logQuery = supabase
      .from('fit_to_work_logs')
      .select('*')
      .eq('employee_id', empId)
      .order('tanggal', { ascending: false });

    if (startDate) logQuery = logQuery.gte('tanggal', startDate);
    if (endDate) logQuery = logQuery.lte('tanggal', endDate);

    const [{ data: freshEmp }, { data: freshLogs }, { data: authData }, { data: profList }] =
      await Promise.all([
        supabase.from('employees').select('*').eq('id', empId).maybeSingle(),
        logQuery,
        supabase.auth.getUser(),
        supabase.from('profiles').select('id, name, role, jabatan, signature_base64'),
      ]);

    const emp = (freshEmp || cachedEmp) as Employee;
    if (freshEmp) {
      setEmployees((prev) => prev.map((e) => (e.id === emp.id ? emp : e)));
    }

    const profiles = (profList || []) as Array<{
      id: string;
      name?: string | null;
      role?: string | null;
      jabatan?: string | null;
      signature_base64?: string | null;
    }>;
    const currentPetugas = profiles.find((p) => p.id === authData.user?.id) || null;
    const supervisor =
      profiles.find((p) => p.role === 'admin') ||
      profiles.find((p) => p.role === 'super_admin') ||
      null;

    const empLogs =
      freshLogs && freshLogs.length > 0
        ? (freshLogs as FitToWorkLog[])
        : logs.filter((l) => {
            if (l.employee_id !== empId) return false;
            const t = (l.tanggal || '').slice(0, 10);
            if (startDate && t < startDate) return false;
            if (endDate && t > endDate) return false;
            return true;
          });

    const rawFotoUrl = emp.foto
      ? emp.foto.startsWith('http')
        ? emp.foto
        : supabase.storage.from('employee-photos').getPublicUrl(emp.foto).data.publicUrl
      : null;
    const fotoUrl = rawFotoUrl
      ? `${rawFotoUrl}${rawFotoUrl.includes('?') ? '&' : '?'}v=${Date.now()}`
      : null;

    printMcuRiskProfilePdf({
      employee: emp,
      fotoUrl,
      periodeLabel,
      logs: empLogs,
      clusterLabel,
      clusterId,
      rekomendasiKlaster: rekom,
      k: effectiveK,
      minCek: effectiveMinCek,
      setting,
      supervisor,
      petugas: currentPetugas,
      targetWindow: win,
    });
  };

  const rangeSuffix =
    startDate || endDate
      ? `${startDate || 'awal'}_sd_${endDate || 'akhir'}`
      : 'Semua_Periode';

  const exportOperationalExcel = async (selectedOnly = false) => {
    if (!result || !result.success) return;
    const sourceList = selectedOnly
      ? allMappedMembers.filter(({ row }) => selectedIds.includes(row.employee_id))
      : tableMembers;

    const rows = sourceList.map(({ row, prof }) => ({
      nip: row.nip,
      nama: row.nama,
      jabatan: row.jabatan,
      grup: row.grup,
      usia: row.usia,
      total_cek: row.total_cek,
      mean_map: row.mean_map,
      mean_nadi: row.mean_nadi,
      mean_suhu: row.mean_suhu,
      rasio_tidak_fit: row.rasio_tidak_fit,
      proporsi_shift_malam: row.proporsi_shift_malam,
      tingkat_risiko: prof.cluster_label,
      catatan_singkat: buildShortReason(
        row.mean_map,
        row.rasio_tidak_fit,
        row.proporsi_shift_malam,
        row.total_cek,
        prof.cluster_label
      ),
      rekomendasi: prof.rekomendasi_klaster,
    }));

    const excludedRows = groupExcluded.map((ex) => ({
      nip: ex.nip,
      nama: ex.nama,
      jabatan: ex.jabatan,
      grup: ex.grup,
      total_cek: ex.total_cek,
    }));

    const fname = selectedOnly
      ? `Laporan_Risiko_Terpilih_${sourceList.length}_Orang_${rangeSuffix}.xlsx`
      : `Laporan_Risiko_Kesehatan_${rangeSuffix}.xlsx`;

    await exportOperationalRiskExcel({
      periodeLabel,
      grupLabel: grup === 'ALL' ? 'Semua Group' : `Group ${grup}`,
      selectedOnly,
      minCek: effectiveMinCek,
      rows,
      excludedRows,
      filename: fname,
    });
  };

  const exportTechnicalExcel = () => {
    if (!result || !result.success) return;
    const d = result.data;
    const rows = d.dataset.map((r, idx) => {
      const prof = d.kmeans.cluster_profiles[d.kmeans.assignments[idx]];
      return {
        No: idx + 1,
        NIPP: r.nip,
        Nama: r.nama,
        Group: r.grup,
        Usia: r.usia,
        Jml_Cek: r.total_cek,
        Mean_MAP: r.mean_map,
        Std_MAP: r.std_map,
        Mean_Nadi: r.mean_nadi,
        Mean_Suhu: r.mean_suhu,
        Tidak_Fit_Persen: r.rasio_tidak_fit,
        Shift_Malam_Persen: r.proporsi_shift_malam,
        Klaster: `C${prof.cluster_id} - ${prof.cluster_label}`,
      };
    });
    const normRows = d.dataset.map((r, idx) => ({
      No: idx + 1,
      NIPP: r.nip,
      Nama: r.nama,
      Usia_Norm: r.norm_assoc.usia,
      Mean_MAP_Norm: r.norm_assoc.mean_map,
      Std_MAP_Norm: r.norm_assoc.std_map,
      Mean_Nadi_Norm: r.norm_assoc.mean_nadi,
      Mean_Suhu_Norm: r.norm_assoc.mean_suhu,
      Tidak_Fit_Norm: r.norm_assoc.rasio_tidak_fit,
      Shift_Malam_Norm: r.norm_assoc.proporsi_shift_malam,
    }));
    const centroidRows = d.kmeans.cluster_profiles.map((p) => ({
      Klaster: `C${p.cluster_id} - ${p.cluster_label}`,
      Anggota: p.member_count,
      Usia: p.avg_features.usia,
      Mean_MAP: p.avg_features.mean_map,
      Std_MAP: p.avg_features.std_map,
      Mean_Nadi: p.avg_features.mean_nadi,
      Mean_Suhu: p.avg_features.mean_suhu,
      Tidak_Fit_Persen: p.avg_features.rasio_tidak_fit,
      Shift_Malam_Persen: p.avg_features.proporsi_shift_malam,
      Rekomendasi: p.rekomendasi_klaster,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Pemetaan K-Means');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(normRows), 'Normalisasi Min-Max');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(centroidRows), 'Centroid');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.excluded), 'Dikecualikan');
    XLSX.writeFile(
      wb,
      `Klasterisasi_KMeans_${rangeSuffix}_K${effectiveK}_Min${effectiveMinCek}.xlsx`
    );
  };

  const doughnutData = useMemo(
    () => ({
      labels: profileCounts.map((p) => p.cluster_label),
      datasets: [
        {
          data: profileCounts.map((p) => p.count),
          backgroundColor: profileCounts.map((p) => clusterColor(p.cluster_label)),
          borderColor: '#ffffff',
          borderWidth: 2,
          hoverOffset: 6,
        },
      ],
    }),
    [profileCounts]
  );

  const doughnutOptions = useMemo<ChartOptions<'doughnut'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      cutout: '66%',
      onClick: (_event, elements) => {
        if (!elements || elements.length === 0) return;
        const target = profileCounts[elements[0].index];
        if (!target) return;
        setRiskFilter((prev) =>
          prev === target.cluster_label ? '' : target.cluster_label
        );
      },
      onHover: (event, elements) => {
        const canvas = event.native?.target as HTMLCanvasElement | null;
        if (canvas) canvas.style.cursor = elements.length > 0 ? 'pointer' : 'default';
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const p = profileCounts[ctx.dataIndex];
              if (!p) return '';
              return ` ${p.cluster_label}: ${p.count} pekerja (${p.pct}%)`;
            },
          },
        },
      },
    }),
    [profileCounts]
  );

  const scatterData = useMemo(() => {
    const activeProfiles =
      riskFilter && riskFilter !== 'EXCLUDED'
        ? clusterProfiles.filter((p) => p.cluster_label === riskFilter)
        : clusterProfiles;

    return {
      datasets: activeProfiles.map((prof) => ({
        label: prof.cluster_label,
        backgroundColor: clusterColor(prof.cluster_label),
        pointRadius: 5.5,
        pointHoverRadius: 7.5,
        data: groupMembers
          .filter((m) => m.prof.cluster_label === prof.cluster_label)
          .map(
            ({ row, prof: mp }): ScatterRiskPoint => ({
              x: row.mean_map,
              y: row.rasio_tidak_fit,
              nama: row.nama,
              grup: row.grup,
              totalCek: row.total_cek,
              meanMap: row.mean_map,
              rasioTidakFit: row.rasio_tidak_fit,
              clusterLabel: mp.cluster_label,
            })
          ),
      })),
    };
  }, [clusterProfiles, groupMembers, riskFilter]);

  const scatterOptions = useMemo<ChartOptions<'scatter'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          title: {
            display: true,
            text: 'Rata-rata Tekanan Darah (mmHg)',
            color: '#475569',
            font: { size: 11, weight: 'bold' },
          },
        },
        y: {
          beginAtZero: true,
          suggestedMax: 100,
          title: {
            display: true,
            text: 'Persentase Tidak Fit (%)',
            color: '#475569',
            font: { size: 11, weight: 'bold' },
          },
        },
      },
      plugins: {
        legend: {
          position: 'top',
          labels: { boxWidth: 12, font: { size: 11 } },
        },
        tooltip: {
          callbacks: {
            title: () => '',
            label: (ctx) => {
              const raw = ctx.raw as ScatterRiskPoint;
              if (!raw || typeof raw !== 'object') return '';
              const cekNote = raw.totalCek === 1 ? ' — Baru 1x pemeriksaan' : '';
              return [
                `${raw.nama} (Group ${raw.grup})`,
                `Tekanan Darah: ${raw.meanMap} mmHg`,
                `Tidak Fit: ${raw.rasioTidakFit}% (${raw.totalCek}x pemeriksaan${cekNote})`,
                `Kategori: ${raw.clusterLabel}`,
              ];
            },
          },
        },
      },
    }),
    []
  );

  const hasCustomFilter = Boolean(startDate || endDate || grup !== 'ALL' || riskFilter || search);
  const excludedShortLabel = effectiveMinCek === 1 ? 'Belum Ada Pemeriksaan' : 'Belum Cukup Data';

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
        Memuat data pemetaan risiko kesehatan pekerja...
      </div>
    );
  }

  return (
    <div>
      {/* Navigasi tab khusus SUPER_ADMIN */}
      {isSuperAdmin && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex bg-white p-1 rounded-xl border border-slate-200 shadow-xs">
            <button
              type="button"
              onClick={() => setPageTab('peta')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                pageTab === 'peta'
                  ? 'bg-navy-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Peta Risiko (Operasional)
            </button>
            <button
              type="button"
              onClick={() => setPageTab('metodologi')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                pageTab === 'metodologi'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Metodologi &amp; Validasi K-Means
            </button>
          </div>
          <div className="text-[11px] font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-xl">
            Mode Super Admin • K = {effectiveK} • Min ≥ {effectiveMinCek}x pemeriksaan
          </div>
        </div>
      )}

      {/* Panel Filter Analisis Risiko */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-600" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Filter Analisis Risiko
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Periode aktif: <strong className="text-slate-700">{periodeLabel}</strong>
              {dateBounds.min && dateBounds.max && (
                <span>
                  {' '}
                  (Data tersedia: {fmtDmy(dateBounds.min)} – {fmtDmy(dateBounds.max)})
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasCustomFilter && (
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                  setGrup('ALL');
                  setRiskFilter('');
                  setSearch('');
                  setSortBy('prioritas');
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                Reset Filter
              </button>
            )}
            {result && result.success && (
              <button
                type="button"
                onClick={() =>
                  isSuperAdmin && pageTab === 'metodologi'
                    ? exportTechnicalExcel()
                    : exportOperationalExcel(false)
                }
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <DownloadIcon className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isSuperAdmin && pageTab === 'metodologi'
                    ? 'Export Hasil & Normalisasi (Excel)'
                    : 'Unduh Laporan Risiko (Excel)'}
                </span>
              </button>
            )}
            <Link
              href="/clustering/trend"
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              Tren Antar Bulan
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Dari Tanggal
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Group / Regu
            </label>
            <select
              value={grup}
              onChange={(e) => setGrup(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
            >
              <option value="ALL">Semua Group</option>
              {availableGroups.map((g) => (
                <option key={g} value={g}>
                  Group {g}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Tingkat Risiko
            </label>
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
            >
              <option value="">Semua Pekerja Dianalisis</option>
              {orderedCardsDesc.map((p) => (
                <option key={p.cluster_label} value={p.cluster_label}>
                  {p.cluster_label}
                </option>
              ))}
              <option value="EXCLUDED">
                {excludedShortLabel} ({groupExcluded.length})
              </option>
            </select>
          </div>
        </div>
      </div>

      {/* Validasi rentang tanggal */}
      {invalidRange ? (
        <div className="bg-amber-50 border border-amber-200 border-l-4 border-l-amber-500 rounded-2xl p-6 text-sm text-amber-900">
          <h3 className="font-bold text-base mb-1">Rentang Tanggal Tidak Valid</h3>
          <p className="text-xs">
            Tanggal mulai melebihi tanggal akhir. Silakan sesuaikan kembali kolom{' '}
            <strong>Dari Tanggal</strong> dan <strong>Sampai Tanggal</strong>.
          </p>
        </div>
      ) : !result || !result.success ? (
        <div className="bg-amber-50 border border-amber-200 border-l-4 border-l-amber-500 rounded-2xl p-6 text-sm text-amber-900">
          <h3 className="font-bold text-base mb-1">Data Pemeriksaan Belum Mencukupi</h3>
          <p className="text-xs">
            {result?.message || 'Belum ada data pemeriksaan valid pada rentang tanggal yang dipilih.'}
          </p>
        </div>
      ) : pageTab === 'peta' || !isSuperAdmin ? (
        /* ==================== TAB 1: PETA RISIKO (RAMAH AWAM) ==================== */
        <>
          {/* Kartu Ringkasan Risiko + Belum Ada Cek (terpisah) */}
          <div
            className={`grid grid-cols-2 ${
              orderedCardsDesc.length === 2
                ? 'lg:grid-cols-3'
                : orderedCardsDesc.length === 4
                ? 'lg:grid-cols-5'
                : 'lg:grid-cols-4'
            } gap-4 mb-6`}
          >
            {orderedCardsDesc.map((p) => {
              const isSelected = riskFilter === p.cluster_label;
              return (
                <button
                  key={p.cluster_label}
                  type="button"
                  onClick={() =>
                    setRiskFilter((prev) =>
                      prev === p.cluster_label ? '' : p.cluster_label
                    )
                  }
                  className={`text-left bg-white rounded-2xl border border-slate-200 border-l-4 ${cardBorderCls(
                    p.cluster_label
                  )} p-4 shadow-xs hover:shadow-sm transition cursor-pointer ${
                    isSelected ? cardActiveCls(p.cluster_label) : ''
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-600">{p.cluster_label}</p>
                  <p className="text-2xl font-extrabold text-navy-900 mt-1">
                    {p.count}{' '}
                    <span className="text-sm font-semibold text-slate-500">org</span>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {p.pct}% dari {groupMembers.length} pekerja dianalisis
                  </p>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() =>
                setRiskFilter((prev) => (prev === 'EXCLUDED' ? '' : 'EXCLUDED'))
              }
              className={`text-left bg-white rounded-2xl border border-slate-200 border-l-4 border-l-slate-400 p-4 shadow-xs hover:shadow-sm transition cursor-pointer ${
                riskFilter === 'EXCLUDED' ? 'ring-2 ring-slate-400 bg-slate-50' : ''
              }`}
            >
              <p className="text-xs font-semibold text-slate-600">{excludedShortLabel}</p>
              <p className="text-2xl font-extrabold text-slate-700 mt-1">
                {groupExcluded.length}{' '}
                <span className="text-sm font-semibold text-slate-500">org</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {effectiveMinCek === 1
                  ? '0x pemeriksaan pada periode ini'
                  : `Kurang dari ${effectiveMinCek}x pemeriksaan`}
              </p>
            </button>
          </div>

          {/* Doughnut Chart (3 Irisan) & Scatter Plot */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
              <div>
                <h3 className="font-bold text-navy-900 text-sm">
                  Persentase Profil Risiko
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Klik potongan grafik untuk menyaring daftar pekerja
                </p>
                <div className="relative h-52 mt-4">
                  {groupMembers.length > 0 ? (
                    <>
                      <Doughnut data={doughnutData} options={doughnutOptions} />
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-3xl font-extrabold text-navy-900 leading-none">
                          {groupMembers.length}
                        </span>
                        <span className="text-[11px] text-slate-500 mt-1">
                          Dianalisis
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-slate-400">
                      Tidak ada data pada filter ini
                    </div>
                  )}
                </div>

                <div className="mt-4 space-y-2">
                  {profileCounts.map((p) => {
                    const active = riskFilter === p.cluster_label;
                    return (
                      <button
                        key={p.cluster_label}
                        type="button"
                        onClick={() =>
                          setRiskFilter((prev) =>
                            prev === p.cluster_label ? '' : p.cluster_label
                          )
                        }
                        className={`w-full flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                          active ? 'bg-slate-100 font-bold' : 'hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2 text-slate-700">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: clusterColor(p.cluster_label) }}
                          />
                          <span>{p.cluster_label}</span>
                        </span>
                        <span className="text-slate-600">
                          <strong>{p.count}</strong> org ({p.pct}%)
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="text-[11px] text-slate-500 mt-4 pt-3 border-t border-slate-100">
                Catatan: <strong className="text-slate-700">{groupExcluded.length} pekerja</strong>{' '}
                {effectiveMinCek === 1
                  ? 'belum ada pemeriksaan'
                  : `memiliki < ${effectiveMinCek}x pemeriksaan`}{' '}
                pada periode ini (tidak dimasukkan ke persentase grafik).
              </p>
            </div>

            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="font-bold text-navy-900 text-sm">
                    Peta Risiko: Rata-rata Tekanan Darah vs % Tidak Fit
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Arahkan kursor ke titik untuk melihat nama, group, dan ringkasan pemeriksaan
                  </p>
                </div>
                {riskFilter && riskFilter !== 'EXCLUDED' && (
                  <button
                    type="button"
                    onClick={() => setRiskFilter('')}
                    className="text-[11px] font-semibold text-navy-800 hover:underline cursor-pointer"
                  >
                    Tampilkan semua kategori
                  </button>
                )}
              </div>
              <div className="h-72">
                {groupMembers.length > 0 ? (
                  <Scatter data={scatterData} options={scatterOptions} />
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    Tidak ada data pada filter ini
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Tabel Daftar Prioritas Pekerja / Belum Ada Cek */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
              <div>
                <h3 className="font-bold text-navy-900 text-sm">
                  {riskFilter === 'EXCLUDED'
                    ? `Daftar Pekerja ${excludedShortLabel} (${tableExcluded.length})`
                    : riskFilter
                    ? `Daftar Pekerja — ${riskFilter} (${tableMembers.length})`
                    : `Daftar Prioritas Pekerja (${tableMembers.length})`}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {riskFilter === 'EXCLUDED'
                    ? 'Pekerja berikut belum memenuhi jumlah pemeriksaan minimal pada periode terpilih.'
                    : 'Diurutkan otomatis dari tingkat risiko tertinggi dan persentase tidak fit terbesar.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <label className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                    Urutkan:
                  </label>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    <option value="prioritas">Prioritas Risiko</option>
                    <option value="pemeriksaan_desc">Pemeriksaan Terbanyak</option>
                    <option value="pemeriksaan_asc">Pemeriksaan Tersedikit</option>
                    <option value="grup_asc">Group (A–Z)</option>
                    <option value="nama_asc">Nama Pekerja (A–Z)</option>
                    <option value="tekanan_desc">Tekanan Darah Tertinggi</option>
                    <option value="tidak_fit_desc">% Tidak Fit Tertinggi</option>
                    <option value="usia_desc">Usia Tertua</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama / NIPP / jabatan..."
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs w-56 sm:w-64"
                />
              </div>
            </div>

            {riskFilter === 'EXCLUDED' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
                    <tr>
                      <th className="px-3 py-3 text-center">No</th>
                      <th className="px-3 py-3">Pekerja</th>
                      <th className="px-3 py-3">Group</th>
                      <th className="px-3 py-3 text-center">Total Pemeriksaan</th>
                      <th className="px-3 py-3 text-center">Profil MCU</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {tableExcluded.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          Tidak ada pekerja pada kategori ini.
                        </td>
                      </tr>
                    ) : (
                      tableExcluded.map((ex, idx) => (
                        <tr key={ex.employee_id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 text-center text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5">
                            <Link
                              href={`/dashboard/karyawan/${ex.employee_id}?from=klasterisasi`}
                              className="font-bold text-slate-800 hover:underline"
                            >
                              {ex.nama}
                            </Link>
                            <div className="text-[11px] text-slate-500">
                              NIPP: {ex.nip} • {ex.jabatan}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">Group {ex.grup}</td>
                          <td className="px-3 py-2.5 text-center font-semibold">
                            {ex.total_cek}x
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                handleDownloadMcuPdf(
                                  ex.employee_id,
                                  effectiveMinCek === 1
                                    ? 'Belum Ada Pemeriksaan'
                                    : `Belum Cukup Data (< ${effectiveMinCek}x Pemeriksaan)`,
                                  null,
                                  `Karyawan memiliki ${ex.total_cek} pemeriksaan valid pada periode ini. Lanjutkan pemantauan FTW rutin.`
                                )
                              }
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-600 hover:bg-slate-700 text-white cursor-pointer"
                            >
                              Unduh PDF
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <>
                {selectedIds.length > 0 && (
                  <div className="px-5 py-3 bg-indigo-50 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-bold text-indigo-900">
                      {selectedIds.length} pekerja dipilih
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setOnlySelected((prev) => !prev)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                          onlySelected
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-indigo-800 border-indigo-200 hover:bg-indigo-100/60'
                        }`}
                      >
                        {onlySelected ? 'Tampilkan Semua' : 'Tampilkan Hanya yang Dipilih'}
                      </button>
                      <button
                        type="button"
                        onClick={() => exportOperationalExcel(true)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <DownloadIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>Unduh Excel ({selectedIds.length} Orang)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIds([]);
                          setOnlySelected(false);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-white/80 cursor-pointer"
                      >
                        Batal Pilih
                      </button>
                    </div>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
                      <tr>
                        <th className="px-3 py-3 text-center w-10">
                          <input
                            type="checkbox"
                            checked={allVisibleSelected}
                            onChange={toggleSelectAllVisible}
                            aria-label="Pilih semua pekerja yang tampil"
                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                        </th>
                        <th className="px-3 py-3 text-center">No</th>
                        <th className="px-3 py-3">Pekerja</th>
                        <th className="px-2 py-3 text-center">Usia</th>
                      <th className="px-2 py-3 text-center">Total Pemeriksaan</th>
                      <th className="px-2 py-3 text-center">Rata-rata Tekanan Darah</th>
                      <th className="px-2 py-3 text-center">Tidak Fit</th>
                      <th className="px-3 py-3 text-center">Tingkat Risiko</th>
                      <th className="px-3 py-3">Catatan Singkat</th>
                      <th className="px-3 py-3 text-center">Profil MCU</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {tableMembers.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-8 text-center text-slate-400">
                          Tidak ada pekerja yang cocok dengan filter saat ini.
                        </td>
                      </tr>
                    ) : (
                      tableMembers.map(({ row, prof }, idx) => {
                        const isChecked = selectedIds.includes(row.employee_id);
                        return (
                        <tr key={row.employee_id} className={`hover:bg-slate-50 ${isChecked ? 'bg-indigo-50/50' : ''}`}>
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelectId(row.employee_id)}
                              aria-label={`Pilih ${row.nama}`}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-center text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5">
                            <Link
                              href={`/dashboard/karyawan/${row.employee_id}?from=klasterisasi`}
                              className="font-bold text-slate-800 hover:underline"
                            >
                              {row.nama}
                            </Link>
                            <div className="text-[11px] text-slate-500">
                              Group {row.grup} • {row.jabatan}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-center whitespace-nowrap">{row.usia} th</td>
                          <td className="px-2 py-2.5 text-center">
                            <div className="font-semibold">{row.total_cek}x</div>
                            {row.total_cek === 1 && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                                Baru 1x pemeriksaan
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2.5 text-center font-medium">
                            {row.mean_map}
                          </td>
                          <td className="px-2 py-2.5 text-center font-semibold">
                            {row.rasio_tidak_fit}%
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap ${badgeCls(
                                prof.cluster_label
                              )}`}
                            >
                              {prof.cluster_label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-600 max-w-xs">
                            {buildShortReason(
                              row.mean_map,
                              row.rasio_tidak_fit,
                              row.proporsi_shift_malam,
                              row.total_cek,
                              prof.cluster_label
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                handleDownloadMcuPdf(
                                  row.employee_id,
                                  prof.cluster_label,
                                  prof.cluster_id,
                                  prof.rekomendasi_klaster
                                )
                              }
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer whitespace-nowrap"
                            >
                              Unduh PDF
                            </button>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        </>
      ) : (
        /* ==================== TAB 2: METODOLOGI & VALIDASI (KHUSUS SUPER_ADMIN) ==================== */
        <>
          <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-5 mb-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-700">
                  Pengaturan Model K-Means (Khusus Super Admin)
                </span>
                <p className="text-xs text-slate-600 mt-0.5">
                  Model dihitung pada seluruh pekerja untuk periode <strong>{periodeLabel}</strong>.
                  Filter Group pada panel atas hanya menyaring tampilan operasional di tab Peta Risiko.
                </p>
              </div>
              <span className="text-[11px] text-slate-600 bg-white border border-indigo-100 px-3 py-1 rounded-lg">
                Waktu hitung: <strong>{result.data.kmeans.execution_time_ms} ms</strong> •
                Fallback usia: <strong>{result.data.fallback_usia} th</strong>
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jumlah Klaster (K)
                </label>
                <select
                  value={k}
                  onChange={(e) => {
                    setK(Number(e.target.value));
                    setRiskFilter('');
                  }}
                  className="w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-sm"
                >
                  <option value={2}>K = 2 (Risiko Rendah &amp; Tinggi)</option>
                  <option value={3}>K = 3 (Rendah, Sedang, Tinggi — Standar HSSE)</option>
                  <option value={4}>K = 4 (4 Tingkat Profil Risiko)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ambang Minimal Pemeriksaan (Hadir)
                </label>
                <select
                  value={minCek}
                  onChange={(e) => {
                    setMinCek(Number(e.target.value));
                    setRiskFilter('');
                  }}
                  className="w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-sm"
                >
                  {[1, 2, 3, 5, 10].map((v) => (
                    <option key={v} value={v}>
                      Minimal ≥ {v}x pemeriksaan
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
            <div className="bg-white rounded-2xl border border-slate-200 border-t-4 border-t-[#003B73] p-5 shadow-xs">
              <h3 className="text-lg font-extrabold text-navy-900">
                Metrik Validasi (K = {effectiveK})
              </h3>
              <div className="grid grid-cols-2 gap-3 mt-4">
                <div className="rounded-xl bg-slate-50 p-3 border">
                  <p className="text-[11px] text-slate-500 font-semibold">Silhouette</p>
                  <p className="text-xl font-extrabold text-navy-900">
                    {result.data.kmeans.silhouette.toFixed(4)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 border">
                  <p className="text-[11px] text-slate-500 font-semibold">DBI</p>
                  <p className="text-xl font-extrabold text-navy-900">
                    {result.data.kmeans.dbi.toFixed(4)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 border">
                  <p className="text-[11px] text-slate-500 font-semibold">SSE</p>
                  <p className="text-base font-bold text-slate-800">
                    {result.data.kmeans.sse.toFixed(4)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 border">
                  <p className="text-[11px] text-slate-500 font-semibold">Iterasi</p>
                  <p className="text-base font-bold text-slate-800">
                    {result.data.kmeans.iterations}x
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 border-t-4 border-t-emerald-600 p-5 shadow-xs">
              <h3 className="text-lg font-extrabold text-navy-900 mb-3">
                Sebaran Anggota Klaster
              </h3>
              <div className="space-y-3">
                {result.data.kmeans.cluster_profiles.map((prof) => {
                  const pct =
                    result.data.total_samples > 0
                      ? Math.round((prof.member_count / result.data.total_samples) * 1000) /
                        10
                      : 0;
                  return (
                    <div key={prof.cluster_id}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-bold text-slate-700">
                          C{prof.cluster_id} • {prof.cluster_label}
                        </span>
                        <span>
                          {prof.member_count} org ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: clusterColor(prof.cluster_label),
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-navy-900 text-white rounded-2xl p-5 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                  Uji Sensitivitas Otomatis
                </span>
                <h3 className="text-base font-bold mt-1">Perbandingan K = 2, 3, 4</h3>
                <div className="mt-3 space-y-2 text-xs">
                  {result.data.sensitivityRows.map((s) => (
                    <div
                      key={s.k}
                      className={`flex items-center justify-between rounded-xl px-3.5 py-2 ${
                        s.k === effectiveK
                          ? 'bg-emerald-500/25 border border-emerald-400/50'
                          : 'bg-white/10'
                      }`}
                    >
                      <span className="font-semibold">
                        K = {s.k} {s.k === effectiveK ? '(Aktif)' : ''}
                      </span>
                      <span className="font-mono text-emerald-300">
                        Sil: {s.silhouette.toFixed(3)} • DBI: {s.dbi.toFixed(3)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-[11px] text-slate-300 mt-4 pt-3 border-t border-white/10 leading-relaxed">
                {result.data.total_samples} terklaster • {result.data.total_excluded}{' '}
                dikecualikan. Pada operasional HSSE digunakan <strong>K = 3</strong> agar
                selaras dengan standar 3 tingkat risiko (Rendah, Sedang, Tinggi).
              </p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 mb-6 shadow-xs">
            <h3 className="font-bold text-navy-900 text-sm mb-3">
              Evaluasi K Optimal (SSE / Elbow)
            </h3>
            <div className="h-64">
              <Bar
                data={{
                  labels: result.data.sensitivityRows.map((r) => `K = ${r.k}`),
                  datasets: [
                    {
                      label: 'SSE (Elbow)',
                      data: result.data.sensitivityRows.map((r) => r.sse),
                      backgroundColor: result.data.sensitivityRows.map((r) =>
                        r.k === effectiveK ? '#4F46E5' : '#003B73'
                      ),
                      borderRadius: 6,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: { y: { beginAtZero: true } },
                }}
              />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 pt-4 border-b flex flex-wrap gap-2">
              {[
                { id: 'centroid', label: '1. Karakteristik Centroid' },
                { id: 'norm', label: `2. Normalisasi Min-Max (${result.data.total_samples})` },
                { id: 'excluded', label: `3. Dikecualikan (${result.data.total_excluded})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTechTab(t.id as 'centroid' | 'norm' | 'excluded')}
                  className={`px-4 py-2.5 text-xs border-b-2 cursor-pointer ${
                    techTab === t.id
                      ? 'border-indigo-600 text-indigo-700 font-bold'
                      : 'border-transparent text-slate-500 font-semibold'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {techTab === 'centroid' && (
              <div className="p-5 overflow-x-auto">
                <table className="w-full text-xs text-left border rounded-xl">
                  <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
                    <tr>
                      <th className="px-3 py-2.5">Klaster</th>
                      <th className="px-3 py-2.5 text-center">Anggota</th>
                      <th className="px-2 py-2.5 text-center">Usia</th>
                      <th className="px-2 py-2.5 text-center">Mean MAP</th>
                      <th className="px-2 py-2.5 text-center">Std MAP</th>
                      <th className="px-2 py-2.5 text-center">Nadi</th>
                      <th className="px-2 py-2.5 text-center">Suhu</th>
                      <th className="px-2 py-2.5 text-center">Tdk Fit</th>
                      <th className="px-2 py-2.5 text-center">Shift III</th>
                      <th className="px-3 py-2.5">Rekomendasi HSSE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.data.kmeans.cluster_profiles.map((p) => (
                      <tr key={p.cluster_id}>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${badgeCls(
                              p.cluster_label
                            )}`}
                          >
                            C{p.cluster_id} • {p.cluster_label}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center font-bold">
                          {p.member_count} Org
                        </td>
                        <td className="px-2 py-3 text-center">{p.avg_features.usia} th</td>
                        <td className="px-2 py-3 text-center">{p.avg_features.mean_map}</td>
                        <td className="px-2 py-3 text-center">{p.avg_features.std_map}</td>
                        <td className="px-2 py-3 text-center">{p.avg_features.mean_nadi}</td>
                        <td className="px-2 py-3 text-center">{p.avg_features.mean_suhu}</td>
                        <td className="px-2 py-3 text-center">
                          {p.avg_features.rasio_tidak_fit}%
                        </td>
                        <td className="px-2 py-3 text-center">
                          {p.avg_features.proporsi_shift_malam}%
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {p.rekomendasi_klaster}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {techTab === 'norm' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left font-mono">
                  <thead className="bg-slate-50 text-slate-500 text-[11px] font-sans font-bold uppercase border-b">
                    <tr>
                      <th className="px-3 py-3">Nama</th>
                      <th className="px-2 py-3 text-center">Usia</th>
                      <th className="px-2 py-3 text-center">Mean MAP</th>
                      <th className="px-2 py-3 text-center">Std MAP</th>
                      <th className="px-2 py-3 text-center">Nadi</th>
                      <th className="px-2 py-3 text-center">Suhu</th>
                      <th className="px-2 py-3 text-center">Tdk Fit</th>
                      <th className="px-2 py-3 text-center">Shift III</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.data.dataset.map((r) => (
                      <tr key={r.employee_id}>
                        <td className="px-3 py-2 font-sans font-semibold text-slate-800">
                          {r.nama}
                        </td>
                        <td className="px-2 py-2 text-center">{r.norm_assoc.usia.toFixed(4)}</td>
                        <td className="px-2 py-2 text-center">
                          {r.norm_assoc.mean_map.toFixed(4)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          {r.norm_assoc.std_map.toFixed(4)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          {r.norm_assoc.mean_nadi.toFixed(4)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          {r.norm_assoc.mean_suhu.toFixed(4)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          {r.norm_assoc.rasio_tidak_fit.toFixed(4)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          {r.norm_assoc.proporsi_shift_malam.toFixed(4)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {techTab === 'excluded' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
                    <tr>
                      <th className="px-3 py-3 text-center">No</th>
                      <th className="px-3 py-3">NIPP / Nama</th>
                      <th className="px-3 py-3">Group</th>
                      <th className="px-3 py-3 text-center">Pemeriksaan Valid</th>
                      <th className="px-3 py-3 text-center">Profil MCU</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.data.excluded.map((ex, i) => (
                      <tr key={ex.employee_id}>
                        <td className="px-3 py-2.5 text-center text-slate-400">{i + 1}</td>
                        <td className="px-3 py-2.5 font-bold text-slate-800">
                          {ex.nama}{' '}
                          <span className="font-normal text-slate-500">({ex.nip})</span>
                        </td>
                        <td className="px-3 py-2.5">Group {ex.grup}</td>
                        <td className="px-3 py-2.5 text-center">{ex.total_cek}x</td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              handleDownloadMcuPdf(
                                ex.employee_id,
                                `Belum Terklaster (< ${effectiveMinCek}x Pemeriksaan)`,
                                null,
                                `Karyawan memiliki ${ex.total_cek} pemeriksaan valid pada periode ini. Lanjutkan pemantauan FTW rutin.`
                              )
                            }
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
