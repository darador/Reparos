import { deduplicateCtoNumbers, normalizeObrasPolygonKey } from '@/lib/mop2/email';
import { classifyRepairStatusBucket } from '@/lib/mop2/rules';
import { isMigrationMissingError } from '@/lib/mop2/server-auth';
import { Mop2ObrasEmailPolygon, Mop2ObrasEmailRepair } from '@/lib/mop2/types';
import { createClient } from '@/lib/supabase/server';
import { StatusCategory } from '@/lib/types/database';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

async function fetchAllRows<T>(
  queryBuilder: (from: number, to: number) => any,
  step = 1000
): Promise<{ data: T[]; error: any }> {
  const all: T[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await queryBuilder(from, from + step - 1);
    if (error) return { data: all, error };
    if (!data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < step) break;
    from += step;
  }

  return { data: all, error: null };
}

/**
 * GET /api/mop2/obras-email-data
 * Devuelve los polígonos (SIGEST / Polígono) con sus reparos reales desde el módulo Reparos
 * y sus CTO vinculadas desde repair_cto_links (deduplicadas), sin crear asociaciones
 * ni modificar datos originales.
 */
export async function GET(request: NextRequest) {
  try {
    const includeClosed = request.nextUrl.searchParams.get('includeClosed') === 'true';

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase no está configurado en el servidor.' },
        { status: 500 }
      );
    }

    const [projectsRes, repairsRes, typesRes, statusesRes, respRes, linksRes, mopCtosRes] =
      await Promise.all([
        fetchAllRows<{ id: string; sigest: string; poligono: string; central?: string | null }>(
          (from, to) => supabase.from('projects').select('id, sigest, poligono, central').range(from, to)
        ),
        fetchAllRows<{
          id: string;
          project_id: string;
          repair_type_id?: string | null;
          description: string;
          observaciones?: string | null;
          current_responsible_id?: string | null;
          current_status_id: string;
          created_at: string;
        }>((from, to) =>
          supabase
            .from('repairs')
            .select(
              'id, project_id, repair_type_id, description, observaciones, current_responsible_id, current_status_id, created_at'
            )
            .range(from, to)
        ),
        supabase.from('repair_types').select('id, name'),
        supabase.from('repair_statuses').select('id, name, category'),
        supabase.from('responsible_parties').select('id, name'),
        fetchAllRows<{ repair_id: string; mop_cto_id: string; link_type: string }>((from, to) =>
          supabase.from('repair_cto_links').select('repair_id, mop_cto_id, link_type').range(from, to)
        ),
        fetchAllRows<{
          id: string;
          sigest: string;
          poligono: string;
          cto: string;
          central?: string | null;
        }>((from, to) =>
          supabase.from('mop_ctos').select('id, sigest, poligono, cto, central').range(from, to)
        )
      ]);

    if (projectsRes.error) {
      return NextResponse.json({ error: projectsRes.error.message }, { status: 500 });
    }
    if (repairsRes.error) {
      return NextResponse.json({ error: repairsRes.error.message }, { status: 500 });
    }

    let migrationPending = false;
    let links: Array<{ repair_id: string; mop_cto_id: string; link_type: string }> = [];
    if (linksRes.error) {
      if (isMigrationMissingError(linksRes.error)) {
        migrationPending = true;
      } else {
        return NextResponse.json({ error: linksRes.error.message }, { status: 500 });
      }
    } else {
      links = linksRes.data;
    }

    const projectMap = new Map<
      string,
      { sigest: string; poligono: string; central?: string | null }
    >();
    projectsRes.data.forEach((p) => {
      projectMap.set(p.id, {
        sigest: (p.sigest || '').trim(),
        poligono: (p.poligono || '').trim(),
        central: p.central ? p.central.trim() : null
      });
    });

    const typeMap = new Map<string, string>();
    (typesRes.data || []).forEach((t: any) => typeMap.set(t.id, t.name));

    const statusMap = new Map<string, { name: string; category: StatusCategory }>();
    (statusesRes.data || []).forEach((s: any) => {
      statusMap.set(s.id, {
        name: s.name,
        category: (s.category || 'pending') as StatusCategory
      });
    });

    const respMap = new Map<string, string>();
    (respRes.data || []).forEach((rp: any) => respMap.set(rp.id, rp.name));

    const mopCtoById = new Map<
      string,
      { cto: string; sigest: string; poligono: string; central?: string | null }
    >();
    const centralByPolygonKey = new Map<string, string>();
    (mopCtosRes.data || []).forEach((c) => {
      mopCtoById.set(c.id, {
        cto: (c.cto || '').trim(),
        sigest: (c.sigest || '').trim(),
        poligono: (c.poligono || '').trim(),
        central: c.central ? c.central.trim() : null
      });
      const pk = normalizeObrasPolygonKey(c.sigest, c.poligono);
      if (c.central?.trim() && !centralByPolygonKey.has(pk)) {
        centralByPolygonKey.set(pk, c.central.trim());
      }
    });

    // Agrupar CTOs vinculadas por repair_id (deduplicando y detectando link_type masiva)
    const ctosByRepairId = new Map<
      string,
      { ctoNumbers: string[]; hasMasivaLink: boolean; fallbackCentral?: string | null }
    >();
    links.forEach((l) => {
      const ctoInfo = mopCtoById.get(l.mop_cto_id);
      if (!ctosByRepairId.has(l.repair_id)) {
        ctosByRepairId.set(l.repair_id, {
          ctoNumbers: [],
          hasMasivaLink: false,
          fallbackCentral: null
        });
      }
      const entry = ctosByRepairId.get(l.repair_id)!;
      if (l.link_type === 'masiva') entry.hasMasivaLink = true;
      if (ctoInfo?.cto) entry.ctoNumbers.push(ctoInfo.cto);
      if (!entry.fallbackCentral && ctoInfo?.central) {
        entry.fallbackCentral = ctoInfo.central;
      }
    });

    const polygonsMap = new Map<string, Mop2ObrasEmailPolygon>();

    for (const r of repairsRes.data) {
      const st = statusMap.get(r.current_status_id) || {
        name: 'PENDIENTE',
        category: 'pending' as StatusCategory
      };
      const bucket = classifyRepairStatusBucket(st.name, st.category);
      if (!includeClosed && bucket === 'closed') continue;

      const proj = projectMap.get(r.project_id);
      if (!proj || (!proj.sigest && !proj.poligono)) continue;

      const polygonKey = normalizeObrasPolygonKey(proj.sigest, proj.poligono);
      const linkInfo = ctosByRepairId.get(r.id);
      const uniqueCtos = deduplicateCtoNumbers(linkInfo?.ctoNumbers || []);
      const resolvedCentral =
        proj.central || linkInfo?.fallbackCentral || centralByPolygonKey.get(polygonKey) || null;

      const item: Mop2ObrasEmailRepair = {
        id: r.id,
        project_id: r.project_id,
        sigest: proj.sigest,
        poligono: proj.poligono,
        polygon_key: polygonKey,
        central: resolvedCentral,
        repair_type_name: (r.repair_type_id && typeMap.get(r.repair_type_id)) || 'Otro',
        description: r.description || '',
        observaciones: r.observaciones || null,
        status_name: st.name,
        status_category: st.category,
        responsible_name: r.current_responsible_id ? respMap.get(r.current_responsible_id) || null : null,
        created_at: r.created_at,
        cto_numbers: uniqueCtos,
        ctos_count: uniqueCtos.length,
        is_massive: uniqueCtos.length > 1 || Boolean(linkInfo?.hasMasivaLink && uniqueCtos.length > 0),
        is_historical_unlinked: uniqueCtos.length === 0
      };

      if (!polygonsMap.has(polygonKey)) {
        polygonsMap.set(polygonKey, {
          polygon_key: polygonKey,
          sigest: proj.sigest,
          poligono: proj.poligono,
          central: resolvedCentral,
          repairs_count: 0,
          repairs: []
        });
      }

      const poly = polygonsMap.get(polygonKey)!;
      if (!poly.central && resolvedCentral) {
        poly.central = resolvedCentral;
      }
      poly.repairs.push(item);
      poly.repairs_count = poly.repairs.length;
    }

    const polygons = Array.from(polygonsMap.values())
      .map((poly) => ({
        ...poly,
        repairs: poly.repairs.sort((a, b) => {
          // Priorizar abiertos primero y luego más recientes
          const aClosed = classifyRepairStatusBucket(a.status_name, a.status_category) === 'closed';
          const bClosed = classifyRepairStatusBucket(b.status_name, b.status_category) === 'closed';
          if (aClosed !== bClosed) return aClosed ? 1 : -1;
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        })
      }))
      .sort((a, b) => {
        const cmpSig = a.sigest.localeCompare(b.sigest, 'es', { numeric: true });
        if (cmpSig !== 0) return cmpSig;
        return a.poligono.localeCompare(b.poligono, 'es', { numeric: true });
      });

    return NextResponse.json({ polygons, migrationPending });
  } catch (err: any) {
    console.error('GET /api/mop2/obras-email-data error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error al obtener reparos por polígono para correo a Obras.' },
      { status: 500 }
    );
  }
}
