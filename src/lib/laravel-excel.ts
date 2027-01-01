import ExcelJS from 'exceljs';
import { createClient } from '@/lib/supabase/client';
import { calcAge, Employee, FitToWorkLog, FtwSetting } from './types';

const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function parseYmd(ymd?: string | null): Date | null {
  if (!ymd) return null;
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function fmtDmy(ymd?: string | null): string {
  if (!ymd) return '-';
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : ymd;
}

function fmtLongDateId(ymd?: string | null): string {
  const dt = parseYmd(ymd);
  if (!dt) return '-';
  return `${HARI_ID[dt.getDay()]}, ${String(dt.getDate()).padStart(2, '0')} ${BULAN_ID[dt.getMonth()]} ${dt.getFullYear()}`;
}

function fmtNowDmyHm(): string {
  const n = new Date();
  const dd = String(n.getDate()).padStart(2, '0');
  const mm = String(n.getMonth() + 1).padStart(2, '0');
  const yyyy = n.getFullYear();
  const hh = String(n.getHours()).padStart(2, '0');
  const mi = String(n.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
}

function fmtCodeMmYy(): string {
  const n = new Date();
  return `TPK-PNK-FTW ${String(n.getMonth() + 1).padStart(2, '0')}/${String(n.getFullYear()).slice(-2)}`;
}

function calcMap(log?: FitToWorkLog | null): number | string {
  if (!log) return '-';
  if (log.map_score && Number(log.map_score) > 0) return Number(log.map_score);
  if (Number(log.sistolik) > 0 && Number(log.diastolik) > 0) {
    return Math.round((Number(log.sistolik) + 2 * Number(log.diastolik)) / 3);
  }
  return '-';
}

async function fetchPelindoLogoBase64(): Promise<string | null> {
  try {
    const res = await fetch('/images/logo-pelindo.png');
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function fetchPetugasMap(): Promise<Record<string, string>> {
  try {
    const supabase = createClient();
    const { data } = await supabase.from('profiles').select('id, name');
    const map: Record<string, string> = {};
    for (const p of data || []) {
      if (p.id && p.name) map[String(p.id)] = String(p.name);
    }
    return map;
  } catch {
    return {};
  }
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF1E293B' } },
  bottom: { style: 'thin', color: { argb: 'FF1E293B' } },
  left: { style: 'thin', color: { argb: 'FF1E293B' } },
  right: { style: 'thin', color: { argb: 'FF1E293B' } },
};

function styleHeaderCell(cell: ExcelJS.Cell) {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF003B73' } };
  cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  cell.border = HEADER_BORDER;
}

function styleDataCell(cell: ExcelJS.Cell, align: 'left' | 'center' | 'right' = 'left', bold = false) {
  cell.font = { name: 'Arial', size: 9, bold, color: { argb: 'FF0F172A' } };
  cell.alignment = { horizontal: align, vertical: 'middle', wrapText: true };
  cell.border = THIN_BORDER;
}

function applyStatusStyle(cell: ExcelJS.Cell, status?: string | null) {
  styleDataCell(cell, 'center', true);
  if (status === 'Hijau') {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
    cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF166534' } };
  } else if (status === 'Kuning') {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF92400E' } };
  } else if (status === 'Merah') {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
    cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF9F1239' } };
  }
}

function addLaravelKop(params: {
  wb: ExcelJS.Workbook;
  ws: ExcelJS.Worksheet;
  totalCols: number;
  title: string;
  metaText: string;
  logoBase64: string | null;
}) {
  const { wb, ws, totalCols, title, metaText, logoBase64 } = params;
  const titleEndCol = totalCols - 3;
  const logoStartCol = totalCols - 2;

  ws.getRow(1).height = 26;
  ws.getRow(2).height = 20;
  ws.getRow(3).height = 18;
  ws.getRow(4).height = 10;

  ws.mergeCells(1, 1, 3, 2);
  const conf = ws.getCell(1, 1);
  conf.value = 'CONFIDENTIAL';
  conf.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFEA580C' } };
  conf.alignment = { horizontal: 'center', vertical: 'middle' };
  for (let r = 1; r <= 3; r++) {
    for (let c = 1; c <= 2; c++) {
      ws.getCell(r, c).border = {
        top: r === 1 ? { style: 'medium', color: { argb: 'FFEA580C' } } : undefined,
        bottom: r === 3 ? { style: 'medium', color: { argb: 'FFEA580C' } } : undefined,
        left: c === 1 ? { style: 'medium', color: { argb: 'FFEA580C' } } : undefined,
        right: c === 2 ? { style: 'medium', color: { argb: 'FFEA580C' } } : undefined,
      };
    }
  }

  ws.mergeCells(1, 3, 1, titleEndCol);
  const cTitle = ws.getCell(1, 3);
  cTitle.value = title;
  cTitle.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF0A2540' } };
  cTitle.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(2, 3, 2, titleEndCol);
  const cSub = ws.getCell(2, 3);
  cSub.value = 'TPK PONTIANAK - PT PELINDO TERMINAL PETIKEMAS (DIVISI HSSE)';
  cSub.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF003B73' } };
  cSub.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(3, 3, 3, titleEndCol);
  const cMeta = ws.getCell(3, 3);
  cMeta.value = metaText;
  cMeta.font = { name: 'Arial', size: 8.5, color: { argb: 'FF334155' } };
  cMeta.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(1, logoStartCol, 2, totalCols);
  if (logoBase64) {
    const imgId = wb.addImage({ base64: logoBase64, extension: 'png' });
    ws.addImage(imgId, {
      tl: { col: logoStartCol - 0.85, row: 0.15 },
      ext: { width: 122, height: 42 },
    });
  } else {
    const cLogo = ws.getCell(1, logoStartCol);
    cLogo.value = 'PELINDO';
    cLogo.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF003B73' } };
    cLogo.alignment = { horizontal: 'right', vertical: 'middle' };
  }

  ws.mergeCells(3, logoStartCol, 3, totalCols);
  const cCode = ws.getCell(3, logoStartCol);
  cCode.value = fmtCodeMmYy();
  cCode.font = { name: 'Arial', size: 8, bold: true, color: { argb: 'FF0A2540' } };
  cCode.alignment = { horizontal: 'right', vertical: 'middle' };

  for (let c = 3; c <= totalCols; c++) {
    ws.getCell(3, c).border = {
      bottom: { style: 'medium', color: { argb: 'FF0A2540' } },
    };
  }
}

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

/**
 * 1. Format Excel Harian FTW (disamakan dengan excel_daily.blade.php)
 */
export async function exportDailyFtwLaravelExcel(params: {
  tanggal: string;
  grup: string;
  shift: string;
  employees: Employee[];
  logsByEmp: Record<number, FitToWorkLog | undefined>;
}) {
  const { tanggal, grup, shift, employees, logsByEmp } = params;
  const [logoBase64, petugasMap] = await Promise.all([fetchPelindoLogoBase64(), fetchPetugasMap()]);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Shift_${shift}`);
  const widths = [6, 16, 28, 12, 26, 11, 10, 14, 15, 9, 11, 14, 28, 20];
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  addLaravelKop({
    wb,
    ws,
    totalCols: 14,
    title: 'LEMBAR PEMERIKSAAN HARIAN FIT TO WORK (FTW)',
    metaText: `Tanggal: ${fmtLongDateId(tanggal)}   |   Group: ${grup}   |   Shift: ${shift}   |   Dicetak: ${fmtNowDmyHm()}`,
    logoBase64,
  });

  const headers = [
    'NO', 'NIP', 'NAMA PERSONEL', 'GOL. DARAH', 'JABATAN',
    'SUHU (°C)', 'SPO2 (%)', 'TENSI (MMHG)', 'TENSI RATA-RATA',
    'NADI', 'BERAT (KG)', 'STATUS FTW', 'CATATAN', 'PEMERIKSA',
  ];
  const hRow = ws.getRow(5);
  hRow.height = 24;
  headers.forEach((h, i) => {
    const cell = hRow.getCell(i + 1);
    cell.value = h;
    styleHeaderCell(cell);
  });

  employees.forEach((emp, idx) => {
    const log = logsByEmp[emp.id];
    const isHadir = log && (log.status_kehadiran || 'Hadir') === 'Hadir';
    const tensi = isHadir && Number(log.sistolik) > 0 && Number(log.diastolik) > 0
      ? `${log.sistolik}/${log.diastolik}`
      : '-';
    const pemeriksa = log?.petugas_id ? (petugasMap[log.petugas_id] || '-') : '-';
    const statusText = !log
      ? 'Belum Diperiksa'
      : isHadir
        ? (log.status_final || '-')
        : log.status_kehadiran;

    const r = ws.getRow(6 + idx);
    r.height = 20;
    const vals = [
      idx + 1,
      emp.nipp_nrp || '-',
      emp.nama_lengkap,
      emp.golongan_darah || '-',
      emp.jabatan || '-',
      isHadir && Number(log.suhu_badan) > 0 ? Number(log.suhu_badan) : '-',
      isHadir && Number(log.saturasi) > 0 ? Number(log.saturasi) : '-',
      tensi,
      isHadir ? calcMap(log) : '-',
      isHadir && Number(log.nadi) > 0 ? Number(log.nadi) : '-',
      isHadir && log.berat_badan ? Number(log.berat_badan) : '-',
      statusText,
      log?.catatan_petugas || log?.catatan || '',
      pemeriksa,
    ];
    vals.forEach((v, i) => {
      const c = r.getCell(i + 1);
      c.value = v;
      if (i === 1) {
        styleDataCell(c, 'center');
        c.numFmt = '@';
      } else if (i === 2) {
        styleDataCell(c, 'left', true);
      } else if (i === 4 || i === 12 || i === 13) {
        styleDataCell(c, 'left');
      } else if (i === 11) {
        if (isHadir) applyStatusStyle(c, log?.status_final);
        else styleDataCell(c, 'center', true);
      } else {
        styleDataCell(c, 'center');
      }
    });
  });

  await downloadWorkbook(wb, `Log_Harian_FTW_${tanggal}_Group_${grup}_Shift_${shift}.xlsx`);
}

/**
 * 2. Format Excel Rekapitulasi FTW Global (disamakan dengan excel_export.blade.php)
 */
export async function exportRecapLaravelExcel(params: {
  startDate: string;
  endDate: string;
  grup?: string;
  shift?: string;
  employees: Employee[];
  hadirLogs: FitToWorkLog[];
  setting?: FtwSetting;
}) {
  const { startDate, endDate, grup = 'ALL', shift = 'ALL', employees, hadirLogs } = params;
  const [logoBase64, petugasMap] = await Promise.all([fetchPelindoLogoBase64(), fetchPetugasMap()]);

  const totalCek = hadirLogs.length;
  const hijau = hadirLogs.filter((l) => l.status_final === 'Hijau').length;
  const kuning = hadirLogs.filter((l) => l.status_final === 'Kuning').length;
  const merah = hadirLogs.filter((l) => l.status_final === 'Merah').length;
  const persenFit = totalCek > 0 ? Math.round((hijau / totalCek) * 1000) / 10 : 0;

  const empMap = new Map<number, Employee>();
  employees.forEach((e) => empMap.set(e.id, e));

  const statsByEmp = new Map<number, { total: number; fit: number; kuning: number; merah: number }>();
  for (const l of hadirLogs) {
    const cur = statsByEmp.get(l.employee_id) || { total: 0, fit: 0, kuning: 0, merah: 0 };
    cur.total++;
    if (l.status_final === 'Hijau') cur.fit++;
    else if (l.status_final === 'Kuning') cur.kuning++;
    else if (l.status_final === 'Merah') cur.merah++;
    statsByEmp.set(l.employee_id, cur);
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Rekapitulasi FTW');
  const widths = [6, 13, 8, 10, 15, 25, 9, 22, 11, 10, 10, 10, 14, 9, 11, 13, 13, 18];
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  addLaravelKop({
    wb,
    ws,
    totalCols: 18,
    title: 'LAPORAN REKAPITULASI FIT TO WORK (FTW)',
    metaText: `Periode: ${fmtDmy(startDate)} s/d ${fmtDmy(endDate)}   |   Group: ${grup}   |   Shift: ${shift}   |   Dicetak: ${fmtNowDmyHm()}`,
    logoBase64,
  });

  const addSectionTitle = (rowNum: number, text: string) => {
    ws.mergeCells(rowNum, 1, rowNum, 18);
    const r = ws.getRow(rowNum);
    r.height = 22;
    for (let c = 1; c <= 18; c++) {
      const cell = r.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF94A3B8' } },
        bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
        left: c === 1 ? { style: 'thin', color: { argb: 'FF94A3B8' } } : undefined,
        right: c === 18 ? { style: 'thin', color: { argb: 'FF94A3B8' } } : undefined,
      };
    }
    const first = r.getCell(1);
    first.value = text;
    first.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF003B73' } };
    first.alignment = { horizontal: 'left', vertical: 'middle' };
  };

  // BAGIAN I: KPI GLOBAL
  let curRow = 5;
  addSectionTitle(curRow++, 'I. RINGKASAN KESIAPAN KERJA (KPI GLOBAL)');

  const kpiCols: Array<{ start: number; end: number; label: string; value: string | number; bg?: string; fg?: string }> = [
    { start: 1, end: 3, label: 'TOTAL PEMERIKSAAN', value: totalCek, fg: 'FF0F172A' },
    { start: 4, end: 7, label: 'STATUS FIT', value: hijau, bg: 'FFDCFCE7', fg: 'FF166534' },
    { start: 8, end: 11, label: 'STATUS OBSERVASI', value: kuning, bg: 'FFFEF3C7', fg: 'FF92400E' },
    { start: 12, end: 15, label: 'STATUS UNFIT', value: merah, bg: 'FFFFE4E6', fg: 'FF9F1239' },
    { start: 16, end: 18, label: 'RASIO KESIAPAN (%)', value: `${persenFit}%`, fg: 'FF003B73' },
  ];

  ws.getRow(curRow).height = 22;
  ws.getRow(curRow + 1).height = 24;
  kpiCols.forEach((k) => {
    ws.mergeCells(curRow, k.start, curRow, k.end);
    ws.mergeCells(curRow + 1, k.start, curRow + 1, k.end);
    for (let c = k.start; c <= k.end; c++) {
      styleHeaderCell(ws.getCell(curRow, c));
      styleDataCell(ws.getCell(curRow + 1, c), 'center', true);
      if (k.bg) {
        ws.getCell(curRow + 1, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: k.bg } };
      }
    }
    ws.getCell(curRow, k.start).value = k.label;
    const valCell = ws.getCell(curRow + 1, k.start);
    valCell.value = k.value;
    valCell.font = { name: 'Arial', size: 11, bold: true, color: { argb: k.fg || 'FF0F172A' } };
  });
  curRow += 3; // termasuk 1 baris kosong

  // BAGIAN II: MATRIKS REKAPITULASI PER KARYAWAN
  addSectionTitle(curRow++, 'II. MATRIKS REKAPITULASI PER KARYAWAN');
  const matHeaders: Array<{ start: number; end: number; label: string }> = [
    { start: 1, end: 1, label: 'NO' },
    { start: 2, end: 3, label: 'NIP' },
    { start: 4, end: 7, label: 'NAMA KARYAWAN' },
    { start: 8, end: 8, label: 'GOLDAR' },
    { start: 9, end: 11, label: 'JABATAN' },
    { start: 12, end: 12, label: 'GROUP' },
    { start: 13, end: 13, label: 'TOTAL PEMERIKSAAN' },
    { start: 14, end: 14, label: 'HIJAU' },
    { start: 15, end: 15, label: 'KUNING' },
    { start: 16, end: 16, label: 'MERAH' },
    { start: 17, end: 18, label: 'RASIO FIT' },
  ];
  ws.getRow(curRow).height = 22;
  matHeaders.forEach((h) => {
    if (h.end > h.start) ws.mergeCells(curRow, h.start, curRow, h.end);
    for (let c = h.start; c <= h.end; c++) styleHeaderCell(ws.getCell(curRow, c));
    ws.getCell(curRow, h.start).value = h.label;
  });
  curRow++;

  employees.forEach((emp, idx) => {
    const st = statsByEmp.get(emp.id) || { total: 0, fit: 0, kuning: 0, merah: 0 };
    const rasio = st.total > 0 ? `${Math.round((st.fit / st.total) * 1000) / 10}%` : '-';
    ws.getRow(curRow).height = 19;

    const cells: Array<{ start: number; end: number; val: string | number; align: 'left' | 'center'; bold?: boolean; color?: string; isText?: boolean }> = [
      { start: 1, end: 1, val: idx + 1, align: 'center' },
      { start: 2, end: 3, val: emp.nipp_nrp || '-', align: 'center', isText: true },
      { start: 4, end: 7, val: emp.nama_lengkap, align: 'left', bold: true },
      { start: 8, end: 8, val: emp.golongan_darah || '-', align: 'center' },
      { start: 9, end: 11, val: emp.jabatan || '-', align: 'left' },
      { start: 12, end: 12, val: emp.group_regu || '-', align: 'center' },
      { start: 13, end: 13, val: st.total, align: 'center', bold: true },
      { start: 14, end: 14, val: st.fit, align: 'center', bold: true, color: 'FF166534' },
      { start: 15, end: 15, val: st.kuning, align: 'center', bold: true, color: 'FF92400E' },
      { start: 16, end: 16, val: st.merah, align: 'center', bold: true, color: 'FF9F1239' },
      { start: 17, end: 18, val: rasio, align: 'center', bold: true },
    ];
    cells.forEach((item) => {
      if (item.end > item.start) ws.mergeCells(curRow, item.start, curRow, item.end);
      for (let c = item.start; c <= item.end; c++) styleDataCell(ws.getCell(curRow, c), item.align, !!item.bold);
      const cell = ws.getCell(curRow, item.start);
      cell.value = item.val;
      if (item.isText) cell.numFmt = '@';
      if (item.color) cell.font = { name: 'Arial', size: 9, bold: !!item.bold, color: { argb: item.color } };
    });
    curRow++;
  });

  curRow++; // 1 baris kosong

  // BAGIAN III: RINCIAN LOG PEMERIKSAAN HARIAN
  addSectionTitle(curRow++, 'III. RINCIAN LOG PEMERIKSAAN HARIAN');
  const logHeaders = [
    'NO', 'TANGGAL', 'SHIFT', 'GROUP', 'NIP', 'NAMA KARYAWAN', 'GOLDAR', 'JABATAN',
    'SUHU (°C)', 'SPO2 (%)', 'SISTOLIK', 'DIASTOLIK', 'TENSI RATA-RATA',
    'NADI', 'BERAT (KG)', 'STATUS SISTEM', 'STATUS FINAL', 'PEMERIKSA',
  ];
  ws.getRow(curRow).height = 24;
  logHeaders.forEach((h, i) => {
    const cell = ws.getCell(curRow, i + 1);
    cell.value = h;
    styleHeaderCell(cell);
  });
  curRow++;

  const sortedLogs = [...hadirLogs].sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  sortedLogs.forEach((log, idx) => {
    const emp = log.employee || empMap.get(log.employee_id);
    const pemeriksa = log.petugas_id ? (petugasMap[log.petugas_id] || '-') : '-';
    const r = ws.getRow(curRow);
    r.height = 19;
    const vals = [
      idx + 1,
      log.tanggal.slice(0, 10),
      log.shift || '-',
      log.grup || emp?.group_regu || '-',
      emp?.nipp_nrp || '-',
      emp?.nama_lengkap || '-',
      emp?.golongan_darah || '-',
      emp?.jabatan || '-',
      Number(log.suhu_badan) > 0 ? Number(log.suhu_badan) : '-',
      Number(log.saturasi) > 0 ? Number(log.saturasi) : '-',
      Number(log.sistolik) > 0 ? Number(log.sistolik) : '-',
      Number(log.diastolik) > 0 ? Number(log.diastolik) : '-',
      calcMap(log),
      Number(log.nadi) > 0 ? Number(log.nadi) : '-',
      log.berat_badan ? Number(log.berat_badan) : '-',
      log.status_sistem || log.status_final || '-',
      log.status_final || '-',
      pemeriksa,
    ];
    vals.forEach((v, i) => {
      const cell = r.getCell(i + 1);
      cell.value = v;
      if (i === 4) {
        styleDataCell(cell, 'left');
        cell.numFmt = '@';
      } else if (i === 5) {
        styleDataCell(cell, 'left', true);
      } else if (i === 7 || i === 17) {
        styleDataCell(cell, 'left');
      } else if (i === 16) {
        applyStatusStyle(cell, log.status_final);
      } else {
        styleDataCell(cell, 'center');
      }
    });
    curRow++;
  });

  await downloadWorkbook(wb, `Rekapitulasi_FTW_${startDate}_sd_${endDate}.xlsx`);
}

/**
 * 3. Format Excel Individu FTW (disamakan dengan excel_employee.blade.php)
 */
export async function exportEmployeeLaravelExcel(
  employee: Employee,
  logs: FitToWorkLog[],
  dateRange?: { startDate?: string; endDate?: string }
) {
  const [logoBase64, petugasMap] = await Promise.all([fetchPelindoLogoBase64(), fetchPetugasMap()]);

  const sorted = [...logs].sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  const hadir = sorted.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir');
  const totalCek = hadir.length;
  const hijau = hadir.filter((l) => l.status_final === 'Hijau').length;
  const kuning = hadir.filter((l) => l.status_final === 'Kuning').length;
  const merah = hadir.filter((l) => l.status_final === 'Merah').length;
  const persenFit = totalCek > 0 ? Math.round((hijau / totalCek) * 1000) / 10 : 0;

  const startDate = dateRange?.startDate || (sorted.length > 0 ? sorted[sorted.length - 1].tanggal : '');
  const endDate = dateRange?.endDate || (sorted.length > 0 ? sorted[0].tanggal : '');
  const periodeMeta = startDate && endDate ? `${fmtDmy(startDate)} s/d ${fmtDmy(endDate)}` : 'Semua Periode';

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Report HSSE Individu');
  const widths = [6, 13, 8, 11, 10, 10, 10, 15, 9, 11, 14, 28];
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  addLaravelKop({
    wb,
    ws,
    totalCols: 12,
    title: 'LAPORAN INDIVIDU FIT TO WORK (REPORT HSSE)',
    metaText: `Periode: ${periodeMeta}   |   Dicetak: ${fmtNowDmyHm()}`,
    logoBase64,
  });

  // IDENTITAS PERSONEL
  const age = calcAge(employee.tanggal_lahir);
  const tglLahirText = employee.tanggal_lahir
    ? `${fmtDmy(employee.tanggal_lahir)} (${age ?? '-'} Th)`
    : '-';
  const groupText = ['A', 'B', 'C', 'D'].includes(employee.group_regu)
    ? `Group ${employee.group_regu}`
    : (employee.group_regu || '-');

  const bioRows: Array<[string, string, string, string, boolean?]> = [
    ['NIP :', employee.nipp_nrp || '-', 'JABATAN :', employee.jabatan || '-', false],
    ['NAMA LENGKAP :', employee.nama_lengkap, 'GROUP REGU :', groupText, true],
    ['TANGGAL LAHIR :', tglLahirText, 'GOLONGAN DARAH :', employee.golongan_darah || '-', false],
  ];

  bioRows.forEach((br, idx) => {
    const rNum = 5 + idx;
    ws.getRow(rNum).height = 20;
    ws.mergeCells(rNum, 1, rNum, 2);
    ws.mergeCells(rNum, 3, rNum, 6);
    ws.mergeCells(rNum, 7, rNum, 8);
    ws.mergeCells(rNum, 9, rNum, 12);

    for (let c = 1; c <= 12; c++) {
      const cell = ws.getCell(rNum, c);
      cell.border = THIN_BORDER;
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
      if (c <= 2 || (c >= 7 && c <= 8)) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
      } else {
        cell.font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF0A2540' } };
      }
    }
    ws.getCell(rNum, 1).value = br[0];
    ws.getCell(rNum, 3).value = br[1];
    if (idx === 0) ws.getCell(rNum, 3).numFmt = '@';
    if (br[4]) ws.getCell(rNum, 3).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF0A2540' } };
    ws.getCell(rNum, 7).value = br[2];
    ws.getCell(rNum, 9).value = br[3];
    if (idx === 2) ws.getCell(rNum, 9).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF0A2540' } };
  });

  // RINGKASAN KPI INDIVIDU
  const kpiRow = 9;
  ws.getRow(kpiRow).height = 22;
  ws.getRow(kpiRow + 1).height = 22;
  const kpis: Array<{ s: number; e: number; label: string; val: string | number; bg?: string; fg?: string }> = [
    { s: 1, e: 2, label: 'TOTAL PEMERIKSAAN', val: totalCek },
    { s: 3, e: 4, label: 'FIT', val: hijau, bg: 'FFDCFCE7', fg: 'FF166534' },
    { s: 5, e: 7, label: 'OBSERVASI', val: kuning, bg: 'FFFEF3C7', fg: 'FF92400E' },
    { s: 8, e: 9, label: 'UNFIT', val: merah, bg: 'FFFFE4E6', fg: 'FF9F1239' },
    { s: 10, e: 12, label: 'RASIO KESIAPAN', val: `${persenFit}%`, fg: 'FF003B73' },
  ];
  kpis.forEach((k) => {
    ws.mergeCells(kpiRow, k.s, kpiRow, k.e);
    ws.mergeCells(kpiRow + 1, k.s, kpiRow + 1, k.e);
    for (let c = k.s; c <= k.e; c++) {
      styleHeaderCell(ws.getCell(kpiRow, c));
      styleDataCell(ws.getCell(kpiRow + 1, c), 'center', true);
      if (k.bg) ws.getCell(kpiRow + 1, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: k.bg } };
    }
    ws.getCell(kpiRow, k.s).value = k.label;
    const vc = ws.getCell(kpiRow + 1, k.s);
    vc.value = k.val;
    if (k.fg) vc.font = { name: 'Arial', size: 10, bold: true, color: { argb: k.fg } };
  });

  // RIWAYAT PEMERIKSAAN DETAIL
  const headerRow = 12;
  ws.getRow(headerRow).height = 24;
  const headers = [
    'NO', 'TANGGAL', 'SHIFT', 'SUHU (°C)', 'SPO2 (%)', 'SISTOLIK',
    'DIASTOLIK', 'TENSI RATA-RATA', 'NADI', 'BERAT (KG)', 'STATUS FINAL', 'CATATAN / PEMERIKSA',
  ];
  headers.forEach((h, i) => {
    const cell = ws.getCell(headerRow, i + 1);
    cell.value = h;
    styleHeaderCell(cell);
  });

  if (sorted.length === 0) {
    ws.mergeCells(headerRow + 1, 1, headerRow + 1, 12);
    const c = ws.getCell(headerRow + 1, 1);
    c.value = 'Belum ada data pemeriksaan pada periode ini.';
    styleDataCell(c, 'center');
  } else {
    sorted.forEach((log, idx) => {
      const r = ws.getRow(headerRow + 1 + idx);
      r.height = 19;
      const isHadir = (log.status_kehadiran || 'Hadir') === 'Hadir';
      const pemeriksa = log.petugas_id ? (petugasMap[log.petugas_id] || '-') : '-';
      const catatan = log.catatan_petugas || log.catatan || pemeriksa;
      const vals = [
        idx + 1,
        log.tanggal.slice(0, 10),
        log.shift || '-',
        isHadir && Number(log.suhu_badan) > 0 ? Number(log.suhu_badan) : '-',
        isHadir && Number(log.saturasi) > 0 ? Number(log.saturasi) : '-',
        isHadir && Number(log.sistolik) > 0 ? Number(log.sistolik) : '-',
        isHadir && Number(log.diastolik) > 0 ? Number(log.diastolik) : '-',
        isHadir ? calcMap(log) : '-',
        isHadir && Number(log.nadi) > 0 ? Number(log.nadi) : '-',
        isHadir && log.berat_badan ? Number(log.berat_badan) : '-',
        isHadir ? (log.status_final || '-') : log.status_kehadiran,
        catatan,
      ];
      vals.forEach((v, i) => {
        const cell = r.getCell(i + 1);
        cell.value = v;
        if (i === 10) {
          if (isHadir) applyStatusStyle(cell, log.status_final);
          else styleDataCell(cell, 'center', true);
        } else if (i === 11) {
          styleDataCell(cell, 'left');
        } else {
          styleDataCell(cell, 'center');
        }
      });
    });
  }

  const safeName = employee.nama_lengkap.replace(/[^a-zA-Z0-9_-]+/g, '_');
  await downloadWorkbook(wb, `Report_HSSE_Individu_${safeName}.xlsx`);
}
