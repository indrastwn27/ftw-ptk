import { DEFAULT_FTW_SETTING, Employee, FitToWorkLog, FtwSetting } from './types';

export interface ClinicalHistoryItem {
  tanggal: string;
  tanggal_raw: string;
  shift: string;
  sistolik: number;
  nilai: string;
  status: string;
  catatan: string;
}

export interface ClinicalPersonel {
  employee_id: number;
  nama: string;
  nip: string;
  grup: string;
  jabatan: string;
  jumlah_kali: number;
  nilai_terakhir: string;
  tanggal_terakhir: string;
  riwayat_detail: ClinicalHistoryItem[];
}

export interface ClinicalBucket {
  kode: string;
  is_bp: boolean;
  judul: string;
  kriteria: string;
  rekomendasi: string;
  jumlah_kejadian: number;
  jumlah_orang: number;
  personel: ClinicalPersonel[];
}

export interface EmployeeWithFtwStats extends Employee {
  total_cek: number;
  total_fit: number;
  total_kuning: number;
  total_merah: number;
  rasio_fit: number;
  rasio_kepatuhan: number;
  cluster_key: 'sering' | 'jarang' | 'tidak_patuh';
  cluster_label: string;
  cluster_sub: string;
  rekomendasi_tindak: string;
}

const fmtIdNum = (n: number) => n.toFixed(1).replace('.', ',');
const fmtDmy = (ymd: string) => {
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : ymd;
};

export function analyzeObservationAndUnfit(
  hadirLogs: FitToWorkLog[],
  setting?: FtwSetting | null
) {
  const cfg = setting || DEFAULT_FTW_SETTING;

  const obsMap: Record<string, ClinicalBucket & { personel_map: Record<string, ClinicalPersonel> }> = {
    td_tinggi: {
      kode: 'td_tinggi',
      is_bp: true,
      judul: `Tekanan Darah Observasi (Sistolik ${cfg.sistolik_normal_max + 1}–${cfg.sistolik_unfit_min - 1} mmHg)`,
      kriteria: `Sistolik ${cfg.sistolik_normal_max + 1} – ${cfg.sistolik_unfit_min - 1} mmHg`,
      rekomendasi: 'Pantau berkala selama shift, kurangi makanan asin dan kopi, serta istirahat cukup.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
    td_rendah: {
      kode: 'td_rendah',
      is_bp: true,
      judul: `Tekanan Darah Rendah (Sistolik < ${cfg.sistolik_normal_min} mmHg)`,
      kriteria: `Sistolik < ${cfg.sistolik_normal_min} mmHg`,
      rekomendasi: 'Istirahat 15 menit, minum air putih yang cukup, dan ukur ulang tensi sebelum bekerja.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
    spo2_observasi: {
      kode: 'spo2_observasi',
      is_bp: false,
      judul: `Kadar Oksigen Menurun (SpO₂ ${cfg.spo2_unfit_max + 1}% – ${cfg.spo2_normal_min - 1}%)`,
      kriteria: `SpO₂ ${cfg.spo2_unfit_max + 1}% – ${cfg.spo2_normal_min - 1}%`,
      rekomendasi: 'Istirahat posisi duduk tegak, atur napas, dan cek ulang oksigen secara berkala.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
    suhu_tinggi: {
      kode: 'suhu_tinggi',
      is_bp: false,
      judul: `Suhu Tinggi / Demam Ringan (>${fmtIdNum(cfg.suhu_normal_max)}°C – <${fmtIdNum(cfg.suhu_unfit_high_min)}°C)`,
      kriteria: `Suhu >${fmtIdNum(cfg.suhu_normal_max)}°C – <${fmtIdNum(cfg.suhu_unfit_high_min)}°C`,
      rekomendasi: 'Perbanyak minum air putih dan pantau suhu tubuh berkala selama shift.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
    nadi_waspada: {
      kode: 'nadi_waspada',
      is_bp: false,
      judul: `Denyut Nadi Perlu Pantauan (${cfg.nadi_unfit_low_max + 1}–${cfg.nadi_normal_min - 1} atau ${cfg.nadi_normal_max + 1}–${cfg.nadi_observasi_high_max} bpm)`,
      kriteria: `Nadi ${cfg.nadi_unfit_low_max + 1}–${cfg.nadi_normal_min - 1} atau ${cfg.nadi_normal_max + 1}–${cfg.nadi_observasi_high_max} bpm`,
      rekomendasi: 'Istirahat tenang 10–15 menit, minum air putih, dan cek ulang denyut nadi.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
    lainnya: {
      kode: 'lainnya',
      is_bp: false,
      judul: 'Observasi Kondisi Klinis / Catatan Petugas',
      kriteria: 'Penilaian klinis langsung oleh petugas HSSE',
      rekomendasi: 'Lakukan pemantauan berkala selama shift berlangsung.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
  };

  const unfitMap: Record<string, ClinicalBucket & { personel_map: Record<string, ClinicalPersonel> }> = {
    td_kritis: {
      kode: 'td_kritis',
      is_bp: true,
      judul: `Tekanan Darah Sangat Tinggi (Sistolik ≥ ${cfg.sistolik_unfit_min} mmHg)`,
      kriteria: `Sistolik ≥ ${cfg.sistolik_unfit_min} mmHg`,
      rekomendasi: 'Dilarang bekerja atau mengoperasikan alat berat, istirahat 15 menit, dan segera rujuk ke klinik.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
    spo2_kritis: {
      kode: 'spo2_kritis',
      is_bp: false,
      judul: `Kadar Oksigen Sangat Rendah (SpO₂ ≤ ${cfg.spo2_unfit_max}%)`,
      kriteria: `SpO₂ ≤ ${cfg.spo2_unfit_max}%`,
      rekomendasi: 'Hentikan aktivitas kerja, berikan oksigen bila ada, dan segera rujuk ke IGD/klinik.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
    demam_tinggi: {
      kode: 'demam_tinggi',
      is_bp: false,
      judul: `Suhu Tinggi / Demam Tinggi (≥ ${fmtIdNum(cfg.suhu_unfit_high_min)}°C)`,
      kriteria: `Suhu ≥ ${fmtIdNum(cfg.suhu_unfit_high_min)}°C`,
      rekomendasi: 'Dilarang masuk area kerja, istirahat total, dan periksa ke dokter/klinik.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
    nadi_darurat: {
      kode: 'nadi_darurat',
      is_bp: false,
      judul: `Denyut Nadi Darurat (≤ ${cfg.nadi_unfit_low_max} atau > ${cfg.nadi_observasi_high_max} bpm)`,
      kriteria: `Nadi ≤ ${cfg.nadi_unfit_low_max} atau > ${cfg.nadi_observasi_high_max} bpm`,
      rekomendasi: 'Hentikan aktivitas segera, duduk/berbaring, dan rujuk pemeriksaan medis.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
    unfit_lainnya: {
      kode: 'unfit_lainnya',
      is_bp: false,
      judul: 'Kondisi Unfit Klinis / Evaluasi Petugas',
      kriteria: 'Penilaian klinis langsung oleh petugas HSSE',
      rekomendasi: 'Tunda penugasan kerja dan lakukan evaluasi medis di klinik.',
      jumlah_kejadian: 0,
      jumlah_orang: 0,
      personel: [],
      personel_map: {},
    },
  };

  const pushTrigger = (
    bucketMap: typeof obsMap,
    code: string,
    log: FitToWorkLog,
    nilaiVital: string
  ) => {
    const b = bucketMap[code];
    if (!b) return;
    b.jumlah_kejadian++;
    const key = String(log.employee_id || `unknown_${log.id}`);
    const tglOnly = fmtDmy(log.tanggal);
    const tglStr = `${tglOnly} (S${log.shift})`;
    if (!b.personel_map[key]) {
      b.personel_map[key] = {
        employee_id: log.employee_id,
        nama: log.employee?.nama_lengkap ?? 'Tanpa Nama',
        nip: log.employee?.nipp_nrp ?? '-',
        grup: log.grup || log.employee?.group_regu || '-',
        jabatan: log.employee?.jabatan ?? '-',
        jumlah_kali: 0,
        nilai_terakhir: nilaiVital,
        tanggal_terakhir: tglStr,
        riwayat_detail: [],
      };
    }
    const p = b.personel_map[key];
    p.jumlah_kali++;
    p.nilai_terakhir = nilaiVital;
    p.tanggal_terakhir = tglStr;
    p.riwayat_detail.push({
      tanggal: tglOnly,
      tanggal_raw: log.tanggal.slice(0, 10),
      shift: log.shift || '-',
      sistolik: Number(log.sistolik || 0),
      nilai: nilaiVital,
      status: log.status_final || '-',
      catatan: log.catatan_petugas || log.catatan || '',
    });
  };

  for (const log of hadirLogs) {
    const sis = Number(log.sistolik || 0);
    const dia = Number(log.diastolik || 0);
    const spo2 = Number(log.saturasi || 0);
    const suhu = Number(log.suhu_badan || 0);
    const nadi = Number(log.nadi || 0);

    // Observasi
    let obsCount = 0;
    if (sis > cfg.sistolik_normal_max && sis < cfg.sistolik_unfit_min) {
      pushTrigger(obsMap, 'td_tinggi', log, `${sis}/${dia} mmHg`);
      obsCount++;
    }
    if (sis > 0 && sis < cfg.sistolik_normal_min) {
      pushTrigger(obsMap, 'td_rendah', log, `${sis}/${dia} mmHg`);
      obsCount++;
    }
    if (spo2 > cfg.spo2_unfit_max && spo2 < cfg.spo2_normal_min) {
      pushTrigger(obsMap, 'spo2_observasi', log, `SpO₂ ${spo2}%`);
      obsCount++;
    }
    if (suhu > cfg.suhu_normal_max && suhu < cfg.suhu_unfit_high_min) {
      pushTrigger(obsMap, 'suhu_tinggi', log, `${suhu}°C`);
      obsCount++;
    }
    if ((nadi > cfg.nadi_unfit_low_max && nadi < cfg.nadi_normal_min) || (nadi > cfg.nadi_normal_max && nadi <= cfg.nadi_observasi_high_max)) {
      pushTrigger(obsMap, 'nadi_waspada', log, `${nadi} bpm`);
      obsCount++;
    }
    if (obsCount === 0 && log.status_final === 'Kuning') {
      const oldBpOnly = (sis >= 130 && sis < 150) || dia >= 85 || (dia > 0 && dia < 60);
      if (!oldBpOnly) pushTrigger(obsMap, 'lainnya', log, log.catatan_petugas || 'Catatan Observasi');
    }

    // Unfit
    let unfitCount = 0;
    if (sis >= cfg.sistolik_unfit_min) {
      pushTrigger(unfitMap, 'td_kritis', log, `${sis}/${dia} mmHg`);
      unfitCount++;
    }
    if (spo2 > 0 && spo2 <= cfg.spo2_unfit_max) {
      pushTrigger(unfitMap, 'spo2_kritis', log, `SpO₂ ${spo2}%`);
      unfitCount++;
    }
    if (suhu >= cfg.suhu_unfit_high_min) {
      pushTrigger(unfitMap, 'demam_tinggi', log, `${suhu}°C`);
      unfitCount++;
    }
    if (nadi > 0 && (nadi <= cfg.nadi_unfit_low_max || nadi > cfg.nadi_observasi_high_max)) {
      pushTrigger(unfitMap, 'nadi_darurat', log, `${nadi} bpm`);
      unfitCount++;
    }
    if (unfitCount === 0 && log.status_final === 'Merah') {
      const oldDiaOnly = dia >= 100 && sis < cfg.sistolik_unfit_min;
      if (!oldDiaOnly) pushTrigger(unfitMap, 'unfit_lainnya', log, log.catatan_petugas || 'Unfit Klinis');
    }
  }

  const finalize = (map: typeof obsMap, alwaysKeep: string[]): ClinicalBucket[] => {
    return Object.values(map)
      .filter((b) => b.jumlah_kejadian > 0 || alwaysKeep.includes(b.kode))
      .map((b) => {
        const personel = Object.values(b.personel_map)
          .map((p) => ({
            ...p,
            riwayat_detail: [...p.riwayat_detail].sort((a, c) =>
              `${c.tanggal_raw}|${c.shift}`.localeCompare(`${a.tanggal_raw}|${a.shift}`)
            ),
          }))
          .sort((a, c) => c.jumlah_kali - a.jumlah_kali || a.nama.localeCompare(c.nama));
        return {
          kode: b.kode,
          is_bp: b.is_bp,
          judul: b.judul,
          kriteria: b.kriteria,
          rekomendasi: b.rekomendasi,
          jumlah_kejadian: b.jumlah_kejadian,
          jumlah_orang: personel.length,
          personel,
        };
      })
      .sort((a, b) => b.jumlah_orang - a.jumlah_orang);
  };

  return {
    observasiBreakdown: finalize(obsMap, ['td_tinggi', 'suhu_tinggi']),
    unfitBreakdown: finalize(unfitMap, ['td_kritis', 'demam_tinggi']),
  };
}

export function buildFtwFrequencyClusters(
  employees: Employee[],
  hadirLogs: FitToWorkLog[]
) {
  const byEmp = new Map<number, FitToWorkLog[]>();
  for (const l of hadirLogs) {
    const arr = byEmp.get(l.employee_id) || [];
    arr.push(l);
    byEmp.set(l.employee_id, arr);
  }

  let maxCek = 0;
  const stats = employees.map((emp) => {
    const empLogs = byEmp.get(emp.id) || [];
    const tot = empLogs.length;
    if (tot > maxCek) maxCek = tot;
    const h = empLogs.filter((l) => l.status_final === 'Hijau').length;
    const k = empLogs.filter((l) => l.status_final === 'Kuning').length;
    const m = empLogs.filter((l) => l.status_final === 'Merah').length;
    return { emp, empLogs, tot, h, k, m };
  });

  const enriched: EmployeeWithFtwStats[] = stats.map(({ emp, tot, h, k, m }) => {
    const rasio_fit = tot > 0 ? Math.round(((h + k) / tot) * 1000) / 10 : 0;
    const rasio_kepatuhan = maxCek > 0 && tot > 0 ? Math.min(100, Math.round((tot / maxCek) * 1000) / 10) : 0;
    const cluster_key: 'sering' | 'jarang' | 'tidak_patuh' =
      tot > 9 ? 'sering' : tot >= 1 ? 'jarang' : 'tidak_patuh';
    const cluster_label =
      cluster_key === 'sering'
        ? 'Sering Fit to Work'
        : cluster_key === 'jarang'
        ? 'Jarang Fit to Work'
        : 'Tidak Patuh Fit to Work';
    const cluster_sub =
      cluster_key === 'sering'
        ? 'Frekuensi cek > 9x (≥ 10x)'
        : cluster_key === 'jarang'
        ? 'Frekuensi cek 1–9x'
        : 'Belum pernah cek (0x)';
    const rekomendasi_tindak =
      cluster_key === 'tidak_patuh'
        ? '• Tidak Patuh Fit to Work (0x cek): Wajib ikuti pemeriksaan sebelum shift bersama Kepala Regu.'
        : cluster_key === 'jarang'
        ? `• Jarang Fit to Work (${tot}x cek): Tingkatkan konsistensi pemeriksaan FTW sebelum shift bersama Kepala Regu.`
        : `• Kondisi Sehat & Sering Fit to Work (${tot}x cek): Pertahankan kedisiplinan pemeriksaan FTW sebelum shift.`;

    return {
      ...emp,
      total_cek: tot,
      total_fit: h,
      total_kuning: k,
      total_merah: m,
      rasio_fit,
      rasio_kepatuhan,
      cluster_key,
      cluster_label,
      cluster_sub,
      rekomendasi_tindak,
    };
  });

  const sering = enriched
    .filter((e) => e.cluster_key === 'sering')
    .sort((a, b) => b.total_cek - a.total_cek || b.total_fit - a.total_fit || a.nama_lengkap.localeCompare(b.nama_lengkap));
  const jarang = enriched
    .filter((e) => e.cluster_key === 'jarang')
    .sort((a, b) => b.total_cek - a.total_cek || a.nama_lengkap.localeCompare(b.nama_lengkap));
  const tidak_patuh = enriched
    .filter((e) => e.cluster_key === 'tidak_patuh')
    .sort((a, b) => a.nama_lengkap.localeCompare(b.nama_lengkap));

  return { employees: enriched, sering, jarang, tidak_patuh, maxCek };
}