import * as XLSX from 'xlsx';

export interface ParsedEmployeeRow {
  nipp_nrp: string | null;
  nama_lengkap: string;
  tanggal_lahir: string | null;
  golongan_darah: string | null;
  status_karyawan: 'Organik' | 'TAD';
  jabatan: string;
  group_regu: string;
}

function cleanName(raw: unknown): string {
  const s = String(raw ?? '')
    .replace(/\*+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s || s === '-' || /^\d+$/.test(s)) return '';
  return s.toUpperCase();
}

function parseDateVal(val: unknown): string | null {
  if (val === null || val === undefined || String(val).trim() === '' || String(val).trim() === '-') {
    return null;
  }
  if (typeof val === 'number' && val > 10000) {
    const dt = new Date(Math.round((val - 25569) * 86400 * 1000));
    if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  const iso = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return null;
}

function normalizeGroup(raw: unknown): string {
  const s = String(raw ?? '').toUpperCase().replace(/^GROUP\s*/i, '').trim();
  if (['A', 'B', 'C', 'D'].includes(s)) return s;
  if (s === 'BILLING') return 'Billing';
  return 'Non Shift';
}

export async function parseEmployeeExcelFile(
  file: File
): Promise<{ format: 'STO' | 'Standar'; sheet: string; rows: ParsedEmployeeRow[] }> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName = wb.SheetNames[wb.SheetNames.length - 1];
  const ws = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });

  // Cek apakah format STO (ada GROUP A & GROUP B)
  let stoHeaderRow = -1;
  const stoCols: Record<string, number> = { jabatan: 1, A: 3, B: 4, C: 5, D: 6 };

  for (let i = 0; i < Math.min(12, rawRows.length); i++) {
    const row = rawRows[i] || [];
    const joined = row.map((v: any) => String(v ?? '').toUpperCase()).join(' ');
    if (joined.includes('JABATAN')) {
      row.forEach((v: any, idx: number) => {
        if (String(v ?? '').toUpperCase().includes('JABATAN')) stoCols.jabatan = idx;
      });
    }
    if (joined.includes('GROUP A') && joined.includes('GROUP B')) {
      stoHeaderRow = i;
      row.forEach((v: any, idx: number) => {
        const lbl = String(v ?? '').toUpperCase().trim();
        if (lbl === 'GROUP A') stoCols.A = idx;
        else if (lbl === 'GROUP B') stoCols.B = idx;
        else if (lbl === 'GROUP C') stoCols.C = idx;
        else if (lbl === 'GROUP D') stoCols.D = idx;
      });
      break;
    }
  }

  if (stoHeaderRow !== -1) {
    const result: ParsedEmployeeRow[] = [];
    let currentJabatan = '-';

    for (let r = stoHeaderRow + 1; r < rawRows.length; r++) {
      const row = rawRows[r] || [];
      const jabVal = String(row[stoCols.jabatan] ?? '').trim();
      const vals: Record<'A' | 'B' | 'C' | 'D', string> = {
        A: String(row[stoCols.A] ?? '').trim(),
        B: String(row[stoCols.B] ?? '').trim(),
        C: String(row[stoCols.C] ?? '').trim(),
        D: String(row[stoCols.D] ?? '').trim(),
      };

      if (vals.A === '3' && vals.B === '4') continue;
      const lineText = `${jabVal} ${vals.A} ${vals.B} ${vals.C} ${vals.D}`.toUpperCase();
      if (lineText.includes('PONTIANAK,') || lineText.includes('NIPP.')) break;

      if (jabVal) currentJabatan = jabVal.replace(/\s+/g, ' ').toUpperCase();

      (['A', 'B', 'C', 'D'] as const).forEach((grp) => {
        const nama = cleanName(vals[grp]);
        if (!nama) return;
        const isOrganik = vals[grp].includes('*');
        result.push({
          nipp_nrp: null,
          nama_lengkap: nama,
          tanggal_lahir: null,
          golongan_darah: null,
          status_karyawan: isOrganik ? 'Organik' : 'TAD',
          jabatan: currentJabatan,
          group_regu: grp,
        });
      });
    }

    return { format: 'STO', sheet: sheetName, rows: result };
  }

  // Format Tabel Standar
  let headerIdx = -1;
  const colMap: Record<string, number> = {};
  for (let i = 0; i < Math.min(12, rawRows.length); i++) {
    const row = rawRows[i] || [];
    const joined = row.map((v: any) => String(v ?? '').toUpperCase()).join(' ');
    if (joined.includes('NAMA')) {
      headerIdx = i;
      row.forEach((v: any, idx: number) => {
        const lbl = String(v ?? '').toUpperCase().trim();
        if (lbl.includes('NIP')) colMap.nip = idx;
        else if (lbl.includes('NAMA')) colMap.nama = idx;
        else if (lbl.includes('LAHIR')) colMap.tanggal_lahir = idx;
        else if (lbl.includes('DARAH') || lbl.includes('GOLDAR')) colMap.golongan_darah = idx;
        else if (lbl.includes('STATUS')) colMap.status = idx;
        else if (lbl.includes('JABATAN')) colMap.jabatan = idx;
        else if (lbl.includes('GROUP') || lbl.includes('GRUP') || lbl.includes('REGU')) colMap.grup = idx;
      });
      break;
    }
  }

  if (headerIdx === -1 || colMap.nama === undefined) {
    throw new Error('Header kolom NAMA tidak ditemukan pada file Excel.');
  }

  const rows: ParsedEmployeeRow[] = [];
  for (let r = headerIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r] || [];
    const nama = cleanName(row[colMap.nama]);
    if (!nama) continue;

    const rawNip = colMap.nip !== undefined ? String(row[colMap.nip] ?? '').trim() : '';
    const rawStatus = colMap.status !== undefined ? String(row[colMap.status] ?? '').trim().toLowerCase() : '';
    const rawGoldar = colMap.golongan_darah !== undefined ? String(row[colMap.golongan_darah] ?? '').trim().toUpperCase() : '';

    rows.push({
      nipp_nrp: rawNip && rawNip !== '-' ? rawNip : null,
      nama_lengkap: nama,
      tanggal_lahir: colMap.tanggal_lahir !== undefined ? parseDateVal(row[colMap.tanggal_lahir]) : null,
      golongan_darah: ['A', 'B', 'AB', 'O', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].includes(rawGoldar) ? rawGoldar : null,
      status_karyawan: rawStatus.includes('organik') ? 'Organik' : 'TAD',
      jabatan: colMap.jabatan !== undefined ? String(row[colMap.jabatan] ?? '-').trim() || '-' : '-',
      group_regu: colMap.grup !== undefined ? normalizeGroup(row[colMap.grup]) : 'Non Shift',
    });
  }

  return { format: 'Standar', sheet: sheetName, rows };
}
