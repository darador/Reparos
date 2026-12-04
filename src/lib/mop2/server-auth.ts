import { ALLOWED_USERS, getUserDisplayName, isAllowedUser, normalizeUsername } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { cookies } from 'next/headers';

export interface ServerAuthResult {
  authenticated: boolean;
  username?: string;
  displayName?: string;
}

/**
 * Verifica la identidad del usuario en el servidor (Route Handlers de /api/mop2/*).
 * Respeta el sistema de autenticación existente (cookie ftth_user + sesión Supabase Auth)
 * sin depender de validaciones del navegador.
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
          username: normalized,
          displayName: getUserDisplayName(normalized)
        };
      }
    }

    const supabase = createClient();
    if (supabase) {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const metaUser = normalizeUsername(
          user.user_metadata?.username || user.email?.split('@')[0] || ''
        );
        if (metaUser && ALLOWED_USERS.includes(metaUser as any)) {
          return {
            authenticated: true,
            username: metaUser,
            displayName: user.user_metadata?.full_name || getUserDisplayName(metaUser)
          };
        }
        return {
          authenticated: true,
          username: metaUser || user.email || 'usuario',
          displayName: user.user_metadata?.full_name || metaUser || user.email || 'Usuario Autorizado'
        };
      }
    }
  } catch (err) {
    console.warn('verifyMop2ServerAuth notice:', err);
  }

  return { authenticated: false };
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
    msg.includes('repair_cto_links') && (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('could not find')) ||
    msg.includes('create_repair_with_cto_links') && (msg.includes('does not exist') || msg.includes('could not find')) ||
    msg.includes('link_existing_repair_to_ctos') && (msg.includes('does not exist') || msg.includes('could not find'))
  );
}
