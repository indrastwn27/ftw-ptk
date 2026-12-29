import { calcAge, Employee, FitToWorkLog, FtwSetting } from './types';

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
}

function fmtDmy(ymd?: string | null): string {
  if (!ymd) return '-';
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : ymd;
}

function openPrintWindow(html: string) {
  const win = window.open('', '_blank', 'width=1100,height=800');
  if (!win) {
    alert('Pop-up diblokir browser. Izinkan pop-up untuk mencetak atau menyimpan PDF.');
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
  }, 400);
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
          ? `<span class="badge ${keh === 'Tidak Cek' ? 'bg-tc' : 'bg-other'}">${esc(keh)}</span>`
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
    <td class="logo"><img src="${logoUrl}" style="height:28px;" alt="Pelindo"></td>
  </tr></table>

  <table class="meta">
    <tr><td style="width:14%;"><strong>Group Regu</strong></td><td style="width:36%;">: Group ${esc(grup)}</td><td style="width:16%;"><strong>Tanggal</strong></td><td>: ${esc(fmtDmy(tanggal))}</td></tr>
    <tr><td><strong>Shift Kerja</strong></td><td>: ${shiftFilter === 'all' ? 'Semua Shift' : `Shift ${esc(shiftFilter)}`}</td><td><strong>Sumber Data</strong></td><td>: Master Data Fit to Work (Pos K3)</td></tr>
  </table>

  <table class="sum"><tr>
    <td><div class="v">${logs.length}</div><div>Total Log</div></td>
    <td><div class="v" style="color:#059669;">${fit}</div><div>Fit (Hijau)</div></td>
    <td><div class="v" style="color:#D97706;">${obs}</div><div>Observasi</div></td>
    <td><div class="v" style="color:#DC2626;">${unfit}</div><div>Unfit (Merah)</div></td>
    <td><div class="v" style="color:#475569;">${tc}</div><div>Tidak Cek</div></td>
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
}) {
  const { employee, fotoUrl, periodeLabel, logs, clusterLabel, clusterId, rekomendasiKlaster, k, minCek, setting } = params;
  const origin = window.location.origin;
  const logoUrl = `${origin}/images/logo-pelindo.png`;
  const printedAt = new Date().toLocaleString('id-ID');

  const hadir = logs
    .filter((l) => (l.status_kehadiran || 'Hadir') === 'Hadir')
    .sort((a, b) => b.tanggal.localeCompare(a.tanggal));

  const total = hadir.length;
  const hijau = hadir.filter((l) => l.status_final === 'Hijau').length;
  const kuning = hadir.filter((l) => l.status_final === 'Kuning').length;
  const merah = hadir.filter((l) => l.status_final === 'Merah').length;
  const persenFit = total > 0 ? Math.round(((hijau + kuning) / total) * 1000) / 10 : 0;
  const persenRisiko = total > 0 ? Math.round((merah / total) * 1000) / 10 : 0;

  const stat = (getter: (l: FitToWorkLog) => number) => {
    const valid = hadir.filter((l) => getter(l) > 0);
    if (valid.length === 0) return { min: '-', max: '-', minD: '', maxD: '' };
    let minL = valid[0], maxL = valid[0];
    for (const l of valid) {
      if (getter(l) < getter(minL)) minL = l;
      if (getter(l) > getter(maxL)) maxL = l;
    }
    return {
      min: String(getter(minL)),
      max: String(getter(maxL)),
      minD: fmtDmy(minL.tanggal),
      maxD: fmtDmy(maxL.tanggal),
    };
  };

  const vSis = stat((l) => Number(l.sistolik));
  const vNadi = stat((l) => Number(l.nadi));
  const vSpo2 = stat((l) => Number(l.saturasi));
  const vSuhu = stat((l) => Number(l.suhu_badan));
  const vBb = stat((l) => Number(l.berat_badan || 0));

  const mcuNotes: string[] = [];
  const unfitBp = hadir.filter((l) => l.sistolik >= setting.sistolik_unfit_min).length;
  const obsBp = hadir.filter((l) => l.sistolik > setting.sistolik_normal_max && l.sistolik < setting.sistolik_unfit_min).length;
  if (unfitBp > 0 || obsBp > 0) {
    mcuNotes.push(`Tekanan Darah Meningkat: Tercatat ${unfitBp}x Unfit (≥${setting.sistolik_unfit_min} mmHg) dan ${obsBp}x Observasi (${setting.sistolik_normal_max + 1}–${setting.sistolik_unfit_min - 1} mmHg), tertinggi ${vSis.max} mmHg. Disarankan pemantauan berkala dan evaluasi lanjutan saat MCU.`);
  }
  const lowSpo2 = hadir.filter((l) => l.saturasi > 0 && l.saturasi < setting.spo2_normal_min).length;
  if (lowSpo2 > 0) {
    mcuNotes.push(`Saturasi Oksigen Rendah: Tercatat ${lowSpo2}x SpO₂ < ${setting.spo2_normal_min}% (terendah ${vSpo2.min}%). Disarankan evaluasi medis bila disertai keluhan sesak atau mudah lelah.`);
  }
  const highTemp = hadir.filter((l) => l.suhu_badan > setting.suhu_normal_max).length;
  if (highTemp > 0) {
    mcuNotes.push(`Suhu Tubuh Meningkat: Tercatat ${highTemp}x suhu > ${setting.suhu_normal_max}°C (tertinggi ${vSuhu.max}°C).`);
  }
  if (mcuNotes.length === 0) {
    mcuNotes.push('Hasil pemeriksaan tanda vital berada dalam rentang normal. Pertahankan pola hidup sehat, istirahat cukup, dan kepatuhan pemeriksaan FTW rutin.');
  }

  const recentLogs = hadir.slice(0, 25);
  const age = calcAge(employee.tanggal_lahir);
  const initials = employee.nama_lengkap.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Profil Risiko MCU - ${esc(employee.nama_lengkap)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  body { font-family: Arial, sans-serif; font-size: 9.5px; color: #1E293B; line-height: 1.4; margin: 0; }
  table { width: 100%; border-collapse: collapse; }
  .kop { border: 1.5px solid #003B73; margin-bottom: 10px; }
  .kop td { padding: 6px 8px; vertical-align: middle; }
  .conf { width: 18%; text-align: center; border-right: 1.5px solid #003B73; color: #9F1239; font-weight: bold; font-size: 9px; }
  .logo { width: 18%; text-align: center; border-left: 1px solid #CBD5E1; }
  .sec { background: #003B73; color: #fff; font-weight: bold; font-size: 9px; padding: 5px 8px; text-transform: uppercase; margin: 10px 0 6px; }
  .profile { border: 1px solid #CBD5E1; background: #F8FAFC; margin-bottom: 8px; }
  .profile td { padding: 6px 8px; vertical-align: top; }
  .photo { width: 74px; height: 96px; border: 1px solid #94A3B8; background: #E2E8F0; text-align: center; overflow: hidden; }
  .photo img { width: 74px; height: 96px; object-fit: cover; }
  .kpi td { border: 1px solid #CBD5E1; text-align: center; padding: 5px; width: 16.66%; }
  .data th { background: #E2E8F0; color: #07213A; font-size: 8px; padding: 5px; border: 1px solid #CBD5E1; text-transform: uppercase; }
  .data td { padding: 4px 5px; border: 1px solid #CBD5E1; font-size: 8.5px; }
  .center { text-align: center; }
  .box { border: 1px solid #CBD5E1; padding: 7px 9px; background: #fff; }
  .ref { border: 1px solid #CBD5E1; background: #F8FAFC; padding: 6px 8px; font-size: 7.5px; color: #334155; }
</style></head><body>
  <table class="kop"><tr>
    <td class="conf">CONFIDENTIAL<br><span style="font-size:7px;color:#64748B;">DOKUMEN HSSE</span></td>
    <td class="center">
      <div style="font-size:11.5px;font-weight:bold;color:#07213A;">PROFIL RISIKO KESEHATAN KARYAWAN (ACUAN MCU)</div>
      <div style="font-size:8.5px;font-weight:bold;color:#003B73;">TPK PONTIANAK — PT PELINDO TERMINAL PETIKEMAS (DIVISI HSSE)</div>
      <div style="font-size:8px;color:#64748B;">Periode Data: ${esc(periodeLabel)} • Dicetak: ${esc(printedAt)} WIB</div>
    </td>
    <td class="logo"><img src="${logoUrl}" style="height:26px;" alt="Pelindo"></td>
  </tr></table>

  <table class="profile"><tr>
    <td style="width:86px;">
      <div class="photo">${fotoUrl ? `<img src="${esc(fotoUrl)}" alt="Foto">` : `<div style="padding-top:34px;font-size:18px;font-weight:bold;color:#475569;">${esc(initials)}</div>`}</div>
    </td>
    <td>
      <table style="font-size:9px;">
        <tr><td style="width:28%;color:#64748B;font-weight:bold;">Nama Lengkap</td><td><strong style="font-size:11px;color:#07213A;">${esc(employee.nama_lengkap)}</strong></td></tr>
        <tr><td style="color:#64748B;font-weight:bold;">NIPP / NRP</td><td>${esc(employee.nipp_nrp || '-')}</td></tr>
        <tr><td style="color:#64748B;font-weight:bold;">Jabatan / Status</td><td>${esc(employee.jabatan)} (${esc(employee.status_karyawan)})</td></tr>
        <tr><td style="color:#64748B;font-weight:bold;">Group Regu</td><td>Group ${esc(employee.group_regu)}</td></tr>
        <tr><td style="color:#64748B;font-weight:bold;">Usia / Goldar</td><td>${age !== null ? `${age} Tahun` : '-'} / ${esc(employee.golongan_darah || '-')}</td></tr>
        <tr><td style="color:#64748B;font-weight:bold;">Klaster Risiko</td><td><strong>${clusterId ? `Klaster ${clusterId} — ` : ''}${esc(clusterLabel)}</strong> <span style="font-size:7.5px;color:#64748B;">(K-Means, K=${k}, min. ${minCek}x cek)</span></td></tr>
      </table>
    </td>
  </tr></table>

  <table class="kpi"><tr>
    <td><div style="font-size:7.5px;color:#64748B;font-weight:bold;">TOTAL CEK</div><div style="font-size:12px;font-weight:bold;">${total}</div></td>
    <td style="background:#ECFDF5;"><div style="font-size:7.5px;color:#64748B;font-weight:bold;">FIT (HIJAU)</div><div style="font-size:12px;font-weight:bold;color:#166534;">${hijau}</div></td>
    <td style="background:#FFFBEB;"><div style="font-size:7.5px;color:#64748B;font-weight:bold;">OBSERVASI</div><div style="font-size:12px;font-weight:bold;color:#92400E;">${kuning}</div></td>
    <td style="background:#FFF1F2;"><div style="font-size:7.5px;color:#64748B;font-weight:bold;">UNFIT</div><div style="font-size:12px;font-weight:bold;color:#9F1239;">${merah}</div></td>
    <td><div style="font-size:7.5px;color:#64748B;font-weight:bold;">RASIO FIT</div><div style="font-size:12px;font-weight:bold;color:#0F766E;">${persenFit}%</div></td>
    <td><div style="font-size:7.5px;color:#64748B;font-weight:bold;">RASIO RISIKO</div><div style="font-size:12px;font-weight:bold;color:#9F1239;">${persenRisiko}%</div></td>
  </tr></table>

  <div class="sec">I. Baseline Tanda Vital Harian (Acuan Perbandingan Hasil MCU)</div>
  <table class="data">
    <thead><tr><th>Parameter Klinis</th><th>Nilai Terendah (Min)</th><th>Nilai Tertinggi (Maks)</th><th>Referensi Normal FTW</th></tr></thead>
    <tbody>
      <tr><td><strong>Tekanan Darah (Sistolik)</strong></td><td class="center"><strong>${vSis.min} mmHg</strong><br><span style="font-size:7px;color:#64748B;">${vSis.minD}</span></td><td class="center"><strong>${vSis.max} mmHg</strong><br><span style="font-size:7px;color:#64748B;">${vSis.maxD}</span></td><td class="center">${setting.sistolik_normal_min} – ${setting.sistolik_normal_max} mmHg</td></tr>
      <tr><td><strong>Denyut Nadi</strong></td><td class="center"><strong>${vNadi.min} bpm</strong><br><span style="font-size:7px;color:#64748B;">${vNadi.minD}</span></td><td class="center"><strong>${vNadi.max} bpm</strong><br><span style="font-size:7px;color:#64748B;">${vNadi.maxD}</span></td><td class="center">${setting.nadi_normal_min} – ${setting.nadi_normal_max} bpm</td></tr>
      <tr><td><strong>Saturasi Oksigen (SpO₂)</strong></td><td class="center"><strong>${vSpo2.min}%</strong><br><span style="font-size:7px;color:#64748B;">${vSpo2.minD}</span></td><td class="center"><strong>${vSpo2.max}%</strong><br><span style="font-size:7px;color:#64748B;">${vSpo2.maxD}</span></td><td class="center">≥ ${setting.spo2_normal_min}%</td></tr>
      <tr><td><strong>Suhu Tubuh</strong></td><td class="center"><strong>${vSuhu.min} °C</strong><br><span style="font-size:7px;color:#64748B;">${vSuhu.minD}</span></td><td class="center"><strong>${vSuhu.max} °C</strong><br><span style="font-size:7px;color:#64748B;">${vSuhu.maxD}</span></td><td class="center">${setting.suhu_normal_min} – ${setting.suhu_normal_max} °C</td></tr>
      <tr><td><strong>Berat Badan</strong></td><td class="center"><strong>${vBb.min} kg</strong><br><span style="font-size:7px;color:#64748B;">${vBb.minD}</span></td><td class="center"><strong>${vBb.max} kg</strong><br><span style="font-size:7px;color:#64748B;">${vBb.maxD}</span></td><td class="center">Acuan Tren Metabolik MCU</td></tr>
    </tbody>
  </table>

  <div class="sec">II. Rekomendasi Fokus Evaluasi MCU & Tindak Lanjut Klaster</div>
  <div class="box">
    <p style="margin:0 0 5px;"><strong>Arahan Klaster HSSE:</strong> ${esc(rekomendasiKlaster)}</p>
    <ul style="margin:0;padding-left:15px;">${mcuNotes.map((n) => `<li style="margin-bottom:3px;">${esc(n)}</li>`).join('')}</ul>
  </div>

  <div class="sec">III. Riwayat Pemeriksaan Terbaru (${recentLogs.length} Cek)</div>
  <table class="data">
    <thead><tr><th>Tanggal</th><th>Shift</th><th>Tensi</th><th>Nadi</th><th>SpO₂</th><th>Suhu</th><th>Status</th><th>Catatan</th></tr></thead>
    <tbody>
      ${recentLogs.length === 0 ? `<tr><td colspan="8" class="center">Belum ada riwayat pemeriksaan.</td></tr>` : recentLogs.map((l) => `<tr>
        <td class="center">${fmtDmy(l.tanggal)}</td>
        <td class="center">${esc(l.shift)}</td>
        <td class="center">${l.sistolik > 0 ? `${l.sistolik}/${l.diastolik}` : '-'}</td>
        <td class="center">${l.nadi > 0 ? l.nadi : '-'}</td>
        <td class="center">${l.saturasi > 0 ? `${l.saturasi}%` : '-'}</td>
        <td class="center">${l.suhu_badan > 0 ? `${l.suhu_badan}°C` : '-'}</td>
        <td class="center"><strong>${esc(l.status_final || '-')}</strong></td>
        <td>${esc(l.catatan_petugas || l.catatan || '-')}</td>
      </tr>`).join('')}
    </tbody>
  </table>

  <div class="sec">IV. Referensi Klinis & Acuan Operasional</div>
  <div class="ref">
    <ol style="margin:0 0 4px;padding-left:14px;">
      ${setting.ref_tekanan_darah ? `<li><strong>Tekanan Darah:</strong> ${esc(setting.ref_tekanan_darah)}</li>` : ''}
      ${setting.ref_spo2 ? `<li><strong>SpO₂:</strong> ${esc(setting.ref_spo2)}</li>` : ''}
      ${setting.ref_nadi ? `<li><strong>Denyut Nadi:</strong> ${esc(setting.ref_nadi)}</li>` : ''}
      ${setting.ref_suhu ? `<li><strong>Suhu Tubuh:</strong> ${esc(setting.ref_suhu)}</li>` : ''}
    </ol>
    <div style="font-style:italic;border-top:1px solid #E2E8F0;padding-top:3px;">${esc(setting.catatan_operasional || '')}</div>
  </div>
</body></html>`;

  openPrintWindow(html);
}

export function printRecapPdf(params: {
  startDate: string;
  endDate: string;
  grup: string;
  shift: string;
  employees: Employee[];
  hadirLogs: FitToWorkLog[];
}) {
  const { startDate, endDate, grup, shift, employees, hadirLogs } = params;
  const origin = window.location.origin;
  const logoUrl = `${origin}/images/logo-pelindo.png`;
  const printedAt = new Date().toLocaleString("id-ID");

  const fit = hadirLogs.filter((l) => l.status_final === "Hijau").length;
  const obs = hadirLogs.filter((l) => l.status_final === "Kuning").length;
  const unfit = hadirLogs.filter((l) => l.status_final === "Merah").length;
  const total = hadirLogs.length;
  const rasio = total > 0 ? Math.round(((fit + obs) / total) * 1000) / 10 : 0;

  const byEmp = new Map<number, { total: number; fit: number; obs: number; unfit: number }>();
  for (const l of hadirLogs) {
    const cur = byEmp.get(l.employee_id) || { total: 0, fit: 0, obs: 0, unfit: 0 };
    cur.total++;
    if (l.status_final === "Hijau") cur.fit++;
    else if (l.status_final === "Kuning") cur.obs++;
    else if (l.status_final === "Merah") cur.unfit++;
    byEmp.set(l.employee_id, cur);
  }

  const rowsHtml = employees.map((e, i) => {
    const st = byEmp.get(e.id) || { total: 0, fit: 0, obs: 0, unfit: 0 };
    const rFit = st.total > 0 ? `${Math.round(((st.fit + st.obs) / st.total) * 1000) / 10}%` : "-";
    return `<tr>
      <td class="center">${i + 1}</td>
      <td>${esc(e.nipp_nrp || "-")}</td>
      <td><strong>${esc(e.nama_lengkap)}</strong></td>
      <td>${esc(e.jabatan)}</td>
      <td class="center">${esc(e.group_regu)}</td>
      <td class="center">${st.total}</td>
      <td class="center" style="color:#059669;font-weight:bold;">${st.fit}</td>
      <td class="center" style="color:#D97706;font-weight:bold;">${st.obs}</td>
      <td class="center" style="color:#DC2626;font-weight:bold;">${st.unfit}</td>
      <td class="center"><strong>${rFit}</strong></td>
    </tr>`;
  }).join("");

  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Rekapitulasi FTW ${esc(startDate)} sd ${esc(endDate)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm 14mm; }
  body { font-family: Arial, sans-serif; font-size: 9.5px; color: #1E293B; margin: 0; }
  table { width: 100%; border-collapse: collapse; }
  .kop { border: 1.5px solid #003B73; margin-bottom: 10px; }
  .kop td { padding: 6px 8px; vertical-align: middle; }
  .conf { width: 17%; text-align: center; border-right: 1.5px solid #003B73; color: #9F1239; font-weight: bold; font-size: 9px; }
  .logo { width: 17%; text-align: center; border-left: 1px solid #CBD5E1; }
  .sum { margin-bottom: 10px; }
  .sum td { border: 1px solid #CBD5E1; padding: 6px; text-align: center; background: #F8FAFC; width: 20%; }
  .sum .v { font-size: 13px; font-weight: bold; }
  .data th { background: #003B73; color: #fff; padding: 6px 5px; font-size: 8.5px; border: 1px solid #003B73; }
  .data td { border: 1px solid #CBD5E1; padding: 4.5px 5px; font-size: 8.5px; }
  .data tr:nth-child(even) td { background: #F8FAFC; }
  .center { text-align: center; }
</style></head><body>
  <table class="kop"><tr>
    <td class="conf">CONFIDENTIAL<br><span style="font-size:7px;color:#64748B;">DOKUMEN HSSE</span></td>
    <td class="center">
      <div style="font-size:12px;font-weight:bold;color:#07213A;">REKAPITULASI & LAPORAN FIT TO WORK</div>
      <div style="font-size:8.5px;font-weight:bold;color:#003B73;margin-top:2px;">TPK PONTIANAK — PT PELINDO TERMINAL PETIKEMAS (DIVISI HSSE)</div>
      <div style="font-size:8px;color:#64748B;margin-top:2px;">Periode: ${esc(fmtDmy(startDate))} – ${esc(fmtDmy(endDate))} • Group: ${esc(grup)} • Shift: ${esc(shift)} • Dicetak: ${esc(printedAt)} WIB</div>
    </td>
    <td class="logo"><img src="${logoUrl}" style="height:28px;" alt="Pelindo"></td>
  </tr></table>
  <table class="sum"><tr>
    <td><div class="v">${total}</div><div>Total Pemeriksaan</div></td>
    <td><div class="v" style="color:#059669;">${fit}</div><div>Fit (Hijau)</div></td>
    <td><div class="v" style="color:#D97706;">${obs}</div><div>Observasi (Kuning)</div></td>
    <td><div class="v" style="color:#DC2626;">${unfit}</div><div>Unfit (Merah)</div></td>
    <td><div class="v" style="color:#003B73;">${rasio}%</div><div>Rasio Kesiapan</div></td>
  </tr></table>
  <table class="data">
    <thead><tr><th>No</th><th>NIPP / NRP</th><th>Nama Lengkap</th><th>Jabatan</th><th>Group</th><th>Total Cek</th><th>Hijau</th><th>Kuning</th><th>Merah</th><th>Rasio Fit</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body></html>`;
  openPrintWindow(html);
}

export function printEmployeeReportPdf(params: {
  employee: Employee;
  logs: FitToWorkLog[];
}) {
  const { employee, logs } = params;
  const origin = window.location.origin;
  const logoUrl = `${origin}/images/logo-pelindo.png`;
  const printedAt = new Date().toLocaleString("id-ID");
  const age = calcAge(employee.tanggal_lahir);

  const hadir = logs.filter((l) => (l.status_kehadiran || "Hadir") === "Hadir");
  const fit = hadir.filter((l) => l.status_final === "Hijau").length;
  const obs = hadir.filter((l) => l.status_final === "Kuning").length;
  const unfit = hadir.filter((l) => l.status_final === "Merah").length;

  const rowsHtml = logs.length === 0
    ? `<tr><td colspan="10" class="center" style="padding:12px;">Belum ada riwayat pemeriksaan.</td></tr>`
    : logs.map((l, i) => {
        const isHadir = (l.status_kehadiran || "Hadir") === "Hadir";
        return `<tr>
          <td class="center">${i + 1}</td>
          <td class="center">${esc(fmtDmy(l.tanggal))}</td>
          <td class="center">${esc(l.shift)}</td>
          <td class="center">${esc(l.status_kehadiran || "Hadir")}</td>
          <td class="center">${isHadir && l.suhu_badan > 0 ? `${l.suhu_badan}°C` : "-"}</td>
          <td class="center">${isHadir && l.saturasi > 0 ? `${l.saturasi}%` : "-"}</td>
          <td class="center">${isHadir && l.sistolik > 0 ? `${l.sistolik}/${l.diastolik}` : "-"}</td>
          <td class="center">${isHadir && l.nadi > 0 ? l.nadi : "-"}</td>
          <td class="center"><strong>${esc(l.status_final || l.status_kehadiran || "-")}</strong></td>
          <td>${esc(l.catatan_petugas || l.catatan || "-")}</td>
        </tr>`;
      }).join("");

  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><title>Riwayat Kesehatan FTW - ${esc(employee.nama_lengkap)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  body { font-family: Arial, sans-serif; font-size: 9.5px; color: #1E293B; margin: 0; }
  table { width: 100%; border-collapse: collapse; }
  .kop { border: 1.5px solid #003B73; margin-bottom: 10px; }
  .kop td { padding: 6px 8px; vertical-align: middle; }
  .conf { width: 18%; text-align: center; border-right: 1.5px solid #003B73; color: #9F1239; font-weight: bold; font-size: 9px; }
  .logo { width: 18%; text-align: center; border-left: 1px solid #CBD5E1; }
  .meta { border: 1px solid #CBD5E1; background: #F8FAFC; margin-bottom: 10px; }
  .meta td { padding: 5px 8px; }
  .sum { margin-bottom: 10px; }
  .sum td { border: 1px solid #CBD5E1; padding: 6px; text-align: center; background: #F8FAFC; width: 25%; }
  .sum .v { font-size: 13px; font-weight: bold; }
  .data th { background: #003B73; color: #fff; padding: 5px 4px; font-size: 8px; border: 1px solid #003B73; }
  .data td { border: 1px solid #CBD5E1; padding: 4px; font-size: 8px; }
  .data tr:nth-child(even) td { background: #F8FAFC; }
  .center { text-align: center; }
</style></head><body>
  <table class="kop"><tr>
    <td class="conf">CONFIDENTIAL<br><span style="font-size:7px;color:#64748B;">DOKUMEN HSSE</span></td>
    <td class="center">
      <div style="font-size:11.5px;font-weight:bold;color:#07213A;">LAPORAN RIWAYAT PEMERIKSAAN FIT TO WORK INDIVIDU</div>
      <div style="font-size:8.5px;font-weight:bold;color:#003B73;margin-top:2px;">TPK PONTIANAK — PT PELINDO TERMINAL PETIKEMAS (DIVISI HSSE)</div>
      <div style="font-size:8px;color:#64748B;margin-top:2px;">Dicetak: ${esc(printedAt)} WIB</div>
    </td>
    <td class="logo"><img src="${logoUrl}" style="height:26px;" alt="Pelindo"></td>
  </tr></table>
  <table class="meta">
    <tr><td style="width:18%;"><strong>Nama Lengkap</strong></td><td style="width:32%;">: <strong>${esc(employee.nama_lengkap)}</strong></td><td style="width:18%;"><strong>NIPP / NRP</strong></td><td>: ${esc(employee.nipp_nrp || "-")}</td></tr>
    <tr><td><strong>Jabatan</strong></td><td>: ${esc(employee.jabatan)} (${esc(employee.status_karyawan)})</td><td><strong>Group Regu</strong></td><td>: Group ${esc(employee.group_regu)}</td></tr>
    <tr><td><strong>Usia</strong></td><td>: ${age !== null ? `${age} Tahun` : "-"}</td><td><strong>Golongan Darah</strong></td><td>: ${esc(employee.golongan_darah || "-")}</td></tr>
  </table>
  <table class="sum"><tr>
    <td><div class="v">${logs.length}</div><div>Total Log</div></td>
    <td><div class="v" style="color:#059669;">${fit}</div><div>Fit (Hijau)</div></td>
    <td><div class="v" style="color:#D97706;">${obs}</div><div>Observasi</div></td>
    <td><div class="v" style="color:#DC2626;">${unfit}</div><div>Unfit (Merah)</div></td>
  </tr></table>
  <table class="data">
    <thead><tr><th>No</th><th>Tanggal</th><th>Shift</th><th>Kehadiran</th><th>Suhu</th><th>SpO₂</th><th>Tensi</th><th>Nadi</th><th>Status</th><th>Catatan</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body></html>`;
  openPrintWindow(html);
}
