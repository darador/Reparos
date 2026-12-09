import {
  AuthRole,
  buildAuthUserFromSupabase,
  getUserDisplayName,
  isAllowedUser,
  normalizeUsername
} from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { cookies } from 'next/headers';

export interface ServerAuthResult {
  authenticated: boolean;
  role?: AuthRole;
  username?: string;
  displayName?: string;
}

/**
 * Verifica la identidad y el perfil del usuario en el servidor (Route Handlers de /api/mop2/*).
 * - Preserva el mecanismo actual para los 5 usuarios ADMIN (cookie ftth_user).
 * - Valida la sesión real de Supabase Auth SSR + `app_metadata.role === 'OPERADOR_MOP'`
 *   sin confiar en permisos enviados desde el frontend.
 */
export async function verifyMop2ServerAuth(): Promise<ServerAuthResult> {
  try {
    const cookieStore = cookies();
    const userCookie = cookieStore.get('ftth_user')?.value;

    if (userCookie) {
      const normalized = normalizeUsername(decodeURIComponent(userCookie));
      if (isAllowedUser(normalized)) {
        return {
          authenticated: true,
          role: 'ADMIN',
          username: normalized,
          displayName: getUserDisplayName(normalized)
        };
      }
    }

    const supabase = createClient();
    if (supabase) {
      const { data: { user } } = await supabase.auth.getUser();
      const resolved = buildAuthUserFromSupabase(user);
      if (resolved) {
        return {
          authenticated: true,
          role: resolved.role,
          username: resolved.username,
          displayName: resolved.displayName
        };
      }
    }
  } catch (err) {
    console.warn('verifyMop2ServerAuth notice:', err);
  }

  return { authenticated: false };
}

export function canOperateMop2Role(role?: AuthRole): boolean {
  return role === 'ADMIN' || role === 'OPERADOR_MOP';
}

export function isMigrationMissingError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    (msg.includes('repair_cto_links') &&
      (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('could not find'))) ||
    (msg.includes('create_repair_with_cto_links') &&
      (msg.includes('does not exist') || msg.includes('could not find'))) ||
    (msg.includes('link_existing_repair_to_ctos') &&
      (msg.includes('does not exist') || msg.includes('could not find')))
  );
}
