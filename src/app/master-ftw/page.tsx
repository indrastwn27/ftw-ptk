'use client';

import Link from 'next/link';
import { DownloadIcon } from '@/components/UiIcons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { DEFAULT_FTW_SETTING, Employee, FitToWorkLog, FtwSetting } from '@/lib/types';
import { evaluateFitToWork } from '@/lib/evaluator';
import { printMasterFtwDailyPdf } from '@/lib/print-pdf';
import { recordAuditLog } from '@/lib/audit';

const GROUPS = ['A', 'B', 'C', 'D', 'Non Shift', 'Billing'];
const BULAN_NAMES = [
  '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const HARI_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const NON_HADIR_BADGE: Record<string, string> = {
  'Tidak Cek': 'bg-slate-200 text-slate-700',
  Sakit: 'bg-rose-100 text-rose-800',
  Izin: 'bg-amber-100 text-amber-800',
  Cuti: 'bg-sky-100 text-sky-800',
  Dinas: 'bg-indigo-100 text-indigo-800',
};

const fmtKehadiran = (v?: string | null) =>
  !v || v === 'Hadir' ? 'Hadir' : v === 'Tidak Cek' ? 'Tidak Diperiksa' : v;

export default function MasterFtwPage() {
  const supabase = useMemo(() => createClient(), []);
  const currentYear = new Date().getFullYear();

  const [tahun, setTahun] = useState<number>(currentYear);
  const [selectedGrup, setSelectedGrup] = useState<string | null>(null);
  const [selectedBulan, setSelectedBulan] = useState<number | null>(null);
  const [selectedHari, setSelectedHari] = useState<number | null>(null);
  const [shiftFilter, setShiftFilter] = useState<string>('all');
  const [searchLog, setSearchLog] = useState('');

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<FitToWorkLog[]>([]);
  const [setting, setSetting] = useState<FtwSetting>(DEFAULT_FTW_SETTING);
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [editLog, setEditLog] = useState<FitToWorkLog | null>(null);
  const [editForm, setEditForm] = useState({
    shift: 'I', status_kehadiran: 'Hadir', suhu_badan: '', saturasi: '',
    sistolik: '', diastolik: '', nadi: '', berat_badan: '', catatan_petugas: '',
  });

  const [sigOpen, setSigOpen] = useState(false);
  const [sigJabatan, setSigJabatan] = useState('Petugas HSSE / Pos K3');
  const [sigNipp, setSigNipp] = useState('');
  const [sigPreview, setSigPreview] = useState<string | null>(null);
  const [sigSaving, setSigSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [{ data: { user } }, empRes, setRes] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from('employees').select('*').order('nama_lengkap'),
      supabase.from('ftw_settings').select('*').limit(1).maybeSingle(),
    ]);

    if (user) {
      const { data: prof } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (prof) {
        setProfile(prof);
        setSigJabatan(prof.jabatan || 'Petugas HSSE / Pos K3');
        setSigNipp(prof.nipp_petugas || '');
        setSigPreview(prof.signature_base64 || null);
      }
    }

    const empList = (empRes.data || []) as Employee[];
    setEmployees(empList);
    if (setRes.data) setSetting(setRes.data as FtwSetting);

    const empMap = new Map<number, Employee>();
    empList.forEach((e) => empMap.set(e.id, e));

    const allLogs: FitToWorkLog[] = [];
    let from = 0;
    while (true) {
      const { data } = await supabase
        .from('fit_to_work_logs')
        .select('*')
        .gte('tanggal', `${tahun}-01-01`)
        .lte('tanggal', `${tahun}-12-31`)
        .order('tanggal', { ascending: true })
        .range(from, from + 999);
      if (!data || data.length === 0) break;
      for (const r of data) {
        allLogs.push({ ...(r as FitToWorkLog), employee: empMap.get(r.employee_id) });
      }
      if (data.length < 1000) break;
      from += 1000;
    }
    setLogs(allLogs);
    setLoading(false);
  }, [supabase, tahun]);

  useEffect(() => { loadData(); }, [loadData]);

  const getLogGroup = (l: FitToWorkLog) => l.grup || l.employee?.group_regu || '';

  const groupCards = useMemo(() => {
    return GROUPS.map((g) => {
      const gLogs = logs.filter((l) => getLogGroup(l) === g);
      const days = new Set(gLogs.map((l) => l.tanggal.slice(0, 10))).size;
      return {
        grup: g,
        total_emp: employees.filter((e) => e.group_regu === g).length,
        total_logs: gLogs.length,
        total_days: days,
        fit: gLogs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Hijau').length,
        observasi: gLogs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Kuning').length,
        unfit: gLogs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Merah').length,
        tidak_cek: gLogs.filter((l) => l.status_kehadiran === 'Tidak Cek').length,
      };
    });
  }, [logs, employees]);

  const groupLogs = useMemo(
    () => (selectedGrup ? logs.filter((l) => getLogGroup(l) === selectedGrup) : []),
    [logs, selectedGrup]
  );

  const monthCards = useMemo(() => {
    return Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const prefix = `${tahun}-${String(m).padStart(2, '0')}`;
      const items = groupLogs.filter((l) => l.tanggal.startsWith(prefix));
      const days = new Set(items.map((l) => l.tanggal.slice(0, 10))).size;
      return {
        bulan: m,
        nama: BULAN_NAMES[m],
        total_logs: items.length,
        total_days: days,
        fit: items.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Hijau').length,
        observasi: items.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Kuning').length,
        unfit: items.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Merah').length,
        tidak_cek: items.filter((l) => l.status_kehadiran === 'Tidak Cek').length,
      };
    });
  }, [groupLogs, tahun]);

  const dayCards = useMemo(() => {
    if (!selectedBulan) return [];
    const daysInMonth = new Date(tahun, selectedBulan, 0).getDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      const d = i + 1;
      const ymd = `${tahun}-${String(selectedBulan).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const items = groupLogs.filter((l) => l.tanggal.slice(0, 10) === ymd);
      const dt = new Date(tahun, selectedBulan - 1, d);
      const shifts = Array.from(new Set(items.map((l) => l.shift).filter(Boolean))).sort();
      return {
        hari: d, ymd, nama_hari: HARI_NAMES[dt.getDay()], total_logs: items.length, shifts,
        fit: items.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Hijau').length,
        observasi: items.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Kuning').length,
        unfit: items.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Merah').length,
        tidak_cek: items.filter((l) => l.status_kehadiran === 'Tidak Cek').length,
      };
    });
  }, [groupLogs, tahun, selectedBulan]);

  const selectedYmd = selectedBulan && selectedHari
    ? `${tahun}-${String(selectedBulan).padStart(2, '0')}-${String(selectedHari).padStart(2, '0')}`
    : '';

  const detailLogs = useMemo(() => {
    if (!selectedYmd) return [];
    return groupLogs
      .filter((l) => l.tanggal.slice(0, 10) === selectedYmd)
      .filter((l) => shiftFilter === 'all' || l.shift === shiftFilter)
      .sort((a, b) => (a.employee?.nama_lengkap || '').localeCompare(b.employee?.nama_lengkap || ''));
  }, [groupLogs, selectedYmd, shiftFilter]);

  const visibleDetailLogs = useMemo(() => {
    const kw = searchLog.trim().toLowerCase();
    if (!kw) return detailLogs;
    return detailLogs.filter((l) =>
      `${l.employee?.nama_lengkap || ''} ${l.employee?.nipp_nrp || ''} ${l.employee?.jabatan || ''}`
        .toLowerCase()
        .includes(kw)
    );
  }, [detailLogs, searchLog]);

  const detailSummary = useMemo(() => {
    const total = detailLogs.length;
    const fit = detailLogs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Hijau').length;
    const observasi = detailLogs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Kuning').length;
    const unfit = detailLogs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Merah').length;
    const tidak_cek = detailLogs.filter((l) => l.status_kehadiran === 'Tidak Cek').length;
    const tidak_hadir = detailLogs.filter(
      (l) => l.status_kehadiran && !['Hadir', 'Tidak Cek'].includes(l.status_kehadiran)
    ).length;
    return { total, fit, observasi, unfit, tidak_cek, tidak_hadir };
  }, [detailLogs]);

  const handleDeleteDay = async (ymd: string) => {
    if (!selectedGrup || !confirm(`Hapus semua data pemeriksaan Group ${selectedGrup} pada tanggal ${ymd}? Tindakan ini tidak bisa dibatalkan.`)) return;
    const ids = groupLogs.filter((l) => l.tanggal.slice(0, 10) === ymd).map((l) => l.id);
    if (ids.length) {
      await recordAuditLog(supabase, {
        action: 'deleted',
        source: 'master_ftw',
        tanggal: ymd,
        grup: selectedGrup,
        old_values: { jumlah_log_dihapus: ids.length, tanggal: ymd, grup: selectedGrup },
        note: `Hapus seluruh ${ids.length} log Group ${selectedGrup} pada tanggal ${ymd}`,
      });
      await supabase.from('fit_to_work_logs').delete().in('id', ids);
    }
    loadData();
  };

  const openEdit = (l: FitToWorkLog) => {
    setEditLog(l);
    setEditForm({
      shift: l.shift, status_kehadiran: l.status_kehadiran || 'Hadir',
      suhu_badan: String(l.suhu_badan || ''), saturasi: String(l.saturasi || ''),
      sistolik: String(l.sistolik || ''), diastolik: String(l.diastolik || ''),
      nadi: String(l.nadi || ''), berat_badan: String(l.berat_badan || ''),
      catatan_petugas: l.catatan_petugas || l.catatan || '',
    });
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editLog) return;
    const isHadir = editForm.status_kehadiran === 'Hadir';
    let payload: any;
    if (!isHadir) {
      payload = {
        shift: editForm.shift, status_kehadiran: editForm.status_kehadiran,
        suhu_badan: 0, saturasi: 0, sistolik: 0, diastolik: 0, map_score: 0, nadi: 0, berat_badan: 0,
        status_final: null, catatan_petugas: editForm.catatan_petugas || null,
      };
    } else {
      const ev = evaluateFitToWork(
        Number(editForm.suhu_badan), Number(editForm.saturasi),
        Number(editForm.sistolik), Number(editForm.diastolik), Number(editForm.nadi), setting
      );
      payload = {
        shift: editForm.shift, status_kehadiran: 'Hadir',
        suhu_badan: Number(editForm.suhu_badan), saturasi: Number(editForm.saturasi),
        sistolik: Number(editForm.sistolik), diastolik: Number(editForm.diastolik),
        map_score: ev.map_score, nadi: Number(editForm.nadi), berat_badan: Number(editForm.berat_badan),
        status_final: ev.status_final, catatan_petugas: editForm.catatan_petugas || null,
      };
    }
    await supabase.from('fit_to_work_logs').update(payload).eq('id', editLog.id);
    await supabase.from('ftw_audit_logs').insert({
      fit_to_work_log_id: editLog.id,
      employee_id: editLog.employee_id,
      user_id: profile?.id ?? null,
      action: 'updated',
      tanggal: editLog.tanggal.slice(0, 10),
      shift: payload.shift,
      grup: selectedGrup || editLog.grup,
      final_status: payload.status_final,
      old_values: editLog,
      new_values: payload,
      source: 'master_ftw',
      note: 'Perubahan data pemeriksaan melalui Master Data FTW',
    });
    setEditLog(null);
    loadData();
  };

  const handleDeleteLog = async (l: FitToWorkLog) => {
    if (!confirm(`Hapus log pemeriksaan ${l.employee?.nama_lengkap || ''}?`)) return;
    await supabase.from('ftw_audit_logs').insert({
      fit_to_work_log_id: null,
      employee_id: l.employee_id,
      user_id: profile?.id ?? null,
      action: 'deleted',
      tanggal: l.tanggal.slice(0, 10),
      shift: l.shift,
      grup: selectedGrup || l.grup,
      old_values: l,
      source: 'master_ftw',
      note: 'Penghapusan log melalui Master Data FTW',
    });
    await supabase.from('fit_to_work_logs').delete().eq('id', l.id);
    loadData();
  };

  const getCanvasPoint = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (c.width / r.width), y: (e.clientY - r.top) * (c.height / r.height) };
  };
  const onCanvasDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    const p = getCanvasPoint(e); ctx.beginPath(); ctx.moveTo(p.x, p.y);
  };
  const onCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const p = getCanvasPoint(e); ctx.lineTo(p.x, p.y); ctx.stroke(); hasStrokeRef.current = true;
  };
  const onCanvasUp = () => { drawingRef.current = false; };
  const clearCanvas = () => {
    const c = canvasRef.current;
    if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    hasStrokeRef.current = false;
  };
  const handleSigFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    clearCanvas();

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      try {
        setSigSaving(true);
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
        const page = await pdf.getPage(1);
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(2, 1000 / Math.max(baseViewport.width, 1));
        const viewport = page.getViewport({ scale });
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = Math.ceil(viewport.width);
        tempCanvas.height = Math.ceil(viewport.height);
        const ctx = tempCanvas.getContext('2d');
        if (!ctx) throw new Error('Kanvas browser tidak tersedia.');
        await page.render({ canvasContext: ctx, viewport, canvas: tempCanvas } as Parameters<typeof page.render>[0]).promise;
        setSigPreview(tempCanvas.toDataURL('image/png'));
      } catch (err) {
        alert(err instanceof Error ? `Gagal membaca PDF: ${err.message}` : 'Gagal membaca file PDF.');
      } finally {
        setSigSaving(false);
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => setSigPreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };
  const saveSignature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.id) return;
    setSigSaving(true);
    let finalBase64 = sigPreview;
    if (hasStrokeRef.current && canvasRef.current) finalBase64 = canvasRef.current.toDataURL('image/png');
    const { data: { session } } = await supabase.auth.getSession();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

    const res = await fetch('/api/profile/signature', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jabatan: sigJabatan,
        nipp_petugas: sigNipp,
        signature_base64: finalBase64,
      }),
    });
    const result = await res.json().catch(() => ({}));
    setSigSaving(false);
    if (!res.ok) { alert(result.error || 'Gagal menyimpan tanda tangan'); return; }
    setProfile({ ...profile, jabatan: sigJabatan, nipp_petugas: sigNipp, signature_base64: finalBase64 });
    setSigPreview(finalBase64);
    hasStrokeRef.current = false;
    setSigOpen(false);
  };

  const handlePrintPdf = () => {
    if (!selectedGrup || !selectedYmd) return;
    printMasterFtwDailyPdf({
      grup: selectedGrup, tanggal: selectedYmd, shiftFilter, logs: detailLogs,
      petugasNama: profile?.name || 'Petugas HSSE',
      petugasJabatan: profile?.jabatan || 'Petugas HSSE / Pos K3',
      petugasNipp: profile?.nipp_petugas || null,
      petugasTtdBase64: profile?.signature_base64 || null,
    });
  };

  return (
    <div>
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mb-1">
            <button type="button" onClick={() => { setSelectedGrup(null); setSelectedBulan(null); setSelectedHari(null); setSearchLog(''); }} className="hover:text-navy-900 font-semibold cursor-pointer">Master Data FTW</button>
            {selectedGrup && (<><span>/</span><button type="button" onClick={() => { setSelectedBulan(null); setSelectedHari(null); setSearchLog(''); }} className="hover:text-navy-900 font-semibold cursor-pointer">Group {selectedGrup}</button></>)}
            {selectedBulan && (<><span>/</span><button type="button" onClick={() => { setSelectedHari(null); setSearchLog(''); }} className="hover:text-navy-900 font-semibold cursor-pointer">{BULAN_NAMES[selectedBulan]} {tahun}</button></>)}
            {selectedHari && (<><span>/</span><span className="font-bold text-navy-900">{String(selectedHari).padStart(2, '0')} {BULAN_NAMES[selectedBulan!]} {tahun}</span></>)}
          </div>
          <h2 className="text-base font-bold text-navy-900">
            {!selectedGrup ? 'Langkah 1 dari 4 — Pilih Group Regu' : !selectedBulan ? `Pilih Bulan (Januari – Desember ${tahun})` : !selectedHari ? `Pilih Tanggal Pemeriksaan (1 – ${dayCards.length} ${BULAN_NAMES[selectedBulan]})` : `Log Pemeriksaan — Group ${selectedGrup} (${selectedYmd})`}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedGrup && !selectedBulan && (
            <button type="button" onClick={() => setSelectedGrup(null)} className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer">
              ← Ganti Group
            </button>
          )}
          {selectedBulan && !selectedHari && (
            <button type="button" onClick={() => setSelectedBulan(null)} className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer">
              ← Kembali ke Bulan
            </button>
          )}
          {selectedHari && (
            <>
              <button type="button" onClick={() => { setSelectedHari(null); setSearchLog(''); }} className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer">
                ← Kembali ke Tanggal
              </button>
              <Link href="/fit-to-work" className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition">
                + Tambah / Input Harian
              </Link>
              <button type="button" onClick={() => { hasStrokeRef.current = false; setSigOpen(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white shadow-xs transition cursor-pointer">
                ✍ Atur Tanda Tangan
              </button>
              <button type="button" onClick={handlePrintPdf} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition cursor-pointer">
                <DownloadIcon className="w-3.5 h-3.5 shrink-0" /><span>Unduh PDF</span>
              </button>
            </>
          )}
          <select value={tahun} onChange={(e) => { setTahun(Number(e.target.value)); setSelectedHari(null); }} className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-navy-900 focus:border-navy-800 focus:outline-none">
            {[currentYear + 1, currentYear, currentYear - 1, currentYear - 2].map((y) => <option key={y} value={y}>Tahun {y}</option>)}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">Memuat arsip Master Data FTW...</div>
      ) : !selectedGrup ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {groupCards.map((c) => (
            <button key={c.grup} type="button" onClick={() => setSelectedGrup(c.grup)} className="text-left group bg-white rounded-2xl border border-slate-200 hover:border-navy-800 shadow-xs hover:shadow-md p-5 transition cursor-pointer">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-block px-2.5 py-1 rounded-lg text-[11px] font-bold bg-navy-800/10 text-navy-900">Tahun {tahun}</span>
                  <h3 className="text-xl font-extrabold text-navy-900 mt-2 group-hover:text-blue-700 transition">Group {c.grup}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{c.total_emp} Personel terdaftar</p>
                </div>
                <div className="w-11 h-11 rounded-xl bg-slate-100 group-hover:bg-navy-800 group-hover:text-white text-navy-900 flex items-center justify-center font-extrabold text-sm transition">
                  {c.grup === 'Non Shift' ? 'NS' : c.grup.slice(0, 2).toUpperCase()}
                </div>
              </div>
              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-slate-50 px-3 py-2"><p className="text-[11px] text-slate-500">Hari Tercatat</p><p className="font-extrabold text-navy-900">{c.total_days} Hari</p></div>
                <div className="rounded-xl bg-slate-50 px-3 py-2"><p className="text-[11px] text-slate-500">Total Catatan</p><p className="font-extrabold text-navy-900">{c.total_logs} Log</p></div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Fit: {c.fit}</span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Obs: {c.observasi}</span>
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">Unfit: {c.unfit}</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">Tdk Diperiksa: {c.tidak_cek}</span>
              </div>
              <div className="mt-4 text-xs font-bold text-blue-700 group-hover:translate-x-1 transition inline-flex items-center gap-1">Buka Bulan Jan–Des →</div>
            </button>
          ))}
        </div>
      ) : !selectedBulan ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {monthCards.map((m) => {
            const hasData = m.total_logs > 0;
            return (
              <button key={m.bulan} type="button" onClick={() => setSelectedBulan(m.bulan)} className={`text-left group rounded-2xl border p-4 transition cursor-pointer ${hasData ? 'bg-white border-slate-200 hover:border-navy-800 shadow-xs hover:shadow-md' : 'bg-slate-50/80 border-slate-200/80 hover:border-slate-400'}`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className={`text-sm font-extrabold ${hasData ? 'text-navy-900 group-hover:text-blue-700' : 'text-slate-500'}`}>{m.nama}</h3>
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${hasData ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-500'}`}>
                    {m.total_days} Hari
                  </span>
                </div>
                <p className={`text-xs mt-2 ${hasData ? 'text-slate-600 font-semibold' : 'text-slate-400'}`}>
                  {hasData ? `${m.total_logs} catatan tersimpan` : 'Belum ada data pemeriksaan'}
                </p>
                {hasData && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap gap-1 text-[10px] font-bold">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700">Fit: {m.fit}</span>
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700">Obs: {m.observasi}</span>
                    <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700">Unfit: {m.unfit}</span>
                    {m.tidak_cek > 0 && <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700">TD: {m.tidak_cek}</span>}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ) : !selectedHari ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7 gap-3">
          {dayCards.map((d) => {
            const hasData = d.total_logs > 0;
            return (
              <div key={d.hari} className={`group rounded-2xl border p-3.5 transition flex flex-col justify-between min-h-[142px] ${hasData ? 'bg-white border-emerald-300 hover:border-navy-800 shadow-xs hover:shadow-md' : 'bg-rose-50/80 border-rose-200 hover:border-rose-400'}`}>
                <button type="button" onClick={() => setSelectedHari(d.hari)} className="text-left flex-1 cursor-pointer">
                  <div className="flex items-start justify-between gap-1">
                    <div>
                      <span className={`text-2xl font-extrabold leading-none ${hasData ? 'text-navy-900 group-hover:text-blue-700' : 'text-rose-600'}`}>{String(d.hari).padStart(2, '0')}</span>
                      <p className={`text-[11px] mt-1 font-semibold ${hasData ? 'text-slate-600' : 'text-rose-500'}`}>{d.nama_hari}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${hasData ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}`}>
                      {hasData ? `${d.total_logs} org` : 'Libur'}
                    </span>
                  </div>
                  {hasData ? (
                    <div className="mt-2.5 space-y-1.5">
                      {d.shifts.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {d.shifts.map((sh) => (
                            <span key={sh} className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-navy-800 text-white">Shift {sh}</span>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                        {d.fit > 0 && <span className="text-emerald-700">F:{d.fit}</span>}
                        {d.observasi > 0 && <span className="text-amber-600">O:{d.observasi}</span>}
                        {d.unfit > 0 && <span className="text-rose-600">U:{d.unfit}</span>}
                        {d.tidak_cek > 0 && <span className="text-slate-600">TD:{d.tidak_cek}</span>}
                      </div>
                    </div>
                  ) : (
                    <p className="text-[10px] font-semibold text-rose-600 mt-3">Hari Libur</p>
                  )}
                </button>
                {hasData && (
                  <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5">
                    <button type="button" onClick={() => setSelectedHari(d.hari)} title="Edit Data Tanggal" className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 transition cursor-pointer">
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                      </svg>
                    </button>
                    <button type="button" onClick={() => handleDeleteDay(d.ymd)} title="Hapus Semua Data Tanggal" className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 transition cursor-pointer">
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-500">Filter Shift:</span>
            {['all', 'I', 'II', 'III'].map((sh) => (
              <button key={sh} type="button" onClick={() => setShiftFilter(sh)} className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${shiftFilter === sh ? 'bg-navy-800 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'}`}>
                {sh === 'all' ? 'Semua Shift' : `Shift ${sh}`}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white rounded-xl p-3.5 border border-slate-200 border-l-4 border-l-[#003B73]">
              <p className="text-[11px] font-semibold text-slate-500">Total Log</p>
              <p className="text-xl font-extrabold text-navy-900 mt-0.5">{detailSummary.total}</p>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-slate-200 border-l-4 border-l-emerald-500">
              <p className="text-[11px] font-semibold text-slate-500">Fit</p>
              <p className="text-xl font-extrabold text-emerald-700 mt-0.5">{detailSummary.fit}</p>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-slate-200 border-l-4 border-l-amber-500">
              <p className="text-[11px] font-semibold text-slate-500">Observasi</p>
              <p className="text-xl font-extrabold text-amber-600 mt-0.5">{detailSummary.observasi}</p>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-slate-200 border-l-4 border-l-rose-600">
              <p className="text-[11px] font-semibold text-slate-500">Unfit</p>
              <p className="text-xl font-extrabold text-rose-600 mt-0.5">{detailSummary.unfit}</p>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-slate-200 border-l-4 border-l-slate-500">
              <p className="text-[11px] font-semibold text-slate-500">Tidak Diperiksa</p>
              <p className="text-xl font-extrabold text-slate-700 mt-0.5">{detailSummary.tidak_cek}</p>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-slate-200 border-l-4 border-l-indigo-500">
              <p className="text-[11px] font-semibold text-slate-500">Tidak Hadir</p>
              <p className="text-xl font-extrabold text-indigo-700 mt-0.5">{detailSummary.tidak_hadir}</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-navy-900">Daftar Log Pemeriksaan Personel</h3>
              <input
                type="text"
                value={searchLog}
                onChange={(e) => setSearchLog(e.target.value)}
                placeholder="Cari nama / jabatan..."
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs w-full sm:w-56 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 text-[11px] font-bold uppercase border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-3 text-center w-10">No</th>
                    <th className="px-3 py-3 min-w-[180px]">Nama &amp; Jabatan</th>
                    <th className="px-2 py-3 text-center">Goldar</th>
                    <th className="px-2 py-3 text-center">Shift</th>
                    <th className="px-2 py-3 text-center">Kehadiran</th>
                    <th className="px-2 py-3 text-center">Suhu (°C)</th>
                    <th className="px-2 py-3 text-center">SpO₂ (%)</th>
                    <th className="px-2 py-3 text-center">Tensi</th>
                    <th className="px-2 py-3 text-center">MAP</th>
                    <th className="px-2 py-3 text-center">Nadi</th>
                    <th className="px-2 py-3 text-center">BB (kg)</th>
                    <th className="px-3 py-3 text-center">Status</th>
                    <th className="px-3 py-3 text-center w-24">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleDetailLogs.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="px-4 py-12 text-center text-slate-500">
                        Belum ada log pemeriksaan untuk Group {selectedGrup} pada tanggal ini.
                        <div className="mt-3">
                          <Link href="/fit-to-work" className="inline-block px-4 py-2 rounded-xl text-xs font-bold bg-navy-800 hover:bg-navy-900 text-white">
                            Input Pemeriksaan Sekarang
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ) : visibleDetailLogs.map((l, idx) => {
                    const keh = l.status_kehadiran || 'Hadir';
                    const isHadir = keh === 'Hadir';
                    const note = l.catatan_petugas || l.catatan;
                    return (
                      <tr key={l.id} className="hover:bg-slate-50/80 transition">
                        <td className="px-3 py-3 text-center text-slate-400 font-semibold">{idx + 1}</td>
                        <td className="px-3 py-3">
                          <div className="font-bold text-slate-800">{l.employee?.nama_lengkap || '-'}</div>
                          <div className="text-[11px] text-slate-500">
                            {l.employee?.nipp_nrp && <><span className="font-mono">{l.employee.nipp_nrp}</span> • </>}
                            {l.employee?.jabatan || '-'}
                          </div>
                          {note && <div className="text-[10px] text-slate-400 italic mt-0.5">Catatan: {note}</div>}
                        </td>
                        <td className="px-2 py-3 text-center font-bold text-slate-600">{l.employee?.golongan_darah || '-'}</td>
                        <td className="px-2 py-3 text-center">
                          <span className="px-2 py-0.5 rounded bg-slate-100 font-bold text-navy-900">{l.shift}</span>
                        </td>
                        <td className="px-2 py-3 text-center font-semibold text-slate-700">{fmtKehadiran(keh)}</td>
                        <td className="px-2 py-3 text-center font-semibold">{isHadir && l.suhu_badan > 0 ? l.suhu_badan : '-'}</td>
                        <td className="px-2 py-3 text-center font-semibold">{isHadir && l.saturasi > 0 ? l.saturasi : '-'}</td>
                        <td className="px-2 py-3 text-center font-semibold">{isHadir && l.sistolik > 0 ? `${l.sistolik}/${l.diastolik}` : '-'}</td>
                        <td className="px-2 py-3 text-center text-slate-600">{isHadir && (l.map_score ?? 0) > 0 ? l.map_score : '-'}</td>
                        <td className="px-2 py-3 text-center font-semibold">{isHadir && l.nadi > 0 ? l.nadi : '-'}</td>
                        <td className="px-2 py-3 text-center font-semibold">{isHadir && l.berat_badan ? l.berat_badan : '-'}</td>
                        <td className="px-3 py-3 text-center">
                          {!isHadir ? (
                            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${NON_HADIR_BADGE[keh] || 'bg-slate-200 text-slate-700'}`}>
                              {fmtKehadiran(keh)}
                            </span>
                          ) : l.status_final === 'Hijau' ? (
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">Fit</span>
                          ) : l.status_final === 'Kuning' ? (
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">Observasi</span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-600 text-white">Unfit</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button type="button" onClick={() => openEdit(l)} title="Edit Pemeriksaan" className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 transition cursor-pointer">
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                              </svg>
                            </button>
                            <button type="button" onClick={() => handleDeleteLog(l)} title="Hapus Log" className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 transition cursor-pointer">
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {editLog && (
        <div onClick={(e) => e.target === e.currentTarget && setEditLog(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="flex items-start justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-navy-900">Edit Data Pemeriksaan FTW</h3>
                <p className="text-xs text-slate-500 mt-0.5">{editLog.employee?.nama_lengkap}</p>
              </div>
              <button type="button" onClick={() => setEditLog(null)} className="text-slate-400 hover:text-slate-600 text-xl font-bold leading-none cursor-pointer">×</button>
            </div>
            <form onSubmit={submitEdit} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Shift</label>
                  <select value={editForm.shift} onChange={(e) => setEditForm({ ...editForm, shift: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold">
                    {['I', 'II', 'III'].map((s) => <option key={s} value={s}>Shift {s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Kehadiran</label>
                  <select value={editForm.status_kehadiran} onChange={(e) => setEditForm({ ...editForm, status_kehadiran: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold">
                    {['Hadir', 'Tidak Cek', 'Sakit', 'Izin', 'Cuti', 'Dinas'].map((o) => <option key={o} value={o}>{o === 'Tidak Cek' ? 'Tidak Diperiksa' : o}</option>)}
                  </select>
                </div>
              </div>
              {editForm.status_kehadiran === 'Hadir' && (
                <div className="grid grid-cols-3 gap-3">
                  <div><label className="block font-semibold text-slate-600 mb-1">Suhu (°C)</label><input type="number" step="0.1" value={editForm.suhu_badan} onChange={(e) => setEditForm({ ...editForm, suhu_badan: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
                  <div><label className="block font-semibold text-slate-600 mb-1">SpO₂ (%)</label><input type="number" value={editForm.saturasi} onChange={(e) => setEditForm({ ...editForm, saturasi: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
                  <div><label className="block font-semibold text-slate-600 mb-1">Nadi (bpm)</label><input type="number" value={editForm.nadi} onChange={(e) => setEditForm({ ...editForm, nadi: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
                  <div><label className="block font-semibold text-slate-600 mb-1">Sistolik</label><input type="number" value={editForm.sistolik} onChange={(e) => setEditForm({ ...editForm, sistolik: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
                  <div><label className="block font-semibold text-slate-600 mb-1">Diastolik</label><input type="number" value={editForm.diastolik} onChange={(e) => setEditForm({ ...editForm, diastolik: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
                  <div><label className="block font-semibold text-slate-600 mb-1">Berat (kg)</label><input type="number" step="0.1" value={editForm.berat_badan} onChange={(e) => setEditForm({ ...editForm, berat_badan: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2" /></div>
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Catatan Petugas (Opsional)</label>
                <input type="text" value={editForm.catatan_petugas} onChange={(e) => setEditForm({ ...editForm, catatan_petugas: e.target.value })} placeholder="Contoh: Istirahat 15 menit lalu pemeriksaan ulang..." className="w-full rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setEditLog(null)} className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer">Batal</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs cursor-pointer">Simpan Perubahan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {sigOpen && (
        <div onClick={(e) => e.target === e.currentTarget && setSigOpen(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="flex items-start justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-navy-900">Tanda Tangan &amp; Identitas Petugas PDF</h3>
                <p className="text-xs text-slate-500 mt-0.5">Pengaturan untuk akun <strong>{profile?.name || ''}</strong></p>
              </div>
              <button type="button" onClick={() => setSigOpen(false)} className="text-slate-400 hover:text-slate-600 text-xl font-bold leading-none cursor-pointer">×</button>
            </div>
            <form onSubmit={saveSignature} className="p-5 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="block font-semibold text-slate-600 mb-1">Jabatan di PDF</label><input value={sigJabatan} onChange={(e) => setSigJabatan(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2" /></div>
                <div><label className="block font-semibold text-slate-600 mb-1">NIPP / NRP</label><input value={sigNipp} onChange={(e) => setSigNipp(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono" /></div>
              </div>
              {sigPreview && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold text-emerald-900">Tanda Tangan Aktif Saat Ini:</p>
                    <img src={sigPreview} className="h-12 mt-1 bg-white rounded border border-emerald-200 p-1" alt="TTD Aktif" />
                  </div>
                  <button type="button" onClick={() => { setSigPreview(null); clearCanvas(); }} className="px-3 py-1.5 rounded-lg text-[11px] bg-rose-100 hover:bg-rose-200 text-rose-700 font-bold cursor-pointer">Hapus TTD</button>
                </div>
              )}
              <div>
                <div className="flex justify-between mb-1">
                  <label className="font-semibold text-slate-600">Gambar Tanda Tangan Langsung</label>
                  <button type="button" onClick={clearCanvas} className="text-[11px] text-rose-600 font-bold hover:underline cursor-pointer">Bersihkan Kanvas</button>
                </div>
                <canvas ref={canvasRef} width={440} height={140} onMouseDown={onCanvasDown} onMouseMove={onCanvasMove} onMouseUp={onCanvasUp} onMouseLeave={onCanvasUp} className="w-full h-36 rounded-xl border-2 border-dashed border-slate-300 bg-white cursor-crosshair touch-none" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Atau Upload File TTD (PDF / PNG / JPG)</label>
                <input type="file" accept="application/pdf,image/png,image/jpeg" onChange={handleSigFile} className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 border border-slate-300 rounded-xl p-1 cursor-pointer" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setSigOpen(false)} className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer">Batal</button>
                <button type="submit" disabled={sigSaving} className="px-5 py-2 rounded-xl bg-navy-800 hover:bg-navy-900 text-white font-bold shadow-xs cursor-pointer">{sigSaving ? 'Menyimpan...' : 'Simpan Tanda Tangan'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
