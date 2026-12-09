import { createClient as createBrowserClient } from '@/lib/supabase/client';

export const ALLOWED_USERS = ['adornor', 'kozdronm', 'jarae', 'lopezfer', 'tujam'] as const;

export type AllowedUsername = typeof ALLOWED_USERS[number];

export type AuthRole = 'ADMIN' | 'OPERADOR_MOP';

export interface AuthUser {
  username: string;
  displayName: string;
  role: AuthRole;
}

export const USER_DISPLAY_NAMES: Record<AllowedUsername, string> = {
  adornor: 'adornor',
  kozdronm: 'Kozdronm',
  jarae: 'Jarae',
  lopezfer: 'Lopezfer',
  tujam: 'Tujam',
};

export function normalizeUsername(username: string): string {
  return (username || '').trim().toLowerCase();
}

export function isAllowedUser(username: string): boolean {
  const norm = normalizeUsername(username);
  return ALLOWED_USERS.includes(norm as AllowedUsername);
}

export function getUserDisplayName(username: string): string {
  const norm = normalizeUsername(username) as AllowedUsername;
  return USER_DISPLAY_NAMES[norm] || username;
}

export function getTechnicalEmail(username: string): string {
  const norm = normalizeUsername(username);
  if (norm.includes('@')) return norm;
  return `${norm}@ftthreparos.com`;
}

/**
 * Resuelve el rol confiable de un usuario autenticado en Supabase Auth:
 * - `OPERADOR_MOP` únicamente desde `app_metadata.role` (solo modificable por administrador en Supabase).
 * - `ADMIN` si coincide con los 5 usuarios internos existentes.
 * - `null` para cualquier otra cuenta no autorizada.
 */
export function resolveSupabaseUserRole(
  user: {
    email?: string | null;
    app_metadata?: Record<string, any> | null;
    user_metadata?: Record<string, any> | null;
  } | null | undefined
): AuthRole | null {
  if (!user) return null;

  const appRole = typeof user.app_metadata?.role === 'string'
    ? user.app_metadata.role.trim().toUpperCase()
    : '';

  if (appRole === 'OPERADOR_MOP') {
    return 'OPERADOR_MOP';
  }

  const metaUsername = normalizeUsername(
    user.user_metadata?.username || user.email?.split('@')[0] || ''
  );

  if (metaUsername && isAllowedUser(metaUsername)) {
    return 'ADMIN';
  }

  return null;
}

export function buildAuthUserFromSupabase(
  user: {
    email?: string | null;
    app_metadata?: Record<string, any> | null;
    user_metadata?: Record<string, any> | null;
  } | null | undefined
): AuthUser | null {
  const role = resolveSupabaseUserRole(user);
  if (!role || !user) return null;

  const rawUsername = normalizeUsername(
    user.user_metadata?.username || user.email?.split('@')[0] || ''
  );
  const username = rawUsername || 'operador';
  const displayName =
    role === 'ADMIN'
      ? user.user_metadata?.full_name || getUserDisplayName(username)
      : user.user_metadata?.full_name || username;

  return { username, displayName, role };
}

// Session state storage helper for cross-browser fallback
const AUTH_USER_KEY = 'ftth_auth_user';

export function setStoredAuthUser(user: AuthUser | null) {
  if (typeof window === 'undefined') return;
  try {
    if (user) {
      localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
      if (user.role === 'ADMIN') {
        // Mantener cookie ftth_user exactamente igual para los 5 ADMIN actuales
        document.cookie = `ftth_user=${encodeURIComponent(user.username)}; path=/; max-age=604800; SameSite=Lax`;
      } else {
        // OPERADOR_MOP no usa la cookie de ADMIN; depende solo de la sesión real de Supabase Auth
        document.cookie = `ftth_user=; path=/; max-age=0; SameSite=Lax`;
      }
    } else {
      localStorage.removeItem(AUTH_USER_KEY);
      document.cookie = `ftth_user=; path=/; max-age=0; SameSite=Lax`;
    }
  } catch (e) {
    // Ignore storage errors in private browsing
  }
}

export function getStoredAuthUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.username) {
        if (isAllowedUser(parsed.username)) {
          return {
            username: parsed.username,
            displayName: getUserDisplayName(parsed.username),
            role: 'ADMIN'
          };
        }
        if (parsed.role === 'OPERADOR_MOP') {
          return {
            username: normalizeUsername(parsed.username),
            displayName: parsed.displayName || parsed.username,
            role: 'OPERADOR_MOP'
          };
        }
      }
    }
    // Fallback: check cookie if localStorage is empty (solo para ADMIN actuales)
    const cookies = document.cookie.split(';');
    for (const c of cookies) {
      const [k, v] = c.trim().split('=');
      if (k === 'ftth_user' && v) {
        const username = decodeURIComponent(v);
        if (isAllowedUser(username)) {
          return {
            username,
            displayName: getUserDisplayName(username),
            role: 'ADMIN'
          };
        }
      }
    }
  } catch (e) {
    // Ignore error
  }
  return null;
}

/**
 * Resuelve el usuario activo en cliente priorizando:
 * 1. Sesión ADMIN existente (cookie ftth_user / almacenamiento actual, sin romper sesiones ADMIN).
 * 2. Sesión real de Supabase Auth (verifica `app_metadata.role === 'OPERADOR_MOP'` o ADMIN).
 */
export async function resolveClientAuthUser(): Promise<AuthUser | null> {
  const stored = getStoredAuthUser();
  if (stored?.role === 'ADMIN') {
    return stored;
  }

  const supabase = createBrowserClient();
  if (supabase) {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const sbAuthUser = buildAuthUserFromSupabase(user);
      if (sbAuthUser) {
        setStoredAuthUser(sbAuthUser);
        return sbAuthUser;
      }
      // Si había un caché viejo de OPERADOR_MOP pero ya no hay sesión real en Supabase, limpiarlo
      if (stored?.role === 'OPERADOR_MOP') {
        setStoredAuthUser(null);
      }
    } catch {
      // Ignore network hiccup
    }
  }

  return null;
}

export async function loginWithUsernameAndPassword(
  usernameInput: string,
  passwordInput: string
): Promise<{ success: boolean; error?: string; user?: AuthUser }> {
  const normalized = normalizeUsername(usernameInput);

  if (!normalized || !passwordInput) {
    return { success: false, error: 'Por favor complete el usuario y la contraseña.' };
  }

  const supabase = createBrowserClient();

  // -------------------------------------------------------------------------
  // 1. FLUJO ORIGINAL INTACTO PARA LOS 5 USUARIOS ADMIN ACTUALES
  // -------------------------------------------------------------------------
  if (isAllowedUser(normalized)) {
    const defaultPassword = process.env.INITIAL_USER_PASSWORD || 'Rojo2026';
    const expectedPassword = normalized === 'tujam' ? 'Bera9090' : defaultPassword;

    if (passwordInput !== expectedPassword) {
      return { success: false, error: 'Usuario o contraseña incorrectos.' };
    }

    const technicalEmail = getTechnicalEmail(normalized);
    const displayName = getUserDisplayName(normalized);

    if (supabase) {
      try {
        // Evitar arrastrar una sesión previa de OPERADOR_MOP al ingresar como ADMIN
        await supabase.auth.signOut().catch(() => {});

        const { error } = await supabase.auth.signInWithPassword({
          email: technicalEmail,
          password: passwordInput
        });

        if (error) {
          const { error: signUpErr } = await supabase.auth.signUp({
            email: technicalEmail,
            password: passwordInput,
            options: {
              data: {
                username: normalized,
                full_name: displayName
              }
            }
          });

          if (signUpErr && !signUpErr.message.includes('already registered')) {
            console.warn('Supabase Auth notice:', signUpErr.message);
          }
        }
      } catch (err) {
        console.warn('Supabase Auth sign-in exception:', err);
      }
    }

    const userObj: AuthUser = { username: normalized, displayName, role: 'ADMIN' };
    setStoredAuthUser(userObj);

    return {
      success: true,
      user: userObj
    };
  }

  // -------------------------------------------------------------------------
  // 2. FLUJO SUPABASE AUTH PARA USUARIOS OPERADOR_MOP (solo usuario + contraseña)
  //    - No habilita signUp público.
  //    - Mapea internamente <usuario> -> <usuario>@ftthreparos.com.
  //    - Exige app_metadata.role === 'OPERADOR_MOP' asignado en Supabase.
  // -------------------------------------------------------------------------
  if (/\s/.test(normalized)) {
    return { success: false, error: 'Usuario o contraseña incorrectos.' };
  }

  if (!supabase) {
    return { success: false, error: 'No fue posible validar las credenciales en este entorno.' };
  }

  const technicalEmail = getTechnicalEmail(normalized);

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: technicalEmail,
      password: passwordInput
    });

    if (error || !data?.user) {
      return { success: false, error: 'Usuario o contraseña incorrectos.' };
    }

    const resolvedUser = buildAuthUserFromSupabase(data.user);
    if (!resolvedUser || resolvedUser.role !== 'OPERADOR_MOP') {
      await supabase.auth.signOut().catch(() => {});
      setStoredAuthUser(null);
      return { success: false, error: 'Usuario o contraseña incorrectos.' };
    }

    setStoredAuthUser(resolvedUser);

    return {
      success: true,
      user: resolvedUser
    };
  } catch (err) {
    console.warn('OPERADOR_MOP sign-in exception:', err);
    return { success: false, error: 'No fue posible iniciar sesión. Intentá nuevamente.' };
  }
}

export async function logoutUser(): Promise<void> {
  const supabase = createBrowserClient();
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch (e) {
      // Ignore
    }
  }
  setStoredAuthUser(null);
}
