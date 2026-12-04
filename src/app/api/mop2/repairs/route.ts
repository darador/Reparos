import { isMigrationMissingError, verifyMop2ServerAuth } from '@/lib/mop2/server-auth';
import { createClient } from '@/lib/supabase/server';
import { NextRequest, NextResponse } from 'next/server';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/mop2/repairs
 * Crea un reparo real (individual o masivo) en public.repairs + public.repair_events
 * y registra sus relaciones en public.repair_cto_links dentro de una transacción PostgreSQL atómica.
 */
export async function POST(request: NextRequest) {
  try {
    // 1. Validar autenticación en el servidor (no depender de validaciones del navegador)
    const auth = await verifyMop2ServerAuth();
    if (!auth.authenticated || !auth.displayName) {
      return NextResponse.json(
        { error: 'No autorizado. Debe iniciar sesión para crear reparos desde Pendiente MOP 2.0.' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
    }

    const rawCtoIds: unknown[] = Array.isArray(body.ctoIds) ? body.ctoIds : [];
    const ctoIds = Array.from(
      new Set(rawCtoIds.filter((id): id is string => typeof id === 'string' && UUID_REGEX.test(id)))
    );
    const repairTypeId = typeof body.repairTypeId === 'string' ? body.repairTypeId.trim() : '';
    const observation = typeof body.observation === 'string' ? body.observation.trim() : '';
    const linkType = body.linkType === 'masiva' ? 'masiva' : 'individual';

    // 2. Validaciones estrictas de negocio e integridad
    if (ctoIds.length === 0) {
      return NextResponse.json(
        { error: 'Debe seleccionar al menos una CTO válida.' },
        { status: 400 }
      );
    }

    if (linkType === 'individual' && ctoIds.length !== 1) {
      return NextResponse.json(
        { error: 'La creación individual debe especificar exactamente una CTO.' },
        { status: 400 }
      );
    }

    if (!repairTypeId || !UUID_REGEX.test(repairTypeId)) {
      return NextResponse.json(
        { error: 'Debe seleccionar un Tipo de Reparo válido del catálogo.' },
        { status: 400 }
      );
    }

    if (!observation) {
      return NextResponse.json(
        { error: 'La observación del reparo es obligatoria.' },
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

    // 3. Ejecutar RPC transaccional en PostgreSQL
    const { data, error } = await supabase.rpc('create_repair_with_cto_links', {
      p_cto_ids: ctoIds,
      p_repair_type_id: repairTypeId,
      p_description: observation,
      p_created_by: auth.displayName,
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
        { error: error.message || 'No se pudo completar la operación transaccional en la base de datos.' },
        { status: 400 }
      );
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || !row.repair_id) {
      return NextResponse.json(
        { error: 'La base de datos no devolvió el identificador del reparo creado.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      repairId: row.repair_id,
      projectId: row.project_id,
      linkedCount: row.linked_count
    });
  } catch (err: any) {
    console.error('POST /api/mop2/repairs error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al crear el reparo.' },
      { status: 500 }
    );
  }
}
