'use client';

import Link from 'next/link';
import { DEFAULT_FTW_SETTING, FtwSetting } from '@/lib/types';

export function FtwReferenceModal({
  open,
  onClose,
  setting,
}: {
  open: boolean;
  onClose: () => void;
  setting?: FtwSetting | null;
}) {
  if (!open) return null;
  const cfg = setting || DEFAULT_FTW_SETTING;

  return (
    <div
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-navy-900">
              Acuan Perhitungan & Referensi Klinis Fit to Work
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Standar operasional Divisi HSSE IPC TPK Pontianak (dikelola melalui Master Rentang & Referensi)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 text-xl font-bold leading-none px-1 cursor-pointer"
          >
            ×
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs text-slate-700">
          <div>
            <h4 className="font-bold text-navy-900 text-xs uppercase tracking-wider mb-2">
              1. Ambang Batas Status Operasional FTW
            </h4>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5">Parameter</th>
                    <th className="px-3 py-2.5 text-emerald-700">Fit (Hijau)</th>
                    <th className="px-3 py-2.5 text-amber-700">Observasi (Kuning)</th>
                    <th className="px-3 py-2.5 text-rose-700">Unfit (Merah)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="px-3 py-2 font-bold text-slate-800">Tekanan Darah (Sistolik)</td>
                    <td className="px-3 py-2">
                      {cfg.sistolik_normal_min} – {cfg.sistolik_normal_max} mmHg
                    </td>
                    <td className="px-3 py-2">
                      {cfg.sistolik_normal_max + 1} – {cfg.sistolik_unfit_min - 1} mmHg atau {'<'}{' '}
                      {cfg.sistolik_normal_min} mmHg
                    </td>
                    <td className="px-3 py-2 font-semibold text-rose-700">
                      ≥ {cfg.sistolik_unfit_min} mmHg (Darurat ≥ {cfg.sistolik_darurat_min})
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 font-bold text-slate-800">Saturasi Oksigen (SpO₂)</td>
                    <td className="px-3 py-2">{cfg.spo2_normal_min}% – 100%</td>
                    <td className="px-3 py-2">
                      {cfg.spo2_unfit_max + 1}% – {cfg.spo2_normal_min - 1}%
                    </td>
                    <td className="px-3 py-2 font-semibold text-rose-700">≤ {cfg.spo2_unfit_max}%</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 font-bold text-slate-800">Denyut Nadi</td>
                    <td className="px-3 py-2">
                      {cfg.nadi_normal_min} – {cfg.nadi_normal_max} bpm
                    </td>
                    <td className="px-3 py-2">
                      {cfg.nadi_unfit_low_max + 1} – {cfg.nadi_normal_min - 1} atau{' '}
                      {cfg.nadi_normal_max + 1} – {cfg.nadi_observasi_high_max} bpm
                    </td>
                    <td className="px-3 py-2 font-semibold text-rose-700">
                      ≤ {cfg.nadi_unfit_low_max} atau {'>'} {cfg.nadi_observasi_high_max} bpm
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 font-bold text-slate-800">Suhu Tubuh</td>
                    <td className="px-3 py-2">
                      {cfg.suhu_normal_min} – {cfg.suhu_normal_max} °C
                    </td>
                    <td className="px-3 py-2">
                      {cfg.suhu_unfit_low_max} – {'<'}{cfg.suhu_normal_min} °C atau {'>'}
                      {cfg.suhu_normal_max} – {'<'}{cfg.suhu_unfit_high_min} °C
                    </td>
                    <td className="px-3 py-2 font-semibold text-rose-700">
                      {'<'} {cfg.suhu_unfit_low_max} °C atau ≥ {cfg.suhu_unfit_high_min} °C
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h4 className="font-bold text-navy-900 text-xs uppercase tracking-wider mb-2">
              2. Daftar Referensi Klinis & Ilmiah
            </h4>
            <ol className="list-decimal pl-5 space-y-2 text-[11px] leading-relaxed text-slate-700">
              {cfg.ref_tekanan_darah && (
                <li>
                  <strong>Tekanan Darah:</strong> {cfg.ref_tekanan_darah}
                </li>
              )}
              {cfg.ref_spo2 && (
                <li>
                  <strong>Saturasi Oksigen (SpO₂):</strong> {cfg.ref_spo2}
                </li>
              )}
              {cfg.ref_nadi && (
                <li>
                  <strong>Denyut Nadi:</strong> {cfg.ref_nadi}
                </li>
              )}
              {cfg.ref_suhu && (
                <li>
                  <strong>Suhu Tubuh:</strong> {cfg.ref_suhu}
                </li>
              )}
            </ol>
          </div>

          {cfg.catatan_operasional && (
            <div className="rounded-xl bg-amber-50/70 border border-amber-200 px-3.5 py-2.5 text-[11px] text-amber-950 leading-relaxed">
              <strong>Catatan Penyesuaian Operasional:</strong> {cfg.catatan_operasional}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-between items-center">
          <Link
            href="/master-rentang"
            onClick={onClose}
            className="text-xs font-semibold text-sky-700 hover:underline"
          >
            ⚙ Ubah di Master Rentang & Referensi
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-navy-800 hover:bg-navy-900 text-white transition cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}