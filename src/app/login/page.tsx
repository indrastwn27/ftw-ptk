'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();

  const [nip, setNip] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const rawId = nip.trim();
    const rawPass = password.trim();
    if (!rawId || !rawPass) {
      setError('NIP dan Password wajib diisi.');
      return;
    }

    setLoading(true);
    try {
      let emailToUse = rawId;
      if (!rawId.includes('@')) {
        const cleanNip = rawId.replace(/\s+/g, '');
        const { data: resolvedEmail, error: rpcErr } = await supabase.rpc('resolve_email_by_nip', {
          p_nip: cleanNip,
        });
        if (!rpcErr && typeof resolvedEmail === 'string' && resolvedEmail.includes('@')) {
          emailToUse = resolvedEmail;
        } else {
          emailToUse = `${cleanNip.toLowerCase()}@tpk-pontianak.local`;
        }
      }

      const { data, error: authErr } = await supabase.auth.signInWithPassword({
        email: emailToUse,
        password: rawPass,
      });

      if (authErr || !data.user) {
        setError('NIP atau Password salah. Pastikan akun NIP sudah terdaftar di sistem.');
        setLoading(false);
        return;
      }

      const { data: prof } = await supabase
        .from('profiles')
        .select('is_active')
        .eq('id', data.user.id)
        .maybeSingle();

      if (prof && prof.is_active === false) {
        await supabase.auth.signOut();
        setError('Akun ini sedang dinonaktifkan. Hubungi Admin HSSE.');
        setLoading(false);
        return;
      }

      router.push('/');
      router.refresh();
    } catch {
      setError('Terjadi kesalahan saat mencoba masuk. Silakan coba lagi.');
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen relative flex items-center justify-center p-4 bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/images/bg-tpk.png')" }}
    >
      <div className="absolute inset-0 bg-[#07213A]/60 backdrop-blur-[2px]" />
      <div className="relative z-10 w-full max-w-md bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl border border-slate-200/90 overflow-hidden">
        <div className="bg-gradient-to-r from-navy-950 via-navy-900 to-navy-800 px-7 py-6 text-white border-b-4 border-emerald-500">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-white/10 text-[10px] font-bold uppercase tracking-wider text-emerald-300 mb-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Divisi HSSE • Pontianak
              </div>
              <div className="font-extrabold text-xl tracking-tight leading-none">E-FIT TPK</div>
              <p className="text-xs text-slate-300 mt-1">
                Electronic Fit to Work • IPC TPK Pontianak
              </p>
            </div>
            <div className="bg-white rounded-xl px-3 py-2 shadow-sm shrink-0">
              <img src="/images/logo-pelindo.png" alt="Logo Pelindo" className="h-7 w-auto object-contain" />
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-7 space-y-4">
          <div className="pb-1 border-b border-slate-100">
            <h1 className="text-base font-extrabold text-navy-900">Masuk ke Sistem HSSE</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Gunakan <strong className="text-slate-700">NIP</strong> sebagai Username dan Password.
            </p>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="nip" className="block text-xs font-bold text-slate-700 mb-1.5">
              NIP (Username)
            </label>
            <input
              id="nip"
              type="text"
              autoComplete="username"
              required
              value={nip}
              onChange={(e) => setNip(e.target.value)}
              placeholder="Contoh: 103992"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/60 focus:bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-bold text-slate-700 mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan NIP"
                className="w-full rounded-xl border border-slate-300 bg-slate-50/60 focus:bg-white px-3.5 py-2.5 pr-16 text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute inset-y-0 right-0 px-3.5 text-xs font-bold text-navy-800 hover:text-navy-950 cursor-pointer"
              >
                {showPass ? 'Sembunyi' : 'Lihat'}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-navy-800 hover:bg-navy-900 disabled:bg-slate-300 text-white text-sm font-bold shadow-md transition cursor-pointer"
          >
            {loading ? 'Memverifikasi...' : 'Masuk ke Dashboard'}
          </button>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-[11px] text-slate-600 text-center">
            Password awal menggunakan <strong>NIP</strong>. Setelah masuk, ubah lewat menu <strong>Sandi</strong> di sidebar.
          </div>
        </form>
      </div>
    </div>
  );
}
