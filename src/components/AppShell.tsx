'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { Profile } from '@/lib/types';

function NavIcon({
  name,
  className = 'w-[18px] h-[18px] shrink-0',
}: {
  name: 'grid' | 'chart' | 'presentation' | 'clipboard' | 'shield' | 'folder' | 'users' | 'chevron' | 'menu';
  className?: string;
}) {
  switch (name) {
    case 'grid':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
          />
        </svg>
      );
    case 'chart':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z"
          />
        </svg>
      );
    case 'presentation':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5M9 11.25l1.5-1.5L12 11.25l3-3"
          />
        </svg>
      );
    case 'clipboard':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
          />
        </svg>
      );
    case 'shield':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"
          />
        </svg>
      );
    case 'folder':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z"
          />
        </svg>
      );
    case 'users':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z"
          />
        </svg>
      );
    case 'chevron':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      );
    case 'menu':
      return (
        <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
        </svg>
      );
  }
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [masterOpen, setMasterOpen] = useState(false);
  const [passModalOpen, setPassModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passMsg, setPassMsg] = useState<string | null>(null);

  const isLoginRoute = pathname === '/login';

  useEffect(() => {
    if (isLoginRoute) return;
    let active = true;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!active || !user) return;
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();
      if (active) {
        setProfile(
          (data as Profile) || {
            id: user.id,
            name: user.email?.split('@')[0] || 'Petugas',
            email: user.email || '',
            role: 'petugas',
            jabatan: 'Petugas Pemeriksa',
            is_active: true,
          }
        );
      }
    })();
    return () => {
      active = false;
    };
  }, [isLoginRoute, supabase]);

  useEffect(() => {
    setMobileOpen(false);
    const inMaster = pathname.startsWith("/master-ftw") || pathname.startsWith("/karyawan") || pathname.startsWith("/master-rentang");
    setMasterOpen(inMaster);
  }, [pathname]);

  if (isLoginRoute) {
    return <>{children}</>;
  }

  const isDashboard = pathname === '/' || pathname.startsWith('/dashboard');
  const isRekap = pathname.startsWith('/rekapitulasi');
  const isKlaster = pathname.startsWith('/klasterisasi') || pathname.startsWith('/clustering');
  const isFtw = pathname.startsWith('/fit-to-work');
  const isAudit = pathname.startsWith('/audit-logs');
  const isMasterFtw = pathname.startsWith('/master-ftw');
  const isKaryawan = pathname.startsWith('/karyawan');
  const isRentang = pathname.startsWith('/master-rentang');
  const isPengguna = pathname.startsWith('/pengguna');
  const isMasterActive = isMasterFtw || isKaryawan || isRentang;

  const navItemClass = (active: boolean) =>
    `flex items-center ${collapsed ? 'justify-center px-2' : 'gap-3 px-3.5'} py-2.5 rounded-xl text-[13px] transition-all ${
      active
        ? 'bg-white text-[#07213A] font-bold shadow-sm'
        : 'text-slate-200/90 hover:bg-white/10 hover:text-white font-medium'
    }`;

  const subItemClass = (active: boolean) =>
    `flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs transition-all ${
      active
        ? 'bg-white text-[#07213A] font-bold shadow-sm'
        : 'text-slate-300 hover:bg-white/10 hover:text-white font-medium'
    }`;

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassMsg(null);
    if (newPassword.length < 6) {
      setPassMsg('Kata sandi minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassMsg('Konfirmasi kata sandi tidak sama.');
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setPassMsg(error.message);
      return;
    }
    setNewPassword('');
    setConfirmPassword('');
    setPassMsg('Kata sandi berhasil diperbarui.');
  };

  const pageMeta = (() => {
    if (pathname === '/') return { title: 'Ringkasan Analitik', sub: 'IPC Terminal Petikemas Pontianak — Divisi HSSE' };
    if (pathname.startsWith('/dashboard/karyawan')) return { title: 'Detail Riwayat & Tren Kesehatan', sub: 'Pemantauan tanda vital individu' };
    if (pathname.startsWith('/rekapitulasi')) return { title: 'Rekapitulasi & Laporan HSSE', sub: 'IPC Terminal Petikemas Pontianak — Divisi HSSE' };
    if (pathname.startsWith('/clustering/trend')) return { title: 'Tren Perpindahan Klaster', sub: 'Analisis longitudinal K-Means antar bulan' };
    if (pathname.startsWith('/klasterisasi')) return { title: 'Klasterisasi Profil Risiko Kesehatan', sub: 'Analisis K-Means Clustering & evaluasi K optimal' };
    if (pathname.startsWith('/fit-to-work')) return { title: 'Input Harian Fit to Work', sub: 'Pemeriksaan tanda vital personel per grup dan shift' };
    if (pathname.startsWith('/audit-logs')) return { title: 'Jejak Audit Perubahan Data', sub: 'Riwayat input, edit, hapus, dan override status' };
    if (pathname.startsWith('/master-ftw')) return { title: 'Master Data Fit to Work', sub: 'Arsip terpusat hasil pemeriksaan harian per Group Regu, Bulan, dan Tanggal' };
    if (pathname.startsWith('/karyawan')) return { title: 'Master Data Karyawan', sub: 'IPC Terminal Petikemas Pontianak — Divisi HSSE' };
    if (pathname.startsWith('/master-rentang')) return { title: 'Master Rentang & Referensi', sub: 'Ambang batas tanda vital & referensi klinis' };
    if (pathname.startsWith('/pengguna')) return { title: 'Manajemen Akun Pengguna', sub: 'Pengaturan hak akses Admin & Petugas HSSE' };
    return { title: 'E-FIT TPK', sub: 'Electronic Fit to Work • Pontianak' };
  })();

  return (
    <div className="min-h-screen bg-[#F1F5F9] text-slate-800 flex">
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 ${
          collapsed ? 'w-20' : 'w-64'
        } bg-[#07213A] text-white flex flex-col justify-between transform transition-all duration-200 ease-in-out shadow-xl ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="overflow-y-auto flex-1">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2">
            {!collapsed && (
              <Link href="/" className="block min-w-0">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" />
                  <span className="font-extrabold text-[15px] tracking-wide text-white">E-FIT TPK</span>
                </div>
                <span className="block text-[11px] text-slate-400 mt-0.5 truncate">
                  Electronic Fit to Work • Pontianak
                </span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              title="Lipat / Buka Sidebar"
              className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-bold transition cursor-pointer shrink-0 mx-auto lg:mx-0"
            >
              {collapsed ? '»' : '«'}
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden text-slate-300 hover:text-white text-xl"
            >
              ×
            </button>
          </div>

          <div className="px-3 py-5 space-y-6">
            <div>
              {!collapsed && (
                <p className="px-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400/80 mb-2.5">
                  Pemantauan Kesehatan
                </p>
              )}
              <nav className="space-y-1">
                <Link href="/" title="Ringkasan Analitik" className={navItemClass(isDashboard)}>
                  <NavIcon name="grid" className={`w-[18px] h-[18px] shrink-0 ${isDashboard ? 'text-navy-800' : 'text-slate-400'}`} />
                  {!collapsed && <span className="truncate">Ringkasan Analitik</span>}
                </Link>
                <Link href="/rekapitulasi" title="Rekapitulasi & Laporan" className={navItemClass(isRekap)}>
                  <NavIcon name="chart" className={`w-[18px] h-[18px] shrink-0 ${isRekap ? 'text-navy-800' : 'text-slate-400'}`} />
                  {!collapsed && <span className="truncate">Rekapitulasi & Laporan</span>}
                </Link>
                {(profile?.role === 'admin' || profile?.role === 'super_admin') && (
                  <Link href="/klasterisasi" title="Klasterisasi Risiko" className={navItemClass(isKlaster)}>
                    <NavIcon name="presentation" className={`w-[18px] h-[18px] shrink-0 ${isKlaster ? 'text-navy-800' : 'text-slate-400'}`} />
                    {!collapsed && (
                      <>
                        <span className="truncate">Klasterisasi Risiko</span>
                        <span
                          className={`ml-auto text-[10px] px-2 py-0.5 rounded-md font-bold ${
                            isKlaster ? 'bg-navy-100 text-navy-800' : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          AI
                        </span>
                      </>
                    )}
                  </Link>
                )}
              </nav>
            </div>

            <div>
              {!collapsed && (
                <p className="px-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400/80 mb-2.5">
                  Operasional Pos K3
                </p>
              )}
              <nav className="space-y-1">
                <Link href="/fit-to-work" title="Input Harian FTW" className={navItemClass(isFtw)}>
                  <NavIcon
                    name="clipboard"
                    className={`w-[18px] h-[18px] shrink-0 ${isFtw ? 'text-emerald-600' : 'text-slate-400'}`}
                  />
                  {!collapsed && (
                    <>
                      <span className="truncate">Input Harian FTW</span>
                      <span
                        className={`ml-auto text-[10px] px-2 py-0.5 rounded-md font-bold ${
                          isFtw ? 'bg-emerald-100 text-emerald-700' : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        Shift
                      </span>
                    </>
                  )}
                </Link>
                {(profile?.role === 'admin' || profile?.role === 'super_admin') && (
                  <Link href="/audit-logs" title="Jejak Audit" className={navItemClass(isAudit)}>
                    <NavIcon
                      name="shield"
                      className={`w-[18px] h-[18px] shrink-0 ${isAudit ? 'text-navy-800' : 'text-slate-200'}`}
                    />
                    {!collapsed && <span className="truncate">Jejak Audit</span>}
                  </Link>
                )}
              </nav>
            </div>

            <div>
              {!collapsed && (
                <p className="px-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400/80 mb-2.5">
                  Manajemen Data
                </p>
              )}
              <nav className="space-y-1">
                {(profile?.role === 'admin' || profile?.role === 'super_admin') ? (
                  <>
                    <button
                      type="button"
                      title="Master Data"
                      onClick={() => {
                        if (collapsed) setCollapsed(false);
                        setMasterOpen((v) => !v);
                      }}
                      className={`w-full flex items-center ${
                        collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
                      } py-2.5 rounded-xl text-[13px] transition-all cursor-pointer ${
                        isMasterActive
                          ? 'bg-white/10 text-white font-semibold'
                          : 'text-slate-200/90 hover:bg-white/10 hover:text-white font-medium'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <NavIcon
                          name="folder"
                          className={`w-[18px] h-[18px] shrink-0 ${isMasterActive ? 'text-white' : 'text-slate-400'}`}
                        />
                        {!collapsed && <span className="truncate">Master Data</span>}
                      </span>
                      {!collapsed && (
                        <NavIcon
                          name="chevron"
                          className={`w-3.5 h-3.5 text-slate-300 transition-transform duration-200 ${
                            masterOpen ? 'rotate-180' : ''
                          }`}
                        />
                      )}
                    </button>

                    {masterOpen && !collapsed && (
                      <div className="pl-2.5 pt-1 space-y-1">
                        <Link href="/master-ftw" className={subItemClass(isMasterFtw)}>
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isMasterFtw ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>Data FTW</span>
                        </Link>
                        <Link href="/karyawan" className={subItemClass(isKaryawan)}>
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isKaryawan ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>Data Karyawan</span>
                        </Link>
                        <Link href="/master-rentang" className={subItemClass(isRentang)}>
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isRentang ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>Rentang & Referensi</span>
                        </Link>
                      </div>
                    )}
                  </>
                ) : (
                  <Link href="/master-ftw" title="Master Data FTW" className={navItemClass(isMasterFtw)}>
                    <NavIcon
                      name="folder"
                      className={`w-[18px] h-[18px] shrink-0 ${isMasterFtw ? 'text-navy-800' : 'text-slate-400'}`}
                    />
                    {!collapsed && <span className="truncate">Master Data FTW</span>}
                  </Link>
                )}

                {(profile?.role === 'admin' || profile?.role === 'super_admin') && (
                  <Link href="/pengguna" title="Manajemen Akun" className={navItemClass(isPengguna)}>
                    <NavIcon
                      name="users"
                      className={`w-[18px] h-[18px] shrink-0 ${isPengguna ? 'text-navy-800' : 'text-slate-400'}`}
                    />
                    {!collapsed && <span className="truncate">Manajemen Akun</span>}
                  </Link>
                )}
              </nav>
            </div>
          </div>
        </div>

        <div className="p-3.5 bg-[#041526] border-t border-white/10">
          <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3 px-1'} mb-3`}>
            <div className="w-8 h-8 rounded-full bg-emerald-600 flex items-center justify-center font-bold text-xs text-white uppercase shrink-0">
              {(profile?.name || 'A').slice(0, 1)}
            </div>
            {!collapsed && (
              <div className="overflow-hidden">
                <div className="text-xs font-bold text-white truncate">{profile?.name || 'Admin HSSE'}</div>
                <div className="text-[10px] font-semibold text-emerald-400 uppercase tracking-wide">
                  {profile?.role === 'super_admin' ? 'SUPER ADMIN' : profile?.role === 'admin' ? 'ADMIN' : profile?.role === 'petugas' ? 'PETUGAS' : 'USER'}
                </div>
              </div>
            )}
          </div>
          {!collapsed && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPassMsg(null);
                  setPassModalOpen(true);
                }}
                className="bg-white/10 hover:bg-white/20 text-slate-200 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                Sandi
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full bg-rose-900/75 hover:bg-rose-700 text-rose-100 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                Keluar
              </button>
            </div>
          )}
        </div>
      </aside>

      <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${collapsed ? 'lg:pl-20' : 'lg:pl-64'}`}>
        <header className="bg-white border-b border-slate-200 h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <NavIcon name="menu" className="w-5 h-5" />
            </button>
            <div>
              <h1 className="font-bold text-base sm:text-lg text-[#07213A] leading-tight">{pageMeta.title}</h1>
              <p className="text-xs text-slate-500 hidden sm:block">{pageMeta.sub}</p>
            </div>
          </div>
          <img src="/images/logo-pelindo.png" alt="Logo Pelindo" className="h-8 sm:h-9 w-auto object-contain" />
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>

      {passModalOpen && (
        <div
          onClick={(e) => e.target === e.currentTarget && setPassModalOpen(false)}
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
        >
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full overflow-hidden">
            <div className="bg-[#07213A] text-white px-5 py-4 flex justify-between items-center">
              <h3 className="font-bold text-sm">Ubah Kata Sandi Akun</h3>
              <button type="button" onClick={() => setPassModalOpen(false)} className="text-xl text-slate-300">×</button>
            </div>
            <form onSubmit={handleUpdatePassword} className="p-5 space-y-3 text-xs">
              {passMsg && (
                <div className="rounded-lg bg-slate-100 px-3 py-2 font-semibold text-[#07213A]">{passMsg}</div>
              )}
              <div>
                <label className="block font-bold text-slate-600 mb-1">Kata Sandi Baru</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">Konfirmasi Kata Sandi</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPassModalOpen(false)} className="px-3.5 py-2 rounded-xl bg-slate-100 font-semibold">
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#003B73] text-white font-semibold">
                  Simpan Sandi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
