'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { DEFAULT_FTW_SETTING, FitToWorkLog, FtwSetting } from '@/lib/types';
import { evaluateFitToWork } from '@/lib/evaluator';
import { recordAuditLog } from '@/lib/audit';

export default function MasterRentangPage() {
  const supabase = useMemo(() => createClient(), []);
  const [form, setForm] = useState<FtwSetting>(DEFAULT_FTW_SETTING);
  const [syncLogs, setSyncLogs] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('ftw_settings').select('*').limit(1).maybeSingle();
      if (data) setForm(data as FtwSetting);
    })();
  }, [supabase]);

  const setNum = (k: keyof FtwSetting, v: string) =>
    setForm((prev) => ({ ...prev, [k]: Number(v) }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const { id, ...payload } = form;
    const res = id
      ? await supabase.from('ftw_settings').update(payload).eq('id', id)
      : await supabase.from('ftw_settings').insert(payload);

    if (res.error) {
      setSaving(false);
      alert(res.error.message);
      return;
    }

    let syncedCount = 0;
    if (syncLogs) {
      let from = 0;
      const step = 500;
      while (true) {
        const { data } = await supabase
          .from('fit_to_work_logs')
          .select('id, suhu_badan, saturasi, sistolik, diastolik, nadi, status_kehadiran')
          .or('status_kehadiran.eq.Hadir,status_kehadiran.is.null')
          .range(from, from + step - 1);

        if (!data || data.length === 0) break;
        const rows = data as FitToWorkLog[];
        await Promise.all(
          rows.map((log) => {
            const ev = evaluateFitToWork(
              Number(log.suhu_badan),
              Number(log.saturasi),
              Number(log.sistolik),
              Number(log.diastolik),
              Number(log.nadi),
              form
            );
            return supabase
              .from('fit_to_work_logs')
              .update({
                map_score: ev.map_score,
                status_final: ev.status_final,
                eval_detail: { reasons: ev.reasons, recommendations: ev.recommendations },
              })
              .eq('id', log.id);
          })
        );
        syncedCount += rows.length;
        if (rows.length < step) break;
        from += step;
      }
    }

    await recordAuditLog(supabase, {
      action: 'updated',
      source: 'master_rentang',
      new_values: { ...payload, syncLogs, syncedCount },
      note: syncLogs
        ? `Update Master Rentang & sinkronisasi ${syncedCount} log FTW lama`
        : 'Update Master Rentang & Referensi Klinis',
    });
    setSaving(false);
    setMsg(
      syncLogs
        ? `Master Rentang Pengukuran & Referensi berhasil disimpan. (${syncedCount} data log FTW lama ikut disinkronkan.)`
        : 'Master Rentang Pengukuran & Referensi berhasil disimpan.'
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {msg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800">
          {msg}
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 space-y-5">
        <div>
          <h2 className="text-sm font-bold text-navy-900">1. Master Ambang Batas Pengukuran Tanda Vital</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Perubahan rentang akan otomatis memperbarui evaluasi status, keterangan grafik, dan modal referensi.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50">
          <h3 className="text-xs font-bold text-navy-900 uppercase tracking-wider mb-3">
            Tekanan Darah — Sistolik (mmHg)
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Normal Min (Fit)</label>
              <input
                type="number"
                required
                value={form.sistolik_normal_min}
                onChange={(e) => setNum('sistolik_normal_min', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              />
              <p className="text-[10px] text-slate-500 mt-1">Rendah (Observasi): {'<'} nilai ini</p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Normal Maks (Fit)</label>
              <input
                type="number"
                required
                value={form.sistolik_normal_max}
                onChange={(e) => setNum('sistolik_normal_max', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              />
              <p className="text-[10px] text-slate-500 mt-1">Observasi: di atas nilai ini</p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Unfit Min</label>
              <input
                type="number"
                required
                value={form.sistolik_unfit_min}
                onChange={(e) => setNum('sistolik_unfit_min', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              />
              <p className="text-[10px] text-slate-500 mt-1">Unfit: ≥ nilai ini</p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Darurat / Krisis Min</label>
              <input
                type="number"
                required
                value={form.sistolik_darurat_min}
                onChange={(e) => setNum('sistolik_darurat_min', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              />
              <p className="text-[10px] text-slate-500 mt-1">Darurat IGD: ≥ nilai ini</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50">
            <h3 className="text-xs font-bold text-navy-900 uppercase tracking-wider mb-3">
              Saturasi Oksigen / SpO₂ (%)
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Normal Min (Fit)</label>
                <input
                  type="number"
                  required
                  value={form.spo2_normal_min}
                  onChange={(e) => setNum('spo2_normal_min', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                />
                <p className="text-[10px] text-slate-500 mt-1">Fit: ≥ nilai ini s/d 100%</p>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Unfit Maks</label>
                <input
                  type="number"
                  required
                  value={form.spo2_unfit_max}
                  onChange={(e) => setNum('spo2_unfit_max', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                />
                <p className="text-[10px] text-slate-500 mt-1">Unfit: ≤ nilai ini</p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50">
            <h3 className="text-xs font-bold text-navy-900 uppercase tracking-wider mb-3">
              Denyut Nadi (bpm)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Unfit Rendah ≤</label>
                <input
                  type="number"
                  required
                  value={form.nadi_unfit_low_max}
                  onChange={(e) => setNum('nadi_unfit_low_max', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Normal Min</label>
                <input
                  type="number"
                  required
                  value={form.nadi_normal_min}
                  onChange={(e) => setNum('nadi_normal_min', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Normal Maks</label>
                <input
                  type="number"
                  required
                  value={form.nadi_normal_max}
                  onChange={(e) => setNum('nadi_normal_max', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Observasi Maks</label>
                <input
                  type="number"
                  required
                  value={form.nadi_observasi_high_max}
                  onChange={(e) => setNum('nadi_observasi_high_max', e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50">
          <h3 className="text-xs font-bold text-navy-900 uppercase tracking-wider mb-3">
            Suhu Tubuh (°C)
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Hipotermia ({'<'})</label>
              <input
                type="number"
                step="0.1"
                required
                value={form.suhu_unfit_low_max}
                onChange={(e) => setNum('suhu_unfit_low_max', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Normal Min</label>
              <input
                type="number"
                step="0.1"
                required
                value={form.suhu_normal_min}
                onChange={(e) => setNum('suhu_normal_min', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Normal Maks</label>
              <input
                type="number"
                step="0.1"
                required
                value={form.suhu_normal_max}
                onChange={(e) => setNum('suhu_normal_max', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Unfit / Demam (≥)</label>
              <input
                type="number"
                step="0.1"
                required
                value={form.suhu_unfit_high_min}
                onChange={(e) => setNum('suhu_unfit_high_min', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Darurat ({'>'})</label>
              <input
                type="number"
                step="0.1"
                required
                value={form.suhu_darurat_min}
                onChange={(e) => setNum('suhu_darurat_min', e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 p-5 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-navy-900">2. Master Referensi Klinis & Catatan Operasional</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Teks ini tampil otomatis di modal Acuan & Referensi serta PDF Acuan MCU.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Referensi Tekanan Darah</label>
            <textarea
              rows={3}
              value={form.ref_tekanan_darah || ''}
              onChange={(e) => setForm({ ...form, ref_tekanan_darah: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Referensi Saturasi Oksigen (SpO₂)</label>
            <textarea
              rows={3}
              value={form.ref_spo2 || ''}
              onChange={(e) => setForm({ ...form, ref_spo2: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Referensi Denyut Nadi</label>
            <textarea
              rows={3}
              value={form.ref_nadi || ''}
              onChange={(e) => setForm({ ...form, ref_nadi: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Referensi Suhu Tubuh</label>
            <textarea
              rows={3}
              value={form.ref_suhu || ''}
              onChange={(e) => setForm({ ...form, ref_suhu: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Penyesuaian Operasional HSSE</label>
          <textarea
            rows={2}
            value={form.catatan_operasional || ''}
            onChange={(e) => setForm({ ...form, catatan_operasional: e.target.value })}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={syncLogs}
              onChange={(e) => setSyncLogs(e.target.checked)}
              className="rounded border-slate-300 text-navy-800"
            />
            <span>Sinkronkan ulang status data log FTW lama sesuai rentang baru</span>
          </label>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl text-xs font-bold bg-navy-800 hover:bg-navy-900 text-white shadow-xs transition cursor-pointer"
          >
            {saving ? 'Menyimpan & Menyinkronkan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </div>
    </form>
  );
}
