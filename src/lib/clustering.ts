import { calcAge, Employee, FitToWorkLog } from './types';

const FEATURE_KEYS = [
  'usia',
  'mean_map',
  'std_map',
  'mean_nadi',
  'mean_suhu',
  'rasio_tidak_fit',
  'proporsi_shift_malam',
] as const;

const RISK_WEIGHTS = [0.1, 0.2, 0.12, 0.1, 0.08, 0.3, 0.1];

export interface ClusterDatasetRow {
  employee_id: number;
  nip: string;
  nama: string;
  jabatan: string;
  grup: string;
  usia_asli: number | null;
  usia: number;
  total_cek: number;
  mean_map: number;
  std_map: number;
  mean_nadi: number;
  mean_suhu: number;
  rasio_tidak_fit: number;
  proporsi_shift_malam: number;
  normalized: number[];
  norm_assoc: Record<string, number>;
}

const dist = (a: number[], b: number[]) =>
  Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export function runKMeansAnalysis(
  employees: Employee[],
  logs: FitToWorkLog[],
  periode = 'ALL',
  kInput = 3,
  minCekInput = 3,
  dateRange?: { startDate?: string; endDate?: string }
) {
  const k = Math.max(2, Math.min(4, kInput));
  const minCek = Math.max(1, minCekInput);

  const logsByEmp = new Map<number, FitToWorkLog[]>();
  for (const l of logs) {
    if ((l.status_kehadiran || 'Hadir') !== 'Hadir' || !(l.sistolik > 0) || !(l.diastolik > 0)) continue;
    const tgl = (l.tanggal || '').slice(0, 10);
    if (dateRange?.startDate && tgl < dateRange.startDate) continue;
    if (dateRange?.endDate && tgl > dateRange.endDate) continue;
    if (!dateRange?.startDate && !dateRange?.endDate && periode !== 'ALL' && !tgl.startsWith(periode)) continue;
    const list = logsByEmp.get(l.employee_id) || [];
    list.push(l);
    logsByEmp.set(l.employee_id, list);
  }

  const sortedEmps = [...employees].sort((a, b) => a.nama_lengkap.localeCompare(b.nama_lengkap) || a.id - b.id);
  const ages: number[] = [];
  for (const e of sortedEmps) {
    const cnt = (logsByEmp.get(e.id) || []).length;
    const age = calcAge(e.tanggal_lahir);
    if (cnt >= minCek && age !== null) ages.push(age);
  }
  ages.sort((a, b) => a - b);
  const fallbackUsia = ages.length
    ? ages.length % 2 === 0
      ? Math.round((ages[ages.length / 2 - 1] + ages[ages.length / 2]) / 2)
      : ages[Math.floor(ages.length / 2)]
    : 35;

  const rawDataset: Omit<ClusterDatasetRow, 'normalized' | 'norm_assoc'>[] = [];
  const excluded: Array<{ employee_id: number; nip: string; nama: string; jabatan: string; grup: string; total_cek: number; kurang_cek: number }> = [];

  for (const emp of sortedEmps) {
    const empLogs = logsByEmp.get(emp.id) || [];
    const count = empLogs.length;
    if (count < minCek) {
      excluded.push({
        employee_id: emp.id,
        nip: emp.nipp_nrp || '-',
        nama: emp.nama_lengkap,
        jabatan: emp.jabatan || '-',
        grup: emp.group_regu || '-',
        total_cek: count,
        kurang_cek: minCek - count,
      });
      continue;
    }

    const mapVals = empLogs.map((l) =>
      l.map_score && l.map_score > 0 ? Number(l.map_score) : round(l.diastolik + (l.sistolik - l.diastolik) / 3, 2)
    );
    const meanMap = mapVals.reduce((s, v) => s + v, 0) / count;
    const stdMap = count > 1 ? Math.sqrt(mapVals.reduce((s, v) => s + (v - meanMap) ** 2, 0) / count) : 0;

    const validNadi = empLogs.filter((l) => l.nadi > 0).map((l) => l.nadi);
    const validSuhu = empLogs.filter((l) => l.suhu_badan > 0).map((l) => Number(l.suhu_badan));
    const unfitCount = empLogs.filter((l) => l.status_final === 'Kuning' || l.status_final === 'Merah').length;
    const nightCount = empLogs.filter((l) => l.shift === 'III').length;
    const usiaAsli = calcAge(emp.tanggal_lahir);

    rawDataset.push({
      employee_id: emp.id,
      nip: emp.nipp_nrp || '-',
      nama: emp.nama_lengkap,
      jabatan: emp.jabatan || '-',
      grup: emp.group_regu || '-',
      usia_asli: usiaAsli,
      usia: usiaAsli ?? fallbackUsia,
      total_cek: count,
      mean_map: round(meanMap, 2),
      std_map: round(stdMap, 2),
      mean_nadi: validNadi.length ? round(validNadi.reduce((s, v) => s + v, 0) / validNadi.length, 2) : 0,
      mean_suhu: validSuhu.length ? round(validSuhu.reduce((s, v) => s + v, 0) / validSuhu.length, 2) : 0,
      rasio_tidak_fit: round((unfitCount / count) * 100, 2),
      proporsi_shift_malam: round((nightCount / count) * 100, 2),
    });
  }

  if (rawDataset.length < k) {
    return {
      success: false as const,
      message: `Data tidak mencukupi. Ditemukan ${rawDataset.length} karyawan (minimal ${minCek}x pemeriksaan), butuh minimal ${k} karyawan.`,
      meta: { periode, k, min_cek: minCek, total_raw: sortedEmps.length, total_samples: rawDataset.length, total_excluded: excluded.length, fallback_usia: fallbackUsia, excluded },
    };
  }

  // Min-Max Normalization
  const mins: Record<string, number> = {};
  const maxs: Record<string, number> = {};
  for (const fk of FEATURE_KEYS) {
    const col = rawDataset.map((r) => r[fk]);
    mins[fk] = Math.min(...col);
    maxs[fk] = Math.max(...col);
  }

  const dataset: ClusterDatasetRow[] = rawDataset.map((row) => {
    const norm_assoc: Record<string, number> = {};
    const normalized: number[] = [];
    for (const fk of FEATURE_KEYS) {
      const range = maxs[fk] - mins[fk];
      const val = range > 0 ? round((row[fk] - mins[fk]) / range, 6) : 0;
      norm_assoc[fk] = val;
      normalized.push(val);
    }
    return { ...row, normalized, norm_assoc };
  });

  const vectors = dataset.map((d) => d.normalized);

  const runSingleK = (targetK: number) => {
    const t0 = performance.now();
    const n = vectors.length;
    const dims = vectors[0].length;
    const scored = vectors.map((v, idx) => ({ idx, score: v.reduce((s, x, d) => s + x * RISK_WEIGHTS[d], 0) }));
    scored.sort((a, b) => a.score - b.score);
    let centroids = Array.from({ length: targetK }, (_, c) => {
      const pos = Math.min(n - 1, Math.max(0, Math.floor((c + 0.5) * (n / targetK))));
      return [...vectors[scored[pos].idx]];
    });

    const assignments = new Array<number>(n).fill(0);
    let iterations = 0;

    for (let iter = 1; iter <= 100; iter++) {
      iterations = iter;
      let changed = false;
      for (let i = 0; i < n; i++) {
        let best = 0;
        let bestD = Infinity;
        for (let c = 0; c < targetK; c++) {
          const d = dist(vectors[i], centroids[c]);
          if (d < bestD) { bestD = d; best = c; }
        }
        if (assignments[i] !== best) { assignments[i] = best; changed = true; }
      }

      const sums = Array.from({ length: targetK }, () => new Array<number>(dims).fill(0));
      const counts = new Array<number>(targetK).fill(0);
      for (let i = 0; i < n; i++) {
        const c = assignments[i];
        counts[c]++;
        for (let d = 0; d < dims; d++) sums[c][d] += vectors[i][d];
      }

      let maxShift = 0;
      const nextCentroids = centroids.map((oldC, c) => {
        const nextC = counts[c] > 0 ? sums[c].map((s) => s / counts[c]) : [...oldC];
        maxShift = Math.max(maxShift, dist(oldC, nextC));
        return nextC;
      });
      centroids = nextCentroids;
      if (!changed || maxShift < 1e-6) break;
    }

    const sse = round(vectors.reduce((s, v, i) => s + dist(v, centroids[assignments[i]]) ** 2, 0), 4);
    const order = centroids
      .map((c, oldId) => ({ oldId, score: c.reduce((s, x, d) => s + x * RISK_WEIGHTS[d], 0) }))
      .sort((a, b) => a.score - b.score);

    const labels =
      targetK === 2
        ? ['Risiko Rendah', 'Risiko Tinggi']
        : targetK === 3
        ? ['Risiko Rendah', 'Risiko Sedang', 'Risiko Tinggi']
        : ['Risiko Sangat Rendah', 'Risiko Rendah', 'Risiko Sedang', 'Risiko Tinggi'];

    const oldToNew = new Map<number, number>();
    order.forEach((o, newIdx) => oldToNew.set(o.oldId, newIdx));
    const mappedAssign = assignments.map((oldId) => oldToNew.get(oldId) ?? 0);
    const orderedCenters = order.map((o) => centroids[o.oldId]);

    const profiles = order.map((_, newIdx) => {
      const members = dataset.filter((_, i) => mappedAssign[i] === newIdx);
      const avg: Record<string, number> = {};
      for (const fk of FEATURE_KEYS) {
        avg[fk] = members.length ? round(members.reduce((s, m) => s + m[fk], 0) / members.length, 2) : 0;
      }
      const label = labels[newIdx] || `Klaster ${newIdx + 1}`;
      const rekomendasi =
        label === 'Risiko Tinggi'
          ? 'Prioritas pembinaan medis HSSE. Wajib evaluasi dokter perusahaan sebelum penugasan berisiko tinggi dan pengendalian faktor hipertensi/kelelahan.'
          : label === 'Risiko Sedang'
          ? 'Perlu pemantauan berkala pada tekanan darah, suhu, dan kelelahan shift malam. Disarankan istirahat cukup dan evaluasi pola makan.'
          : 'Kondisi tanda vital stabil dan siap kerja optimal. Lanjutkan pemantauan rutin setiap awal shift.';
      return { cluster_id: newIdx + 1, cluster_label: label, member_count: members.length, avg_features: avg, rekomendasi_klaster: rekomendasi };
    });

    // Silhouette & DBI
    const clusters: number[][] = Array.from({ length: targetK }, () => []);
    mappedAssign.forEach((c, i) => clusters[c].push(i));

    let silSum = 0;
    for (let i = 0; i < n; i++) {
      const own = clusters[mappedAssign[i]];
      if (own.length <= 1) continue;
      const a = own.reduce((s, j) => (i === j ? s : s + dist(vectors[i], vectors[j])), 0) / (own.length - 1);
      let b = Infinity;
      for (let c = 0; c < targetK; c++) {
        if (c === mappedAssign[i] || !clusters[c].length) continue;
        const avgD = clusters[c].reduce((s, j) => s + dist(vectors[i], vectors[j]), 0) / clusters[c].length;
        if (avgD < b) b = avgD;
      }
      if (b < Infinity && Math.max(a, b) > 0) silSum += (b - a) / Math.max(a, b);
    }
    const silhouette = round(silSum / n, 4);

    const scatter = clusters.map((m, c) => (m.length ? m.reduce((s, idx) => s + dist(vectors[idx], orderedCenters[c]), 0) / m.length : 0));
    let dbiSum = 0;
    let activeC = 0;
    for (let i = 0; i < targetK; i++) {
      if (!clusters[i].length) continue;
      activeC++;
      let maxR = 0;
      for (let j = 0; j < targetK; j++) {
        if (i === j || !clusters[j].length) continue;
        const r = (scatter[i] + scatter[j]) / Math.max(dist(orderedCenters[i], orderedCenters[j]), 1e-9);
        if (r > maxR) maxR = r;
      }
      dbiSum += maxR;
    }
    const dbi = activeC ? round(dbiSum / activeC, 4) : 0;

    return {
      k: targetK,
      assignments: mappedAssign,
      centers: orderedCenters,
      cluster_profiles: profiles,
      iterations,
      execution_time_ms: round(performance.now() - t0, 2),
      sse,
      silhouette,
      dbi,
    };
  };

  const selected = runSingleK(k);
  const sensitivityRows = [2, 3, 4].map((kv) => (kv === k ? selected : runSingleK(kv)));

  return {
    success: true as const,
    data: {
      periode,
      k,
      min_cek: minCek,
      total_raw: sortedEmps.length,
      total_samples: dataset.length,
      total_excluded: excluded.length,
      fallback_usia: fallbackUsia,
      excluded,
      dataset,
      kmeans: selected,
      sensitivityRows,
    },
  };
}