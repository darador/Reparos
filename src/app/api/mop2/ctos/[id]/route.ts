import { canOperateMop2Role, verifyMop2ServerAuth } from '@/lib/mop2/server-auth';
import { createClient } from '@/lib/supabase/server';
import { NextRequest, NextResponse } from 'next/server';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * PATCH /api/mop2/ctos/[id]
 * Actualiza exclusivamente la observación manual de una CTO (`mop_ctos.observacion`)
 * desde Pendiente MOP 2.0, validando sesión y perfil (ADMIN u OPERADOR_MOP) en servidor.
 * Nunca modifica columnas de Excel / TOA ni reparos existentes.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await verifyMop2ServerAuth();
    if (!auth.authenticated || !auth.displayName) {
      return NextResponse.json(
        { error: 'No autorizado. Debe iniciar sesión para editar observaciones de CTO.' },
        { status: 401 }
      );
    }

    if (!canOperateMop2Role(auth.role)) {
      return NextResponse.json(
        { error: 'Permisos insuficientes para editar observaciones de CTO.' },
        { status: 403 }
      );
    }

    const ctoId = typeof context?.params?.id === 'string' ? context.params.id.trim() : '';
    if (!ctoId || !UUID_REGEX.test(ctoId)) {
      return NextResponse.json({ error: 'Identificador de CTO inválido.' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
    }

    const observacion = typeof body.observacion === 'string' ? body.observacion.trim() : '';

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase no está configurado en el servidor.' },
        { status: 500 }
      );
    }

    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from('mop_ctos')
      .update({
        observacion: observacion || null,
        updated_by: auth.displayName,
        updated_at: now
      })
      .eq('id', ctoId)
      .select('id, observacion, updated_at')
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!data) {
      return NextResponse.json({ error: 'La CTO especificada no existe.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      ctoId: data.id,
      observacion: data.observacion ?? null,
      updatedAt: data.updated_at || now
    });
  } catch (err: any) {
    console.error('PATCH /api/mop2/ctos/[id] error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al actualizar la observación de la CTO.' },
      { status: 500 }
    );
  }
}
