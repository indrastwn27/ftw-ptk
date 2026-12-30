import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

    if (!supabaseUrl || !anonKey || !serviceKey) {
      return NextResponse.json(
        { error: 'Konfigurasi Supabase server belum lengkap di Environment Variables.' },
        { status: 500 }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    let userId: string | null = null;

    // 1. Prioritaskan Bearer token (pola yang sama dengan /api/admin/users)
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token) {
      const { data: { user } } = await supabaseAdmin.auth.getUser(token);
      if (user) userId = user.id;
    }

    // 2. Fallback ke session cookie
    if (!userId) {
      const cookieStore = await cookies();
      const supabaseAuth = createServerClient(supabaseUrl, anonKey, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) =>
                cookieStore.set(name, value, options)
              );
            } catch {
              // Diabaikan dalam konteks read-only
            }
          },
        },
      });
      const { data: { user } } = await supabaseAuth.auth.getUser();
      if (user) userId = user.id;
    }

    if (!userId) {
      return NextResponse.json({ error: 'Sesi login tidak valid. Silakan login ulang.' }, { status: 401 });
    }

    const body = await request.json();
    const jabatan = typeof body.jabatan === 'string' ? body.jabatan.trim() : '';
    const nipp_petugas = typeof body.nipp_petugas === 'string' ? body.nipp_petugas.trim() : '';
    const signature_base64 =
      typeof body.signature_base64 === 'string' && body.signature_base64.length > 0
        ? body.signature_base64
        : null;

    const { error: updateError } = await supabaseAdmin
      .from('profiles')
      .update({
        jabatan,
        nipp_petugas,
        signature_base64,
      })
      .eq('id', userId);

    if (updateError) {
      if (updateError.message.toLowerCase().includes('row-level security')) {
        return NextResponse.json(
          {
            error:
              'Terblokir RLS di server: pastikan SUPABASE_SERVICE_ROLE_KEY di Vercel berisi Secret Key (sb_secret_...), bukan Publishable/Anon Key.',
          },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: updateError.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
