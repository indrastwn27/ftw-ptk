import { DEFAULT_FTW_SETTING, EvalRecommendation, FtwSetting } from './types';

export interface EvaluationResult {
  status_final: 'Hijau' | 'Kuning' | 'Merah';
  map_score: number;
  reasons: string[];
  recommendations: EvalRecommendation[];
}

export function evaluateFitToWork(
  suhu: number,
  saturasi: number,
  sistolik: number,
  diastolik: number,
  nadi: number,
  setting?: FtwSetting | null
): EvaluationResult {
  const cfg = setting || DEFAULT_FTW_SETTING;

  const sNormMin = Number(cfg.sistolik_normal_min);
  const sNormMax = Number(cfg.sistolik_normal_max);
  const sObsMin = sNormMax + 1;
  const sUnfitMin = Number(cfg.sistolik_unfit_min);
  const sObsMax = sUnfitMin - 1;
  const sDarurat = Number(cfg.sistolik_darurat_min);

  const spo2Norm = Number(cfg.spo2_normal_min);
  const spo2Unfit = Number(cfg.spo2_unfit_max);
  const spo2ObsMin = spo2Unfit + 1;
  const spo2ObsMax = spo2Norm - 1;

  const nUnfitLow = Number(cfg.nadi_unfit_low_max);
  const nNormMin = Number(cfg.nadi_normal_min);
  const nNormMax = Number(cfg.nadi_normal_max);
  const nObsHigh = Number(cfg.nadi_observasi_high_max);

  const tUnfitLow = Number(cfg.suhu_unfit_low_max);
  const tNormMin = Number(cfg.suhu_normal_min);
  const tNormMax = Number(cfg.suhu_normal_max);
  const tUnfitHigh = Number(cfg.suhu_unfit_high_min);
  const tDarurat = Number(cfg.suhu_darurat_min);

  const severityRank: Record<'Hijau' | 'Kuning' | 'Merah', number> = {
    Hijau: 1,
    Kuning: 2,
    Merah: 3,
  };

  let finalStatus: 'Hijau' | 'Kuning' | 'Merah' = 'Hijau';
  const reasons: string[] = [];
  const recommendations: EvalRecommendation[] = [];

  const promoteStatus = (newStatus: 'Hijau' | 'Kuning' | 'Merah') => {
    if (severityRank[newStatus] > severityRank[finalStatus]) {
      finalStatus = newStatus;
    }
  };

  // 1. SUHU TUBUH
  if (suhu > tDarurat) {
    promoteStatus('Merah');
    reasons.push(`[ALARM / DARURAT] Suhu ${suhu}°C (> ${tDarurat}°C) — Demam Sangat Tinggi.`);
    recommendations.push({
      judul: `Suhu Tubuh Sangat Tinggi (> ${tDarurat}°C)`,
      rekomendasi_karyawan: 'Dilarang bekerja. Segera hentikan aktivitas dan dapatkan pertolongan medis darurat.',
      rekomendasi_petugas: 'Kondisi gawat darurat medis! Segera bawa personel ke IGD.',
    });
  } else if (suhu >= tUnfitHigh) {
    promoteStatus('Merah');
    reasons.push(`[MERAH] Suhu ${suhu}°C (≥ ${tUnfitHigh}°C) — Demam Sedang ke Berat.`);
    recommendations.push({
      judul: `Demam Sedang ke Berat (≥ ${tUnfitHigh}°C)`,
      rekomendasi_karyawan: 'Istirahat total, perbanyak cairan, dan segera periksa ke dokter.',
      rekomendasi_petugas: 'Status Unfit (Merah), rujuk ke klinik/dokter.',
    });
  } else if (suhu > tNormMax) {
    promoteStatus('Kuning');
    reasons.push(`[KUNING] Suhu ${suhu}°C (> ${tNormMax}°C) — Demam Ringan.`);
    recommendations.push({
      judul: `Suhu Tubuh Meningkat (> ${tNormMax}°C)`,
      rekomendasi_karyawan: 'Perbanyak minum air putih, istirahat cukup, dan laporkan bila muncul keluhan.',
      rekomendasi_petugas: 'Diperlukan pemantauan berkala selama shift berlangsung.',
    });
  } else if (suhu > 0 && suhu < tUnfitLow) {
    promoteStatus('Merah');
    reasons.push(`[MERAH] Suhu ${suhu}°C (< ${tUnfitLow}°C) — Suhu Rendah (Hipotermia).`);
    recommendations.push({
      judul: `Suhu Tubuh Rendah (< ${tUnfitLow}°C)`,
      rekomendasi_karyawan: 'Segera menjauh dari paparan dingin dan hangatkan tubuh.',
      rekomendasi_petugas: 'Membutuhkan penghangatan dan penanganan medis segera.',
    });
  } else if (suhu >= tUnfitLow && suhu < tNormMin) {
    promoteStatus('Kuning');
    reasons.push(`[KUNING] Suhu ${suhu}°C (${tUnfitLow}°C – <${tNormMin}°C) — Suhu Cenderung Rendah.`);
    recommendations.push({
      judul: `Suhu Tubuh Cenderung Rendah (< ${tNormMin}°C)`,
      rekomendasi_karyawan: 'Gunakan pakaian kerja hangat dan ukur ulang setelah istirahat 10–15 menit.',
      rekomendasi_petugas: 'Pantau suhu tubuh secara berkala.',
    });
  } else if (suhu >= tNormMin && suhu <= tNormMax) {
    reasons.push(`[HIJAU] Suhu ${suhu}°C (${tNormMin}°C – ${tNormMax}°C) — Normal.`);
  }

  // 2. SATURASI OKSIGEN (SpO2)
  if (saturasi > 0) {
    if (saturasi <= spo2Unfit) {
      promoteStatus('Merah');
      reasons.push(`[MERAH / BAHAYA] SpO₂ ${saturasi}% (≤ ${spo2Unfit}%) — Saturasi Oksigen Sangat Rendah.`);
      recommendations.push({
        judul: `Saturasi Oksigen Sangat Rendah (≤ ${spo2Unfit}%)`,
        rekomendasi_karyawan: 'Hentikan seluruh aktivitas fisik segera dan tetap tenang.',
        rekomendasi_petugas: 'Segera bawa ke IGD atau cari pertolongan medis darurat untuk terapi oksigen.',
      });
    } else if (saturasi < spo2Norm) {
      promoteStatus('Kuning');
      reasons.push(`[KUNING / WASPADA] SpO₂ ${saturasi}% (${spo2ObsMin}% – ${spo2ObsMax}%) — Saturasi Oksigen Menurun.`);
      recommendations.push({
        judul: `Saturasi Oksigen Menurun (${spo2ObsMin}% – ${spo2ObsMax}%)`,
        rekomendasi_karyawan: 'Istirahat dengan posisi duduk tegak, atur pernapasan, dan konsultasi ke dokter.',
        rekomendasi_petugas: 'Pantau SpO₂ lebih sering dan arahkan konsultasi ke dokter.',
      });
    } else {
      reasons.push(`[HIJAU] SpO₂ ${saturasi}% (${spo2Norm}% – 100%) — Normal.`);
    }
  }

  // 3. TEKANAN DARAH (SISTOLIK SAJA UNTUK STATUS)
  const mapScore =
    sistolik > 0 && diastolik > 0 ? Math.round(diastolik + (sistolik - diastolik) / 3) : 0;

  if (sistolik >= sDarurat) {
    promoteStatus('Merah');
    reasons.push(
      `[MERAH GELAP / DARURAT] Tensi ${sistolik}/${diastolik} mmHg (Sistolik ≥ ${sDarurat} mmHg) — Tekanan Darah Kritis.`
    );
    recommendations.push({
      judul: `Tekanan Darah Kritis (Sistolik ≥ ${sDarurat} mmHg)`,
      rekomendasi_karyawan: 'Dilarang bekerja. Segera istirahat dan laporkan bila ada nyeri dada, sesak napas, atau sakit kepala hebat.',
      rekomendasi_petugas: 'Darurat medis! Segera bawa ke IGD/klinik.',
    });
  } else if (sistolik >= sUnfitMin) {
    promoteStatus('Merah');
    reasons.push(
      `[MERAH / UNFIT] Tensi ${sistolik}/${diastolik} mmHg (Sistolik ≥ ${sUnfitMin} mmHg) — Tekanan Darah Sangat Tinggi.`
    );
    recommendations.push({
      judul: `Tekanan Darah Sangat Tinggi (Sistolik ≥ ${sUnfitMin} mmHg)`,
      rekomendasi_karyawan: 'Dilarang bekerja atau mengoperasikan alat berat. Segera periksa ke klinik/dokter.',
      rekomendasi_petugas: 'Istirahatkan 15 menit dan segera rujuk ke klinik.',
    });
  } else if (sistolik > sNormMax) {
    promoteStatus('Kuning');
    reasons.push(
      `[KUNING / OBSERVASI] Tensi ${sistolik}/${diastolik} mmHg (Sistolik ${sObsMin}–${sObsMax} mmHg) — Tekanan Darah Meningkat.`
    );
    recommendations.push({
      judul: `Tekanan Darah Meningkat / Observasi (Sistolik ${sObsMin}–${sObsMax} mmHg)`,
      rekomendasi_karyawan: 'Kurangi makanan asin dan kopi, istirahat cukup, serta konsultasi dokter bila berlanjut.',
      rekomendasi_petugas: 'Pantau ketat secara berkala selama shift berlangsung.',
    });
  } else if (sistolik > 0 && sistolik < sNormMin) {
    promoteStatus('Kuning');
    reasons.push(
      `[KUNING / WASPADA] Tensi ${sistolik}/${diastolik} mmHg (Sistolik < ${sNormMin} mmHg) — Tekanan Darah Rendah.`
    );
    recommendations.push({
      judul: `Tekanan Darah Rendah (Sistolik < ${sNormMin} mmHg)`,
      rekomendasi_karyawan: 'Segera duduk/berbaring dan minum air putih yang cukup.',
      rekomendasi_petugas: 'Istirahatkan personel 15 menit, berikan cairan, dan ukur ulang tensi sebelum bekerja.',
    });
  } else if (sistolik >= sNormMin) {
    reasons.push(`[HIJAU] Tensi ${sistolik}/${diastolik} mmHg (Sistolik ${sNormMin}–${sNormMax} mmHg) — Normal / Fit.`);
  }

  // 4. DENYUT NADI
  if (nadi > 0) {
    if (nadi <= nUnfitLow || nadi > nObsHigh) {
      promoteStatus('Merah');
      reasons.push(`[MERAH / DARURAT] Nadi ${nadi} bpm (≤ ${nUnfitLow} atau > ${nObsHigh} bpm) — Denyut Nadi Darurat.`);
      recommendations.push({
        judul: `Denyut Nadi Darurat (≤ ${nUnfitLow} atau > ${nObsHigh} bpm)`,
        rekomendasi_karyawan: 'Hentikan aktivitas segera, duduk/berbaring, dan laporkan keluhan.',
        rekomendasi_petugas: 'Membutuhkan evaluasi medis segera di klinik/IGD.',
      });
    } else if (nadi < nNormMin || nadi > nNormMax) {
      promoteStatus('Kuning');
      reasons.push(`[KUNING / WASPADA] Nadi ${nadi} bpm — Perlu Observasi.`);
      recommendations.push({
        judul: `Denyut Nadi Perlu Observasi (< ${nNormMin} atau > ${nNormMax} bpm)`,
        rekomendasi_karyawan: 'Istirahat tenang, penuhi cairan tubuh, dan ukur ulang setelah 10–15 menit.',
        rekomendasi_petugas: 'Lakukan observasi berkala.',
      });
    } else {
      reasons.push(`[HIJAU] Nadi ${nadi} bpm (${nNormMin}–${nNormMax} bpm) — Normal.`);
    }
  }

  if (finalStatus === 'Hijau') {
    recommendations.push({
      judul: 'Fit to Work — Seluruh Parameter Tanda Vital Normal',
      rekomendasi_karyawan: 'Hasil pemeriksaan tanda vital dalam rentang normal. Pertahankan pola hidup sehat dan patuhi SOP K3.',
      rekomendasi_petugas: 'Personel dinyatakan layak bekerja (Fit to Work).',
    });
  }

  return { status_final: finalStatus, map_score: mapScore, reasons, recommendations };
}