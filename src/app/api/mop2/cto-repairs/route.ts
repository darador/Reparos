import { isMigrationMissingError } from '@/lib/mop2/server-auth';
import { LinkedCtoRef, Mop2LinkedRepair, Mop2RepairActionEvent } from '@/lib/mop2/types';
import { createClient } from '@/lib/supabase/server';
import { EventType, StatusCategory, VerificationResult } from '@/lib/types/database';
import { NextRequest, NextResponse } from 'next/server';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const ctoId = request.nextUrl.searchParams.get('ctoId')?.trim() || '';
    if (!ctoId || !UUID_REGEX.test(ctoId)) {
      return NextResponse.json({ error: 'Identificador de CTO inválido.' }, { status: 400 });
    }

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase no está configurado en el servidor.' },
        { status: 500 }
      );
    }

    // 1. Obtener vínculos de la CTO solicitada
    const { data: ctoLinks, error: linksErr } = await supabase
      .from('repair_cto_links')
      .select('id, repair_id, mop_cto_id, link_type, linked_at, linked_by')
      .eq('mop_cto_id', ctoId)
      .order('linked_at', { ascending: false });

    if (linksErr) {
      if (isMigrationMissingError(linksErr)) {
        return NextResponse.json({ repairs: [], migrationPending: true });
      }
      return NextResponse.json({ error: linksErr.message }, { status: 500 });
    }

    if (!ctoLinks || ctoLinks.length === 0) {
      return NextResponse.json({ repairs: [], migrationPending: false });
    }

    const repairIds = Array.from(new Set(ctoLinks.map((l: any) => l.repair_id)));

    // 2. Consultar datos reales desde el módulo Reparos + acciones/eventos reales + todas las CTOs vinculadas
    const [repairsRes, typesRes, statusesRes, respRes, allLinksForRepairsRes, eventsRes] = await Promise.all([
      supabase
        .from('repairs')
        .select('id, project_id, repair_type_id, description, observaciones, priority, current_responsible_id, current_status_id, fecha_informado, created_at, created_by')
        .in('id', repairIds),
      supabase.from('repair_types').select('id, name'),
      supabase.from('repair_statuses').select('id, name, category'),
      supabase.from('responsible_parties').select('id, name'),
      supabase
        .from('repair_cto_links')
        .select('repair_id, mop_cto_id')
        .in('repair_id', repairIds),
      supabase
        .from('repair_events')
        .select('id, repair_id, event_type, previous_responsible_id, new_responsible_id, previous_status_id, new_status_id, verification_result, notes, created_at, created_by')
        .in('repair_id', repairIds)
        .order('created_at', { ascending: false })
    ]);

    if (repairsRes.error) {
      return NextResponse.json({ error: repairsRes.error.message }, { status: 500 });
    }
    if (eventsRes.error) {
      return NextResponse.json({ error: eventsRes.error.message }, { status: 500 });
    }

    const repairsList = repairsRes.data || [];
    const projectIds = Array.from(new Set(repairsList.map((r: any) => r.project_id).filter(Boolean)));
    const peerCtoIds = Array.from(new Set((allLinksForRepairsRes.data || []).map((l: any) => l.mop_cto_id).filter(Boolean)));

    const [projectsRes, peerCtosRes] = await Promise.all([
      projectIds.length > 0
        ? supabase.from('projects').select('id, sigest, poligono').in('id', projectIds)
        : Promise.resolve({ data: [] as any[], error: null }),
      peerCtoIds.length > 0
        ? supabase.from('mop_ctos').select('id, cto, sigest, poligono, pelo, responsable_cto').in('id', peerCtoIds)
        : Promise.resolve({ data: [] as any[], error: null })
    ]);

    const repairMap = new Map<string, any>();
    repairsList.forEach((r: any) => repairMap.set(r.id, r));

    const typeMap = new Map<string, string>();
    (typesRes.data || []).forEach((t: any) => typeMap.set(t.id, t.name));

    const statusMap = new Map<string, { name: string; category: StatusCategory }>();
    (statusesRes.data || []).forEach((s: any) =>
      statusMap.set(s.id, { name: s.name, category: (s.category || 'pending') as StatusCategory })
    );

    const respMap = new Map<string, string>();
    (respRes.data || []).forEach((rp: any) => respMap.set(rp.id, rp.name));

    const projectMap = new Map<string, { sigest: string; poligono: string }>();
    (projectsRes.data || []).forEach((p: any) =>
      projectMap.set(p.id, { sigest: p.sigest, poligono: p.poligono })
    );

    const ctoRefMap = new Map<string, LinkedCtoRef>();
    (peerCtosRes.data || []).forEach((c: any) => {
      ctoRefMap.set(c.id, {
        id: c.id,
        cto: c.cto,
        sigest: c.sigest,
        poligono: c.poligono,
        pelo: c.pelo,
        responsable_cto: c.responsable_cto
      });
    });

    const repairPeerCtosMap = new Map<string, LinkedCtoRef[]>();
    (allLinksForRepairsRes.data || []).forEach((l: any) => {
      const ref = ctoRefMap.get(l.mop_cto_id);
      if (!ref) return;
      if (!repairPeerCtosMap.has(l.repair_id)) {
        repairPeerCtosMap.set(l.repair_id, []);
      }
      repairPeerCtosMap.get(l.repair_id)!.push(ref);
    });

    const repairEventsMap = new Map<string, Mop2RepairActionEvent[]>();
    (eventsRes.data || []).forEach((ev: any) => {
      const prevStatus = ev.previous_status_id ? statusMap.get(ev.previous_status_id) : null;
      const newStatus = ev.new_status_id ? statusMap.get(ev.new_status_id) : null;

      const mapped: Mop2RepairActionEvent = {
        id: ev.id,
        event_type: ev.event_type as EventType,
        verification_result: (ev.verification_result || null) as VerificationResult | null,
        notes: ev.notes ?? null,
        previous_responsible_name: ev.previous_responsible_id ? respMap.get(ev.previous_responsible_id) || null : null,
        new_responsible_name: ev.new_responsible_id ? respMap.get(ev.new_responsible_id) || null : null,
        previous_status_name: prevStatus?.name || null,
        previous_status_category: prevStatus?.category || null,
        new_status_name: newStatus?.name || null,
        new_status_category: newStatus?.category || null,
        created_at: ev.created_at,
        created_by: ev.created_by || null
      };

      if (!repairEventsMap.has(ev.repair_id)) {
        repairEventsMap.set(ev.repair_id, []);
      }
      repairEventsMap.get(ev.repair_id)!.push(mapped);
    });

    const result: Mop2LinkedRepair[] = [];

    for (const link of ctoLinks) {
      const r = repairMap.get(link.repair_id);
      if (!r) continue;
      const st = statusMap.get(r.current_status_id) || { name: 'PENDIENTE', category: 'pending' as StatusCategory };
      const proj = projectMap.get(r.project_id);
      const linkedCtos = (repairPeerCtosMap.get(r.id) || []).sort((a, b) =>
        a.cto.localeCompare(b.cto, 'es', { numeric: true })
      );
      const actionHistory = (repairEventsMap.get(r.id) || []).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      const latestAction = actionHistory.find((ev) => ev.event_type !== 'creation') || null;

      result.push({
        link_id: link.id,
        repair_id: r.id,
        mop_cto_id: link.mop_cto_id,
        link_type: link.link_type,
        linked_at: link.linked_at,
        linked_by: link.linked_by,
        description: r.description,
        observaciones: r.observaciones || null,
        priority: r.priority || 'Normal',
        created_at: r.created_at,
        fecha_informado: r.fecha_informado || r.created_at,
        created_by: r.created_by,
        repair_type_id: r.repair_type_id,
        repair_type_name: (r.repair_type_id && typeMap.get(r.repair_type_id)) || 'Otro',
        status_id: r.current_status_id,
        status_name: st.name,
        status_category: st.category,
        responsible_id: r.current_responsible_id || null,
        responsible_name: r.current_responsible_id ? respMap.get(r.current_responsible_id) || null : null,
        project_id: r.project_id,
        project_sigest: proj?.sigest || null,
        project_poligono: proj?.poligono || null,
        linked_ctos: linkedCtos,
        linked_ctos_count: linkedCtos.length,
        latest_action: latestAction,
        action_history: actionHistory
      });
    }

    // Ordenar: abiertos primero, luego por fecha de creación más reciente
    result.sort((a, b) => {
      const aClosed = a.status_category === 'closed' || a.status_name.toUpperCase() === 'FINALIZADO';
      const bClosed = b.status_category === 'closed' || b.status_name.toUpperCase() === 'FINALIZADO';
      if (aClosed !== bClosed) return aClosed ? 1 : -1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    return NextResponse.json({ repairs: result, migrationPending: false });
  } catch (err: any) {
    console.error('GET /api/mop2/cto-repairs error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error al consultar los reparos asociados a la CTO.' },
      { status: 500 }
    );
  }
}
