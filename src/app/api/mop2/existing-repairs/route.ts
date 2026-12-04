import { isMigrationMissingError } from '@/lib/mop2/server-auth';
import { Mop2ExistingRepairCandidate } from '@/lib/mop2/types';
import { createClient } from '@/lib/supabase/server';
import { StatusCategory } from '@/lib/types/database';
import { NextRequest, NextResponse } from 'next/server';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = 'force-dynamic';

/**
 * Lista reparos existentes (incluyendo históricos) del módulo Reparos para
 * permitir la vinculación EXPLÍCITA a una CTO. Nunca realiza asociaciones automáticas.
 */
export async function GET(request: NextRequest) {
  try {
    const ctoId = request.nextUrl.searchParams.get('ctoId')?.trim() || '';
    const sigest = request.nextUrl.searchParams.get('sigest')?.trim() || '';
    const poligono = request.nextUrl.searchParams.get('poligono')?.trim() || '';
    const search = request.nextUrl.searchParams.get('search')?.trim().toLowerCase() || '';
    const onlySameProject = request.nextUrl.searchParams.get('onlySameProject') === 'true';

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase no está configurado en el servidor.' },
        { status: 500 }
      );
    }

    const [projectsRes, repairsRes, typesRes, statusesRes, respRes, linksRes] = await Promise.all([
      supabase.from('projects').select('id, sigest, poligono, central'),
      supabase
        .from('repairs')
        .select('id, project_id, repair_type_id, description, priority, current_responsible_id, current_status_id, fecha_informado, created_at')
        .order('created_at', { ascending: false })
        .limit(500),
      supabase.from('repair_types').select('id, name'),
      supabase.from('repair_statuses').select('id, name, category'),
      supabase.from('responsible_parties').select('id, name'),
      supabase.from('repair_cto_links').select('repair_id, mop_cto_id')
    ]);

    if (repairsRes.error) {
      return NextResponse.json({ error: repairsRes.error.message }, { status: 500 });
    }

    let migrationPending = false;
    const linksData = linksRes.error
      ? (isMigrationMissingError(linksRes.error) ? ((migrationPending = true), []) : [])
      : linksRes.data || [];

    const projectMap = new Map<string, { sigest: string; poligono: string; central?: string | null }>();
    (projectsRes.data || []).forEach((p: any) => {
      projectMap.set(p.id, { sigest: p.sigest, poligono: p.poligono, central: p.central });
    });

    const typeMap = new Map<string, string>();
    (typesRes.data || []).forEach((t: any) => typeMap.set(t.id, t.name));

    const statusMap = new Map<string, { name: string; category: StatusCategory }>();
    (statusesRes.data || []).forEach((s: any) =>
      statusMap.set(s.id, { name: s.name, category: (s.category || 'pending') as StatusCategory })
    );

    const respMap = new Map<string, string>();
    (respRes.data || []).forEach((rp: any) => respMap.set(rp.id, rp.name));

    const linkedToTargetSet = new Set<string>();
    const repairLinkCountMap = new Map<string, number>();

    linksData.forEach((l: any) => {
      repairLinkCountMap.set(l.repair_id, (repairLinkCountMap.get(l.repair_id) || 0) + 1);
      if (ctoId && UUID_REGEX.test(ctoId) && l.mop_cto_id === ctoId) {
        linkedToTargetSet.add(l.repair_id);
      }
    });

    const normSigest = sigest.toLowerCase();
    const normPoligono = poligono.toLowerCase();

    let candidates: Mop2ExistingRepairCandidate[] = (repairsRes.data || []).map((r: any) => {
      const proj = projectMap.get(r.project_id) || { sigest: '-', poligono: '-', central: null };
      const st = statusMap.get(r.current_status_id) || { name: 'PENDIENTE', category: 'pending' as StatusCategory };
      const typeName = (r.repair_type_id && typeMap.get(r.repair_type_id)) || 'Otro';
      const sameProject =
        Boolean(normSigest && normPoligono) &&
        (proj.sigest || '').trim().toLowerCase() === normSigest &&
        (proj.poligono || '').trim().toLowerCase() === normPoligono;

      return {
        id: r.id,
        project_id: r.project_id,
        sigest: proj.sigest,
        poligono: proj.poligono,
        central: proj.central,
        description: r.description,
        priority: r.priority || 'Normal',
        repair_type_name: typeName,
        status_name: st.name,
        status_category: st.category,
        responsible_name: r.current_responsible_id ? respMap.get(r.current_responsible_id) || null : null,
        created_at: r.created_at,
        fecha_informado: r.fecha_informado || r.created_at,
        already_linked_to_cto: linkedToTargetSet.has(r.id),
        linked_ctos_count: repairLinkCountMap.get(r.id) || 0,
        same_project: sameProject
      };
    });

    if (onlySameProject && normSigest && normPoligono) {
      candidates = candidates.filter((c) => c.same_project);
    }

    if (search) {
      candidates = candidates.filter(
        (c) =>
          c.id.toLowerCase().includes(search) ||
          c.sigest.toLowerCase().includes(search) ||
          c.poligono.toLowerCase().includes(search) ||
          c.description.toLowerCase().includes(search) ||
          c.repair_type_name.toLowerCase().includes(search) ||
          c.status_name.toLowerCase().includes(search)
      );
    }

    // Priorizar reparos del mismo SIGEST + Polígono, luego abiertos, luego más recientes
    candidates.sort((a, b) => {
      if (a.same_project !== b.same_project) return a.same_project ? -1 : 1;
      const aClosed = a.status_category === 'closed' || a.status_name.toUpperCase() === 'FINALIZADO';
      const bClosed = b.status_category === 'closed' || b.status_name.toUpperCase() === 'FINALIZADO';
      if (aClosed !== bClosed) return aClosed ? 1 : -1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    return NextResponse.json({
      repairs: candidates.slice(0, 100),
      migrationPending
    });
  } catch (err: any) {
    console.error('GET /api/mop2/existing-repairs error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error al buscar reparos existentes.' },
      { status: 500 }
    );
  }
}
