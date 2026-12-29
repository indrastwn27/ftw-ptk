'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshIcon, DownloadIcon, UploadIcon } from '@/components/UiIcons';
import * as XLSX from 'xlsx';
import { createClient } from '@/lib/supabase/client';
import {
  DEFAULT_FTW_SETTING,
  Employee,
  EvalRecommendation,
  FitToWorkLog,
  FtwSetting,
} from '@/lib/types';
import { evaluateFitToWork } from '@/lib/evaluator';
import { FtwReferenceModal } from '@/components/FtwReferenceModal';
import { FtwImportModal } from '@/components/FtwImportModal';
import { ImportPreviewResult, parseFtwExcelFiles } from '@/lib/ftw-excel';
import { recordAuditLog } from '@/lib/audit';

const SHIFTS = ['I', 'II', 'III'] as const;
const GROUPS = ['A', 'B', 'C', 'D', 'Non Shift', 'Billing'] as const;
const KEHADIRAN_OPTS = ['Hadir', 'Tidak Cek', 'Sakit', 'Izin', 'Cuti', 'Dinas'] as const;

type FilterType = 'all' | 'sudah_cek' | 'belum_cek' | 'tidak_cek' | 'tidak_hadir' | 'Hijau' | 'Kuning' | 'Merah';

interface RowDraft {
  kehadiran: string;
  suhu: string;
  saturasi: string;
  sistolik: string;
  diastolik: string;
  nadi: string;
  berat: string;
  override: string;
  editing: boolean;
}

interface DetailModalData {
  nama: string;
  status_final: 'Hijau' | 'Kuning' | 'Merah';
  sistolik: number;
  diastolik: number;
  suhu_badan: number;
  saturasi: number;
  nadi: number;
  reasons: string[];
  recommendations: EvalRecommendation[];
}

function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function FitToWorkPage() {
  const supabase = useMemo(() => createClient(), []);

  const [tanggal, setTanggal] = useState(todayYmd);
  const [shift, setShift] = useState<string>('I');
  const [grup, setGrup] = useState<string>('A');
  const [filter, setFilter] = useState<FilterType>('all');
  const [search, setSearch] = useState('');

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [allActiveEmployees, setAllActiveEmployees] = useState<Employee[]>([]);
  const [logsByEmp, setLogsByEmp] = useState<Record<number, FitToWorkLog>>({});
  const [schedules, setSchedules] = useState<Array<{ shift: string; grup: string; total: number }>>([]);
  const [drafts, setDrafts] = useState<Record<number, RowDraft>>({});
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [setting, setSetting] = useState<FtwSetting>(DEFAULT_FTW_SETTING);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ text: string; bg: string } | null>(null);

  const [refOpen, setRefOpen] = useState(false);
  const [detailModal, setDetailModal] = useState<DetailModalData | null>(null);

  // Bulk Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkNonHadirStatus, setBulkNonHadirStatus] = useState<string>('Tidak Cek');
  const [bulkSaving, setBulkSaving] = useState(false);

  // Import Excel Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreviewResult | null>(null);
  const [importScanning, setImportScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importDoneCount, setImportDoneCount] = useState<number | null>(null);

  const showToast = (text: string, bg = 'bg-emerald-600') => {
    setToast({ text, bg });
    setTimeout(() => setToast(null), 2600);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    const [allEmpRes, logRes, daySchedRes, setRes] = await Promise.all([
      supabase.from('employees').select('*').eq('is_active', true).order('nama_lengkap'),
      supabase.from('fit_to_work_logs').select('*').eq('tanggal', tanggal).eq('shift', shift),
      supabase.from('fit_to_work_logs').select('shift, grup, employee_id').eq('tanggal', tanggal),
      supabase.from('ftw_settings').select('*').limit(1).maybeSingle(),
    ]);

    const allEmps = (allEmpRes.data || []) as Employee[];
    setAllActiveEmployees(allEmps);
    const empList = allEmps.filter((e) => e.group_regu === grup);
    const cfg = (setRes.data as FtwSetting) || DEFAULT_FTW_SETTING;
    setSetting(cfg);
    setEmployees(empList);

    const empMap = new Map<number, Employee>();
    allEmps.forEach((e) => empMap.set(e.id, e));

    const schedMap = new Map<string, { shift: string; grup: string; total: number }>();
    for (const r of daySchedRes.data || []) {
      const g = r.grup || empMap.get(r.employee_id)?.group_regu || 'A';
      const key = `${r.shift}|${g}`;
      const cur = schedMap.get(key) || { shift: r.shift, grup: g, total: 0 };
      cur.total++;
      schedMap.set(key, cur);
    }
    setSchedules(Array.from(schedMap.values()).sort((a, b) => `${a.shift}|${a.grup}`.localeCompare(`${b.shift}|${b.grup}`)));

    const map: Record<number, FitToWorkLog> = {};
    for (const l of (logRes.data || []) as FitToWorkLog[]) {
      map[l.employee_id] = l;
    }
    setLogsByEmp(map);

    const nextDrafts: Record<number, RowDraft> = {};
    for (const emp of empList) {
      const l = map[emp.id];
      const keh = l?.status_kehadiran || 'Hadir';
      const isNonHadir = Boolean(l) && keh !== 'Hadir';
      nextDrafts[emp.id] = {
        kehadiran: keh,
        suhu: l && !isNonHadir && l.suhu_badan > 0 ? String(l.suhu_badan) : '',
        saturasi: l && !isNonHadir && l.saturasi > 0 ? String(l.saturasi) : '',
        sistolik: l && !isNonHadir && l.sistolik > 0 ? String(l.sistolik) : '',
        diastolik: l && !isNonHadir && l.diastolik > 0 ? String(l.diastolik) : '',
        nadi: l && !isNonHadir && l.nadi > 0 ? String(l.nadi) : '',
        berat: l && !isNonHadir && l.berat_badan ? String(l.berat_badan) : '',
        override: '',
        editing: !l,
      };
    }
    setDrafts(nextDrafts);
    setSelectedIds([]);
    setLoading(false);
  }, [supabase, tanggal, shift, grup]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const summary = useMemo(() => {
    let sudah_cek = 0, tidak_cek = 0, tidak_hadir = 0, hijau = 0, kuning = 0, merah = 0;
    for (const emp of employees) {
      const l = logsByEmp[emp.id];
      if (!l) continue;
      sudah_cek++;
      const keh = l.status_kehadiran || 'Hadir';
      if (keh === 'Tidak Cek') tidak_cek++;
      else if (keh !== 'Hadir') tidak_hadir++;
      else if (l.status_final === 'Hijau') hijau++;
      else if (l.status_final === 'Kuning') kuning++;
      else if (l.status_final === 'Merah') merah++;
    }
    return {
      total: employees.length,
      sudah_cek,
      belum_cek: Math.max(0, employees.length - sudah_cek),
      tidak_cek,
      tidak_hadir,
      hijau,
      kuning,
      merah,
    };
  }, [employees, logsByEmp]);

  const visibleEmployees = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return employees.filter((emp) => {
      const l = logsByEmp[emp.id];
      const keh = l?.status_kehadiran || null;
      const matchFilter =
        filter === 'all' ||
        (filter === 'sudah_cek' && Boolean(l)) ||
        (filter === 'belum_cek' && !l) ||
        (filter === 'tidak_cek' && keh === 'Tidak Cek') ||
        (filter === 'tidak_hadir' && Boolean(keh && !['Hadir', 'Tidak Cek'].includes(keh))) ||
        (filter === 'Hijau' && keh === 'Hadir' && l?.status_final === 'Hijau') ||
        (filter === 'Kuning' && keh === 'Hadir' && l?.status_final === 'Kuning') ||
        (filter === 'Merah' && keh === 'Hadir' && l?.status_final === 'Merah');

      if (!matchFilter) return false;
      if (!kw) return true;
      return (
        emp.nama_lengkap.toLowerCase().includes(kw) ||
        (emp.jabatan || '').toLowerCase().includes(kw) ||
        (emp.golongan_darah || '').toLowerCase() === kw
      );
    });
  }, [employees, logsByEmp, filter, search]);

  const updateDraft = (empId: number, patch: Partial<RowDraft>) => {
    setDrafts((prev) => ({ ...prev, [empId]: { ...prev[empId], ...patch } }));
  };

  const handleSaveRow = async (emp: Employee) => {
    const d = drafts[emp.id];
    if (!d) return;
    const isHadir = d.kehadiran === 'Hadir';
    if (isHadir && (!d.suhu || !d.saturasi || !d.sistolik || !d.diastolik || !d.nadi || !d.berat)) {
      alert('Lengkapi seluruh angka tanda vital terlebih dahulu.');
      return;
    }

    setSavingId(emp.id);
    const { data: { user } } = await supabase.auth.getUser();
    const existing = logsByEmp[emp.id];

    let payload: any;
    let evalRes: ReturnType<typeof evaluateFitToWork> | null = null;

    if (!isHadir) {
      payload = {
        employee_id: emp.id,
        petugas_id: user?.id ?? null,
        tanggal,
        shift,
        grup,
        status_kehadiran: d.kehadiran,
        suhu_badan: 0, saturasi: 0, sistolik: 0, diastolik: 0, map_score: 0, nadi: 0, berat_badan: 0,
        status_sistem: null, status_final: null, eval_detail: null,
      };
    } else {
      evalRes = evaluateFitToWork(
        Number(d.suhu), Number(d.saturasi), Number(d.sistolik), Number(d.diastolik), Number(d.nadi), setting
      );
      const finalStatus = (d.override || evalRes.status_final) as 'Hijau' | 'Kuning' | 'Merah';
      payload = {
        employee_id: emp.id,
        petugas_id: user?.id ?? null,
        tanggal,
        shift,
        grup,
        status_kehadiran: 'Hadir',
        suhu_badan: Number(d.suhu),
        saturasi: Number(d.saturasi),
        sistolik: Number(d.sistolik),
        diastolik: Number(d.diastolik),
        map_score: evalRes.map_score,
        nadi: Number(d.nadi),
        berat_badan: Number(d.berat),
        status_sistem: evalRes.status_final,
        status_final: finalStatus,
        eval_detail: { reasons: evalRes.reasons, recommendations: evalRes.recommendations },
      };
    }

    const res = existing
      ? await supabase.from('fit_to_work_logs').update(payload).eq('id', existing.id).select().single()
      : await supabase.from('fit_to_work_logs').insert(payload).select().single();

    setSavingId(null);
    if (res.error || !res.data) {
      alert(res.error?.message || 'Gagal menyimpan data.');
      return;
    }

    const saved = res.data as FitToWorkLog;
    setLogsByEmp((prev) => ({ ...prev, [emp.id]: saved }));
    updateDraft(emp.id, { editing: false, override: '' });

    const isOverride = Boolean(evalRes && d.override && d.override !== evalRes.status_final);
    await supabase.from('ftw_audit_logs').insert({
      fit_to_work_log_id: saved.id,
      employee_id: emp.id,
      user_id: user?.id ?? null,
      action: isOverride ? 'status_override' : existing ? 'updated' : 'created',
      tanggal, shift, grup,
      is_override: isOverride,
      system_status: evalRes?.status_final ?? null,
      final_status: saved.status_final,
      new_values: payload,
      source: 'daily_input',
      note: existing ? 'Edit data pemeriksaan di Input Harian' : 'Input pemeriksaan baru',
    });

    if (!isHadir) showToast(`${emp.nama_lengkap}: ${d.kehadiran}`, 'bg-slate-700');
    else if (saved.status_final === 'Hijau') showToast(`${emp.nama_lengkap}: HIJAU (Fit to Work)`, 'bg-emerald-600');
    else if (evalRes) {
      setDetailModal({
        nama: emp.nama_lengkap,
        status_final: (saved.status_final || 'Kuning') as 'Hijau' | 'Kuning' | 'Merah',
        sistolik: saved.sistolik, diastolik: saved.diastolik, suhu_badan: saved.suhu_badan,
        saturasi: saved.saturasi, nadi: saved.nadi,
        reasons: evalRes.reasons, recommendations: evalRes.recommendations,
      });
    }
  };

  const handleDeleteRow = async (emp: Employee) => {
    const existing = logsByEmp[emp.id];
    if (!existing || !confirm(`Hapus data pengecekan untuk ${emp.nama_lengkap}?`)) return;
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from('ftw_audit_logs').insert({
      fit_to_work_log_id: null, employee_id: emp.id, user_id: user?.id ?? null,
      action: 'deleted', tanggal, shift, grup, old_values: existing, source: 'daily_input',
      note: 'Hapus data pemeriksaan di Input Harian',
    });
    await supabase.from('fit_to_work_logs').delete().eq('id', existing.id);
    setLogsByEmp((prev) => { const next = { ...prev }; delete next[emp.id]; return next; });
    updateDraft(emp.id, { kehadiran: 'Hadir', suhu: '', saturasi: '', sistolik: '', diastolik: '', nadi: '', berat: '', override: '', editing: true });
    showToast(`Data ${emp.nama_lengkap} dihapus`, 'bg-slate-700');
  };

  // Bulk classification
  const bulkTargets = useMemo(() => {
    const unsavedVisible = visibleEmployees.filter((e) => !logsByEmp[e.id]);
    if (selectedIds.length > 0) {
      return unsavedVisible.filter((e) => selectedIds.includes(e.id));
    }
    return unsavedVisible;
  }, [visibleEmployees, logsByEmp, selectedIds]);

  const bulkSplit = useMemo(() => {
    const filled: Array<{ emp: Employee; payload: any }> = [];
    const empty: Employee[] = [];
    const partial: Employee[] = [];

    for (const emp of bulkTargets) {
      const d = drafts[emp.id];
      if (!d) continue;
      if (d.kehadiran !== 'Hadir') {
        filled.push({
          emp,
          payload: {
            employee_id: emp.id, tanggal, shift, grup,
            status_kehadiran: d.kehadiran,
            suhu_badan: 0, saturasi: 0, sistolik: 0, diastolik: 0, map_score: 0, nadi: 0, berat_badan: 0,
            status_sistem: null, status_final: null, eval_detail: null,
          },
        });
        continue;
      }
      const vals = [d.suhu, d.saturasi, d.sistolik, d.diastolik, d.nadi, d.berat].map((v) => v.trim());
      if (vals.every((v) => v === '')) {
        empty.push(emp);
      } else if (vals.every((v) => v !== '') && Number(d.suhu) > 0 && Number(d.sistolik) > 0 && Number(d.diastolik) > 0) {
        const evalRes = evaluateFitToWork(Number(d.suhu), Number(d.saturasi), Number(d.sistolik), Number(d.diastolik), Number(d.nadi), setting);
        filled.push({
          emp,
          payload: {
            employee_id: emp.id, tanggal, shift, grup,
            status_kehadiran: 'Hadir',
            suhu_badan: Number(d.suhu), saturasi: Number(d.saturasi), sistolik: Number(d.sistolik),
            diastolik: Number(d.diastolik), map_score: evalRes.map_score, nadi: Number(d.nadi), berat_badan: Number(d.berat),
            status_sistem: evalRes.status_final, status_final: evalRes.status_final,
            eval_detail: { reasons: evalRes.reasons, recommendations: evalRes.recommendations },
          },
        });
      } else {
        partial.push(emp);
      }
    }
    return { filled, empty, partial };
  }, [bulkTargets, drafts, tanggal, shift, grup, setting]);

  const runBulkSaveFilled = async () => {
    if (bulkSplit.filled.length === 0) return;
    setBulkSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    const payloads = bulkSplit.filled.map((x) => ({ ...x.payload, petugas_id: user?.id ?? null }));
    const { data, error } = await supabase.from('fit_to_work_logs').insert(payloads).select();
    setBulkSaving(false);
    if (error) { alert(error.message); return; }
    setBulkOpen(false);
    await recordAuditLog(supabase, {
      action: 'bulk_saved',
      source: 'daily_bulk',
      tanggal, shift, grup,
      new_values: { jumlah: data?.length || payloads.length },
      note: `Simpan massal ${data?.length || payloads.length} baris pemeriksaan FTW Group ${grup} Shift ${shift}`,
    });
    showToast(`Berhasil menyimpan ${data?.length || payloads.length} data sekaligus!`, 'bg-emerald-600');
    loadData();
  };

  const runBulkMarkNonHadir = async () => {
    if (bulkSplit.empty.length === 0) return;
    setBulkSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    const payloads = bulkSplit.empty.map((emp) => ({
      employee_id: emp.id, petugas_id: user?.id ?? null, tanggal, shift, grup,
      status_kehadiran: bulkNonHadirStatus,
      suhu_badan: 0, saturasi: 0, sistolik: 0, diastolik: 0, map_score: 0, nadi: 0, berat_badan: 0,
      status_sistem: null, status_final: null, eval_detail: null,
    }));
    const { data, error } = await supabase.from('fit_to_work_logs').insert(payloads).select();
    setBulkSaving(false);
    if (error) { alert(error.message); return; }
    setBulkOpen(false);
    await recordAuditLog(supabase, {
      action: 'bulk_saved',
      source: 'daily_bulk',
      tanggal, shift, grup,
      new_values: { status_kehadiran: bulkNonHadirStatus, jumlah: data?.length || payloads.length },
      note: `Tandai massal ${data?.length || payloads.length} personel sebagai ${bulkNonHadirStatus} (Group ${grup} Shift ${shift})`,
    });
    showToast(`Menandai ${data?.length || payloads.length} baris sebagai ${bulkNonHadirStatus}!`, 'bg-navy-800');
    loadData();
  };

  const handleExportDailyExcel = () => {
    const rows = employees.map((emp, idx) => {
      const l = logsByEmp[emp.id];
      return {
        No: idx + 1,
        NIP: emp.nipp_nrp || '-',
        Nama: emp.nama_lengkap,
        Jabatan: emp.jabatan,
        Group: emp.group_regu,
        Kehadiran: l?.status_kehadiran || 'Belum Cek',
        Suhu: l?.suhu_badan || '-',
        SpO2: l?.saturasi || '-',
        Tensi: l?.sistolik ? `${l.sistolik}/${l.diastolik}` : '-',
        Nadi: l?.nadi || '-',
        Berat: l?.berat_badan || '-',
        Status_Final: l?.status_final || '-',
      };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), `Shift_${shift}`);
    XLSX.writeFile(wb, `Log_Harian_FTW_${tanggal}_Group_${grup}_Shift_${shift}.xlsx`);
  };

  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImportScanning(true);
    setImportDoneCount(null);
    const parsed = await parseFtwExcelFiles(Array.from(files), allActiveEmployees, {
      tanggal,
      shift: (shift as 'I' | 'II' | 'III') || 'I',
      grup,
    });
    setImportPreview(parsed);
    setImportScanning(false);
  };

  const executeImport = async () => {
    if (!importPreview || importPreview.validRows.length === 0) return;
    setImporting(true);
    const { data: { user } } = await supabase.auth.getUser();

    let saved = 0;
    for (const row of importPreview.validRows) {
      const isHadir = row.status_kehadiran === 'Hadir';
      const evalRes = isHadir
        ? evaluateFitToWork(row.suhu_badan, row.saturasi, row.sistolik, row.diastolik, row.nadi, setting)
        : null;

      const { data: existing } = await supabase
        .from('fit_to_work_logs')
        .select('id')
        .eq('employee_id', row.employee_id)
        .eq('tanggal', row.tanggal)
        .eq('shift', row.shift)
        .maybeSingle();

      const payload = {
        employee_id: row.employee_id,
        petugas_id: user?.id ?? null,
        tanggal: row.tanggal,
        shift: row.shift,
        grup: row.grup,
        status_kehadiran: row.status_kehadiran,
        suhu_badan: isHadir ? row.suhu_badan : 0,
        saturasi: isHadir ? row.saturasi : 0,
        sistolik: isHadir ? row.sistolik : 0,
        diastolik: isHadir ? row.diastolik : 0,
        map_score: evalRes ? evalRes.map_score : 0,
        nadi: isHadir ? row.nadi : 0,
        berat_badan: isHadir ? row.berat_badan : 0,
        status_sistem: evalRes ? evalRes.status_final : null,
        status_final: evalRes ? evalRes.status_final : null,
        eval_detail: evalRes ? { reasons: evalRes.reasons, recommendations: evalRes.recommendations } : null,
        catatan_petugas: row.catatan_petugas,
      };

      const res = existing
        ? await supabase.from('fit_to_work_logs').update(payload).eq('id', existing.id)
        : await supabase.from('fit_to_work_logs').insert(payload);

      if (!res.error) saved++;
    }

    await recordAuditLog(supabase, {
      action: 'imported',
      source: 'excel_import',
      tanggal, shift, grup,
      new_values: { saved, total_valid: importPreview.validRows.length },
      note: `Import Excel FTW: ${saved} baris berhasil disimpan`,
    });
    setImporting(false);
    setImportDoneCount(saved);
    loadData();
  };

  const openDetailForLog = (emp: Employee, log: FitToWorkLog) => {
    const evalRes = evaluateFitToWork(Number(log.suhu_badan), Number(log.saturasi), Number(log.sistolik), Number(log.diastolik), Number(log.nadi), setting);
    setDetailModal({
      nama: emp.nama_lengkap,
      status_final: (log.status_final || evalRes.status_final) as 'Hijau' | 'Kuning' | 'Merah',
      sistolik: log.sistolik, diastolik: log.diastolik, suhu_badan: log.suhu_badan, saturasi: log.saturasi, nadi: log.nadi,
      reasons: log.eval_detail?.reasons?.length ? log.eval_detail.reasons : evalRes.reasons,
      recommendations: log.eval_detail?.recommendations?.length ? log.eval_detail.recommendations : evalRes.recommendations,
    });
  };

  const unsavedVisibleIds = visibleEmployees.filter((e) => !logsByEmp[e.id]).map((e) => e.id);

  return (
    <div>
      {/* Panel Filter */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Panel Filter Pemeriksaan Harian Pos K3
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { setTanggal(todayYmd()); setShift('I'); setGrup('A'); setFilter('all'); }} className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100">
              Reset Filter
            </button>
            <button type="button" onClick={handleExportDailyExcel} className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer inline-flex items-center justify-center gap-1.5">
              <DownloadIcon className="w-3.5 h-3.5 shrink-0" /><span>Export Lembar Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white shadow-xs cursor-pointer"
            >
              Import Excel Lama
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Tanggal Pemeriksaan</label>
            <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Shift Kerja</label>
            <select value={shift} onChange={(e) => setShift(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm">
              {SHIFTS.map((s) => <option key={s} value={s}>Shift {s}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Group Regu</label>
            <select value={grup} onChange={(e) => setGrup(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm">
              {GROUPS.map((g) => <option key={g} value={g}>{['A', 'B', 'C', 'D'].includes(g) ? `Group ${g}` : g}</option>)}
            </select>
          </div>
          <div>
            <button type="button" onClick={loadData} className="bg-navy-800 hover:bg-navy-900 text-white font-semibold py-2 px-4 rounded-xl text-xs cursor-pointer inline-flex items-center justify-center gap-1.5">
              <RefreshIcon className="w-3.5 h-3.5 shrink-0" /><span>{loading ? 'Memuat...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {schedules.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 font-semibold">Data tersimpan di tanggal ini:</span>
            {schedules.map((sch) => {
              const active = sch.shift === shift && sch.grup === grup;
              return (
                <button
                  key={`${sch.shift}-${sch.grup}`}
                  type="button"
                  onClick={() => { setShift(sch.shift); setGrup(sch.grup); }}
                  className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${active ? 'bg-navy-800 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'}`}
                >
                  Shift {sch.shift} • Group {sch.grup} ({sch.total} org)
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 8 Kartu KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[
          { key: 'all', label: `Total Personel Group ${grup}`, val: summary.total, border: 'border-l-[#003B73]', sub: 'Klik tampilkan semua personel →', subCls: 'text-slate-400' },
          { key: 'sudah_cek', label: 'Sudah Tercatat', val: summary.sudah_cek, border: 'border-l-sky-500', sub: 'Lihat daftar sudah tercatat →', subCls: 'text-sky-600' },
          { key: 'belum_cek', label: 'Belum Diperiksa', val: summary.belum_cek, border: 'border-l-slate-400', sub: 'Lihat daftar yang belum cek →', subCls: 'text-slate-500' },
          { key: 'tidak_cek', label: 'Status Tidak Cek', val: summary.tidak_cek, border: 'border-l-slate-600', sub: 'Lihat personel tidak cek →', subCls: 'text-slate-600' },
          { key: 'tidak_hadir', label: 'Tidak Hadir (S/I/C/D)', val: summary.tidak_hadir, border: 'border-l-indigo-500', sub: 'Sakit, Izin, Cuti, atau Dinas →', subCls: 'text-indigo-600' },
          { key: 'Hijau', label: 'Status Hijau (Fit to Work)', val: summary.hijau, border: 'border-l-emerald-500', sub: 'Lihat personel siap kerja →', subCls: 'text-emerald-600' },
          { key: 'Kuning', label: 'Status Observasi', val: summary.kuning, border: 'border-l-amber-500', sub: 'Lihat personel perlu observasi →', subCls: 'text-amber-600' },
          { key: 'Merah', label: 'Status Unfit', val: summary.merah, border: 'border-l-rose-600', sub: 'Lihat personel Unfit →', subCls: 'text-rose-600' },
        ].map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setFilter(c.key as FilterType)}
            className={`text-left bg-white rounded-xl p-4 border border-slate-200 border-l-4 ${c.border} shadow-xs hover:shadow-md transition ${filter === c.key ? 'ring-2 ring-[#003B73]/25' : ''}`}
          >
            <p className="text-xs font-semibold text-slate-500">{c.label}</p>
            <p className="text-2xl font-extrabold text-navy-900 mt-1">{c.val} Orang</p>
            <p className={`text-[11px] font-medium mt-1 ${c.subCls}`}>{c.sub}</p>
          </button>
        ))}
      </div>

      {/* Tabel Lembar Kerja */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-navy-900 text-sm">Lembar Pemeriksaan — Group {grup} (Shift {shift})</h2>
            <p className="text-xs text-slate-500 mt-0.5">Tanggal: <strong>{tanggal}</strong> • Tekan <strong>Enter</strong> atau klik <strong>✓</strong> untuk menyimpan.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama, jabatan, goldar..." className="h-9 rounded-xl border border-slate-300 bg-white px-3.5 text-xs w-56" />
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold border border-emerald-200 bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white transition cursor-pointer"
            >
              ✓ {selectedIds.length > 0 ? `Aksi Massal (${selectedIds.length})` : 'Centang Semua'}
            </button>
            <button type="button" onClick={() => setRefOpen(true)} className="h-9 px-3 rounded-xl text-xs font-semibold border border-sky-200 bg-sky-50 text-sky-800 cursor-pointer">
              ⓘ Referensi
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b">
              <tr>
                <th className="px-3 py-3.5 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={unsavedVisibleIds.length > 0 && unsavedVisibleIds.every((id) => selectedIds.includes(id))}
                    onChange={(e) => setSelectedIds(e.target.checked ? unsavedVisibleIds : [])}
                    className="w-4 h-4 rounded border-slate-300"
                  />
                </th>
                <th className="px-3 py-3.5 w-10 text-center">No</th>
                <th className="px-3 py-3.5 min-w-[180px]">Nama & Jabatan</th>
                <th className="px-2 py-3.5 text-center w-16">Goldar</th>
                <th className="px-2 py-3.5 text-center w-28">Kehadiran</th>
                <th className="px-2 py-3.5 text-center w-20">Suhu</th>
                <th className="px-2 py-3.5 text-center w-16">SpO₂</th>
                <th className="px-2 py-3.5 text-center w-32">Tensi</th>
                <th className="px-2 py-3.5 text-center w-16">Nadi</th>
                <th className="px-2 py-3.5 text-center w-20">Berat</th>
                <th className="px-3 py-3.5 min-w-[140px] text-center">Status</th>
                <th className="px-3 py-3.5 text-center w-24">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleEmployees.map((emp, idx) => {
                const log = logsByEmp[emp.id];
                const d = drafts[emp.id];
                if (!d) return null;
                const disabledVital = !d.editing || d.kehadiran !== 'Hadir';
                return (
                  <tr key={emp.id} className="hover:bg-slate-50/80">
                    <td className="px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        disabled={Boolean(log)}
                        checked={selectedIds.includes(emp.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) => (e.target.checked ? [...prev, emp.id] : prev.filter((x) => x !== emp.id)))
                        }
                        className="w-4 h-4 rounded border-slate-300 disabled:opacity-30"
                      />
                    </td>
                    <td className="px-3 py-3 text-center text-slate-400 text-xs">{idx + 1}</td>
                    <td className="px-3 py-3">
                      <div className="font-bold text-slate-800 text-xs">{emp.nama_lengkap}</div>
                      <div className="text-[11px] text-slate-500">{emp.jabatan}</div>
                    </td>
                    <td className="px-2 py-3 text-center"><span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-xs font-bold">{emp.golongan_darah || '-'}</span></td>
                    <td className="px-2 py-3 text-center">
                      <select disabled={!d.editing} value={d.kehadiran} onChange={(e) => updateDraft(emp.id, { kehadiran: e.target.value })} className="w-28 rounded-lg border px-2 py-1.5 text-xs font-semibold bg-white disabled:bg-slate-100">
                        {KEHADIRAN_OPTS.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-3 text-center"><input type="number" step="0.1" disabled={disabledVital} value={d.suhu} onChange={(e) => updateDraft(emp.id, { suhu: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && handleSaveRow(emp)} placeholder="36.5" className="w-16 text-center rounded-lg border px-1.5 py-1.5 text-xs bg-white disabled:bg-slate-100" /></td>
                    <td className="px-2 py-3 text-center"><input type="number" disabled={disabledVital} value={d.saturasi} onChange={(e) => updateDraft(emp.id, { saturasi: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && handleSaveRow(emp)} placeholder="98" className="w-14 text-center rounded-lg border px-1.5 py-1.5 text-xs bg-white disabled:bg-slate-100" /></td>
                    <td className="px-2 py-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <input type="number" disabled={disabledVital} value={d.sistolik} onChange={(e) => updateDraft(emp.id, { sistolik: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && handleSaveRow(emp)} placeholder="120" className="w-12 text-center rounded-lg border px-1 py-1.5 text-xs bg-white disabled:bg-slate-100" />
                        <span>/</span>
                        <input type="number" disabled={disabledVital} value={d.diastolik} onChange={(e) => updateDraft(emp.id, { diastolik: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && handleSaveRow(emp)} placeholder="80" className="w-12 text-center rounded-lg border px-1 py-1.5 text-xs bg-white disabled:bg-slate-100" />
                      </div>
                    </td>
                    <td className="px-2 py-3 text-center"><input type="number" disabled={disabledVital} value={d.nadi} onChange={(e) => updateDraft(emp.id, { nadi: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && handleSaveRow(emp)} placeholder="80" className="w-14 text-center rounded-lg border px-1.5 py-1.5 text-xs bg-white disabled:bg-slate-100" /></td>
                    <td className="px-2 py-3 text-center"><input type="number" step="0.1" disabled={disabledVital} value={d.berat} onChange={(e) => updateDraft(emp.id, { berat: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && handleSaveRow(emp)} placeholder="65" className="w-16 text-center rounded-lg border px-1.5 py-1.5 text-xs bg-white disabled:bg-slate-100" /></td>
                    <td className="px-3 py-3 text-center">
                      {!log ? (
                        <span className="px-3 py-1 rounded-full text-[11px] bg-slate-100 text-slate-500">Belum Cek</span>
                      ) : (log.status_kehadiran || 'Hadir') !== 'Hadir' ? (
                        <span className={`px-3 py-1 rounded-full text-[11px] font-bold ${log.status_kehadiran === "Tidak Cek" ? "bg-slate-200 text-slate-700" : "bg-indigo-100 text-indigo-800"}`}>{log.status_kehadiran}</span>
                      ) : (
                        <div className="space-y-1">
                          <button type="button" onClick={() => openDetailForLog(emp, log)} className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${log.status_final === 'Hijau' ? 'bg-emerald-100 text-emerald-800' : log.status_final === 'Kuning' ? 'bg-amber-100 text-amber-800' : 'bg-rose-600 text-white'}`}>
                            {log.status_final === 'Hijau' ? 'Fit' : log.status_final === 'Kuning' ? 'Observasi' : 'Unfit'} ⓘ
                          </button>
                          {d.editing && (
                            <select value={d.override} onChange={(e) => updateDraft(emp.id, { override: e.target.value })} className="w-full rounded border text-[10px] py-0.5 bg-white">
                              <option value="">Override: Otomatis</option>
                              <option value="Hijau">Fit</option>
                              <option value="Kuning">Observasi</option>
                              <option value="Merah">Unfit</option>
                            </select>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {d.editing ? (
                        <div className="flex justify-center gap-1">
                          <button type="button" disabled={savingId === emp.id} onClick={() => handleSaveRow(emp)} className="w-8 h-8 rounded-lg bg-emerald-600 text-white font-bold text-xs">✓</button>
                          {log && <button type="button" onClick={() => updateDraft(emp.id, { editing: false })} className="w-8 h-8 rounded-lg bg-slate-200 text-slate-700 font-bold text-xs">×</button>}
                        </div>
                      ) : (
                        <div className="flex justify-center gap-1">
                          <button type="button" onClick={() => updateDraft(emp.id, { editing: true })} className="px-2 py-1 rounded-lg bg-amber-100 text-amber-800 text-xs font-semibold">Edit</button>
                          <button type="button" onClick={() => handleDeleteRow(emp)} className="px-2 py-1 rounded-lg bg-rose-100 text-rose-700 text-xs font-semibold">Hapus</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Aksi Massal */}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b flex justify-between items-center">
              <div>
                <h3 className="text-sm font-bold text-navy-900">Aksi Massal Pemeriksaan FTW</h3>
                <p className="text-xs text-slate-500">Cakupan: {bulkTargets.length} baris belum tersimpan</p>
              </div>
              <button type="button" onClick={() => setBulkOpen(false)} className="text-xl text-slate-400">×</button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              {bulkSplit.partial.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900">
                  {bulkSplit.partial.length} baris terisi sebagian dan akan dilewati otomatis.
                </div>
              )}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
                <p className="font-bold text-emerald-900">1. Simpan Baris yang Sudah Terisi ({bulkSplit.filled.length})</p>
                <button type="button" disabled={bulkSaving || bulkSplit.filled.length === 0} onClick={runBulkSaveFilled} className="w-full py-2 rounded-xl font-bold bg-emerald-600 disabled:bg-slate-300 text-white">
                  Simpan {bulkSplit.filled.length} Baris Terisi
                </button>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                <p className="font-bold text-slate-800">2. Tandai Baris Kosong ({bulkSplit.empty.length})</p>
                <div className="flex gap-2">
                  <select value={bulkNonHadirStatus} onChange={(e) => setBulkNonHadirStatus(e.target.value)} className="flex-1 rounded-xl border bg-white px-3 py-2 font-semibold">
                    {['Tidak Cek', 'Sakit', 'Izin', 'Cuti', 'Dinas'].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <button type="button" disabled={bulkSaving || bulkSplit.empty.length === 0} onClick={runBulkMarkNonHadir} className="px-4 py-2 rounded-xl font-bold bg-navy-800 disabled:bg-slate-300 text-white">
                    Tandai & Simpan
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <FtwImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={loadData}
        onJumpToMeta={(m) => { setTanggal(m.tanggal); setShift(m.shift); setGrup(m.grup); }}
        employees={allActiveEmployees}
        setting={setting}
        defaults={{ tanggal, shift: (shift as "I" | "II" | "III") || "I", grup }}
      />

      {toast && <div className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-white text-xs font-semibold ${toast.bg}`}>{toast.text}</div>}

      {detailModal && (
        <div onClick={(e) => e.target === e.currentTarget && setDetailModal(null)} className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden">
            <div className={`px-5 py-4 text-white flex justify-between items-start ${detailModal.status_final === 'Kuning' ? 'bg-amber-500' : 'bg-rose-600'}`}>
              <div>
                <h3 className="font-bold text-base">{detailModal.nama} — {detailModal.status_final.toUpperCase()}</h3>
                <p className="text-xs opacity-90">Tensi: {detailModal.sistolik}/{detailModal.diastolik} • Suhu: {detailModal.suhu_badan}°C • SpO₂: {detailModal.saturasi}% • Nadi: {detailModal.nadi}</p>
              </div>
              <button type="button" onClick={() => setDetailModal(null)} className="text-xl text-white">×</button>
            </div>
            <div className="p-5 space-y-3 text-xs max-h-[70vh] overflow-y-auto">
              {detailModal.reasons.map((r, i) => <div key={i} className="px-3 py-2 rounded-lg border bg-slate-50 font-medium">{r}</div>)}
              {detailModal.recommendations.map((rec, i) => (
                <div key={i} className="border rounded-xl p-3 bg-slate-50">
                  <div className="font-bold text-navy-900 mb-1">{rec.judul}</div>
                  <div><strong>Karyawan:</strong> {rec.rekomendasi_karyawan}</div>
                  <div><strong>Petugas:</strong> {rec.rekomendasi_petugas}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <FtwReferenceModal open={refOpen} onClose={() => setRefOpen(false)} setting={setting} />
    </div>
  );
}
