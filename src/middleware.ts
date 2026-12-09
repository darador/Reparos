import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

const PROTECTED_PREFIXES = ['/reparos', '/proyectos', '/pendientes', '/configuracion', '/carga-mop'];
const ALLOWED_USERNAMES = ['adornor', 'kozdronm', 'jarae', 'lopezfer', 'tujam'];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Static files and Next.js internal routes are always public
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.includes('.') ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  let userRole: 'ADMIN' | 'OPERADOR_MOP' | null = null;

  // 1. Mantener validación actual para los 5 usuarios ADMIN (cookie ftth_user)
  const userCookie = request.cookies.get('ftth_user')?.value;
  if (userCookie && ALLOWED_USERNAMES.includes(decodeURIComponent(userCookie).trim().toLowerCase())) {
    userRole = 'ADMIN';
  }

  // 2. Verificar sesión real de Supabase Auth SSR (OPERADOR_MOP o ADMIN)
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!userRole && supabaseUrl && supabaseAnonKey) {
    try {
      const supabase = createServerClient(
        supabaseUrl.replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, ''),
        supabaseAnonKey,
        {
          cookies: {
            getAll() {
              return request.cookies.getAll();
            },
            setAll(cookiesToSet: Array<{ name: string; value: string; options?: CookieOptions }>) {
              cookiesToSet.forEach(({ name, value, options }) =>
                response.cookies.set(name, value, options)
              );
            },
          },
        }
      );

      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const appRole = typeof user.app_metadata?.role === 'string'
          ? user.app_metadata.role.trim().toUpperCase()
          : '';
        const metaUser = (
          user.user_metadata?.username ||
          user.email?.split('@')[0] ||
          ''
        )
          .trim()
          .toLowerCase();

        if (appRole === 'OPERADOR_MOP') {
          userRole = 'OPERADOR_MOP';
        } else if (metaUser && ALLOWED_USERNAMES.includes(metaUser)) {
          userRole = 'ADMIN';
        }
      }
    } catch {
      // Ignore Supabase connection error in middleware
    }
  }

  const isProtectedRoute = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  // Rutas protegidas (Reparos, Proyectos, Pendientes, Configuración, Carga MOP): exclusivas ADMIN
  if (isProtectedRoute && userRole !== 'ADMIN') {
    if (userRole === 'OPERADOR_MOP') {
      return NextResponse.redirect(new URL('/mop-2', request.url));
    }
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirectTo', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Si ya está autenticado e intenta ingresar a /login -> redirigir según su perfil
  if (pathname === '/login' && userRole) {
    return NextResponse.redirect(
      new URL(userRole === 'ADMIN' ? '/reparos' : '/mop-2', request.url)
    );
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
