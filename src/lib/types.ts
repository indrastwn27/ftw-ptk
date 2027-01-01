export interface Profile {
  id: string;
  name: string;
  email: string;
  role: 'super_admin' | 'admin' | 'petugas';
  jabatan: string | null;
  nipp_petugas: string | null;
  signature_path: string | null;
  is_active: boolean;
}

export interface Employee {
  id: number;
  nipp_nrp: string | null;
  nama_lengkap: string;
  tanggal_lahir: string | null;
  golongan_darah: string | null;
  status_karyawan: 'Organik' | 'TAD' | string;
  jabatan: string;
  group_regu: string;
  is_active: boolean;
  foto: string | null;
}

export interface EvalRecommendation {
  judul: string;
  rekomendasi_karyawan: string;
  rekomendasi_petugas: string;
}

export interface FitToWorkLog {
  id: number;
  employee_id: number;
  petugas_id?: string | null;
  tanggal: string; // YYYY-MM-DD
  shift: 'I' | 'II' | 'III' | string;
  grup?: string | null;
  status_kehadiran: 'Hadir' | 'Tidak Cek' | 'Sakit' | 'Izin' | 'Cuti' | 'Dinas' | string;
  suhu_badan: number;
  saturasi: number;
  sistolik: number;
  diastolik: number;
  map_score: number | null;
  nadi: number;
  berat_badan: number | null;
  status_sistem?: 'Hijau' | 'Kuning' | 'Merah' | null;
  status_final: 'Hijau' | 'Kuning' | 'Merah' | null;
  eval_detail?: {
    reasons?: string[];
    recommendations?: EvalRecommendation[];
  } | null;
  catatan_petugas?: string | null;
  catatan?: string | null;
  employee?: Employee;
}

export interface FtwSetting {
  id?: number;
  sistolik_normal_min: number;
  sistolik_normal_max: number;
  sistolik_unfit_min: number;
  sistolik_darurat_min: number;
  spo2_normal_min: number;
  spo2_unfit_max: number;
  nadi_unfit_low_max: number;
  nadi_normal_min: number;
  nadi_normal_max: number;
  nadi_observasi_high_max: number;
  suhu_unfit_low_max: number;
  suhu_normal_min: number;
  suhu_normal_max: number;
  suhu_unfit_high_min: number;
  suhu_darurat_min: number;
  ref_tekanan_darah: string | null;
  ref_spo2: string | null;
  ref_nadi: string | null;
  ref_suhu: string | null;
  catatan_operasional: string | null;
}

export const DEFAULT_FTW_SETTING: FtwSetting = {
  sistolik_normal_min: 100,
  sistolik_normal_max: 149,
  sistolik_unfit_min: 160,
  sistolik_darurat_min: 180,
  spo2_normal_min: 95,
  spo2_unfit_max: 90,
  nadi_unfit_low_max: 50,
  nadi_normal_min: 60,
  nadi_normal_max: 100,
  nadi_observasi_high_max: 130,
  suhu_unfit_low_max: 35.0,
  suhu_normal_min: 36.0,
  suhu_normal_max: 37.5,
  suhu_unfit_high_min: 38.5,
  suhu_darurat_min: 40.0,
  ref_tekanan_darah:
    'World Health Organization (WHO). Hypertension [Internet]. 2025 Sep 25. Tersedia pada: https://www.who.int/news-room/fact-sheets/detail/hypertension',
  ref_spo2:
    'Brewster M, Heinzmann C, Sharma S. Oxygen saturation. In: StatPearls [Internet]. Treasure Island (FL): StatPearls Publishing; 2026; NHS England (2021).',
  ref_nadi:
    'Sammito S, et al. Guideline for the application of heart rate and heart rate variability in occupational medicine. J Occup Med Toxicol. 2024;19:15; Kusumoto FM, et al. 2018 ACC/AHA/HRS guideline.',
  ref_suhu:
    'Kukus Y, Supit W, Lintong F. Suhu tubuh: homeostasis dan efek terhadap kinerja tubuh manusia. Jurnal Biomedik (JBM). 2009;1(2):107–118.',
  catatan_operasional:
    'Referensi di atas digunakan sebagai landasan klinis umum dan panduan edukasi MCU. Penetapan ambang batas status operasional Fit to Work (Hijau/Kuning/Merah) pada sistem ini—termasuk evaluasi tekanan darah berbasis nilai Sistolik—telah disesuaikan dengan standar operasional internal Divisi HSSE IPC TPK Pontianak.',
};

export function calcAge(birthDate: string | null | undefined): number | null {
  if (!birthDate) return null;
  const dob = new Date(birthDate);
  if (Number.isNaN(dob.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
  return age;
}