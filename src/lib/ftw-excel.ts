import * as XLSX from 'xlsx';
import { Employee } from './types';

export type KehadiranStatus = 'Hadir' | 'Tidak Cek' | 'Sakit' | 'Izin' | 'Cuti' | 'Dinas';

export interface ParsedImportRow {
  file: string;
  baris: number;
  row_key: string;
  employee_id: number;
  grup: string;
  nama: string;
  tanggal: string;
  shift: 'I' | 'II' | 'III';
  status_kehadiran: KehadiranStatus;
  suhu_badan: number;
  saturasi: number;
  sistolik: number;
  diastolik: number;
  nadi: number;
  berat_badan: number;
  catatan_petugas: string;
}

export interface TypoMatchItem {
  file: string;
  baris: number;
  nama_asal: string;
  nama_fix: string;
}

export interface ImportErrorItem {
  file: string;
  baris: number | string;
  row_key?: string;
  nama: string;
  nama_key?: string;
  grup?: string;
  reason_type?: 'not_found' | 'incomplete_vital' | 'other';
  other_values?: string[];
  prefill?: {
    suhu: number;
    saturasi: number;
    sistolik: number;
    diastolik: number;
    nadi: number;
    berat: number;
  };
  alasan: string;
}

export interface DetectedFileMeta {
  file: string;
  tanggal: string;
  shift: 'I' | 'II' | 'III';
  grup: string;
}

export interface ImportPreviewResult {
  validRows: ParsedImportRow[];
  typoMatches: TypoMatchItem[];
  errorRows: ImportErrorItem[];
  detectedMeta: DetectedFileMeta[];
}

export interface RowOverride {
  status_kehadiran?: KehadiranStatus;
  suhu?: number;
  sistolik?: number;
  diastolik?: number;
}

export interface ParseImportOptions {
  manualNameMap?: Record<string, number>;
  rowOverrides?: Record<string, RowOverride>;
}

const BULAN_MAP: Record<string, string> = {
  JANUARI: '01', JAN: '01',
  FEBRUARI: '02', FEB: '02', PEBRUARI: '02',
  MARET: '03', MAR: '03',
  APRIL: '04', APR: '04',
  MEI: '05',
  JUNI: '06', JUN: '06',
  JULI: '07', JUL: '07',
  AGUSTUS: '08', AGU: '08', AGT: '08', AUG: '08',
  SEPTEMBER: '09', SEP: '09', SEPT: '09',
  OKTOBER: '10', OKT: '10', OCT: '10',
  NOVEMBER: '11', NOV: '11', NOPEMBER: '11',
  DESEMBER: '12', DES: '12', DEC: '12',
};

export function normalizeName(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function similarTextCount(a: string, b: string): number {
  let maxLen = 0;
  let pos1 = 0;
  let pos2 = 0;

  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      let l = 0;
      while (i + l < a.length && j + l < b.length && a[i + l] === b[j + l]) {
        l++;
      }
      if (l > maxLen) {
        maxLen = l;
        pos1 = i;
        pos2 = j;
      }
    }
  }

  if (maxLen === 0) return 0;
  let sum = maxLen;
  if (pos1 > 0 && pos2 > 0) sum += similarTextCount(a.slice(0, pos1), b.slice(0, pos2));
  if (pos1 + maxLen < a.length && pos2 + maxLen < b.length) {
    sum += similarTextCount(a.slice(pos1 + maxLen), b.slice(pos2 + maxLen));
  }
  return sum;
}

function similarTextPercent(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 100;
  return (similarTextCount(a, b) * 200) / (a.length + b.length);
}

function tokenMatches(inTok: string, empTok: string): boolean {
  if (inTok === empTok) return true;
  if (inTok.length === 1 && empTok.startsWith(inTok)) return true;
  if (empTok.length === 1 && inTok.startsWith(empTok)) return true;
  if (/^(MUH|MOH|MOCH|MHD)$/.test(inTok) && /^(MUH|MOH|MOCH|MHD)/.test(empTok)) return true;
  if (inTok === 'SY' && /^SY/.test(empTok)) return true;
  if (inTok === 'ABD' && /^ABD/.test(empTok)) return true;
  if (/^(ACH|AKH|AHM)$/.test(inTok) && /^(ACH|AKH|AHM)/.test(empTok)) return true;
  if (inTok.length >= 4 && empTok.length >= 4 && similarTextPercent(inTok, empTok) >= 82) return true;
  return false;
}

function allTokensMatch(inTokens: string[], empTokens: string[]): boolean {
  if (inTokens.length > empTokens.length) return false;
  const used = new Array<boolean>(empTokens.length).fill(false);

  const dfs = (idx: number): boolean => {
    if (idx === inTokens.length) return true;
    const tok = inTokens[idx];
    for (let j = 0; j < empTokens.length; j++) {
      if (!used[j] && tokenMatches(tok, empTokens[j])) {
        used[j] = true;
        if (dfs(idx + 1)) return true;
        used[j] = false;
      }
    }
    return false;
  };

  return dfs(0);
}

function parseDateVal(val: unknown, fallback: string): string | null {
  if (val === null || val === undefined || String(val).trim() === '') return fallback;
  if (typeof val === 'number' && val > 20000) {
    const dt = new Date(Math.round((val - 25569) * 86400 * 1000));
    if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  }
  const raw = String(val).trim().toUpperCase();
  const idMatch = raw.match(/(\d{1,2})\s+([A-Z]+)\s+(20\d{2})/);
  if (idMatch && BULAN_MAP[idMatch[2]]) {
    return `${idMatch[3]}-${BULAN_MAP[idMatch[2]]}-${idMatch[1].padStart(2, '0')}`;
  }
  const dmyMatch = raw.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  const isoMatch = raw.match(/(20\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  return null;
}

function parseShiftVal(val: unknown, fallback: 'I' | 'II' | 'III'): 'I' | 'II' | 'III' | null {
  if (val === null || val === undefined || String(val).trim() === '') return fallback;
  const s = String(val).toUpperCase().replace(/SHIFT|\s+|:/g, '').trim();
  if (s === '1' || s === 'I') return 'I';
  if (s === '2' || s === 'II') return 'II';
  if (s === '3' || s === 'III') return 'III';
  return null;
}

function parseNum(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const clean = String(val ?? '').replace(',', '.').replace(/[^0-9.]/g, '');
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

function parseTensi(val: unknown): [number, number] {
  const s = String(val ?? '').trim();
  const m = s.match(/(\d{2,3})\s*[\/\\\-:;.,\s]+\s*(\d{2,3})/);
  if (!m) return [0, 0];
  return [Number(m[1]), Number(m[2])];
}

function colIndexToLetter(idx: number): string {
  let n = idx;
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

function detectNonHadirFromText(text: string): KehadiranStatus | null {
  const t = text.toLowerCase();
  if (/(tidak\s*cek|tdk\s*cek|blm\s*cek|belum\s*cek)/.test(t)) return 'Tidak Cek';
  if (/\bsakit\b/.test(t)) return 'Sakit';
  if (/\b(izin|ijin)\b/.test(t)) return 'Izin';
  if (/\bcuti\b/.test(t)) return 'Cuti';
  if (/\b(dinas|dinas\s*luar|dl)\b/.test(t)) return 'Dinas';
  return null;
}

function extractMetaFromFilename(
  fileName: string,
  defaults: { tanggal: string; shift: 'I' | 'II' | 'III'; grup: string }
): { tanggal: string; shift: 'I' | 'II' | 'III'; grup: string } {
  let tanggal = defaults.tanggal;
  let shift: 'I' | 'II' | 'III' = defaults.shift;
  let grup = defaults.grup;
  const upper = fileName.toUpperCase();

  const isoDate = upper.match(/(20\d{2})[-_](\d{2})[-_](\d{2})/);
  const idDate = upper.match(/(\d{1,2})\s+([A-Z]+)\s+(20\d{2})/);
  const dmyDate = upper.match(/(\d{1,2})[-_](\d{1,2})[-_](20\d{2})/);

  if (isoDate) tanggal = `${isoDate[1]}-${isoDate[2]}-${isoDate[3]}`;
  else if (idDate && BULAN_MAP[idDate[2]]) tanggal = `${idDate[3]}-${BULAN_MAP[idDate[2]]}-${idDate[1].padStart(2, '0')}`;
  else if (dmyDate) tanggal = `${dmyDate[3]}-${dmyDate[2].padStart(2, '0')}-${dmyDate[1].padStart(2, '0')}`;

  const compactShiftGroup = upper.match(/(?:[,\s_-]+)([123])([ABCD])(?:\b|\.)/);
  if (compactShiftGroup) {
    const sNum = compactShiftGroup[1];
    shift = sNum === '1' ? 'I' : sNum === '2' ? 'II' : 'III';
    grup = compactShiftGroup[2];
  } else {
    const fnShift = upper.match(/SHIFT[\s_-]*(III|II|I|3|2|1)\b/);
    if (fnShift) {
      const m = fnShift[1];
      shift = m === '1' ? 'I' : m === '2' ? 'II' : m === '3' ? 'III' : (m as 'I' | 'II' | 'III');
    }
    const fnGrup = upper.match(/(?:GROUP|GRUP)[\s_-]*(A|B|C|D|NON\s*SHIFT|BILLING)\b/);
    if (fnGrup) {
      const g = fnGrup[1].replace(/\s+/g, ' ').trim();
      grup = g === 'NON SHIFT' ? 'Non Shift' : g === 'BILLING' ? 'Billing' : g;
    }
  }

  return { tanggal, shift, grup };
}

function pickUniqueCandidate(candidates: Employee[], preferredGrup: string): Employee | null {
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1 && preferredGrup) {
    const inGroup = candidates.filter((e) => (e.group_regu || '').toUpperCase() === preferredGrup.toUpperCase());
    if (inGroup.length === 1) return inGroup[0];
  }
  return null;
}

function matchEmployee(
  employees: Employee[],
  rawNama: string,
  rawNip: string,
  preferredGrup: string,
  manualNameMap?: Record<string, number>
): { emp: Employee | null; type: 'exact' | 'typo' | null } {
  const inputNorm = normalizeName(rawNama);

  if (manualNameMap && inputNorm && manualNameMap[inputNorm]) {
    const manualEmp = employees.find((e) => e.id === manualNameMap[inputNorm]);
    if (manualEmp) return { emp: manualEmp, type: 'typo' };
  }

  const nipClean = rawNip.trim();
  if (nipClean && nipClean !== '-') {
    const byNip = employees.find((e) => (e.nipp_nrp || '').trim() === nipClean);
    if (byNip) return { emp: byNip, type: 'exact' };
  }

  const trimmedLower = rawNama.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!trimmedLower) return { emp: null, type: null };

  const strictExact = employees.find(
    (e) => e.nama_lengkap.trim().replace(/\s+/g, ' ').toLowerCase() === trimmedLower
  );
  if (strictExact) return { emp: strictExact, type: 'exact' };

  if (!inputNorm) return { emp: null, type: null };

  const normExact = employees.find((e) => normalizeName(e.nama_lengkap) === inputNorm);
  if (normExact) return { emp: normExact, type: 'typo' };

  const inTokens = inputNorm.split(' ').filter(Boolean);

  if (inTokens.length >= 2 && inTokens.some((t) => t.length >= 3)) {
    const tokenCandidates = employees.filter((e) => {
      const empTokens = normalizeName(e.nama_lengkap).split(' ').filter(Boolean);
      return allTokensMatch(inTokens, empTokens);
    });
    const picked = pickUniqueCandidate(tokenCandidates, preferredGrup);
    if (picked) return { emp: picked, type: 'typo' };
  }

  if (inTokens.length === 1 && inTokens[0].length >= 4) {
    const tok = inTokens[0];
    const singleCandidates = employees.filter((e) => {
      const empTokens = normalizeName(e.nama_lengkap).split(' ').filter(Boolean);
      return empTokens.some((et) => et === tok || (et.length >= 4 && similarTextPercent(tok, et) >= 86));
    });
    const picked = pickUniqueCandidate(singleCandidates, preferredGrup);
    if (picked) return { emp: picked, type: 'typo' };
  }

  let bestEmp: Employee | null = null;
  let bestScore = 0;

  for (const emp of employees) {
    const targetNorm = normalizeName(emp.nama_lengkap);
    const pct = similarTextPercent(inputNorm, targetNorm);
    const groupBonus = (emp.group_regu || '').toUpperCase() === preferredGrup.toUpperCase() ? 1.5 : 0;
    if (pct >= 80 && pct + groupBonus > bestScore) {
      bestScore = pct + groupBonus;
      bestEmp = emp;
    }
  }

  if (bestEmp) return { emp: bestEmp, type: 'typo' };
  return { emp: null, type: null };
}

export async function parseFtwExcelFiles(
  files: File[],
  employees: Employee[],
  defaults: { tanggal: string; shift: 'I' | 'II' | 'III'; grup: string },
  options: ParseImportOptions = {}
): Promise<ImportPreviewResult> {
  const { manualNameMap, rowOverrides } = options;
  const validRows: ParsedImportRow[] = [];
  const typoMatches: TypoMatchItem[] = [];
  const errorRows: ImportErrorItem[] = [];
  const detectedMeta: DetectedFileMeta[] = [];

  for (const file of files) {
    const fileName = file.name;
    let wb: XLSX.WorkBook;
    try {
      const buf = await file.arrayBuffer();
      wb = XLSX.read(buf, { type: 'array' });
    } catch {
      errorRows.push({ file: fileName, baris: '-', nama: '-', reason_type: 'other', alasan: 'File Excel rusak atau tidak bisa dibaca.' });
      continue;
    }

    const baseMeta = extractMetaFromFilename(fileName, defaults);

    for (const sheetName of wb.SheetNames) {
      const ws = wb.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
      if (rows.length < 2) continue;

      let sheetDate = baseMeta.tanggal;
      let sheetShift: 'I' | 'II' | 'III' = baseMeta.shift;
      let sheetGrup = baseMeta.grup;

      let headerIdx = -1;
      const colMap: Record<string, number> = {};
      const identityCols = new Set<number>();
      let headerLabels: string[] = [];

      for (let i = 0; i < Math.min(15, rows.length); i++) {
        const row = rows[i] || [];
        let hasNama = false;
        let hasVital = false;
        const tempMap: Record<string, number> = {};
        const tempIdCols = new Set<number>();

        row.forEach((cell: any, idx: number) => {
          const c = String(cell ?? '').toLowerCase().trim();
          if (!c) return;
          if (c === 'no' || c === 'no.' || c === 'nomor') tempIdCols.add(idx);
          else if (c.includes('nama')) { tempMap.nama = idx; tempIdCols.add(idx); hasNama = true; }
          else if (c === 'nip' || c.includes('nipp') || c.includes('nrp')) { tempMap.nip = idx; tempIdCols.add(idx); }
          else if (c.includes('jabatan') || c.includes('posisi') || c.includes('goldar') || c.includes('darah') || c.includes('group') || c.includes('grup') || c.includes('regu')) tempIdCols.add(idx);
          else if (c.includes('tanggal') || c === 'tgl') tempMap.tanggal = idx;
          else if (c.includes('shift')) tempMap.shift = idx;
          else if (c.includes('suhu')) { tempMap.suhu = idx; hasVital = true; }
          else if (c.includes('spo2') || c.includes('saturasi')) { tempMap.spo2 = idx; hasVital = true; }
          else if (c.includes('sistolik') || c === 'sys') { tempMap.sistolik = idx; hasVital = true; }
          else if (c.includes('diastolik') || c === 'dia') tempMap.diastolik = idx;
          else if (c.includes('tensi') || c === 'td' || c.includes('tekanan darah')) { tempMap.tensi = idx; hasVital = true; }
          else if (c.includes('nadi') || c === 'hr') tempMap.nadi = idx;
          else if (c.includes('berat') || c === 'bb') tempMap.berat = idx;
          else if (c.includes('kehadiran') || c.includes('keterangan') || c.includes('catatan') || c === 'ket' || c === 'ket.') tempMap.kehadiran = idx;
        });

        if (hasNama && hasVital) {
          headerIdx = i;
          Object.assign(colMap, tempMap);
          tempIdCols.forEach((c) => identityCols.add(c));
          headerLabels = row.map((v: any, idx: number) => String(v ?? '').trim() || `Kolom ${colIndexToLetter(idx)}`);
          break;
        }

        const lineText = row.map((v: any) => String(v ?? '').trim()).filter(Boolean).join(' ');
        if (/tanggal|tgl/i.test(lineText)) {
          const parsed = parseDateVal(lineText, '');
          if (parsed) sheetDate = parsed;
        }
        const shMeta = lineText.toUpperCase().match(/SHIFT\s*[:\-]?\s*(III|II|I|3|2|1)\b/);
        if (shMeta) {
          const parsedSh = parseShiftVal(shMeta[1], sheetShift);
          if (parsedSh) sheetShift = parsedSh;
        }
        const grMeta = lineText.toUpperCase().match(/(?:GROUP|GRUP)\s*[:\-]?\s*(A|B|C|D|NON\s*SHIFT|BILLING)\b/);
        if (grMeta) {
          const g = grMeta[1].replace(/\s+/g, ' ').trim();
          sheetGrup = g === 'NON SHIFT' ? 'Non Shift' : g === 'BILLING' ? 'Billing' : g;
        }
      }

      if (headerIdx === -1) {
        errorRows.push({
          file: `${fileName} (${sheetName})`,
          baris: '-',
          nama: '-',
          reason_type: 'other',
          alasan: 'Header kolom Nama & Tanda Vital tidak ditemukan.',
        });
        continue;
      }

      detectedMeta.push({
        file: wb.SheetNames.length > 1 ? `${fileName} (${sheetName})` : fileName,
        tanggal: sheetDate,
        shift: sheetShift,
        grup: sheetGrup,
      });

      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r] || [];
        const excelNo = r + 1;
        const rowKey = `${fileName}::${sheetName}::${excelNo}`;
        const rawNama = String(row[colMap.nama ?? 0] ?? '').trim();
        const rawNip = colMap.nip !== undefined ? String(row[colMap.nip] ?? '').trim() : '';

        if (!rawNama && !rawNip) continue;
        if (/^(mengetahui|pontianak,|supervisor|total|jumlah|petugas|catatan)/i.test(rawNama)) break;

        const { emp, type } = matchEmployee(employees, rawNama, rawNip, sheetGrup, manualNameMap);
        if (!emp) {
          errorRows.push({
            file: fileName,
            baris: excelNo,
            row_key: rowKey,
            nama: rawNama || rawNip,
            nama_key: normalizeName(rawNama),
            grup: sheetGrup,
            reason_type: 'not_found',
            alasan: 'Nama/NIP tidak terdaftar di Master Karyawan.',
          });
          continue;
        }

        const tanggal = colMap.tanggal !== undefined ? parseDateVal(row[colMap.tanggal], sheetDate) : sheetDate;
        if (!tanggal) {
          errorRows.push({ file: fileName, baris: excelNo, row_key: rowKey, nama: rawNama || emp.nama_lengkap, reason_type: 'other', alasan: 'Format tanggal tidak valid.' });
          continue;
        }

        const shift = colMap.shift !== undefined ? parseShiftVal(row[colMap.shift], sheetShift) : sheetShift;
        if (!shift) {
          errorRows.push({ file: fileName, baris: excelNo, row_key: rowKey, nama: rawNama || emp.nama_lengkap, reason_type: 'other', alasan: 'Nilai Shift tidak valid.' });
          continue;
        }

        const rawKet = colMap.kehadiran !== undefined ? String(row[colMap.kehadiran] ?? '').trim() : '';

        const nonIdentityCells: string[] = [];
        const allNonIdentityTextParts: string[] = [];
        row.forEach((cell: any, idx: number) => {
          if (identityCols.has(idx) || idx === colMap.tanggal || idx === colMap.shift) return;
          const valStr = String(cell ?? '').trim();
          if (!valStr || /^[-—–]+$/.test(valStr) || valStr === '0') return;
          const label = headerLabels[idx] || `Kolom ${colIndexToLetter(idx)}`;
          nonIdentityCells.push(`${label}: ${valStr}`);
          allNonIdentityTextParts.push(valStr);
        });

        const override = rowOverrides?.[rowKey];
        const autoNonHadir = detectNonHadirFromText(allNonIdentityTextParts.join(' '));
        const kehadiran: KehadiranStatus = override?.status_kehadiran || autoNonHadir || 'Hadir';

        if (kehadiran !== 'Hadir') {
          if (type === 'typo') {
            typoMatches.push({ file: fileName, baris: excelNo, nama_asal: rawNama, nama_fix: emp.nama_lengkap });
          }
          validRows.push({
            file: fileName,
            baris: excelNo,
            row_key: rowKey,
            employee_id: emp.id,
            grup: emp.group_regu || sheetGrup,
            nama: emp.nama_lengkap,
            tanggal,
            shift,
            status_kehadiran: kehadiran,
            suhu_badan: 0,
            saturasi: 0,
            sistolik: 0,
            diastolik: 0,
            nadi: 0,
            berat_badan: 0,
            catatan_petugas: rawKet || '',
          });
          continue;
        }

        let suhu = colMap.suhu !== undefined ? parseNum(row[colMap.suhu]) : 0;
        const saturasi = colMap.spo2 !== undefined ? Math.round(parseNum(row[colMap.spo2])) : 0;
        const nadi = colMap.nadi !== undefined ? Math.round(parseNum(row[colMap.nadi])) : 0;
        const berat = colMap.berat !== undefined ? parseNum(row[colMap.berat]) : 0;

        let sistolik = 0;
        let diastolik = 0;
        if (colMap.sistolik !== undefined && colMap.diastolik !== undefined) {
          sistolik = Math.round(parseNum(row[colMap.sistolik]));
          diastolik = Math.round(parseNum(row[colMap.diastolik]));
        } else if (colMap.tensi !== undefined) {
          [sistolik, diastolik] = parseTensi(row[colMap.tensi]);
        }

        if (override?.suhu && override.suhu > 0) suhu = override.suhu;
        if (override?.sistolik && override.sistolik > 0) sistolik = override.sistolik;
        if (override?.diastolik && override.diastolik > 0) diastolik = override.diastolik;

        if (suhu <= 0 || sistolik <= 0 || diastolik <= 0) {
          const missing: string[] = [];
          if (suhu <= 0) missing.push('Suhu');
          if (sistolik <= 0 || diastolik <= 0) missing.push('Tensi (Sys/Dia)');

          errorRows.push({
            file: fileName,
            baris: excelNo,
            row_key: rowKey,
            nama: rawNama || emp.nama_lengkap,
            grup: sheetGrup,
            reason_type: 'incomplete_vital',
            other_values: nonIdentityCells,
            prefill: { suhu, saturasi, sistolik, diastolik, nadi, berat },
            alasan: `${missing.join(' & ')} kosong/tidak terbaca.${nonIdentityCells.length > 0 ? ' Kolom lain terisi — cek rincian di bawah.' : ' Seluruh kolom vital kosong.'}`,
          });
          continue;
        }

        if (type === 'typo') {
          typoMatches.push({ file: fileName, baris: excelNo, nama_asal: rawNama, nama_fix: emp.nama_lengkap });
        }

        validRows.push({
          file: fileName,
          baris: excelNo,
          row_key: rowKey,
          employee_id: emp.id,
          grup: emp.group_regu || sheetGrup,
          nama: emp.nama_lengkap,
          tanggal,
          shift,
          status_kehadiran: 'Hadir',
          suhu_badan: suhu,
          saturasi,
          sistolik,
          diastolik,
          nadi,
          berat_badan: berat,
          catatan_petugas: rawKet || `Import Excel (${fileName})`,
        });
      }
    }
  }

  return { validRows, typoMatches, errorRows, detectedMeta };
}
