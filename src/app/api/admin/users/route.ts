import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum diatur di .env.local');
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function verifyAdmin(req: NextRequest) {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;

  const admin = getAdminClient();
  const { data: { user }, error } = await admin.auth.getUser(token);
  if (error || !user) return null;

  const { data: prof } = await admin
    .from('profiles')
    .select('id, role')
    .eq('id', user.id)
    .maybeSingle();

  if (!prof || (prof.role !== 'admin' && prof.role !== 'super_admin')) return null;
  return { admin, actorId: user.id, actorRole: prof.role as 'admin' | 'super_admin' };
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await verifyAdmin(req);
    if (!ctx) return NextResponse.json({ error: 'Akses ditolak. Hanya Admin HSSE.' }, { status: 403 });

    const body = await req.json();
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const jabatan = String(body.jabatan || '').trim();
    const role = body.role === 'super_admin' ? 'super_admin' : body.role === 'admin' ? 'admin' : 'petugas';
    if (role === 'super_admin' && ctx.actorRole !== 'super_admin') {
      return NextResponse.json({ error: 'Hanya Super Admin yang dapat membuat akun Super Admin.' }, { status: 403 });
    }
    const nipp = String(body.nipp_petugas || '').replace(/\s+/g, '').trim();
    const password = String(body.password || '').trim();

    if (!name || !email || password.length < 6) {
      return NextResponse.json({ error: 'Nama, Email, dan Password (min. 6 karakter) wajib diisi.' }, { status: 400 });
    }

    const { data: created, error: createErr } = await ctx.admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name, nip: nipp || undefined },
    });

    if (createErr || !created?.user) {
      return NextResponse.json({ error: createErr?.message || 'Gagal membuat akun.' }, { status: 400 });
    }

    const { error: profErr } = await ctx.admin.from('profiles').upsert(
      {
        id: created.user.id,
        name,
        email,
        jabatan: jabatan || null,
        role,
        nipp_petugas: nipp || null,
        is_active: true,
      },
      { onConflict: 'id' }
    );

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 400 });
    }

    return NextResponse.json({ id: created.user.id, ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await verifyAdmin(req);
    if (!ctx) return NextResponse.json({ error: 'Akses ditolak. Hanya Admin HSSE.' }, { status: 403 });

    const body = await req.json();
    const id = String(body.id || '').trim();
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const jabatan = String(body.jabatan || '').trim();
    const role = body.role === 'super_admin' ? 'super_admin' : body.role === 'admin' ? 'admin' : 'petugas';
    const nipp = String(body.nipp_petugas || '').replace(/\s+/g, '').trim();
    const password = String(body.password || '').trim();

    if (!id || !name || !email) {
      return NextResponse.json({ error: 'ID, Nama, dan Email wajib diisi.' }, { status: 400 });
    }
    const { data: targetProf } = await ctx.admin.from('profiles').select('role').eq('id', id).maybeSingle();
    if ((targetProf?.role === 'super_admin' || role === 'super_admin') && ctx.actorRole !== 'super_admin') {
      return NextResponse.json({ error: 'Hanya Super Admin yang dapat mengelola akun Super Admin.' }, { status: 403 });
    }
    if (password && password.length < 6) {
      return NextResponse.json({ error: 'Password baru minimal 6 karakter.' }, { status: 400 });
    }

    const authUpdate: { email: string; password?: string; user_metadata: Record<string, unknown> } = {
      email,
      user_metadata: { name, nip: nipp || undefined },
    };
    if (password) authUpdate.password = password;

    const { error: authErr } = await ctx.admin.auth.admin.updateUserById(id, authUpdate);
    if (authErr) {
      return NextResponse.json({ error: authErr.message }, { status: 400 });
    }

    const { error: profErr } = await ctx.admin
      .from('profiles')
      .update({
        name,
        email,
        jabatan: jabatan || null,
        role,
        nipp_petugas: nipp || null,
      })
      .eq('id', id);

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await verifyAdmin(req);
    if (!ctx) return NextResponse.json({ error: 'Akses ditolak. Hanya Admin HSSE.' }, { status: 403 });

    const { id } = await req.json();
    if (!id) return NextResponse.json({ error: 'ID akun wajib diisi.' }, { status: 400 });
    if (id === ctx.actorId) {
      return NextResponse.json({ error: 'Anda tidak dapat menghapus akun yang sedang digunakan.' }, { status: 400 });
    }
    const { data: targetProf } = await ctx.admin.from('profiles').select('role').eq('id', String(id)).maybeSingle();
    if (targetProf?.role === 'super_admin' && ctx.actorRole !== 'super_admin') {
      return NextResponse.json({ error: 'Hanya Super Admin yang dapat menghapus akun Super Admin.' }, { status: 403 });
    }

    const { error: delAuthErr } = await ctx.admin.auth.admin.deleteUser(String(id));
    if (delAuthErr) {
      return NextResponse.json({ error: delAuthErr.message }, { status: 400 });
    }
    await ctx.admin.from('profiles').delete().eq('id', String(id));

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
