import ExcelJS from 'exceljs';
import { Employee, FitToWorkLog, FtwSetting } from './types';
import { analyzeObservationAndUnfit, buildFtwFrequencyClusters } from './analytics';

const NAVY = 'FF003B73';
const NAVY_DARK = 'FF07213A';
const TEAL = 'FF0F766E';
const SLATE_BG = 'FFF8FAFC';
const BORDER_COLOR = 'FFCBD5E1';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: BORDER_COLOR } },
  left: { style: 'thin', color: { argb: BORDER_COLOR } },
  bottom: { style: 'thin', color: { argb: BORDER_COLOR } },
  right: { style: 'thin', color: { argb: BORDER_COLOR } },
};

async function downloadWorkbook(wb: ExcelJS.Workbook, filename: string) {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function fetchPelindoLogo(wb: ExcelJS.Workbook): Promise<number | null> {
  try {
    const res = await fetch('/images/logo-pelindo.png');
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return wb.addImage({ buffer: buf, extension: 'png' });
  } catch {
    return null;
  }
}

function fmtDmy(ymd: string): string {
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : ymd;
}

function calcRowHeight(text: string, charsPerLine = 52, minHeight = 26): number {
  const lines = String(text || '')
    .split('\n')
    .reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
  return Math.max(minHeight, lines * 14 + 10);
}

function addOfficialKop(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  logoId: number | null,
  title: string,
  metaLine: string,
  totalCols: number
) {
  const rightStart = Math.max(totalCols - 2, 4);
  const midEnd = rightStart - 1;

  ws.mergeCells(1, 1, 3, 2);
  const conf = ws.getCell(1, 1);
  conf.value = 'CONFIDENTIAL';
  conf.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF9F1239' } };
  conf.alignment = { vertical: 'middle', horizontal: 'center' };

  ws.mergeCells(1, 3, 1, midEnd);
  const t1 = ws.getCell(1, 3);
  t1.value = title;
  t1.font = { name: 'Calibri', size: 12, bold: true, color: { argb: NAVY_DARK } };
  t1.alignment = { vertical: 'middle', horizontal: 'center' };

  ws.mergeCells(2, 3, 2, midEnd);
  const t2 = ws.getCell(2, 3);
  t2.value = 'TPK PONTIANAK - PT PELINDO TERMINAL PETIKEMAS (DIVISI HSSE)';
  t2.font = { name: 'Calibri', size: 9, bold: true, color: { argb: NAVY } };
  t2.alignment = { vertical: 'middle', horizontal: 'center' };

  ws.mergeCells(3, 3, 3, midEnd);
  const t3 = ws.getCell(3, 3);
  t3.value = metaLine;
  t3.font = { name: 'Calibri', size: 8.5, italic: true, color: { argb: 'FF475569' } };
  t3.alignment = { vertical: 'middle', horizontal: 'center' };

  ws.mergeCells(1, rightStart, 2, totalCols);
  ws.mergeCells(3, rightStart, 3, totalCols);
  const now = new Date();
  const docCode = `TPK-PNK-FTW ${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getFullYear()).slice(-2)}`;
  const codeCell = ws.getCell(3, rightStart);
  codeCell.value = docCode;
  codeCell.font = { name: 'Calibri', size: 7.5, color: { argb: 'FF64748B' } };
  codeCell.alignment = { vertical: 'middle', horizontal: 'center' };

  for (let r = 1; r <= 3; r++) {
    for (let c = 1; c <= totalCols; c++) {
      const cell = ws.getCell(r, c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      cell.border = {
        top: r === 1 ? { style: 'medium', color: { argb: NAVY } } : undefined,
        bottom: r === 3 ? { style: 'medium', color: { argb: NAVY } } : undefined,
        left: c === 1 || c === 3 || c === rightStart ? { style: 'thin', color: { argb: BORDER_COLOR } } : undefined,
        right: c === totalCols ? { style: 'medium', color: { argb: NAVY } } : undefined,
      };
    }
  }

  ws.getRow(1).height = 20;
  ws.getRow(2).height = 17;
  ws.getRow(3).height = 16;
  ws.getRow(4).height = 8;

  if (logoId !== null) {
    ws.addImage(logoId, {
      tl: { col: rightStart - 0.85, row: 0.15 },
      ext: { width: 112, height: 30 },
    });
  }
}

function addSectionLabel(ws: ExcelJS.Worksheet, rowIdx: number, text: string, totalCols: number) {
  ws.mergeCells(rowIdx, 1, rowIdx, totalCols);
  const c = ws.getCell(rowIdx, 1);
  c.value = text;
  c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: NAVY } };
  c.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(rowIdx).height = 18;
}

function styleHeaderRow(
  ws: ExcelJS.Worksheet,
  rowIndex: number,
  headers: string[],
  widths: number[],
  bgColor = NAVY
) {
  const row = ws.getRow(rowIndex);
  headers.forEach((h, i) => {
    const cell = row.getCell(i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
    if (widths[i]) ws.getColumn(i + 1).width = widths[i];
  });
  row.height = 22;
}

function styleDataRow(row: ExcelJS.Row, rowIdx: number, centerCols: number[] = [], height = 22) {
  const isEven = rowIdx % 2 === 1;
  row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    cell.font = { name: 'Calibri', size: 9, color: { argb: 'FF1E293B' } };
    if (isEven) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SLATE_BG } };
    }
    cell.border = THIN_BORDER;
    cell.alignment = {
      vertical: 'middle',
      horizontal: centerCols.includes(colNumber) ? 'center' : 'left',
      wrapText: true,
    };
  });
  row.height = height;
}

function paintBadge(cell: ExcelJS.Cell, bg: string, fg: string, bold = true) {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
  cell.font = { name: 'Calibri', size: 9, bold, color: { argb: fg } };
  cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
}

export async function exportRecapMultiSheetExcel(params: {
  startDate: string;
  endDate: string;
  grup?: string;
  shift?: string;
  employees: Employee[];
  hadirLogs: FitToWorkLog[];
  setting: FtwSetting;
}) {
  const { startDate, endDate, grup = 'ALL', shift = 'ALL', employees, hadirLogs, setting } = params;
  const clusters = buildFtwFrequencyClusters(employees, hadirLogs);
  const { observasiBreakdown, unfitBreakdown } = analyzeObservationAndUnfit(hadirLogs, setting);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'E-FIT TPK Pontianak (HSSE)';
  const logoId = await fetchPelindoLogo(wb);

  const totalCek = hadirLogs.length;
  const totalFit = hadirLogs.filter((l) => l.status_final === 'Hijau').length;
  const totalObs = hadirLogs.filter((l) => l.status_final === 'Kuning').length;
  const totalUnfit = hadirLogs.filter((l) => l.status_final === 'Merah').length;
  const rasioFitGlobal = totalCek > 0 ? Math.round(((totalFit + totalObs) / totalCek) * 1000) / 10 : 0;
  const rasioRisikoGlobal = totalCek > 0 ? Math.round((totalUnfit / totalCek) * 1000) / 10 : 0;
  const printedAt = new Date().toLocaleString('id-ID', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const metaLine = `Periode: ${fmtDmy(startDate)} s/d ${fmtDmy(endDate)} • Group: ${grup} • Shift: ${shift} • Dicetak: ${printedAt}`;

  // ================= SHEET 1: REKAPITULASI FTW =================
  const ws1 = wb.addWorksheet('Rekapitulasi FTW');
  const colWidths1 = [5, 16, 25, 8, 24, 10, 7, 7, 8, 8, 13, 10, 11, 21, 52];
  colWidths1.forEach((w, i) => { ws1.getColumn(i + 1).width = w; });

  addOfficialKop(wb, ws1, logoId, 'LAPORAN REKAPITULASI & REKOMENDASI FIT TO WORK (FTW)', metaLine, 15);

  // Bagian I: KPI Global
  addSectionLabel(ws1, 5, 'I. RINGKASAN KESIAPAN KERJA (KPI GLOBAL)', 15);
  const kpiBlocks = [
    { start: 1, end: 2, label: 'TOTAL PEMERIKSAAN', val: totalCek, bg: 'FFFFFFFF', fg: NAVY_DARK },
    { start: 3, end: 4, label: 'STATUS FIT', val: totalFit, bg: 'FFD1FAE5', fg: 'FF065F46' },
    { start: 5, end: 6, label: 'STATUS OBSERVASI', val: totalObs, bg: 'FFFEF3C7', fg: 'FF92400E' },
    { start: 7, end: 8, label: 'STATUS UNFIT', val: totalUnfit, bg: 'FFFEE2E2', fg: 'FF991B1B' },
    { start: 9, end: 10, label: 'RASIO FIT (%)', val: `${rasioFitGlobal}%`, bg: 'FFD1FAE5', fg: 'FF065F46' },
    { start: 11, end: 12, label: 'RASIO RISIKO (%)', val: `${rasioRisikoGlobal}%`, bg: 'FFFEE2E2', fg: 'FF991B1B' },
    {
      start: 13, end: 15, label: 'SERING / JARANG / TIDAK PATUH',
      val: `${clusters.sering.length} Sering / ${clusters.jarang.length} Jarang / ${clusters.tidak_patuh.length} Tidak Patuh`,
      bg: 'FFF8FAFC', fg: 'FF1E293B',
    },
  ];
  ws1.getRow(6).height = 20;
  ws1.getRow(7).height = 22;
  kpiBlocks.forEach((b) => {
    ws1.mergeCells(6, b.start, 6, b.end);
    ws1.mergeCells(7, b.start, 7, b.end);
    const hCell = ws1.getCell(6, b.start);
    hCell.value = b.label;
    hCell.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FFFFFFFF' } };
    hCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    hCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    const vCell = ws1.getCell(7, b.start);
    vCell.value = b.val;
    vCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: b.fg } };
    vCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: b.bg } };
    vCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    for (let c = b.start; c <= b.end; c++) {
      ws1.getCell(6, c).border = THIN_BORDER;
      ws1.getCell(7, c).border = THIN_BORDER;
    }
  });
  ws1.getRow(8).height = 10;

  // Bagian II: Ringkasan Temuan & Rekomendasi
  addSectionLabel(ws1, 9, 'II. RINGKASAN TEMUAN & REKOMENDASI TINDAK LANJUT DIVISI HSSE', 15);
  ws1.mergeCells(10, 2, 10, 4);
  ws1.mergeCells(10, 5, 10, 10);
  ws1.mergeCells(10, 11, 10, 15);
  const h2Map: Array<[number, string]> = [
    [1, 'NO'],
    [2, 'ASPEK EVALUASI'],
    [5, 'RINGKASAN TEMUAN DATA'],
    [11, 'REKOMENDASI TINDAK LANJUT HSSE'],
  ];
  ws1.getRow(10).height = 22;
  for (let c = 1; c <= 15; c++) {
    const cell = ws1.getCell(10, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TEAL } };
    cell.border = THIN_BORDER;
  }
  h2Map.forEach(([col, text]) => {
    const cell = ws1.getCell(10, col);
    cell.value = text;
    cell.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  const topObs = observasiBreakdown[0];
  const topUnfit = unfitBreakdown[0];
  const obsNames = topObs ? topObs.personel.slice(0, 4).map((p) => p.nama).join(', ') : '';
  const obsExtra = topObs && topObs.personel.length > 4 ? ` (+${topObs.personel.length - 4} personel lainnya)` : '';

  const findings = [
    [
      1,
      'Prioritas Pengendalian Observasi',
      topObs
        ? `Penyebab tertinggi status Observasi adalah ${topObs.judul} sebanyak ${topObs.personel.length} personel (${topObs.personel.reduce((sum, p) => sum + p.jumlah_kali, 0)} kejadian), antara lain: ${obsNames}${obsExtra}.`
        : 'Tidak ditemukan kejadian status Observasi (Kuning) pada periode ini.',
      topObs ? topObs.rekomendasi : 'Pertahankan pola hidup sehat dan kepatuhan screening FTW sebelum shift.',
    ],
    [
      2,
      'Tindak Lanjut Status Unfit',
      topUnfit
        ? `Penyebab utama Unfit adalah ${topUnfit.judul} (${topUnfit.personel.length} personel, ${topUnfit.personel.reduce((sum, p) => sum + p.jumlah_kali, 0)} kejadian).`
        : 'Nihil — tidak ada personel berstatus Unfit pada periode ini.',
      topUnfit
        ? topUnfit.rekomendasi
        : 'Pertahankan pengawasan ketat K3 dan kesiapan kerja personel di lapangan.',
    ],
    [
      3,
      'Kepatuhan Keikutsertaan FTW',
      `Dari total ${clusters.employees.length} pekerja, sebanyak ${clusters.sering.length} orang kategori Sering Fit to Work, ${clusters.jarang.length} orang Jarang Fit to Work, dan ${clusters.tidak_patuh.length} orang Tidak Patuh Fit to Work (0x cek).`,
      'Lakukan briefing kepatuhan K3 bersama Kepala Regu bagi pekerja Jarang & Tidak Patuh FTW agar rutin mengikuti screening sebelum shift.',
    ],
  ];

  findings.forEach((f, idx) => {
    const r = 11 + idx;
    ws1.mergeCells(r, 2, r, 4);
    ws1.mergeCells(r, 5, r, 10);
    ws1.mergeCells(r, 11, r, 15);
    ws1.getCell(r, 1).value = f[0];
    ws1.getCell(r, 2).value = f[1];
    ws1.getCell(r, 5).value = f[2];
    ws1.getCell(r, 11).value = f[3];
    for (let c = 1; c <= 15; c++) {
      const cell = ws1.getCell(r, c);
      cell.font = { name: 'Calibri', size: 8.5, bold: c === 2, color: { argb: 'FF1E293B' } };
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: c === 1 ? 'center' : 'left', wrapText: true };
    }
    ws1.getRow(r).height = Math.max(calcRowHeight(String(f[2]), 58, 28), calcRowHeight(String(f[3]), 48, 28));
  });
  ws1.getRow(14).height = 10;

  // Bagian III: Matriks Rekapitulasi Per Karyawan
  addSectionLabel(ws1, 15, 'III. MATRIKS REKAPITULASI PER KARYAWAN, KLASTER KEPATUHAN & REKOMENDASI', 15);
  const h3 = [
    'NO', 'NIP', 'NAMA KARYAWAN', 'GOLDAR', 'JABATAN', 'GROUP', 'CEK',
    'HIJAU', 'KUNING', 'MERAH', 'KEPATUHAN FTW', 'RASIO FIT', 'RASIO RISIKO', 'KLASTER FTW', 'REKOMENDASI TINDAK LANJUT',
  ];
  styleHeaderRow(ws1, 16, h3, colWidths1, NAVY);

  clusters.employees.forEach((e, i) => {
    const rasioRisiko = e.total_cek > 0 ? Math.round((e.total_merah / e.total_cek) * 1000) / 10 : 0;
    const row = ws1.addRow([
      i + 1,
      e.nipp_nrp || '-',
      e.nama_lengkap,
      e.golongan_darah || '-',
      e.jabatan,
      e.group_regu,
      e.total_cek,
      e.total_fit,
      e.total_kuning,
      e.total_merah,
      `${e.rasio_kepatuhan}%`,
      e.total_cek > 0 ? `${e.rasio_fit}%` : '-',
      e.total_cek > 0 ? `${rasioRisiko}%` : '-',
      e.cluster_label,
      e.rekomendasi_tindak,
    ]);
    styleDataRow(row, i, [1, 2, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14], calcRowHeight(e.rekomendasi_tindak, 52, 26));
    if (e.total_fit > 0) row.getCell(8).font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF065F46' } };
    if (e.total_kuning > 0) row.getCell(9).font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF92400E' } };
    if (e.total_merah > 0) row.getCell(10).font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF991B1B' } };
    if (e.cluster_label.includes('Tidak Patuh')) paintBadge(row.getCell(14), 'FFFEE2E2', 'FF991B1B');
    else if (e.cluster_label.includes('Jarang')) paintBadge(row.getCell(14), 'FFFEF3C7', 'FF92400E');
    else paintBadge(row.getCell(14), 'FFD1FAE5', 'FF065F46');
  });

  // ================= SHEET 2: OBSERVASI & UNFIT =================
  const ws2 = wb.addWorksheet('Observasi & Unfit');
  const hObs = ['NO', 'LEVEL', 'FAKTOR PENYEBAB', 'NAMA PERSONEL', 'GROUP', 'JUMLAH', 'NILAI TERAKHIR', 'TGL TERAKHIR', 'REKOMENDASI HSSE'];
  const wObs = [6, 18, 30, 26, 11, 10, 16, 14, 48];
  wObs.forEach((w, i) => { ws2.getColumn(i + 1).width = w; });
  addOfficialKop(wb, ws2, logoId, 'RINCIAN KEJADIAN OBSERVASI & UNFIT', metaLine, hObs.length);
  styleHeaderRow(ws2, 5, hObs, wObs, NAVY);

  let idx2 = 0;
  unfitBreakdown.forEach((u) => {
    u.personel.forEach((p) => {
      idx2++;
      const row = ws2.addRow([idx2, 'UNFIT', u.judul, p.nama, p.grup, `${p.jumlah_kali}x`, p.nilai_terakhir, p.tanggal_terakhir, u.rekomendasi]);
      styleDataRow(row, idx2, [1, 2, 5, 6, 7, 8], calcRowHeight(u.rekomendasi, 48, 24));
      paintBadge(row.getCell(2), 'FFFEE2E2', 'FF991B1B');
    });
  });
  observasiBreakdown.forEach((o) => {
    o.personel.forEach((p) => {
      idx2++;
      const row = ws2.addRow([idx2, 'OBSERVASI', o.judul, p.nama, p.grup, `${p.jumlah_kali}x`, p.nilai_terakhir, p.tanggal_terakhir, o.rekomendasi]);
      styleDataRow(row, idx2, [1, 2, 5, 6, 7, 8], calcRowHeight(o.rekomendasi, 48, 24));
      paintBadge(row.getCell(2), 'FFFEF3C7', 'FF92400E');
    });
  });
  if (idx2 === 0) {
    ws2.mergeCells(6, 1, 6, hObs.length);
    const c = ws2.getCell(6, 1);
    c.value = 'Nihil — tidak ada kejadian Observasi atau Unfit pada periode ini.';
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.font = { italic: true, color: { argb: 'FF059669' } };
  }

  // ================= SHEET 3: KLASTERISASI FTW =================
  const ws3 = wb.addWorksheet('Klasterisasi FTW');
  const hKlas = ['NO', 'KLASTER KEPATUHAN', 'NAMA LENGKAP', 'NIPP / NRP', 'GROUP', 'TOTAL PEMERIKSAAN', 'KEPATUHAN', 'RASIO FIT', 'REKOMENDASI HSSE'];
  const wKlas = [6, 24, 28, 18, 11, 11, 12, 12, 50];
  wKlas.forEach((w, i) => { ws3.getColumn(i + 1).width = w; });
  addOfficialKop(wb, ws3, logoId, 'KLASTERISASI KEPATUHAN PEMERIKSAAN FIT TO WORK', metaLine, hKlas.length);
  styleHeaderRow(ws3, 5, hKlas, wKlas, NAVY);

  const ordered = [...clusters.sering, ...clusters.jarang, ...clusters.tidak_patuh];
  ordered.forEach((e, i) => {
    const row = ws3.addRow([
      i + 1, e.cluster_label, e.nama_lengkap, e.nipp_nrp || '-', e.group_regu,
      e.total_cek, `${e.rasio_kepatuhan}%`, e.total_cek > 0 ? `${e.rasio_fit}%` : '-', e.rekomendasi_tindak,
    ]);
    styleDataRow(row, i, [1, 2, 4, 5, 6, 7, 8], calcRowHeight(e.rekomendasi_tindak, 50, 26));
    if (e.cluster_label.includes('Tidak Patuh')) paintBadge(row.getCell(2), 'FFFEE2E2', 'FF991B1B');
    else if (e.cluster_label.includes('Jarang')) paintBadge(row.getCell(2), 'FFFEF3C7', 'FF92400E');
    else paintBadge(row.getCell(2), 'FFD1FAE5', 'FF065F46');
  });

  await downloadWorkbook(wb, `Laporan_FTW_TPK_Pontianak_${startDate}_sd_${endDate}.xlsx`);
}

export async function exportUnfitBreakdownExcel(params: {
  startDate: string;
  endDate: string;
  hadirLogs: FitToWorkLog[];
  setting: FtwSetting;
}) {
  const { startDate, endDate, hadirLogs, setting } = params;
  const { unfitBreakdown, observasiBreakdown } = analyzeObservationAndUnfit(hadirLogs, setting);
  const wb = new ExcelJS.Workbook();
  const logoId = await fetchPelindoLogo(wb);
  const headers = ['NO', 'KATEGORI', 'FAKTOR PENYEBAB', 'NAMA PERSONEL', 'GROUP', 'KEJADIAN', 'NILAI TERAKHIR', 'TGL TERAKHIR', 'REKOMENDASI HSSE'];
  const widths = [6, 18, 30, 26, 11, 10, 16, 14, 48];
  const metaLine = `Periode: ${fmtDmy(startDate)} s/d ${fmtDmy(endDate)} • Dicetak: ${new Date().toLocaleString('id-ID')}`;

  const fillSheet = (name: string, title: string, label: string, bg: string, fg: string, list: typeof unfitBreakdown) => {
    const ws = wb.addWorksheet(name);
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    addOfficialKop(wb, ws, logoId, title, metaLine, headers.length);
    styleHeaderRow(ws, 5, headers, widths, NAVY);
    let n = 0;
    list.forEach((item) => {
      item.personel.forEach((p) => {
        n++;
        const row = ws.addRow([n, label, item.judul, p.nama, p.grup, `${p.jumlah_kali}x`, p.nilai_terakhir, p.tanggal_terakhir, item.rekomendasi]);
        styleDataRow(row, n, [1, 2, 5, 6, 7, 8], calcRowHeight(item.rekomendasi, 48, 24));
        paintBadge(row.getCell(2), bg, fg);
      });
    });
    if (n === 0) {
      ws.mergeCells(6, 1, 6, headers.length);
      const c = ws.getCell(6, 1);
      c.value = `Nihil — tidak ada kejadian ${label} pada periode ini.`;
      c.alignment = { vertical: 'middle', horizontal: 'center' };
      c.font = { italic: true, color: { argb: 'FF059669' } };
    }
  };

  fillSheet('Rincian Unfit', 'RINCIAN PENYEBAB STATUS UNFIT', 'UNFIT', 'FFFEE2E2', 'FF991B1B', unfitBreakdown);
  fillSheet('Rincian Observasi', 'RINCIAN PENYEBAB STATUS OBSERVASI (KUNING)', 'OBSERVASI', 'FFFEF3C7', 'FF92400E', observasiBreakdown);

  await downloadWorkbook(wb, `Rincian_Unfit_Observasi_${startDate}_sd_${endDate}.xlsx`);
}

export async function exportTrendMultiSheetExcel(params: {
  periodeAwal: string;
  periodeAkhir: string;
  k: number;
  summary: { total: number; membaik: number; stabil: number; memburuk: number };
  migrations: Array<{
    id: number;
    nama: string;
    nip: string;
    grup: string;
    fromC: number;
    fromL: string;
    toC: number;
    toL: string;
    deltaMap: number;
    status: 'Membaik' | 'Stabil' | 'Memburuk';
  }>;
}) {
  const { periodeAwal, periodeAkhir, k, summary, migrations } = params;
  const wb = new ExcelJS.Workbook();
  const logoId = await fetchPelindoLogo(wb);
  const metaLine = `Periode: ${periodeAwal} → ${periodeAkhir} • K = ${k} • Dicetak: ${new Date().toLocaleString('id-ID')}`;

  const ws1 = wb.addWorksheet('Ringkasan');
  [36, 26].forEach((w, i) => { ws1.getColumn(i + 1).width = w; });
  styleHeaderRow(ws1, 1, ['INDIKATOR TREN KLASTER', 'NILAI'], [36, 26], NAVY);
  [
    ['Periode Perbandingan', `${periodeAwal} → ${periodeAkhir}`],
    ['Jumlah Klaster (K)', `K = ${k}`],
    ['Total Karyawan Dibandingkan', summary.total],
    ['Membaik (Turun Risiko)', summary.membaik],
    ['Stabil', summary.stabil],
    ['Memburuk (Naik Risiko)', summary.memburuk],
  ].forEach((r, i) => styleDataRow(ws1.addRow(r), i, [2]));

  const ws2 = wb.addWorksheet('Detail Perpindahan');
  const h2 = ['NO', 'NIPP / NRP', 'NAMA LENGKAP', 'GROUP', 'KLASTER AWAL', 'KLASTER AKHIR', 'DELTA MAP', 'STATUS TREN'];
  const w2 = [6, 18, 28, 12, 24, 24, 12, 16];
  w2.forEach((w, i) => { ws2.getColumn(i + 1).width = w; });
  addOfficialKop(wb, ws2, logoId, 'DETAIL PERPINDAHAN KLASTER KARYAWAN', metaLine, h2.length);
  styleHeaderRow(ws2, 5, h2, w2, NAVY);
  migrations.forEach((m, i) => {
    const row = ws2.addRow([i + 1, m.nip, m.nama, m.grup, `C${m.fromC} - ${m.fromL}`, `C${m.toC} - ${m.toL}`, m.deltaMap, m.status]);
    styleDataRow(row, i, [1, 4, 7, 8]);
    if (m.status === 'Memburuk') paintBadge(row.getCell(8), 'FFFEE2E2', 'FF991B1B');
    else if (m.status === 'Membaik') paintBadge(row.getCell(8), 'FFD1FAE5', 'FF065F46');
    else paintBadge(row.getCell(8), 'FFE2E8F0', 'FF334155');
  });

  const priority = migrations.filter((m) => m.status === 'Memburuk' || m.toC === k);
  const ws3 = wb.addWorksheet('Prioritas HSSE');
  const h3 = ['NO', 'PRIORITAS', 'NIPP / NRP', 'NAMA LENGKAP', 'GROUP', 'TRANSISI', 'DELTA MAP', 'TINDAK LANJUT HSSE'];
  const w3 = [6, 14, 18, 28, 12, 14, 12, 42];
  w3.forEach((w, i) => { ws3.getColumn(i + 1).width = w; });
  addOfficialKop(wb, ws3, logoId, 'DAFTAR PRIORITAS PEMANTAUAN HSSE', metaLine, h3.length);
  styleHeaderRow(ws3, 5, h3, w3, NAVY);
  priority.forEach((m, i) => {
    const prio = m.status === 'Memburuk' && m.toC === k ? 'Kritis' : m.toC === k ? 'Tinggi' : 'Sedang';
    const row = ws3.addRow([i + 1, prio, m.nip, m.nama, m.grup, `C${m.fromC} → C${m.toC}`, m.deltaMap, 'Evaluasi medis HSSE & pemantauan berkala sebelum shift.']);
    styleDataRow(row, i, [1, 2, 5, 6, 7]);
    paintBadge(row.getCell(2), prio === 'Kritis' ? 'FFFEE2E2' : 'FFFEF3C7', prio === 'Kritis' ? 'FF991B1B' : 'FF92400E');
  });

  const ws4 = wb.addWorksheet('Rekonsiliasi');
  styleHeaderRow(ws4, 1, ['KOMPONEN', 'JUMLAH'], [36, 16], NAVY);
  [
    ['Total Dibandingkan di Kedua Bulan', summary.total],
    ['Total Masuk Daftar Prioritas HSSE', priority.length],
  ].forEach((r, i) => styleDataRow(ws4.addRow(r), i, [2]));

  await downloadWorkbook(wb, `Tren_Klaster_4Sheet_${periodeAwal}_vs_${periodeAkhir}_K${k}.xlsx`);
}

export async function exportEmployeeExcel(employee: Employee, logs: FitToWorkLog[]) {
  const wb = new ExcelJS.Workbook();
  const logoId = await fetchPelindoLogo(wb);
  const ws = wb.addWorksheet('Report HSSE Individu');
  const headers = ['NO', 'TANGGAL', 'SHIFT', 'KEHADIRAN', 'SUHU (°C)', 'SpO₂ (%)', 'SISTOLIK', 'DIASTOLIK', 'MAP', 'NADI', 'BERAT (kg)', 'STATUS FINAL', 'CATATAN'];
  const widths = [6, 13, 8, 13, 11, 10, 10, 10, 9, 9, 11, 14, 34];
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  addOfficialKop(
    wb,
    ws,
    logoId,
    `REPORT HSSE INDIVIDU — ${employee.nama_lengkap.toUpperCase()}`,
    `NIPP/NRP: ${employee.nipp_nrp || '-'} • Jabatan: ${employee.jabatan} • Group ${employee.group_regu}`,
    headers.length
  );
  styleHeaderRow(ws, 5, headers, widths, NAVY);

  logs.forEach((l, i) => {
    const isHadir = (l.status_kehadiran || 'Hadir') === 'Hadir';
    const row = ws.addRow([
      i + 1, l.tanggal.slice(0, 10), l.shift, l.status_kehadiran || 'Hadir',
      isHadir && l.suhu_badan ? l.suhu_badan : '-',
      isHadir && l.saturasi ? l.saturasi : '-',
      isHadir && l.sistolik ? l.sistolik : '-',
      isHadir && l.diastolik ? l.diastolik : '-',
      isHadir && l.map_score ? l.map_score : '-',
      isHadir && l.nadi ? l.nadi : '-',
      isHadir && l.berat_badan ? l.berat_badan : '-',
      l.status_final || l.status_kehadiran || '-',
      l.catatan_petugas || l.catatan || '-',
    ]);
    styleDataRow(row, i, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    if (l.status_final === 'Hijau') paintBadge(row.getCell(12), 'FFD1FAE5', 'FF065F46');
    else if (l.status_final === 'Kuning') paintBadge(row.getCell(12), 'FFFEF3C7', 'FF92400E');
    else if (l.status_final === 'Merah') paintBadge(row.getCell(12), 'FFFEE2E2', 'FF991B1B');
  });

  const safeName = employee.nama_lengkap.replace(/[^A-Za-z0-9_-]/g, '_');
  await downloadWorkbook(wb, `Report_HSSE_FTW_${safeName}.xlsx`);
}


export interface OperationalRiskExcelRow {
  nip: string;
  nama: string;
  jabatan: string;
  grup: string;
  usia: number;
  total_cek: number;
  mean_map: number;
  mean_nadi: number;
  mean_suhu: number;
  rasio_tidak_fit: number;
  proporsi_shift_malam: number;
  tingkat_risiko: string;
  catatan_singkat: string;
  rekomendasi: string;
}

export interface OperationalExcludedExcelRow {
  nip: string;
  nama: string;
  jabatan: string;
  grup: string;
  total_cek: number;
}

export async function exportOperationalRiskExcel(params: {
  periodeLabel: string;
  grupLabel: string;
  selectedOnly: boolean;
  minCek: number;
  rows: OperationalRiskExcelRow[];
  excludedRows: OperationalExcludedExcelRow[];
  filename: string;
}) {
  const { periodeLabel, grupLabel, selectedOnly, minCek, rows, excludedRows, filename } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'E-FIT TPK Pontianak';
  wb.created = new Date();

  const logoId = await fetchPelindoLogo(wb);

  const ws = wb.addWorksheet('Laporan Risiko', {
    views: [{ state: 'frozen', ySplit: 6 }],
  });

  if (logoId !== null) {
    ws.addImage(logoId, {
      tl: { col: 0, row: 0 },
      ext: { width: 120, height: 42 },
    });
  }

  ws.mergeCells('C1:P1');
  const titleCell = ws.getCell('C1');
  titleCell.value = selectedOnly
    ? `LAPORAN PROFIL RISIKO KESEHATAN PEKERJA TERPILIH (${rows.length} ORANG)`
    : 'LAPORAN PEMETAAN RISIKO KESEHATAN PEKERJA (FIT TO WORK)';
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: NAVY_DARK } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(1).height = 24;

  ws.mergeCells('C2:P2');
  const subCell = ws.getCell('C2');
  subCell.value = `PT Pelindo Terminal Petikemas — TPK Pontianak | Periode: ${periodeLabel} | Group: ${grupLabel}`;
  subCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(2).height = 18;

  const tinggiCount = rows.filter((r) => r.tingkat_risiko.includes('Tinggi')).length;
  const sedangCount = rows.filter((r) => r.tingkat_risiko.includes('Sedang')).length;
  const rendahCount = rows.length - tinggiCount - sedangCount;

  ws.mergeCells('A4:P4');
  const sumCell = ws.getCell('A4');
  sumCell.value = `Ringkasan: Total ${rows.length} pekerja • Risiko Tinggi: ${tinggiCount} • Risiko Sedang: ${sedangCount} • Risiko Rendah: ${rendahCount}${!selectedOnly ? ` • ${minCek === 1 ? 'Belum Ada Pemeriksaan' : 'Belum Cukup Data'}: ${excludedRows.length}` : ''}`;
  sumCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: NAVY } };
  sumCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SLATE_BG } };
  sumCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sumCell.border = THIN_BORDER;
  ws.getRow(4).height = 22;

  const headers = [
    'No',
    'NIPP',
    'Nama Pekerja',
    'Jabatan',
    'Group',
    'Usia (Th)',
    'Total Pemeriksaan',
    'Status Data',
    'Rata-rata Tekanan Darah (mmHg)',
    'Rata-rata Nadi (bpm)',
    'Rata-rata Suhu (°C)',
    'Tidak Fit (%)',
    'Shift Malam (%)',
    'Tingkat Risiko',
    'Catatan Singkat',
    'Rekomendasi HSSE',
  ];

  const headerRow = ws.getRow(6);
  headerRow.height = 28;
  headers.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });

  rows.forEach((r, idx) => {
    const row = ws.getRow(7 + idx);
    const values = [
      idx + 1,
      r.nip,
      r.nama,
      r.jabatan,
      r.grup,
      r.usia,
      r.total_cek,
      r.total_cek === 1 ? 'Baru 1x pemeriksaan' : 'Memadai',
      Number(r.mean_map.toFixed(1)),
      r.mean_nadi > 0 ? Number(r.mean_nadi.toFixed(1)) : '-',
      r.mean_suhu > 0 ? Number(r.mean_suhu.toFixed(1)) : '-',
      `${Number(r.rasio_tidak_fit.toFixed(1))}%`,
      `${Number(r.proporsi_shift_malam.toFixed(1))}%`,
      r.tingkat_risiko,
      r.catatan_singkat,
      r.rekomendasi,
    ];

    values.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SLATE_BG } };
      }
      const isLeft = i === 2 || i === 3 || i === 14 || i === 15;
      cell.alignment = {
        vertical: 'middle',
        horizontal: isLeft ? 'left' : 'center',
        wrapText: i === 3 || i === 14 || i === 15,
      };
    });

    const riskCell = row.getCell(14);
    if (r.tingkat_risiko.includes('Tinggi')) {
      riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
      riskCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF9F1239' } };
    } else if (r.tingkat_risiko.includes('Sedang')) {
      riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      riskCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF92400E' } };
    } else {
      riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
      riskCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF065F46' } };
    }

    if (r.total_cek === 1) {
      const statusCell = row.getCell(8);
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      statusCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF92400E' } };
    }

    row.height = 28;
  });

  const colWidths = [6, 16, 26, 30, 12, 10, 10, 14, 18, 14, 14, 13, 14, 16, 34, 48];
  colWidths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  if (!selectedOnly) {
    const sheet2Name = minCek === 1 ? 'Belum Ada Pemeriksaan' : 'Belum Cukup Data';
    const ws2 = wb.addWorksheet(sheet2Name, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });

    ws2.mergeCells('A1:F1');
    const t2 = ws2.getCell('A1');
    t2.value = `DAFTAR PEKERJA ${sheet2Name.toUpperCase()} — PERIODE ${periodeLabel.toUpperCase()}`;
    t2.font = { name: 'Calibri', size: 12, bold: true, color: { argb: NAVY_DARK } };
    ws2.getRow(1).height = 22;

    ws2.mergeCells('A2:F2');
    const s2 = ws2.getCell('A2');
    s2.value = `Group: ${grupLabel} | Total: ${excludedRows.length} pekerja`;
    s2.font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
    ws2.getRow(2).height = 18;

    const h2 = ['No', 'NIPP', 'Nama Pekerja', 'Jabatan', 'Group', 'Total Pemeriksaan'];
    const hr2 = ws2.getRow(4);
    hr2.height = 24;
    h2.forEach((h, i) => {
      const c = hr2.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TEAL } };
      c.alignment = { vertical: 'middle', horizontal: 'center' };
      c.border = THIN_BORDER;
    });

    excludedRows.forEach((ex, idx) => {
      const row = ws2.getRow(5 + idx);
      row.height = 21;
      [idx + 1, ex.nip, ex.nama, ex.jabatan, ex.grup, ex.total_cek].forEach((v, i) => {
        const c = row.getCell(i + 1);
        c.value = v;
        c.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
        c.border = THIN_BORDER;
        if (idx % 2 === 1) {
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SLATE_BG } };
        }
        c.alignment = {
          vertical: 'middle',
          horizontal: i === 2 || i === 3 ? 'left' : 'center',
          wrapText: i === 3,
        };
      });
    });

    [6, 16, 28, 36, 14, 14].forEach((w, i) => {
      ws2.getColumn(i + 1).width = w;
    });
  }

  await downloadWorkbook(wb, filename);
}
