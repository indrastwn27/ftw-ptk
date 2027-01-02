import { calcAge, DEFAULT_FTW_SETTING, Employee, FitToWorkLog, FtwSetting } from './types';

const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const BULAN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDmy(ymd?: string | null): string {
  if (!ymd) return '-';
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : ymd;
}

function fmtLongId(ymd?: string | null): string {
  if (!ymd) return '-';
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return `${String(d).padStart(2, '0')} ${BULAN_ID[m - 1]} ${y}`;
}

function fmtShortId(ymd?: string | null): string {
  if (!ymd) return '-';
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return `${String(d).padStart(2, '0')} ${BULAN_SHORT[m - 1]} ${y}`;
}

function fmtNowLongId(): string {
  const n = new Date();
  return `${String(n.getDate()).padStart(2, '0')} ${BULAN_ID[n.getMonth()]} ${n.getFullYear()}`;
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

function fmtNowDmyHms(): string {
  const n = new Date();
  const dd = String(n.getDate()).padStart(2, '0');
  const mm = String(n.getMonth() + 1).padStart(2, '0');
  const yyyy = n.getFullYear();
  const hh = String(n.getHours()).padStart(2, '0');
  const mi = String(n.getMinutes()).padStart(2, '0');
  const ss = String(n.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy}, ${hh}:${mi}:${ss}`;
}

export function openLoadingPrintWindow(): Window | null {
  const win = window.open('', '_blank', 'width=1100,height=850');
  if (!win) {
    alert('Pop-up diblokir browser. Izinkan pop-up untuk mencetak atau menyimpan PDF.');
    return null;
  }
  win.document.open();
  win.document.write(
    '<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><title>Menyiapkan PDF...</title></head>' +
    '<body style="font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;color:#334155;">Menyiapkan dokumen PDF terbaru...</body></html>'
  );
  win.document.close();
  return win;
}

function openPrintWindow(html: string, existingWin?: Window | null, waitExtraMs = 300) {
  const win = existingWin || window.open('', '_blank', 'width=1100,height=850');
  if (!win) {
    alert('Pop-up diblokir browser. Izinkan pop-up untuk mencetak atau menyimpan PDF.');
    return;
  }
  const autoPrintScript =
    '<script>(function(){' +
    'function waitImagesAndPrint(){' +
    'var imgs=Array.prototype.slice.call(document.images||[]);' +
    'var pending=imgs.filter(function(i){return !i.complete;});' +
    'var done=false;' +
    'function fire(){if(done)return;done=true;setTimeout(function(){window.focus();window.print();},' + waitExtraMs + ');}' +
    'if(pending.length===0){fire();return;}' +
    'var left=pending.length;' +
    'pending.forEach(function(img){' +
    'img.addEventListener("load",function(){if(--left<=0)fire();});' +
    'img.addEventListener("error",function(){if(--left<=0)fire();});' +
    '});' +
    'setTimeout(fire,3500);' +
    '}' +
    'if(document.readyState==="complete")waitImagesAndPrint();' +
    'else window.addEventListener("load",waitImagesAndPrint);' +
    '})();</script>';
  const finalHtml = html.includes('</body>') ? html.replace('</body>', autoPrintScript + '</body>') : html + autoPrintScript;
  win.document.open();
  win.document.write(finalHtml);
  win.document.close();
}

export function printMasterFtwDailyPdf(params: {
  grup: string;
  tanggal: string;
  shiftFilter: string;
  logs: FitToWorkLog[];
  petugasNama: string;
  petugasJabatan: string;
  petugasNipp?: string | null;
  petugasTtdBase64?: string | null;
}) {
  const { grup, tanggal, shiftFilter, logs, petugasNama, petugasJabatan, petugasNipp, petugasTtdBase64 } = params;
  const origin = window.location.origin;
  const logoUrl = `${origin}/images/logo-pelindo.png`;
  const printedAt = new Date().toLocaleString('id-ID');
  const docCode = `FTW-${tanggal.replace(/-/g, '')}-G${grup}${shiftFilter !== 'all' ? `-S${shiftFilter}` : ''}`;

  const fit = logs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Hijau').length;
  const obs = logs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Kuning').length;
  const unfit = logs.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir' && l.status_final === 'Merah').length;
  const tc = logs.filter((l) => l.status_kehadiran === 'Tidak Cek').length;
  const th = logs.filter((l) => ['Sakit', 'Izin', 'Cuti', 'Dinas'].includes(l.status_kehadiran || '')).length;

  const rowsHtml = logs.length === 0
    ? `<tr><td colspan="14" class="center" style="padding:14px;">Tidak ada data pemeriksaan pada tanggal ini.</td></tr>`
    : logs.map((l, i) => {
        const keh = l.status_kehadiran || 'Hadir';
        const isHadir = keh === 'Hadir';
        const badge = !isHadir
          ? `<span class="badge ${keh === 'Tidak Cek' ? 'bg-tc' : 'bg-other'}">${esc(keh === 'Tidak Cek' ? 'Tidak Diperiksa' : keh)}</span>`
          : l.status_final === 'Hijau'
          ? `<span class="badge bg-fit">FIT</span>`
          : l.status_final === 'Kuning'
          ? `<span class="badge bg-obs">OBSERVASI</span>`
          : `<span class="badge bg-unfit">UNFIT</span>`;

        return `<tr>
          <td class="center">${i + 1}</td>
          <td><strong>${esc(l.employee?.nama_lengkap || '-')}</strong></td>
          <td>${esc(l.employee?.jabatan || '-')}</td>
          <td class="center">${esc(l.employee?.golongan_darah || '-')}</td>
          <td class="center">${esc(l.shift)}</td>
          <td class="center">${esc(keh)}</td>
          <td class="center">${isHadir && l.suhu_badan > 0 ? `${l.suhu_badan}°C` : '-'}</td>
          <td class="center">${isHadir && l.saturasi > 0 ? `${l.saturasi}%` : '-'}</td>
          <td class="center">${isHadir && l.sistolik > 0 ? `${l.sistolik}/${l.diastolik}` : '-'}</td>
          <td class="center">${isHadir && (l.map_score ?? 0) > 0 ? l.map_score : '-'}</td>
          <td class="center">${isHadir && l.nadi > 0 ? l.nadi : '-'}</td>
          <td class="center">${isHadir && l.berat_badan ? l.berat_badan : '-'}</td>
          <td class="center">${badge}</td>
          <td>${esc(l.catatan_petugas || l.catatan || '-')}</td>
        </tr>`;
      }).join('');

  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Laporan FTW Group ${esc(grup)} (${esc(tanggal)})</title>
<style>
  @page { size: A4 landscape; margin: 12mm 14mm; }
  body { font-family: Arial, sans-serif; font-size: 9.5px; color: #1E293B; margin: 0; }
  table { width: 100%; border-collapse: collapse; }
  .kop { border: 1.5px solid #003B73; margin-bottom: 10px; }
  .kop td { padding: 6px 8px; vertical-align: middle; }
  .conf { width: 17%; text-align: center; border-right: 1.5px solid #003B73; color: #9F1239; font-weight: bold; font-size: 9px; }
  .logo { width: 17%; text-align: center; border-left: 1px solid #CBD5E1; }
  .meta { border: 1px solid #CBD5E1; background: #F8FAFC; margin-bottom: 8px; }
  .meta td { padding: 5px 8px; }
  .sum { margin-bottom: 10px; }
  .sum td { border: 1px solid #CBD5E1; padding: 6px; text-align: center; background: #F8FAFC; width: 16.66%; }
  .sum .v { font-size: 13px; font-weight: bold; }
  .sec { background: #003B73; color: #fff; font-weight: bold; padding: 5px 8px; text-transform: uppercase; margin-bottom: 6px; font-size: 9px; }
  .data th { background: #003B73; color: #fff; padding: 6px 4px; font-size: 8.5px; border: 1px solid #003B73; }
  .data td { border: 1px solid #CBD5E1; padding: 4.5px; font-size: 8.5px; }
  .data tr:nth-child(even) td { background: #F8FAFC; }
  .center { text-align: center; }
  .badge { display: inline-block; padding: 2px 6px; border-radius: 10px; font-size: 8px; font-weight: bold; }
  .bg-fit { background: #D1FAE5; color: #065F46; }
  .bg-obs { background: #FEF3C7; color: #92400E; }
  .bg-unfit { background: #DC2626; color: #fff; }
  .bg-tc { background: #E2E8F0; color: #334155; }
  .bg-other { background: #E0E7FF; color: #3730A3; }
  .footer { margin-top: 16px; page-break-inside: avoid; }
</style></head><body>
  <table class="kop"><tr>
    <td class="conf">CONFIDENTIAL<br><span style="font-size:7px;color:#64748B;">DOKUMEN HSSE</span></td>
    <td class="center">
      <div style="font-size:12px;font-weight:bold;color:#07213A;">LAPORAN PEMERIKSAAN HARIAN FIT TO WORK</div>
      <div style="font-size:8.5px;font-weight:bold;color:#003B73;margin-top:2px;">TPK PONTIANAK — PT PELINDO TERMINAL PETIKEMAS (DIVISI HSSE)</div>
      <div style="font-size:8px;color:#64748B;margin-top:2px;">Group ${esc(grup)} • Shift: ${shiftFilter === 'all' ? 'Semua Shift' : `Shift ${esc(shiftFilter)}`} • Tanggal: ${esc(fmtDmy(tanggal))} • Dicetak: ${esc(printedAt)} WIB</div>
    </td>
    <td class="logo"><img src="${logoUrl}" style="height:28px;max-width:100%;object-fit:contain;" alt="Pelindo"></td>
  </tr></table>

  <table class="meta">
    <tr><td style="width:14%;"><strong>Group Regu</strong></td><td style="width:36%;">: Group ${esc(grup)}</td><td style="width:16%;"><strong>Tanggal</strong></td><td>: ${esc(fmtDmy(tanggal))}</td></tr>
    <tr><td><strong>Shift Kerja</strong></td><td>: ${shiftFilter === 'all' ? 'Semua Shift' : `Shift ${esc(shiftFilter)}`}</td><td><strong>Sumber Data</strong></td><td>: Master Data Fit to Work (Pos K3)</td></tr>
  </table>

  <table class="sum"><tr>
    <td><div class="v">${logs.length}</div><div>Total Log</div></td>
    <td><div class="v" style="color:#059669;">${fit}</div><div>Fit</div></td>
    <td><div class="v" style="color:#D97706;">${obs}</div><div>Observasi</div></td>
    <td><div class="v" style="color:#DC2626;">${unfit}</div><div>Unfit</div></td>
    <td><div class="v" style="color:#475569;">${tc}</div><div>Tidak Diperiksa</div></td>
    <td><div class="v" style="color:#4338CA;">${th}</div><div>Tidak Hadir</div></td>
  </tr></table>

  <div class="sec">Daftar Log Pemeriksaan Tanda Vital Personel</div>
  <table class="data">
    <thead><tr>
      <th>No</th><th>Nama Personel</th><th>Jabatan</th><th>Goldar</th><th>Shift</th><th>Kehadiran</th>
      <th>Suhu</th><th>SpO₂</th><th>Tensi</th><th>MAP</th><th>Nadi</th><th>BB</th><th>Status</th><th>Catatan</th>
    </tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <table class="footer"><tr>
    <td style="width:58%;vertical-align:bottom;">
      <div style="border:1px solid #CBD5E1;background:#F8FAFC;padding:6px 9px;border-radius:4px;width:300px;">
        <div style="font-size:8px;font-weight:bold;color:#003B73;text-transform:uppercase;">Verifikasi Dokumen Elektronik (HSSE)</div>
        <div style="font-size:7.5px;color:#475569;margin-top:2px;">Kode Dokumen: <strong>${esc(docCode)}</strong><br>Dicetak: ${esc(printedAt)} WIB<br>Dihasilkan otomatis dari Sistem E-FIT TPK Pontianak.</div>
      </div>
    </td>
    <td style="width:42%;text-align:center;">
      Pontianak, ${esc(fmtDmy(tanggal))}<br><strong>${esc(petugasJabatan || 'Petugas HSSE / Pos K3')}</strong>
      <div style="height:54px;margin:4px 0;">
        ${petugasTtdBase64 ? `<img src="${petugasTtdBase64}" style="max-height:52px;max-width:170px;" alt="TTD">` : `<div style="padding-top:18px;font-size:7.5px;color:#94A3B8;font-style:italic;">[ Ditandatangani secara elektronik ]</div>`}
      </div>
      <div style="font-weight:bold;text-decoration:underline;color:#07213A;">${esc(petugasNama || 'Petugas HSSE')}</div>
      ${petugasNipp ? `<div style="font-size:8px;color:#475569;">NIPP. ${esc(petugasNipp)}</div>` : ''}
    </td>
  </tr></table>
</body></html>`;

  openPrintWindow(html);
}

/**
 * PDF Profil Risiko Kesehatan Karyawan / Acuan MCU (disamakan dengan profile_pdf.blade.php)
 */

export function printMcuRiskProfilePdf(params: {
  employee: Employee;
  fotoUrl?: string | null;
  periodeLabel: string;
  logs: FitToWorkLog[];
  clusterLabel: string;
  clusterId?: number | null;
  rekomendasiKlaster: string;
  k: number;
  minCek: number;
  setting: FtwSetting;
  supervisor?: { name?: string | null; jabatan?: string | null } | null;
  petugas?: { name?: string | null; jabatan?: string | null; signature_base64?: string | null } | null;
  targetWindow?: Window | null;
}) {
  const {
    employee, fotoUrl, periodeLabel, logs, clusterLabel, clusterId,
    rekomendasiKlaster, k, minCek, setting, supervisor, petugas, targetWindow,
  } = params;
  const cfg = setting || DEFAULT_FTW_SETTING;
  const origin = window.location.origin;
  const logoUrl = `${origin}/images/logo-pelindo.png`;

  const isHadirLog = (l: FitToWorkLog) => {
    const st = (l.status_kehadiran || 'Hadir').trim().toLowerCase();
    return st === '' || st === 'hadir';
  };

  const allSorted = [...logs].sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  const hadir = allSorted.filter(isHadirLog);

  const total = hadir.length;
  const hijau = hadir.filter((l) => l.status_final === 'Hijau').length;
  const kuning = hadir.filter((l) => l.status_final === 'Kuning').length;
  const merah = hadir.filter((l) => l.status_final === 'Merah').length;
  const persenFit = total > 0 ? Math.round(((hijau + kuning) / total) * 1000) / 10 : 0;
  const persenRisiko = total > 0 ? Math.round((merah / total) * 1000) / 10 : 0;

  // Baseline Tekanan Darah: acuan min/maks tetap berdasarkan Sistolik, tampilan Sistolik/Diastolik
  const bpValid = hadir.filter((l) => Number(l.sistolik) > 0);
  let vBp = { min: null as string | null, max: null as string | null, minD: '', maxD: '' };
  if (bpValid.length > 0) {
    let minL = bpValid[0];
    let maxL = bpValid[0];
    for (const l of bpValid) {
      const sis = Number(l.sistolik);
      const dia = Number(l.diastolik || 0);
      if (sis < Number(minL.sistolik) || (sis === Number(minL.sistolik) && dia > 0 && dia < Number(minL.diastolik || 999))) {
        minL = l;
      }
      if (sis > Number(maxL.sistolik) || (sis === Number(maxL.sistolik) && dia > Number(maxL.diastolik || 0))) {
        maxL = l;
      }
    }
    const fmtBp = (l: FitToWorkLog) =>
      Number(l.diastolik) > 0 ? `${l.sistolik}/${l.diastolik}` : `${l.sistolik}`;
    vBp = {
      min: fmtBp(minL),
      max: fmtBp(maxL),
      minD: fmtDmy(minL.tanggal),
      maxD: fmtDmy(maxL.tanggal),
    };
  }

  const stat = (getter: (l: FitToWorkLog) => number) => {
    const valid = hadir.filter((l) => getter(l) > 0);
    if (valid.length === 0) return { min: null as number | null, max: null as number | null, minD: '', maxD: '' };
    let minL = valid[0], maxL = valid[0];
    for (const l of valid) {
      if (getter(l) < getter(minL)) minL = l;
      if (getter(l) > getter(maxL)) maxL = l;
    }
    return { min: getter(minL), max: getter(maxL), minD: fmtDmy(minL.tanggal), maxD: fmtDmy(maxL.tanggal) };
  };

  const vNadi = stat((l) => Number(l.nadi));
  const vSpo2 = stat((l) => Number(l.saturasi));
  const vSuhu = stat((l) => Number(l.suhu_badan));
  const vBb = stat((l) => Number(l.berat_badan || 0));

  const urgentItems: string[] = [];
  const regularItems: string[] = [];

  const daruratTensi = hadir.filter((l) => Number(l.sistolik) >= cfg.sistolik_darurat_min).length;
  const daruratSpo2 = hadir.filter((l) => Number(l.saturasi) > 0 && Number(l.saturasi) <= cfg.spo2_unfit_max).length;
  const daruratSuhu = hadir.filter((l) => Number(l.suhu_badan) >= cfg.suhu_darurat_min).length;
  if (daruratTensi > 0) urgentItems.push(`Perhatian Pemeriksaan Segera: Tercatat ${daruratTensi}x tekanan darah sistolik ≥ ${cfg.sistolik_darurat_min} mmHg (tertinggi ${vBp.max} mmHg). Direkomendasikan evaluasi medis segera.`);
  if (daruratSpo2 > 0) urgentItems.push(`Perhatian Pemeriksaan Segera: Tercatat ${daruratSpo2}x SpO₂ ≤ ${cfg.spo2_unfit_max}% (terendah ${vSpo2.min}%). Direkomendasikan pemeriksaan respirasi segera.`);
  if (daruratSuhu > 0) urgentItems.push(`Perhatian Pemeriksaan Segera: Tercatat ${daruratSuhu}x suhu tubuh ≥ ${cfg.suhu_darurat_min}°C (tertinggi ${vSuhu.max}°C). Direkomendasikan evaluasi medis segera.`);

  const unfitTensi = hadir.filter((l) => Number(l.sistolik) >= cfg.sistolik_unfit_min).length;
  const obsTensi = hadir.filter((l) => Number(l.sistolik) > cfg.sistolik_normal_max && Number(l.sistolik) < cfg.sistolik_unfit_min).length;
  if (unfitTensi > 0 || obsTensi > 0) {
    regularItems.push(`Tekanan Darah Meningkat: Tercatat ${unfitTensi}x Unfit (sistolik ≥${cfg.sistolik_unfit_min} mmHg) dan ${obsTensi}x Observasi (${cfg.sistolik_normal_max + 1}–${cfg.sistolik_unfit_min - 1} mmHg), tertinggi ${vBp.max} mmHg. Disarankan pemantauan berkala dan evaluasi lanjutan saat MCU.`);
  }
  const lowSpo2 = hadir.filter((l) => Number(l.saturasi) > 0 && Number(l.saturasi) < cfg.spo2_normal_min).length;
  if (lowSpo2 > 0) {
    regularItems.push(`Saturasi Oksigen Rendah: Tercatat ${lowSpo2}x SpO₂ < ${cfg.spo2_normal_min}% (terendah ${vSpo2.min}%). Disarankan evaluasi medis bila disertai keluhan sesak atau mudah lelah.`);
  }
  const abnNadi = hadir.filter((l) => Number(l.nadi) > 0 && (Number(l.nadi) < cfg.nadi_normal_min || Number(l.nadi) > cfg.nadi_normal_max)).length;
  if (abnNadi > 0) {
    regularItems.push(`Denyut Nadi di Luar Rentang Normal: Tercatat ${abnNadi}x nadi di luar ${cfg.nadi_normal_min}–${cfg.nadi_normal_max} bpm (rentang ${vNadi.min}–${vNadi.max} bpm). Disarankan evaluasi kebugaran kardiovaskular pada MCU.`);
  }
  const abnSuhu = hadir.filter((l) => Number(l.suhu_badan) > 0 && (Number(l.suhu_badan) < cfg.suhu_normal_min || Number(l.suhu_badan) > cfg.suhu_normal_max)).length;
  if (abnSuhu > 0) {
    regularItems.push(`Variasi Suhu Tubuh: Tercatat ${abnSuhu}x suhu di luar ${cfg.suhu_normal_min.toFixed(1).replace('.', ',')}–${cfg.suhu_normal_max.toFixed(1).replace('.', ',')} °C (rentang ${vSuhu.min}–${vSuhu.max} °C).`);
  }

  const labelText = clusterLabel || 'Belum Terklaster';
  const badgeClass = labelText.includes('Belum')
    ? 'badge-neutral'
    : labelText.includes('Tinggi')
      ? 'badge-high'
      : labelText.includes('Sedang')
        ? 'badge-med'
        : labelText.includes('Sangat Rendah')
          ? 'badge-sky'
          : 'badge-low';

  const initials = (employee.nama_lengkap || '')
    .trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '').join('') || '?';

  const age = calcAge(employee.tanggal_lahir);
  const groupText = ['A', 'B', 'C', 'D'].includes(employee.group_regu)
    ? `Group ${employee.group_regu}`
    : (employee.group_regu || '-');

  const recentLogs = allSorted.slice(0, 25);
  const riwayatTitle = `III. Riwayat Pemeriksaan Fit to Work (${recentLogs.length} Terbaru)`;

  const buildCatatan = (l: FitToWorkLog) => {
    const rawNote = (l.catatan_petugas || l.catatan || '').trim();
    if (isHadirLog(l)) return rawNote || '-';
    const rawKet = (l.status_kehadiran || 'Tidak Diperiksa').trim();
    const ket = rawKet.toLowerCase() === 'tidak cek' ? 'Tidak Diperiksa' : rawKet;
    if (!rawNote || rawNote.toLowerCase() === ket.toLowerCase()) return ket;
    if (rawNote.toLowerCase().startsWith(ket.toLowerCase())) return rawNote;
    return `${ket} — ${rawNote}`;
  };

  const riwayatHeadHtml = `<thead><tr>
      <th style="width:5%;">No</th><th style="width:13%;">Tanggal</th><th style="width:8%;">Shift</th><th style="width:14%;">Tensi</th>
      <th style="width:10%;">Nadi</th><th style="width:10%;">SpO₂</th><th style="width:10%;">Suhu</th>
      <th style="width:14%;">Status</th><th style="width:16%;">Catatan Petugas</th>
    </tr></thead>`;

  const recentRowItems = recentLogs.map((l, idx) => {
    const hadirRow = isHadirLog(l);
    const stBg = !hadirRow
      ? 'background:#F8FAFC;color:#64748B;'
      : l.status_final === 'Hijau'
        ? 'background:#DCFCE7;color:#166534;'
        : l.status_final === 'Kuning'
          ? 'background:#FEF3C7;color:#92400E;'
          : 'background:#FFE4E6;color:#9F1239;';
    const tensi = !hadirRow
      ? '-'
      : Number(l.sistolik) > 0 && Number(l.diastolik) > 0
        ? `${l.sistolik}/${l.diastolik}`
        : Number(l.sistolik) > 0 ? `${l.sistolik} mmHg` : '-';
    const catatanText = buildCatatan(l);
    const noteStyle = !hadirRow ? 'font-weight:bold;color:#475569;background:#F8FAFC;' : '';
    return `<tr>
      <td class="text-center">${idx + 1}</td>
      <td class="text-center">${esc(fmtDmy(l.tanggal))}</td>
      <td class="text-center">${esc(l.shift || '-')}</td>
      <td class="text-center">${esc(tensi)}</td>
      <td class="text-center">${hadirRow && Number(l.nadi) > 0 ? esc(l.nadi) : '-'}</td>
      <td class="text-center">${hadirRow && Number(l.saturasi) > 0 ? esc(`${l.saturasi}%`) : '-'}</td>
      <td class="text-center">${hadirRow && Number(l.suhu_badan) > 0 ? esc(`${l.suhu_badan}°C`) : '-'}</td>
      <td class="text-center" style="font-weight:bold;${stBg}">${esc(!hadirRow ? '-' : l.status_final === 'Hijau' ? 'Fit' : l.status_final === 'Kuning' ? 'Observasi' : l.status_final === 'Merah' ? 'Unfit' : (l.status_final || '-'))}</td>
      <td class="text-left" style="${noteStyle}">${esc(catatanText)}</td>
    </tr>`;
  });

  const FIRST_PAGE_ROWS = 12;
  const riwayatSectionHtml = recentRowItems.length === 0
    ? `<div class="section-title">${esc(riwayatTitle)}</div>
       <table class="data-table">${riwayatHeadHtml}<tbody><tr><td colspan="9" class="text-center" style="color:#64748B;">Belum ada riwayat pemeriksaan pada periode ini.</td></tr></tbody></table>`
    : recentRowItems.length <= FIRST_PAGE_ROWS
      ? `<div class="section-title">${esc(riwayatTitle)}</div>
         <table class="data-table">${riwayatHeadHtml}<tbody>${recentRowItems.join('')}</tbody></table>`
      : `<div class="section-title">${esc(riwayatTitle)}</div>
         <table class="data-table">${riwayatHeadHtml}<tbody>${recentRowItems.slice(0, FIRST_PAGE_ROWS).join('')}</tbody></table>
         <div class="section-title page-break-top">${esc(riwayatTitle)} — Lanjutan</div>
         <table class="data-table">${riwayatHeadHtml}<tbody>${recentRowItems.slice(FIRST_PAGE_ROWS).join('')}</tbody></table>`;

  const refItems: string[] = [];
  if (cfg.ref_tekanan_darah) refItems.push(`<li><strong>Tekanan Darah:</strong> ${esc(cfg.ref_tekanan_darah)}</li>`);
  if (cfg.ref_spo2) refItems.push(`<li><strong>Saturasi Oksigen (SpO₂):</strong> ${esc(cfg.ref_spo2)}</li>`);
  if (cfg.ref_nadi) refItems.push(`<li><strong>Denyut Nadi:</strong> ${esc(cfg.ref_nadi)}</li>`);
  if (cfg.ref_suhu) refItems.push(`<li><strong>Suhu Tubuh:</strong> ${esc(cfg.ref_suhu)}</li>`);

  const supJabatan = supervisor?.jabatan || 'Supervisor HSSE';
  const supName = supervisor?.name || 'Supervisor HSSE';
  const petJabatan = petugas?.jabatan || 'Petugas Pemeriksa HSSE';
  const petName = petugas?.name || 'Petugas HSSE';
  const petTtd = petugas?.signature_base64 || null;

  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Profil Risiko Kesehatan - ${esc(employee.nama_lengkap)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm 12mm; }
  *, *::before, *::after { box-sizing: border-box; }
  html, body { width: 100%; max-width: 100%; margin: 0; padding: 0; background: #FFFFFF; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 9.5px; color: #1E293B; line-height: 1.4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .no-print { background: #0A2540; color: #fff; padding: 9px 16px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
  .btn-print { background: #0284C7; color: #fff; border: none; padding: 7px 14px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 11px; }
  @media screen { body { max-width: 210mm; margin: 0 auto; padding: 10mm 12mm; } }
  @media print { .no-print { display: none !important; } html, body { width: 100%; max-width: none; margin: 0; padding: 0 1mm; } }
  table { width: 100%; max-width: 100%; border-collapse: collapse; table-layout: fixed; }
  table th, table td { word-wrap: break-word; overflow-wrap: break-word; }
  .kop-table { border: 1.5px solid #003B73; margin-bottom: 12px; }
  .kop-table td { padding: 6px 8px; vertical-align: middle; }
  .conf-box { width: 18%; text-align: center; border-right: 1.5px solid #003B73; color: #9F1239; font-weight: bold; font-size: 9px; letter-spacing: 0.5px; }
  .kop-center { text-align: center; }
  .kop-title { font-size: 11.5px; font-weight: bold; color: #07213A; }
  .kop-sub { font-size: 8.5px; font-weight: bold; color: #003B73; margin-top: 2px; }
  .kop-meta { font-size: 8px; color: #64748B; margin-top: 2px; }
  .kop-logo { width: 18%; text-align: center; border-left: 1px solid #CBD5E1; }
  .section-title { background-color: #003B73; color: #FFFFFF; font-weight: bold; font-size: 9px; padding: 5px 8px; text-transform: uppercase; letter-spacing: 0.4px; margin-top: 10px; margin-bottom: 6px; page-break-after: avoid; }
  .profile-box { border: 1px solid #CBD5E1; background-color: #F8FAFC; margin-bottom: 10px; }
  .profile-box td { padding: 8px; vertical-align: top; }
  .photo-frame { width: 78px; height: 102px; border: 1px solid #94A3B8; background-color: #E2E8F0; text-align: center; vertical-align: middle; overflow: hidden; margin: 0 auto; }
  .photo-frame img { width: 78px; height: 102px; object-fit: cover; display: block; }
  .info-table td { padding: 2.5px 4px; font-size: 9px; }
  .info-label { width: 28%; color: #64748B; font-weight: bold; }
  .badge { display: inline-block; padding: 3px 8px; border-radius: 4px; font-weight: bold; font-size: 8.5px; }
  .badge-high { background: #FFE4E6; color: #9F1239; border: 1px solid #FDA4AF; }
  .badge-med { background: #FEF3C7; color: #92400E; border: 1px solid #FCD34D; }
  .badge-sky { background: #E0F2FE; color: #075985; border: 1px solid #7DD3FC; }
  .badge-low { background: #DCFCE7; color: #166534; border: 1px solid #86EFAC; }
  .badge-neutral { background: #F1F5F9; color: #475569; border: 1px solid #CBD5E1; }
  .kpi-table td { border: 1px solid #CBD5E1; text-align: center; padding: 6px 4px; width: 16.66%; }
  .kpi-label { font-size: 7.5px; color: #64748B; font-weight: bold; text-transform: uppercase; }
  .kpi-val { font-size: 12px; font-weight: bold; color: #07213A; margin-top: 2px; }
  .data-table { border-collapse: separate; border-spacing: 0; border-top: 1px solid #CBD5E1; border-left: 1px solid #CBD5E1; }
  .data-table th { background-color: #E2E8F0; color: #07213A; font-size: 8px; font-weight: bold; text-transform: uppercase; padding: 5px; border-right: 1px solid #CBD5E1; border-bottom: 1px solid #CBD5E1; text-align: center; }
  .data-table td { padding: 4px 5px; border-right: 1px solid #CBD5E1; border-bottom: 1px solid #CBD5E1; font-size: 8.5px; vertical-align: middle; }
  .page-break-top { page-break-before: always; break-before: page; margin-top: 0 !important; }
  .data-table thead { display: table-header-group; }
  .data-table tr { page-break-inside: avoid; }
  .val-date { display: block; font-size: 7px; color: #64748B; margin-top: 1px; }
  .ref-cell { color: #64748B; background-color: #F8FAFC; font-size: 8px; }
  .ref-sub { display: block; font-size: 7px; color: #94A3B8; margin-top: 1px; }
  .text-center { text-align: center; }
  .text-left { text-align: left; }
  .mcu-box { border: 1px solid #CBD5E1; background-color: #FFFFFF; padding: 7px 9px; }
  .urgent-box { border: 1px solid #FDA4AF; border-left: 4px solid #BE123C; background-color: #FFF1F2; color: #881337; padding: 6px 8px; margin-bottom: 7px; font-size: 8.5px; }
  .mcu-box ul { margin: 0; padding-left: 14px; }
  .mcu-box li { margin-bottom: 4px; font-size: 8.5px; }
  .ref-box { border: 1px solid #CBD5E1; background-color: #F8FAFC; padding: 6px 8px; font-size: 7.5px; color: #334155; line-height: 1.35; page-break-inside: avoid; }
  .ref-box ol { margin: 0 0 4px 0; padding-left: 13px; }
  .ref-box li { margin-bottom: 2px; }
  .sig-table { margin-top: 14px; page-break-inside: avoid; }
  .sig-table td { width: 50%; text-align: center; font-size: 8.5px; vertical-align: top; }
  .sig-space { height: 46px; display: flex; align-items: center; justify-content: center; }
  .sig-space img { max-height: 44px; max-width: 150px; object-fit: contain; }
  .sig-name { font-weight: bold; text-decoration: underline; color: #07213A; }
</style></head><body>
  <div class="no-print">
    <span style="font-size:11px;font-weight:bold;">Pratinjau Profil Risiko MCU — ${esc(employee.nama_lengkap)}</span>
    <button onclick="window.print()" class="btn-print">Cetak / Simpan PDF</button>
  </div>

  <table class="kop-table"><tr>
    <td class="conf-box">CONFIDENTIAL<br><span style="font-size:7px;color:#64748B;">DOKUMEN HSSE</span></td>
    <td class="kop-center">
      <div class="kop-title">PROFIL RISIKO KESEHATAN KARYAWAN </div>
      <div class="kop-sub">TPK PONTIANAK — PT PELINDO TERMINAL PETIKEMAS (DIVISI HSSE)</div>
      <div class="kop-meta">Periode Data: ${esc(periodeLabel)} • Dicetak: ${esc(fmtNowDmyHm())} WIB</div>
    </td>
    <td class="kop-logo"><img src="${logoUrl}" style="height:28px;" alt="Pelindo"></td>
  </tr></table>

  <table class="profile-box"><tr>
    <td style="width:98px;text-align:center;">
      <div class="photo-frame">
        ${fotoUrl ? `<img src="${esc(fotoUrl)}" alt="Foto Karyawan">` : `<div style="padding-top:38px;font-size:20px;font-weight:bold;color:#475569;">${esc(initials)}</div>`}
      </div>
    </td>
    <td>
      <table class="info-table">
        <tr><td class="info-label">Nama Lengkap</td><td><strong style="font-size:11px;color:#07213A;">${esc(employee.nama_lengkap)}</strong></td></tr>
        <tr><td class="info-label">NIPP / NRP</td><td>${esc(employee.nipp_nrp || '-')}</td></tr>
        <tr><td class="info-label">Jabatan / Status</td><td>${esc(employee.jabatan || '-')} (${esc(employee.status_karyawan || '-')})</td></tr>
        <tr><td class="info-label">Group Regu</td><td>${esc(groupText)}</td></tr>
        <tr><td class="info-label">Tanggal Lahir / Usia</td><td>${employee.tanggal_lahir ? `${esc(fmtDmy(employee.tanggal_lahir))} (${age ?? '-'} Tahun)` : '-'} &nbsp;|&nbsp; <strong>Gol. Darah:</strong> ${esc(employee.golongan_darah || '-')}</td></tr>
        <tr><td class="info-label">Klaster Risiko</td><td><span class="badge ${badgeClass}">${clusterId ? `Klaster ${clusterId} — ` : ''}${esc(labelText)}</span> <span style="font-size:7.5px;color:#64748B;">(K-Means, K=${k}, min. ${minCek}x pemeriksaan)</span></td></tr>
      </table>
    </td>
  </tr></table>

  <table class="kpi-table"><tr>
    <td><div class="kpi-label">Total Pemeriksaan</div><div class="kpi-val">${total}</div></td>
    <td style="background:#ECFDF5;"><div class="kpi-label">Fit</div><div class="kpi-val" style="color:#166534;">${hijau}</div></td>
    <td style="background:#FFFBEB;"><div class="kpi-label">Observasi</div><div class="kpi-val" style="color:#92400E;">${kuning}</div></td>
    <td style="background:#FFF1F2;"><div class="kpi-label">Unfit</div><div class="kpi-val" style="color:#9F1239;">${merah}</div></td>
    <td><div class="kpi-label">Rasio Fit</div><div class="kpi-val" style="color:#0F766E;">${persenFit}%</div></td>
    <td><div class="kpi-label">Rasio Risiko</div><div class="kpi-val" style="color:#9F1239;">${persenRisiko}%</div></td>
  </tr></table>

  <div class="section-title">I. Baseline Tanda Vital Harian (Acuan Perbandingan Hasil MCU)</div>
  <table class="data-table">
    <thead><tr>
      <th style="width:28%;">Parameter Klinis</th>
      <th style="width:21%;">Nilai Pemeriksaan Terendah</th>
      <th style="width:21%;">Nilai Pemeriksaan Tertinggi</th>
      <th style="width:30%;">Referensi Normal FTW</th>
    </tr></thead>
    <tbody>
      <tr>
        <td><strong>Tekanan Darah</strong></td>
        <td class="text-center">${vBp.min !== null ? `<strong>${vBp.min} mmHg</strong><span class="val-date">${esc(vBp.minD)}</span>` : '-'}</td>
        <td class="text-center">${vBp.max !== null ? `<strong>${vBp.max} mmHg</strong><span class="val-date">${esc(vBp.maxD)}</span>` : '-'}</td>
        <td class="text-center ref-cell">${cfg.sistolik_normal_min} – ${cfg.sistolik_normal_max} mmHg<span class="ref-sub">(Acuan Sistolik)</span></td>
      </tr>
      <tr>
        <td><strong>Denyut Nadi</strong></td>
        <td class="text-center">${vNadi.min !== null ? `<strong>${vNadi.min} bpm</strong><span class="val-date">${esc(vNadi.minD)}</span>` : '-'}</td>
        <td class="text-center">${vNadi.max !== null ? `<strong>${vNadi.max} bpm</strong><span class="val-date">${esc(vNadi.maxD)}</span>` : '-'}</td>
        <td class="text-center ref-cell">${cfg.nadi_normal_min} – ${cfg.nadi_normal_max} bpm</td>
      </tr>
      <tr>
        <td><strong>Saturasi Oksigen</strong></td>
        <td class="text-center">${vSpo2.min !== null ? `<strong>${vSpo2.min}%</strong><span class="val-date">${esc(vSpo2.minD)}</span>` : '-'}</td>
        <td class="text-center">${vSpo2.max !== null ? `<strong>${vSpo2.max}%</strong><span class="val-date">${esc(vSpo2.maxD)}</span>` : '-'}</td>
        <td class="text-center ref-cell">≥ ${cfg.spo2_normal_min}%</td>
      </tr>
      <tr>
        <td><strong>Suhu Tubuh</strong></td>
        <td class="text-center">${vSuhu.min !== null ? `<strong>${vSuhu.min} °C</strong><span class="val-date">${esc(vSuhu.minD)}</span>` : '-'}</td>
        <td class="text-center">${vSuhu.max !== null ? `<strong>${vSuhu.max} °C</strong><span class="val-date">${esc(vSuhu.maxD)}</span>` : '-'}</td>
        <td class="text-center ref-cell">${cfg.suhu_normal_min.toFixed(1).replace('.', ',')} – ${cfg.suhu_normal_max.toFixed(1).replace('.', ',')} °C</td>
      </tr>
      <tr>
        <td><strong>Berat Badan</strong></td>
        <td class="text-center">${vBb.min !== null ? `<strong>${vBb.min} kg</strong><span class="val-date">${esc(vBb.minD)}</span>` : '-'}</td>
        <td class="text-center">${vBb.max !== null ? `<strong>${vBb.max} kg</strong><span class="val-date">${esc(vBb.maxD)}</span>` : '-'}</td>
        <td class="text-center ref-cell">Acuan Tren Metabolik MCU</td>
      </tr>
    </tbody>
  </table>

  <div class="section-title">II. Rekomendasi Fokus Evaluasi MCU &amp; Tindak Lanjut Klaster</div>
  <div class="mcu-box">
    ${urgentItems.map((u) => `<div class="urgent-box"><strong>${esc(u)}</strong></div>`).join('')}
    <p style="margin:0 0 5px 0;font-size:8.5px;"><strong>Arahan Klaster HSSE:</strong> ${esc(rekomendasiKlaster)}</p>
    ${regularItems.length > 0 ? `<ul>${regularItems.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
  </div>

  ${riwayatSectionHtml}

  <div class="section-title">IV. Referensi Klinis &amp; Acuan Operasional</div>
  <div class="ref-box">
    <ol>${refItems.join('')}</ol>
    <div style="color:#475569;font-style:italic;border-top:1px solid #E2E8F0;padding-top:3px;">
      ${esc(cfg.catatan_operasional || 'Referensi di atas digunakan sebagai landasan klinis umum dan panduan edukasi MCU. Penetapan ambang batas status operasional Fit to Work (Fit/Observasi/Unfit) pada sistem ini telah disesuaikan dengan standar operasional internal Divisi HSSE IPC TPK Pontianak.')}
    </div>
  </div>

  <table class="sig-table"><tr>
    <td>
      Mengetahui,<br>${esc(supJabatan)}
      <div class="sig-space"></div>
      <div class="sig-name">${esc(supName)}</div>
    </td>
    <td>
      Pontianak, ${esc(fmtNowLongId())}<br>${esc(petJabatan)}
      <div class="sig-space">${petTtd ? `<img src="${esc(petTtd)}" alt="TTD Petugas">` : ''}</div>
      <div class="sig-name">${esc(petName)}</div>
    </td>
  </tr></table>
</body></html>`;

  openPrintWindow(html, targetWindow, 350);
}

export function printRecapPdf(params: {
  startDate: string;
  endDate: string;
  grup: string;
  shift: string;
  employees: Employee[];
  hadirLogs: FitToWorkLog[];
  setting?: FtwSetting;
  topLimit?: number;
}) {
  const { startDate, endDate, grup, shift, employees, hadirLogs, setting, topLimit = 10 } = params;
  const cfg = setting || DEFAULT_FTW_SETTING;
  const origin = window.location.origin;
  const logoUrl = `${origin}/images/logo-pelindo.png`;

  const fit = hadirLogs.filter((l) => l.status_final === 'Hijau').length;
  const obs = hadirLogs.filter((l) => l.status_final === 'Kuning').length;
  const unfit = hadirLogs.filter((l) => l.status_final === 'Merah').length;
  const total = hadirLogs.length;
  const rasioFit = total > 0 ? Math.round((fit / total) * 1000) / 10 : 0;

  // Agregasi bulanan untuk 3 grafik garis
  const monthMap = new Map<string, {
    bulan: string; total_pemeriksaan: number;
    td_rendah: number; td_normal: number; td_tinggi: number;
    suhu_rendah: number; suhu_normal: number; suhu_tinggi: number;
  }>();
  for (const l of hadirLogs) {
    const ym = (l.tanggal || '').slice(0, 7);
    if (!ym) continue;
    if (!monthMap.has(ym)) {
      monthMap.set(ym, {
        bulan: ym, total_pemeriksaan: 0,
        td_rendah: 0, td_normal: 0, td_tinggi: 0,
        suhu_rendah: 0, suhu_normal: 0, suhu_tinggi: 0,
      });
    }
    const m = monthMap.get(ym)!;
    m.total_pemeriksaan++;
    const sis = Number(l.sistolik);
    if (sis > 0) {
      if (sis < cfg.sistolik_normal_min) m.td_rendah++;
      else if (sis <= cfg.sistolik_normal_max) m.td_normal++;
      else m.td_tinggi++;
    }
    const suhu = Number(l.suhu_badan);
    if (suhu > 0) {
      if (suhu < cfg.suhu_normal_min) m.suhu_rendah++;
      else if (suhu <= cfg.suhu_normal_max) m.suhu_normal++;
      else m.suhu_tinggi++;
    }
  }
  const monthlyRecap = Array.from(monthMap.values()).sort((a, b) => a.bulan.localeCompare(b.bulan));

  const byEmp = new Map<number, { total: number; fit: number; obs: number; unfit: number }>();
  for (const l of hadirLogs) {
    const cur = byEmp.get(l.employee_id) || { total: 0, fit: 0, obs: 0, unfit: 0 };
    cur.total++;
    if (l.status_final === 'Hijau') cur.fit++;
    else if (l.status_final === 'Kuning') cur.obs++;
    else if (l.status_final === 'Merah') cur.unfit++;
    byEmp.set(l.employee_id, cur);
  }

  const topFtw = employees
    .map((e) => ({ nama: e.nama_lengkap, total_cek: byEmp.get(e.id)?.total || 0 }))
    .filter((x) => x.total_cek > 0)
    .sort((a, b) => b.total_cek - a.total_cek)
    .slice(0, topLimit);

  const rowsHtml = employees.map((e, i) => {
    const st = byEmp.get(e.id) || { total: 0, fit: 0, obs: 0, unfit: 0 };
    const rFit = st.total > 0 ? `${Math.round((st.fit / st.total) * 1000) / 10}%` : '-';
    return `<tr>
      <td class="text-center">${i + 1}</td>
      <td class="text-center">${esc(e.nipp_nrp || '-')}</td>
      <td><strong>${esc(e.nama_lengkap)}</strong></td>
      <td class="text-center">${esc(e.golongan_darah || '-')}</td>
      <td>${esc(e.jabatan || '-')}</td>
      <td class="text-center">${esc(e.group_regu || '-')}</td>
      <td class="text-center">${st.total}</td>
      <td class="text-center">${st.fit}</td>
      <td class="text-center">${st.obs}</td>
      <td class="text-center">${st.unfit}</td>
      <td class="text-center">${rFit}</td>
    </tr>`;
  }).join('');

  const kopHtml = (title: string, subLine: string, withPrinted = false) => `
    <div class="kop">
      <div class="kop-left">
        <img src="${logoUrl}" alt="Logo Pelindo">
        <div class="kop-org">
          <strong>PT PELABUHAN INDONESIA (PERSERO)</strong>
          <span>IPC TPK PONTIANAK</span>
          <small>Jl. Pak Kasih No. 11, Pontianak, Kalimantan Barat</small>
        </div>
      </div>
      <div class="kop-right">
        <h1>${esc(title)}</h1>
        <p>${esc(subLine)}</p>
        ${withPrinted ? `<p>Dicetak: ${esc(fmtNowDmyHms())} WIB</p>` : ''}
      </div>
    </div>`;

  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Laporan Ringkasan Fit to Work (${esc(startDate)} s/d ${esc(endDate)})</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5px; color: #1E293B; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .no-print { background: #0A2540; color: #fff; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  .btn-print { background: #0284C7; color: #fff; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer; }
  @media print { .no-print { display: none; } .page-break { page-break-before: always; } }
  .kop { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2.5px solid #003B73; padding-bottom: 10px; margin-bottom: 12px; }
  .kop-left { display: flex; align-items: center; gap: 12px; }
  .kop-left img { height: 46px; width: auto; }
  .kop-org strong { display: block; font-size: 11.5px; color: #0A2540; }
  .kop-org span { display: block; font-size: 10px; font-weight: bold; color: #003B73; }
  .kop-org small { display: block; font-size: 9px; color: #64748B; margin-top: 2px; }
  .kop-right { text-align: right; }
  .kop-right h1 { font-size: 14px; color: #0A2540; margin: 0; }
  .kop-right p { font-size: 9.5px; color: #475569; margin: 3px 0 0 0; }
  .quick-summary { background: #F0F7FF; border-left: 4px solid #003B73; border-radius: 4px; padding: 9px 12px; margin-bottom: 12px; font-size: 10px; line-height: 1.45; }
  .kpi-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi-card { border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px 10px; background: #F8FAFC; }
  .kpi-card span { display: block; font-size: 8.5px; color: #64748B; text-transform: uppercase; font-weight: bold; }
  .kpi-card strong { display: block; font-size: 16px; color: #0A2540; margin-top: 3px; }
  .charts-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
  .chart-box { border: 1px solid #E2E8F0; border-radius: 6px; padding: 10px; background: #fff; }
  .chart-box h4 { margin: 0 0 6px 0; font-size: 10px; color: #003B73; text-transform: uppercase; }
  .chart-wrap { height: 155px; position: relative; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th { background: #003B73; color: #fff; border: 1px solid #334155; padding: 5px; font-size: 9px; }
  td { border: 1px solid #CBD5E1; padding: 4.5px 6px; font-size: 9px; }
  .text-center { text-align: center; }
  .doc-footer { margin-top: 14px; border-top: 1px solid #CBD5E1; padding-top: 6px; display: flex; justify-content: space-between; font-size: 8.5px; color: #64748B; }
  .sign-area { margin-top: 18px; display: flex; justify-content: flex-end; page-break-inside: avoid; }
  .sign-box { width: 210px; text-align: center; font-size: 10px; }
  .sign-space { height: 50px; }
</style></head><body>
  <div class="no-print">
    <span style="font-size:12px;font-weight:bold;">Pratinjau Laporan Ringkasan Fit to Work</span>
    <button onclick="window.print()" class="btn-print">Cetak / Simpan sebagai PDF</button>
  </div>

  ${kopHtml('LAPORAN RINGKASAN FIT TO WORK (FTW)', `Periode: ${fmtLongId(startDate)} - ${fmtLongId(endDate)} | Group: ${grup} | Shift: ${shift}`, true)}

  <div class="quick-summary">
    <strong>Ringkasan Cepat (${esc(fmtShortId(startDate))} – ${esc(fmtShortId(endDate))}):</strong>
    Total pemeriksaan kesehatan tercatat sebanyak <strong>${total} pemeriksaan</strong> dengan tingkat kesiapan kerja (Fit / Hijau) mencapai <strong>${rasioFit}%</strong> (${fit} Fit, ${obs} Observasi, dan ${unfit} Unfit).
  </div>

  <div class="kpi-grid">
    <div class="kpi-card"><span>Total Pemeriksaan</span><strong>${total}</strong></div>
    <div class="kpi-card"><span>Fit</span><strong style="color:#047857;">${fit}</strong></div>
    <div class="kpi-card"><span>Observasi</span><strong style="color:#B45309;">${obs}</strong></div>
    <div class="kpi-card"><span>Unfit</span><strong style="color:#BE123C;">${unfit}</strong></div>
    <div class="kpi-card"><span>Rasio Kesiapan</span><strong style="color:#003B73;">${rasioFit}%</strong></div>
  </div>

  <div class="charts-grid">
    <div class="chart-box"><h4>Jumlah Pemeriksaan per Bulan</h4><div class="chart-wrap"><canvas id="pdfTotalChart"></canvas></div></div>
    <div class="chart-box"><h4>Rekap Tekanan Darah per Bulan</h4><div class="chart-wrap"><canvas id="pdfBpChart"></canvas></div></div>
    <div class="chart-box"><h4>Rekap Suhu Tubuh per Bulan</h4><div class="chart-wrap"><canvas id="pdfTempChart"></canvas></div></div>
    <div class="chart-box"><h4>Top ${topLimit} Total Fit to Work</h4><div class="chart-wrap"><canvas id="pdfTopChart"></canvas></div></div>
  </div>

  <div class="doc-footer"><span>Dokumen Resmi Internal - IPC TPK Pontianak</span><span>Halaman 1</span></div>

  <div class="page-break"></div>

  ${kopHtml('REKAPITULASI KESIAPAN KERJA PER PERSONEL', `Periode: ${fmtLongId(startDate)} - ${fmtLongId(endDate)}`, false)}

  <table>
    <thead><tr>
      <th style="width:26px;">NO</th><th style="width:85px;">NIP</th><th>NAMA KARYAWAN</th>
      <th style="width:45px;">GOLDAR</th><th>JABATAN</th><th style="width:50px;">GROUP</th>
      <th style="width:55px;">TOTAL PEMERIKSAAN</th><th style="width:50px;">FIT</th><th style="width:50px;">OBSERVASI</th>
      <th style="width:50px;">UNFIT</th><th style="width:60px;">RASIO FIT</th>
    </tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="sign-area"><div class="sign-box">
    <div>Pontianak, ${esc(fmtNowLongId())}</div>
    <div><strong>HSSE Terminal Petikemas Pontianak</strong></div>
    <div class="sign-space"></div>
    <div>( ........................................ )</div>
  </div></div>

  <div class="doc-footer"><span>Dokumen Resmi Internal - IPC TPK Pontianak</span><span>Halaman 2</span></div>

  <script>
    (function(){
      if (typeof Chart === 'undefined') return;
      var monthly = ${JSON.stringify(monthlyRecap)};
      var labels = monthly.map(function(m){ return m.bulan; });
      var topData = ${JSON.stringify(topFtw)};

      new Chart(document.getElementById('pdfTotalChart'), {
        type: 'line',
        data: { labels: labels, datasets: [{ label: 'Total', data: monthly.map(function(m){ return m.total_pemeriksaan; }), borderColor: '#003B73', borderWidth: 2 }] },
        options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      });
      new Chart(document.getElementById('pdfBpChart'), {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            { label: 'Rendah', data: monthly.map(function(m){ return m.td_rendah; }), borderColor: '#22C55E', borderWidth: 1.5 },
            { label: 'Normal', data: monthly.map(function(m){ return m.td_normal; }), borderColor: '#3B82F6', borderWidth: 1.5 },
            { label: 'Tinggi', data: monthly.map(function(m){ return m.td_tinggi; }), borderColor: '#F59E0B', borderWidth: 1.5 }
          ]
        },
        options: { animation: false, responsive: true, maintainAspectRatio: false }
      });
      new Chart(document.getElementById('pdfTempChart'), {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            { label: 'Rendah', data: monthly.map(function(m){ return m.suhu_rendah; }), borderColor: '#3B82F6', borderWidth: 1.5 },
            { label: 'Normal', data: monthly.map(function(m){ return m.suhu_normal; }), borderColor: '#F97316', borderWidth: 1.5 },
            { label: 'Tinggi', data: monthly.map(function(m){ return m.suhu_tinggi; }), borderColor: '#64748B', borderWidth: 1.5 }
          ]
        },
        options: { animation: false, responsive: true, maintainAspectRatio: false }
      });
      new Chart(document.getElementById('pdfTopChart'), {
        type: 'bar',
        data: { labels: topData.map(function(e){ return e.nama; }), datasets: [{ label: 'Total Pemeriksaan', data: topData.map(function(e){ return e.total_cek; }), backgroundColor: '#003B73' }] },
        options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      });
    })();
  </script>
</body></html>`;

  openPrintWindow(html, null, 550);
}

/**
 * PDF Laporan Individu Fit to Work HSSE (disamakan dengan employee_print.blade.php)
 */
export function printEmployeeReportPdf(params: {
  employee: Employee;
  logs: FitToWorkLog[];
  startDate?: string;
  endDate?: string;
  petugasMap?: Record<string, string>;
  targetWindow?: Window | null;
}) {
  const { employee, logs, petugasMap = {}, targetWindow } = params;
  const origin = window.location.origin;
  const logoUrl = `${origin}/images/logo-pelindo.png`;
  const age = calcAge(employee.tanggal_lahir);

  const sorted = [...logs].sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  const startDate = params.startDate || (sorted.length > 0 ? sorted[sorted.length - 1].tanggal : '');
  const endDate = params.endDate || (sorted.length > 0 ? sorted[0].tanggal : '');
  const periodeText = startDate && endDate ? `${fmtLongId(startDate)} - ${fmtLongId(endDate)}` : 'Semua Periode';

  const hadir = sorted.filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir');
  const total = hadir.length;
  const fit = hadir.filter((l) => l.status_final === 'Hijau').length;
  const obs = hadir.filter((l) => l.status_final === 'Kuning').length;
  const unfit = hadir.filter((l) => l.status_final === 'Merah').length;
  const persenFit = total > 0 ? Math.round((fit / total) * 1000) / 10 : 0;

  const groupText = ['A', 'B', 'C', 'D'].includes(employee.group_regu)
    ? `Group ${employee.group_regu}`
    : (employee.group_regu || '-');

  const rowsHtml = sorted.length === 0
    ? `<tr><td colspan="10" class="text-center" style="padding:16px;color:#64748B;">Belum ada data pemeriksaan pada periode ini.</td></tr>`
    : sorted.map((l, idx) => {
        const isHadir = (l.status_kehadiran || 'Hadir') === 'Hadir';
        const stColor = l.status_final === 'Hijau' ? 'color:#047857;' : l.status_final === 'Kuning' ? 'color:#B45309;' : 'color:#BE123C;';
        const pemeriksa = l.petugas_id ? (petugasMap[l.petugas_id] || '-') : '-';
        const note = l.catatan_petugas || l.catatan || pemeriksa;
        return `<tr>
          <td class="text-center">${idx + 1}</td>
          <td class="text-center">${esc(fmtDmy(l.tanggal))}</td>
          <td class="text-center">${esc(l.shift || '-')}</td>
          <td class="text-center">${isHadir && Number(l.suhu_badan) > 0 ? esc(`${l.suhu_badan}°C`) : '-'}</td>
          <td class="text-center">${isHadir && Number(l.saturasi) > 0 ? esc(`${l.saturasi}%`) : '-'}</td>
          <td class="text-center">${isHadir && Number(l.sistolik) > 0 && Number(l.diastolik) > 0 ? esc(`${l.sistolik}/${l.diastolik}`) : '-'}</td>
          <td class="text-center">${isHadir && Number(l.nadi) > 0 ? esc(l.nadi) : '-'}</td>
          <td class="text-center">${isHadir && l.berat_badan ? esc(`${l.berat_badan} kg`) : '-'}</td>
          <td class="text-center" style="font-weight:bold;${isHadir ? stColor : 'color:#475569;'}">${esc((isHadir ? (l.status_final || '-') : l.status_kehadiran).toUpperCase())}</td>
          <td>${esc(note)}</td>
        </tr>`;
      }).join('');

  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Report HSSE Fit to Work - ${esc(employee.nama_lengkap)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5px; color: #1E293B; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .no-print { background: #0A2540; color: #fff; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  .btn-print { background: #0284C7; color: #fff; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer; }
  @media print { .no-print { display: none; } }
  .kop { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2.5px solid #003B73; padding-bottom: 10px; margin-bottom: 14px; }
  .kop-left { display: flex; align-items: center; gap: 12px; }
  .kop-left img { height: 46px; width: auto; }
  .kop-org strong { display: block; font-size: 11.5px; color: #0A2540; }
  .kop-org span { display: block; font-size: 10px; font-weight: bold; color: #003B73; }
  .kop-org small { display: block; font-size: 9px; color: #64748B; margin-top: 2px; }
  .kop-right { text-align: right; }
  .kop-right h1 { font-size: 13.5px; color: #0A2540; margin: 0; }
  .kop-right p { font-size: 9.5px; color: #475569; margin: 3px 0 0 0; }
  .bio-box { border: 1px solid #CBD5E1; border-radius: 6px; background: #F8FAFC; padding: 10px 14px; margin-bottom: 14px; }
  .bio-table { width: 100%; border-collapse: collapse; }
  .bio-table td { padding: 3px 6px; font-size: 10px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi-card { border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px 10px; background: #fff; text-align: center; }
  .kpi-card span { display: block; font-size: 8.5px; color: #64748B; text-transform: uppercase; font-weight: bold; }
  .kpi-card strong { display: block; font-size: 15px; color: #0A2540; margin-top: 3px; }
  table.log-table { width: 100%; border-collapse: collapse; }
  table.log-table th { background: #003B73; color: #fff; border: 1px solid #334155; padding: 6px; font-size: 9.5px; }
  table.log-table td { border: 1px solid #CBD5E1; padding: 5px 6px; font-size: 9.5px; }
  .text-center { text-align: center; }
  .sign-area { margin-top: 24px; display: flex; justify-content: space-between; font-size: 10px; page-break-inside: avoid; }
  .sign-box { width: 210px; text-align: center; }
  .sign-space { height: 55px; }
  .doc-footer { margin-top: 16px; border-top: 1px solid #CBD5E1; padding-top: 6px; display: flex; justify-content: space-between; font-size: 8.5px; color: #64748B; }
</style></head><body>
  <div class="no-print">
    <span style="font-size:12px;font-weight:bold;">Pratinjau Report HSSE Individu — ${esc(employee.nama_lengkap)}</span>
    <button onclick="window.print()" class="btn-print">Cetak / Simpan PDF Report HSSE</button>
  </div>

  <div class="kop">
    <div class="kop-left">
      <img src="${logoUrl}" alt="Logo Pelindo">
      <div class="kop-org">
        <strong>PT PELABUHAN INDONESIA (PERSERO)</strong>
        <span>IPC TPK PONTIANAK</span>
        <small>Jl. Pak Kasih No. 11, Pontianak, Kalimantan Barat</small>
      </div>
    </div>
    <div class="kop-right">
      <h1>LAPORAN INDIVIDU FIT TO WORK (HSSE)</h1>
      <p>Periode: ${esc(periodeText)}</p>
      <p>Dicetak: ${esc(fmtNowDmyHms())} WIB</p>
    </div>
  </div>

  <div class="bio-box">
    <table class="bio-table">
      <tr>
        <td style="width:110px;font-weight:bold;">NIP</td>
        <td style="width:220px;">: ${esc(employee.nipp_nrp || '-')}</td>
        <td style="width:120px;font-weight:bold;">JABATAN</td>
        <td>: ${esc(employee.jabatan || '-')}</td>
      </tr>
      <tr>
        <td style="font-weight:bold;">NAMA LENGKAP</td>
        <td>: <strong>${esc(employee.nama_lengkap)}</strong></td>
        <td style="font-weight:bold;">GROUP REGU</td>
        <td>: ${esc(groupText)}</td>
      </tr>
      <tr>
        <td style="font-weight:bold;">TANGGAL LAHIR</td>
        <td>: ${employee.tanggal_lahir ? `${esc(fmtDmy(employee.tanggal_lahir))} (${age ?? '-'} Tahun)` : '-'}</td>
        <td style="font-weight:bold;">GOLONGAN DARAH</td>
        <td>: <strong>${esc(employee.golongan_darah || '-')}</strong></td>
      </tr>
    </table>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card"><span>Total Pemeriksaan</span><strong>${total}</strong></div>
    <div class="kpi-card"><span>Fit</span><strong style="color:#047857;">${fit}</strong></div>
    <div class="kpi-card"><span>Observasi</span><strong style="color:#B45309;">${obs}</strong></div>
    <div class="kpi-card"><span>Unfit</span><strong style="color:#BE123C;">${unfit}</strong></div>
    <div class="kpi-card"><span>Rasio Kesiapan</span><strong style="color:#003B73;">${persenFit}%</strong></div>
  </div>

  <table class="log-table">
    <thead><tr>
      <th style="width:35px;">NO</th><th style="width:75px;">TANGGAL</th><th style="width:45px;">SHIFT</th>
      <th style="width:55px;">SUHU</th><th style="width:55px;">SPO₂</th><th style="width:70px;">TENSI</th>
      <th style="width:50px;">NADI</th><th style="width:55px;">BERAT</th><th style="width:75px;">STATUS</th>
      <th style="width:75px;">CATATAN / PEMERIKSA</th>
    </tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="sign-area">
    <div class="sign-box">
      <div>Personel Bersangkutan,</div>
      <div class="sign-space"></div>
      <div><strong>( ${esc(employee.nama_lengkap)} )</strong></div>
    </div>
    <div class="sign-box">
      <div>Pontianak, ${esc(fmtNowLongId())}</div>
      <div><strong>HSSE Terminal Petikemas Pontianak</strong></div>
      <div class="sign-space"></div>
      <div>( ........................................ )</div>
    </div>
  </div>

  <div class="doc-footer">
    <span>Dokumen Resmi Internal HSSE - IPC TPK Pontianak</span>
    <span>NIP: ${esc(employee.nipp_nrp || '-')}</span>
  </div>
</body></html>`;

  openPrintWindow(html, targetWindow, 350);
}
