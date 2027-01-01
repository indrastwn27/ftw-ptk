import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PETUGAS_ALLOWED_PREFIXES = [
  '/dashboard/karyawan',
  '/rekapitulasi',
  '/fit-to-work',
  '/master-ftw',
];

function isAllowedForPetugas(pathname: string): boolean {
  if (pathname === '/') return true;
  return PETUGAS_ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });
  const cookieApplyQueue: Array<(res: NextResponse) => void> = [];

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            supabaseResponse.cookies.set(name, value, options);
            cookieApplyQueue.push((res) => {
              res.cookies.set(name, value, options);
            });
          });
        },
      },
    }
  );

  const redirectWithCookies = (targetPath: string) => {
    const url = request.nextUrl.clone();
    url.pathname = targetPath;
    const res = NextResponse.redirect(url);
    cookieApplyQueue.forEach((apply) => apply(res));
    return res;
  };

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isLoginPage = pathname === '/login';
  const isApiRoute = pathname.startsWith('/api/');

  if (!user && !isLoginPage && !isApiRoute) {
    return redirectWithCookies('/login');
  }

  if (user && isLoginPage) {
    return redirectWithCookies('/');
  }

  if (user && !isLoginPage && !isApiRoute) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, is_active')
      .eq('id', user.id)
      .maybeSingle();

    if (profile && profile.is_active === false) {
      await supabase.auth.signOut();
      return redirectWithCookies('/login');
    }

    const isAdmin = profile?.role === 'admin' || profile?.role === 'super_admin';
    if (!isAdmin && !isAllowedForPetugas(pathname)) {
      return redirectWithCookies('/');
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|images/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
