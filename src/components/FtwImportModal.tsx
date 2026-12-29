'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Employee, FtwSetting } from '@/lib/types';
import { evaluateFitToWork } from '@/lib/evaluator';
import {
  DetectedFileMeta,
  ImportPreviewResult,
  KehadiranStatus,
  parseFtwExcelFiles,
  RowOverride,
} from '@/lib/ftw-excel';
import { recordAuditLog } from '@/lib/audit';

const NON_HADIR_OPTS: KehadiranStatus[] = ['Tidak Cek', 'Sakit', 'Izin', 'Cuti', 'Dinas'];

interface FtwImportModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onJumpToMeta?: (meta: { tanggal: string; shift: 'I' | 'II' | 'III'; grup: string }) => void;
  employees: Employee[];
  setting: FtwSetting;
  defaults: { tanggal: string; shift: 'I' | 'II' | 'III'; grup: string };
}

interface InlineDraft {
  suhu: string;
  sistolik: string;
  diastolik: string;
}

export function FtwImportModal({
  open,
  onClose,
  onSuccess,
  onJumpToMeta,
  employees,
  setting,
  defaults,
}: FtwImportModalProps) {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [manualNameMap, setManualNameMap] = useState<Record<string, number>>({});
  const [rowOverrides, setRowOverrides] = useState<Record<string, RowOverride>>({});
  const [editingRowKey, setEditingRowKey] = useState<string | null>(null);
  const [inlineDraft, setInlineDraft] = useState<InlineDraft>({ suhu: '', sistolik: '', diastolik: '' });
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [doneInfo, setDoneInfo] = useState<{ saved: number; meta?: DetectedFileMeta } | null>(null);

  useEffect(() => {
    if (selectedFiles.length === 0) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    setScanning(true);
    parseFtwExcelFiles(selectedFiles, employees, defaults, {
      manualNameMap,
      rowOverrides,
    }).then((parsed) => {
      if (!cancelled) {
        setPreview(parsed);
        setScanning(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedFiles, employees, defaults.tanggal, defaults.shift, defaults.grup, manualNameMap, rowOverrides]);

  const sortedEmployees = useMemo(() => {
    return [...employees].sort((a, b) => a.nama_lengkap.localeCompare(b.nama_lengkap));
  }, [employees]);

  if (!open) return null;

  const selectedNames = selectedFiles.map((f) => f.name);
  const nonHadirRows = preview?.validRows.filter((r) => r.status_kehadiran !== 'Hadir') || [];
  const notFoundErrorCount = preview?.errorRows.filter((e) => e.reason_type === 'not_found').length || 0;
  const overrideCount = Object.keys(manualNameMap).length + Object.keys(rowOverrides).length;

  const resetAndClose = () => {
    setSelectedFiles([]);
    setManualNameMap({});
    setRowOverrides({});
    setEditingRowKey(null);
    setPreview(null);
    setDoneInfo(null);
    onClose();
  };

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setDoneInfo(null);
    setManualNameMap({});
    setRowOverrides({});
    setEditingRowKey(null);
    setSelectedFiles(Array.from(files));
  };

  const handleManualPick = (namaKey: string, empIdStr: string) => {
    const empId = Number(empIdStr);
    if (!namaKey || !empId) return;
    setManualNameMap((prev) => ({ ...prev, [namaKey]: empId }));
  };

  const handleRowStatusPick = (rowKey: string, status: string) => {
    if (!rowKey || !status) return;
    setRowOverrides((prev) => ({
      ...prev,
      [rowKey]: { status_kehadiran: status as KehadiranStatus },
    }));
  };

  const openInlineVital = (rowKey: string, prefill?: { suhu: number; sistolik: number; diastolik: number }) => {
    setEditingRowKey(rowKey);
    setInlineDraft({
      suhu: prefill && prefill.suhu > 0 ? String(prefill.suhu) : '',
      sistolik: prefill && prefill.sistolik > 0 ? String(prefill.sistolik) : '',
      diastolik: prefill && prefill.diastolik > 0 ? String(prefill.diastolik) : '',
    });
  };

  const applyInlineVital = (rowKey: string) => {
    const suhu = Number(inlineDraft.suhu.replace(',', '.'));
    const sistolik = Math.round(Number(inlineDraft.sistolik));
    const diastolik = Math.round(Number(inlineDraft.diastolik));
    if (!(suhu > 0 && sistolik > 0 && diastolik > 0)) {
      alert('Isi Suhu, Sistolik, dan Diastolik dengan angka valid lebih dari 0.');
      return;
    }
    setRowOverrides((prev) => ({
      ...prev,
      [rowKey]: { status_kehadiran: 'Hadir', suhu, sistolik, diastolik },
    }));
    setEditingRowKey(null);
  };

  const executeImport = async () => {
    if (!preview || preview.validRows.length === 0) return;
    setImporting(true);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    let saved = 0;
    for (const row of preview.validRows) {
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
        catatan_petugas: row.catatan_petugas || null,
      };

      const res = existing
        ? await supabase.from('fit_to_work_logs').update(payload).eq('id', existing.id)
        : await supabase.from('fit_to_work_logs').insert(payload);

      if (!res.error) saved++;
    }

    const firstMeta = preview.detectedMeta[0];
    await recordAuditLog(supabase, {
      action: 'imported',
      source: 'excel_import',
      tanggal: firstMeta?.tanggal || defaults.tanggal,
      shift: firstMeta?.shift || defaults.shift,
      grup: firstMeta?.grup || defaults.grup,
      new_values: {
        files: selectedNames,
        saved,
        non_hadir: nonHadirRows.map((r) => `${r.nama} (${r.status_kehadiran})`),
        typo_matched: preview.typoMatches.length,
        skipped: preview.errorRows.length,
      },
      note: `Import Excel FTW (${selectedNames.join(', ')}): ${saved} data tersimpan (${nonHadirRows.length} non-hadir), ${preview.typoMatches.length} typo cocok, ${preview.errorRows.length} dilewati`,
    });

    setImporting(false);
    setDoneInfo({ saved, meta: firstMeta });
    onSuccess();
  };

  return (
    <div
      onClick={(e) => e.target === e.currentTarget && resetAndClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-start">
          <div>
            <h3 className="text-base font-extrabold text-navy-900">Import Multi-File Excel Fit to Work</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Status Cuti/Sakit/Izin/Dinas/Tidak Cek di Excel otomatis disimpan ke dropdown Kehadiran.
            </p>
          </div>
          <button type="button" onClick={resetAndClose} className="text-xl text-slate-400 hover:text-slate-700 cursor-pointer">
            ×
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
          {doneInfo !== null ? (
            <div className="text-center py-8 space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xl font-extrabold">
                ✓
              </div>
              <p className="font-bold text-navy-900 text-sm">
                Berhasil mengimpor {doneInfo.saved} baris data FTW ke Supabase!
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {doneInfo.meta && onJumpToMeta && (
                  <button
                    type="button"
                    onClick={() => {
                      const m = doneInfo.meta!;
                      onJumpToMeta({ tanggal: m.tanggal, shift: m.shift, grup: m.grup });
                      resetAndClose();
                    }}
                    className="px-5 py-2 rounded-xl bg-navy-800 hover:bg-navy-900 text-white font-bold cursor-pointer"
                  >
                    Buka Lembar {doneInfo.meta.tanggal} • Shift {doneInfo.meta.shift} • Group {doneInfo.meta.grup}
                  </button>
                )}
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">
                  Pilih File Excel (Bisa Banyak Sekaligus)
                </label>
                <input
                  type="file"
                  multiple
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => handleFiles(e.target.files)}
                  className="block w-full border border-slate-300 rounded-xl p-2 text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 file:font-semibold hover:file:bg-blue-100 cursor-pointer"
                />
                {selectedNames.length > 0 && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {selectedNames.length} file dipilih: <strong className="text-slate-700">{selectedNames.join(', ')}</strong>
                  </p>
                )}
              </div>

              {scanning && <p className="text-sky-700 font-semibold">Memindai file Excel...</p>}

              {preview && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {preview.detectedMeta.map((m, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold"
                        >
                          Terdeteksi: <strong>{m.tanggal}</strong> • Shift <strong>{m.shift}</strong> • Group <strong>{m.grup}</strong>
                        </span>
                      ))}
                    </div>
                    {overrideCount > 0 && (
                      <button
                        type="button"
                        onClick={() => { setManualNameMap({}); setRowOverrides({}); setEditingRowKey(null); }}
                        className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                      >
                        Reset Penyesuaian Manual ({overrideCount})
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                      <div className="text-xl font-extrabold text-emerald-700">{preview.validRows.length}</div>
                      <div className="text-[11px] font-semibold text-emerald-800 mt-0.5">
                        Siap Diimpor {nonHadirRows.length > 0 ? `(${nonHadirRows.length} Non-Hadir)` : ''}
                      </div>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                      <div className="text-xl font-extrabold text-amber-700">{preview.typoMatches.length}</div>
                      <div className="text-[11px] font-semibold text-amber-800 mt-0.5">Typo Dicocokkan</div>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                      <div className="text-xl font-extrabold text-rose-700">{preview.errorRows.length}</div>
                      <div className="text-[11px] font-semibold text-rose-800 mt-0.5">Tidak Bisa Masuk</div>
                    </div>
                  </div>

                  {nonHadirRows.length > 0 && (
                    <div className="rounded-xl border border-indigo-200 overflow-hidden">
                      <div className="bg-indigo-50 px-3.5 py-2 border-b border-indigo-200 font-bold text-indigo-800">
                        Status Kehadiran Non-Hadir Terdeteksi ({nonHadirRows.length} Personel — Otomatis Masuk ke Dropdown Kehadiran)
                      </div>
                      <div className="bg-white divide-y divide-indigo-100 max-h-40 overflow-y-auto">
                        {nonHadirRows.map((nr) => (
                          <div key={nr.row_key} className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div>
                              <strong className="text-slate-800">{nr.nama}</strong>{' '}
                              <span className="text-slate-400">({nr.file}, baris {nr.baris})</span>
                            </div>
                            <select
                              value={nr.status_kehadiran}
                              onChange={(e) => handleRowStatusPick(nr.row_key, e.target.value)}
                              className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-bold text-indigo-800"
                            >
                              {NON_HADIR_OPTS.map((opt) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {preview.errorRows.length > 0 && (
                    <div className="rounded-xl border border-rose-200 overflow-hidden">
                      <div className="bg-rose-50 px-3.5 py-2 border-b border-rose-200 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-rose-800">
                          Daftar Baris Bermasalah (Dilewati Otomatis Kecuali Diatur Per Baris)
                        </span>
                        {notFoundErrorCount > 0 && (
                          <Link
                            href="/karyawan"
                            target="_blank"
                            className="text-[11px] font-bold text-blue-700 hover:underline"
                          >
                            + Tambah Karyawan Baru di Master →
                          </Link>
                        )}
                      </div>
                      <div className="max-h-64 overflow-y-auto">
                        <table className="w-full text-[11px] text-left">
                          <thead className="bg-rose-50/60 text-rose-700 font-bold uppercase border-b border-rose-100 sticky top-0">
                            <tr>
                              <th className="px-3 py-2 w-36">File / Baris</th>
                              <th className="px-3 py-2 w-40">Nama di Excel</th>
                              <th className="px-3 py-2">Penyebab, Isi Kolom Lain & Aksi Per Baris</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-rose-100 bg-white">
                            {preview.errorRows.map((er, i) => {
                              const preferred = er.grup || defaults.grup;
                              const sameGroup = sortedEmployees.filter((e) => e.group_regu === preferred);
                              const otherGroup = sortedEmployees.filter((e) => e.group_regu !== preferred);
                              const hasOther = Boolean(er.other_values && er.other_values.length > 0);
                              const isInlineOpen = Boolean(er.row_key && editingRowKey === er.row_key);

                              return (
                                <tr key={i}>
                                  <td className="px-3 py-2 text-slate-600 align-top">
                                    <div>{er.file}</div>
                                    <div className="text-[10px] text-slate-400">(Baris {er.baris})</div>
                                  </td>
                                  <td className="px-3 py-2 font-bold text-slate-800 align-top">{er.nama}</td>
                                  <td className="px-3 py-2 align-top space-y-1.5">
                                    <div className="text-rose-700 font-medium">{er.alasan}</div>

                                    {hasOther && (
                                      <div className="flex flex-wrap gap-1 pt-0.5">
                                        {er.other_values!.map((val, idx) => (
                                          <span
                                            key={idx}
                                            className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-semibold"
                                          >
                                            {val}
                                          </span>
                                        ))}
                                      </div>
                                    )}

                                    {er.reason_type === 'not_found' && er.nama_key && (
                                      <select
                                        defaultValue=""
                                        onChange={(e) => handleManualPick(er.nama_key!, e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 font-medium"
                                      >
                                        <option value="">-- Cocokkan manual ke Master Karyawan --</option>
                                        {sameGroup.length > 0 && (
                                          <optgroup label={`Group ${preferred}`}>
                                            {sameGroup.map((emp) => (
                                              <option key={emp.id} value={emp.id}>
                                                {emp.nama_lengkap} (Group {emp.group_regu})
                                              </option>
                                            ))}
                                          </optgroup>
                                        )}
                                        <optgroup label="Group Lainnya">
                                          {otherGroup.map((emp) => (
                                            <option key={emp.id} value={emp.id}>
                                              {emp.nama_lengkap} (Group {emp.group_regu})
                                            </option>
                                          ))}
                                        </optgroup>
                                      </select>
                                    )}

                                    {er.reason_type === 'incomplete_vital' && er.row_key && (
                                      <div className="space-y-1.5 pt-0.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <select
                                            defaultValue=""
                                            onChange={(e) => handleRowStatusPick(er.row_key!, e.target.value)}
                                            className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 font-medium"
                                          >
                                            <option value="">Biarkan dilewati</option>
                                            {NON_HADIR_OPTS.map((opt) => (
                                              <option key={opt} value={opt}>{opt}</option>
                                            ))}
                                          </select>
                                          <button
                                            type="button"
                                            onClick={() => isInlineOpen ? setEditingRowKey(null) : openInlineVital(er.row_key!, er.prefill)}
                                            className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold cursor-pointer"
                                          >
                                            {isInlineOpen ? 'Batal Isi' : 'Lengkapi Suhu/Tensi'}
                                          </button>
                                        </div>

                                        {isInlineOpen && (
                                          <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-lg bg-slate-50 border border-slate-200">
                                            <input
                                              type="number"
                                              step="0.1"
                                              placeholder="Suhu"
                                              value={inlineDraft.suhu}
                                              onChange={(e) => setInlineDraft({ ...inlineDraft, suhu: e.target.value })}
                                              className="w-16 rounded border bg-white px-2 py-1 text-[11px]"
                                            />
                                            <input
                                              type="number"
                                              placeholder="Sys"
                                              value={inlineDraft.sistolik}
                                              onChange={(e) => setInlineDraft({ ...inlineDraft, sistolik: e.target.value })}
                                              className="w-14 rounded border bg-white px-2 py-1 text-[11px]"
                                            />
                                            <span className="text-slate-400">/</span>
                                            <input
                                              type="number"
                                              placeholder="Dia"
                                              value={inlineDraft.diastolik}
                                              onChange={(e) => setInlineDraft({ ...inlineDraft, diastolik: e.target.value })}
                                              className="w-14 rounded border bg-white px-2 py-1 text-[11px]"
                                            />
                                            <button
                                              type="button"
                                              onClick={() => applyInlineVital(er.row_key!)}
                                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                            >
                                              Terapkan
                                            </button>
                                          </div>
                                        )}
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
                  )}

                  {preview.typoMatches.length > 0 && (
                    <div className="rounded-xl border border-amber-200 overflow-hidden">
                      <div className="bg-amber-50 px-3.5 py-2 border-b border-amber-200 font-bold text-amber-800">
                        Pencocokan Nama Otomatis (Typo / Singkatan / Manual)
                      </div>
                      <div className="bg-amber-50/30 max-h-40 overflow-y-auto px-3.5 py-2.5 space-y-1 text-[11px] text-amber-900">
                        {preview.typoMatches.map((tm, i) => (
                          <div key={i}>
                            • <strong>{tm.nama_asal}</strong> → dicocokkan ke <strong>{tm.nama_fix}</strong>{' '}
                            <span className="text-amber-700/80">({tm.file}, baris {tm.baris})</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {doneInfo === null && (
          <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 flex justify-end gap-2">
            <button
              type="button"
              onClick={resetAndClose}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={importing || !preview || preview.validRows.length === 0}
              onClick={executeImport}
              className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-bold cursor-pointer"
            >
              {importing ? 'Mengimpor...' : `Mulai Import (${preview?.validRows.length || 0} Data)`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
