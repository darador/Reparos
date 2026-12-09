import { MOP2_FIXED_RESPONSIBLES, MOP2_OTHER_RESPONSIBLE_VALUE } from '@/lib/mop2/rules';
import { canOperateMop2Role, isMigrationMissingError, verifyMop2ServerAuth } from '@/lib/mop2/server-auth';
import { createClient } from '@/lib/supabase/server';
import { NextRequest, NextResponse } from 'next/server';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resuelve el UUID real en public.responsible_parties para el responsable seleccionado:
 * - Si existe (comparación case-insensitive exacta), retorna su UUID real.
 * - Si no existe (ej. "Otro responsable…"), crea un nuevo registro en responsible_parties
 *   siguiendo el mismo mecanismo que el módulo Reparos original y retorna su UUID.
 */
async function resolveOrCreateResponsibleParty(
  supabase: NonNullable<ReturnType<typeof createClient>>,
  responsibleName: string
): Promise<{ id: string; name: string }> {
  const cleanName = responsibleName.trim().replace(/\s+/g, ' ');
  if (!cleanName) {
    throw new Error('El nombre del responsable del reparo no es válido.');
  }

  // 1. Buscar responsable existente en el catálogo (coincidencia exacta case-insensitive)
  const { data: existingList, error: findErr } = await supabase
    .from('responsible_parties')
    .select('id, name')
    .ilike('name', cleanName);

  if (findErr) {
    throw new Error(`Error al consultar catálogo de responsables: ${findErr.message}`);
  }

  const exactMatch = (existingList || []).find(
    (r: any) => (r.name || '').trim().toLowerCase() === cleanName.toLowerCase()
  );

  if (exactMatch) {
    return { id: exactMatch.id, name: exactMatch.name };
  }

  // 2. Crear responsable personalizado respetando la estructura de responsible_parties
  const { data: inserted, error: insertErr } = await supabase
    .from('responsible_parties')
    .insert([
      {
        name: cleanName,
        type: 'contractor',
        is_active: true
      }
    ])
    .select('id, name')
    .single();

  if (insertErr) {
    // Manejo de condición de carrera por restricción UNIQUE(name)
    const { data: retryList } = await supabase
      .from('responsible_parties')
      .select('id, name')
      .ilike('name', cleanName);
    const retryMatch = (retryList || []).find(
      (r: any) => (r.name || '').trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (retryMatch) {
      return { id: retryMatch.id, name: retryMatch.name };
    }
    throw new Error(`No se pudo registrar el responsable personalizado: ${insertErr.message}`);
  }

  return { id: inserted.id, name: inserted.name };
}

/**
 * POST /api/mop2/repairs
 * Crea un reparo real (individual o masivo) con responsable obligatorio en public.repairs
 * + public.repair_events y sus relaciones en public.repair_cto_links de forma transaccional.
 */
export async function POST(request: NextRequest) {
  try {
    // 1. Validar autenticación y perfil en el servidor (ADMIN u OPERADOR_MOP)
    const auth = await verifyMop2ServerAuth();
    if (!auth.authenticated || !auth.displayName) {
      return NextResponse.json(
        { error: 'No autorizado. Debe iniciar sesión para crear reparos desde Pendiente MOP 2.0.' },
        { status: 401 }
      );
    }
    if (!canOperateMop2Role(auth.role)) {
      return NextResponse.json(
        { error: 'Permisos insuficientes para crear reparos desde Pendiente MOP 2.0.' },
        { status: 403 }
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
    const responsibleChoice = typeof body.responsibleChoice === 'string' ? body.responsibleChoice.trim() : '';
    const customResponsibleName =
      typeof body.customResponsibleName === 'string' ? body.customResponsibleName.trim() : '';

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
        { error: 'La descripción del reparo es obligatoria.' },
        { status: 400 }
      );
    }

    // 3. Validar responsable obligatorio exclusivamente contra las opciones permitidas
    let finalResponsibleName = '';
    if (responsibleChoice === MOP2_OTHER_RESPONSIBLE_VALUE) {
      if (!customResponsibleName) {
        return NextResponse.json(
          { error: 'Debe ingresar el nombre del responsable al seleccionar "Otro responsable…".' },
          { status: 400 }
        );
      }
      finalResponsibleName = customResponsibleName;
    } else if ((MOP2_FIXED_RESPONSIBLES as readonly string[]).includes(responsibleChoice)) {
      finalResponsibleName = responsibleChoice;
    } else {
      return NextResponse.json(
        { error: 'Debe seleccionar un Responsable del reparo válido de la lista.' },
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

    // 4. Resolver o crear UUID real en public.responsible_parties
    const responsibleParty = await resolveOrCreateResponsibleParty(supabase, finalResponsibleName);

    // 5. Ejecutar RPC transaccional (6 parámetros con p_responsible_id)
    let rpcResult = await supabase.rpc('create_repair_with_cto_links', {
      p_cto_ids: ctoIds,
      p_repair_type_id: repairTypeId,
      p_description: observation,
      p_created_by: auth.displayName,
      p_link_type: linkType,
      p_responsible_id: responsibleParty.id
    });

    let usedFallbackAssign = false;

    // Compatibilidad automática si la firma de 6 parámetros aún no se aplicó en Supabase
    if (rpcResult.error && String(rpcResult.error.code || '') === 'PGRST202') {
      const legacyRpc = await supabase.rpc('create_repair_with_cto_links', {
        p_cto_ids: ctoIds,
        p_repair_type_id: repairTypeId,
        p_description: observation,
        p_created_by: auth.displayName,
        p_link_type: linkType
      });

      if (legacyRpc.error) {
        rpcResult = legacyRpc;
      } else {
        rpcResult = legacyRpc;
        usedFallbackAssign = true;
      }
    }

    if (rpcResult.error) {
      if (isMigrationMissingError(rpcResult.error)) {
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
        { error: rpcResult.error.message || 'No se pudo completar la operación transaccional en la base de datos.' },
        { status: 400 }
      );
    }

    const row = Array.isArray(rpcResult.data) ? rpcResult.data[0] : rpcResult.data;
    if (!row || !row.repair_id) {
      return NextResponse.json(
        { error: 'La base de datos no devolvió el identificador del reparo creado.' },
        { status: 500 }
      );
    }

    // Si se usó el RPC legacy de 5 parámetros, asignar el responsible_id de inmediato con rollback compensatorio ante fallo
    if (usedFallbackAssign) {
      const { error: assignErr } = await supabase
        .from('repairs')
        .update({ current_responsible_id: responsibleParty.id })
        .eq('id', row.repair_id);

      if (assignErr) {
        // Compensación transaccional: eliminar el reparo si no se pudo asignar el responsable obligatorio
        await supabase.from('repairs').delete().eq('id', row.repair_id);
        return NextResponse.json(
          { error: `No se pudo asignar el responsable del reparo: ${assignErr.message}` },
          { status: 500 }
        );
      }

      await supabase
        .from('repair_events')
        .update({ new_responsible_id: responsibleParty.id })
        .eq('repair_id', row.repair_id)
        .eq('event_type', 'creation');
    }

    return NextResponse.json({
      success: true,
      repairId: row.repair_id,
      projectId: row.project_id,
      linkedCount: row.linked_count,
      responsibleId: responsibleParty.id,
      responsibleName: responsibleParty.name
    });
  } catch (err: any) {
    console.error('POST /api/mop2/repairs error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al crear el reparo.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/mop2/repairs
 * Actualiza exclusivamente el campo `observaciones` de un reparo (aclaraciones / avances)
 * SIN modificar ni sobrescribir `repairs.description` (descripción original del problema).
 */
export async function PATCH(request: NextRequest) {
  try {
    const auth = await verifyMop2ServerAuth();
    if (!auth.authenticated) {
      return NextResponse.json(
        { error: 'No autorizado. Debe iniciar sesión para actualizar observaciones del reparo.' },
        { status: 401 }
      );
    }
    if (auth.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Solo los administradores pueden modificar las observaciones generales del reparo.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const repairId = typeof body?.repairId === 'string' ? body.repairId.trim() : '';
    const observaciones = typeof body?.observaciones === 'string' ? body.observaciones.trim() : '';

    if (!repairId || !UUID_REGEX.test(repairId)) {
      return NextResponse.json({ error: 'Identificador de reparo inválido.' }, { status: 400 });
    }

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase no está configurado en el servidor.' },
        { status: 500 }
      );
    }

    const { error } = await supabase
      .from('repairs')
      .update({
        observaciones: observaciones || null,
        updated_at: new Date().toISOString()
      })
      .eq('id', repairId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, observaciones: observaciones || null });
  } catch (err: any) {
    console.error('PATCH /api/mop2/repairs error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al actualizar observaciones del reparo.' },
      { status: 500 }
    );
  }
}
