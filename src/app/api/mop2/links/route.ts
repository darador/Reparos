import { canOperateMop2Role, isMigrationMissingError, verifyMop2ServerAuth } from '@/lib/mop2/server-auth';
import { createClient } from '@/lib/supabase/server';
import { NextRequest, NextResponse } from 'next/server';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/mop2/links
 * Vinculación explícita y transaccional de un reparo existente (o histórico)
 * a una o varias CTOs en public.repair_cto_links.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await verifyMop2ServerAuth();
    if (!auth.authenticated || !auth.displayName) {
      return NextResponse.json(
        { error: 'No autorizado. Debe iniciar sesión para vincular reparos a CTOs.' },
        { status: 401 }
      );
    }
    if (!canOperateMop2Role(auth.role)) {
      return NextResponse.json(
        { error: 'Permisos insuficientes para vincular reparos a CTOs.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
    }

    const repairId = typeof body.repairId === 'string' ? body.repairId.trim() : '';
    const rawCtoIds: unknown[] = Array.isArray(body.ctoIds) ? body.ctoIds : [];
    const ctoIds = Array.from(
      new Set(rawCtoIds.filter((id): id is string => typeof id === 'string' && UUID_REGEX.test(id)))
    );
    const linkType =
      body.linkType === 'individual' || body.linkType === 'masiva' || body.linkType === 'manual'
        ? body.linkType
        : 'manual';

    if (!repairId || !UUID_REGEX.test(repairId)) {
      return NextResponse.json({ error: 'Identificador de reparo inválido.' }, { status: 400 });
    }

    if (ctoIds.length === 0) {
      return NextResponse.json({ error: 'Debe seleccionar al menos una CTO válida.' }, { status: 400 });
    }

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase no está configurado en el servidor.' },
        { status: 500 }
      );
    }

    const { data, error } = await supabase.rpc('link_existing_repair_to_ctos', {
      p_repair_id: repairId,
      p_cto_ids: ctoIds,
      p_linked_by: auth.displayName,
      p_link_type: linkType
    });

    if (error) {
      if (isMigrationMissingError(error)) {
        return NextResponse.json(
          {
            error:
              'La migración SQL de Pendiente MOP 2.0 (supabase/migration_add_mop2_repair_links.sql) aún no fue ejecutada en Supabase.',
            migrationPending: true
          },
          { status: 503 }
        );
      }
      return NextResponse.json(
        { error: error.message || 'No se pudo vincular el reparo.' },
        { status: 400 }
      );
    }

    const row = Array.isArray(data) ? data[0] : data;

    return NextResponse.json({
      success: true,
      insertedCount: row?.inserted_count ?? 0,
      totalLinks: row?.total_links ?? ctoIds.length
    });
  } catch (err: any) {
    console.error('POST /api/mop2/links error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al vincular reparo.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/mop2/links
 * Desvincula una CTO específica de un reparo SIN eliminar ni modificar el reparo original.
 */
export async function DELETE(request: NextRequest) {
  try {
    const auth = await verifyMop2ServerAuth();
    if (!auth.authenticated) {
      return NextResponse.json(
        { error: 'No autorizado. Debe iniciar sesión para desvincular reparos.' },
        { status: 401 }
      );
    }
    if (!canOperateMop2Role(auth.role)) {
      return NextResponse.json(
        { error: 'Permisos insuficientes para desvincular reparos.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const repairId = typeof body?.repairId === 'string' ? body.repairId.trim() : '';
    const ctoId = typeof body?.ctoId === 'string' ? body.ctoId.trim() : '';

    if (!repairId || !UUID_REGEX.test(repairId) || !ctoId || !UUID_REGEX.test(ctoId)) {
      return NextResponse.json(
        { error: 'Debe indicar repairId y ctoId válidos.' },
        { status: 400 }
      );
    }

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase no está configurado en el servidor.' },
        { status: 500 }
      );
    }

    const { error } = await supabase
      .from('repair_cto_links')
      .delete()
      .eq('repair_id', repairId)
      .eq('mop_cto_id', ctoId);

    if (error) {
      if (isMigrationMissingError(error)) {
        return NextResponse.json(
          { error: 'La tabla repair_cto_links aún no existe en Supabase.', migrationPending: true },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('DELETE /api/mop2/links error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al desvincular la CTO.' },
      { status: 500 }
    );
  }
}
