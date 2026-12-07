import {
  classifyRepairStatusBucket,
  evaluateMop2CtoPermanence,
  matchesMop2CategorySelection,
  Mop2RepairStateBucket
} from '@/lib/mop2/rules';
import { isMigrationMissingError } from '@/lib/mop2/server-auth';
import {
  Mop2BoardCto,
  Mop2CertCompletoRepairsFilter,
  Mop2CtoRepairCount,
  Mop2HistoricalRepair,
  Mop2Metrics,
  Mop2RepairObservationPreview
} from '@/lib/mop2/types';
import { createClient } from '@/lib/supabase/server';
import { EventType, MopCto, StatusCategory } from '@/lib/types/database';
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
 * GET /api/mop2/ctos
 * Endpoint exclusivo de Pendiente MOP 2.0 que aplica la regla de permanencia:
 * - Una CTO solo desaparece cuando Instalación y Certificación están completas
 *   (o cerrada en MOP) Y no tiene ningún reparo pendiente asociado (individual o masivo).
 * - Marca la alerta operativa VERIFICAR CIERRE cuando Instalación y Certificación
 *   están completas pero aún existe al menos un reparo abierto.
 */
export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const categoriasParam = sp.get('categorias') || '';
    const legacyCategoria = sp.get('categoria') || 'all';
    const selectedCategories = categoriasParam
      ? categoriasParam
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c && c.toLowerCase() !== 'all')
      : legacyCategoria && legacyCategoria !== 'all'
      ? [legacyCategoria.trim()]
      : [];
    const rawCertRepairs = sp.get('certCompletoRepairs') || 'all';
    const certCompletoRepairs: Mop2CertCompletoRepairsFilter =
      rawCertRepairs === 'with' || rawCertRepairs === 'without' ? rawCertRepairs : 'all';
    const responsable = sp.get('responsable') || 'all';
    const central = sp.get('central') || 'all';
    const search = (sp.get('search') || '').trim().toLowerCase();
    const metricFilter = sp.get('metricFilter') || 'all';
    const page = Math.max(1, Number(sp.get('page') || 1));
    const pageSize = Math.min(10000, Math.max(1, Number(sp.get('pageSize') || 50)));
    const sortColumn = sp.get('sortColumn') || 'sigest';
    const sortDirection = sp.get('sortDirection') === 'desc' ? 'desc' : 'asc';

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase no está configurado en el servidor.' },
        { status: 500 }
      );
    }

    // 1. Obtener todos los vínculos N:M, estados de reparos y última importación en paralelo
    const [linksRes, statusesRes, histRes] = await Promise.all([
      fetchAllRows<{ repair_id: string; mop_cto_id: string; link_type: string }>((from, to) =>
        supabase
          .from('repair_cto_links')
          .select('repair_id, mop_cto_id, link_type')
          .range(from, to)
      ),
      supabase.from('repair_statuses').select('id, name, category'),
      supabase
        .from('mop_import_history')
        .select('created_at')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    ]);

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

    // 2. Calcular mapa exacto de reparos por CTO (sin duplicar reparos ni relaciones)
    const statusMap = new Map<string, { name: string; category: string }>();
    (statusesRes.data || []).forEach((s: any) => {
      statusMap.set(s.id, { name: s.name, category: s.category });
    });

    const repairBucketMap = new Map<string, Mop2RepairStateBucket>();
    const repairCtoCountMap = new Map<string, number>();

    if (links.length > 0) {
      // Deduplicar pares (repair_id, mop_cto_id) por seguridad
      const uniquePairMap = new Map<string, { repair_id: string; mop_cto_id: string; link_type: string }>();
      links.forEach((l) => {
        const pairKey = `${l.repair_id}|${l.mop_cto_id}`;
        if (!uniquePairMap.has(pairKey)) {
          uniquePairMap.set(pairKey, l);
          repairCtoCountMap.set(l.repair_id, (repairCtoCountMap.get(l.repair_id) || 0) + 1);
        }
      });

      links = Array.from(uniquePairMap.values());

      const uniqueRepairIds = Array.from(new Set(links.map((l) => l.repair_id)));
      const BATCH = 200;
      for (let i = 0; i < uniqueRepairIds.length; i += BATCH) {
        const batch = uniqueRepairIds.slice(i, i + BATCH);
        const { data: repBatch } = await supabase
          .from('repairs')
          .select('id, current_status_id')
          .in('id', batch);

        (repBatch || []).forEach((r: any) => {
          const st = statusMap.get(r.current_status_id);
          const bucket = classifyRepairStatusBucket(st?.name, st?.category);
          repairBucketMap.set(r.id, bucket);
        });
      }
    }

    const countsByCto: Record<string, Mop2CtoRepairCount> = {};
    const ctoIdsWithOpenRepairs = new Set<string>();

    links.forEach((l) => {
      const bucket = repairBucketMap.get(l.repair_id);
      if (!bucket) return;
      const peerCount = repairCtoCountMap.get(l.repair_id) || 1;
      const isMassive = l.link_type === 'masiva' || peerCount > 1;

      if (!countsByCto[l.mop_cto_id]) {
        countsByCto[l.mop_cto_id] = {
          total: 0,
          open: 0,
          pending: 0,
          verification: 0,
          closed: 0,
          hasMassive: false
        };
      }
      countsByCto[l.mop_cto_id].total += 1;
      if (bucket === 'closed') {
        countsByCto[l.mop_cto_id].closed += 1;
      } else if (bucket === 'verification') {
        countsByCto[l.mop_cto_id].verification += 1;
        countsByCto[l.mop_cto_id].open += 1;
        ctoIdsWithOpenRepairs.add(l.mop_cto_id);
      } else {
        countsByCto[l.mop_cto_id].pending += 1;
        countsByCto[l.mop_cto_id].open += 1;
        ctoIdsWithOpenRepairs.add(l.mop_cto_id);
      }
      if (isMassive) {
        countsByCto[l.mop_cto_id].hasMassive = true;
      }
    });

    // 3. Consultar todas las CTOs activas (is_ausente = false) + cualquier CTO ausente que aún tenga reparos abiertos
    const activeCtosRes = await fetchAllRows<MopCto>((from, to) =>
      supabase
        .from('mop_ctos')
        .select('*')
        .eq('is_ausente', false)
        .range(from, to)
    );

    if (activeCtosRes.error) {
      return NextResponse.json({ error: activeCtosRes.error.message }, { status: 500 });
    }

    const candidateMap = new Map<string, MopCto>();
    activeCtosRes.data.forEach((c) => candidateMap.set(c.id, c));

    // Incorporar CTOs marcadas como ausentes/cerradas en MOP que aún conservan reparos abiertos
    const missingOpenCtoIds = Array.from(ctoIdsWithOpenRepairs).filter((id) => !candidateMap.has(id));
    if (missingOpenCtoIds.length > 0) {
      const BATCH = 200;
      for (let i = 0; i < missingOpenCtoIds.length; i += BATCH) {
        const batch = missingOpenCtoIds.slice(i, i + BATCH);
        const { data: extraCtos } = await supabase
          .from('mop_ctos')
          .select('*')
          .in('id', batch);
        (extraCtos || []).forEach((c: any) => candidateMap.set(c.id, c as MopCto));
      }
    }

    // 4. Evaluar regla de permanencia y alerta VERIFICAR CIERRE sobre cada CTO
    const visibleAll: Mop2BoardCto[] = [];
    const respSet = new Set<string>();
    const centSet = new Set<string>();

    candidateMap.forEach((cto) => {
      const counts = countsByCto[cto.id] || {
        total: 0,
        open: 0,
        pending: 0,
        verification: 0,
        closed: 0,
        hasMassive: false
      };
      const evalRes = evaluateMop2CtoPermanence(cto, counts);

      if (!evalRes.shouldRemainVisible) return;

      if (cto.responsable_cto?.trim()) respSet.add(cto.responsable_cto.trim());
      if (cto.central?.trim()) centSet.add(cto.central.trim());

      visibleAll.push({
        ...cto,
        repairCounts: counts,
        activityReadiness: evalRes.activityReadiness,
        needsClosureVerification: evalRes.needsClosureVerification,
        isInstCompleted: evalRes.isInstCompleted,
        isCertCompleted: evalRes.isCertCompleted
      });
    });

    // 5. Aplicar filtros de usuario (pestañas multi-selección OR + responsable, central, búsqueda AND)
    let baseFiltered = visibleAll;

    if (selectedCategories.length > 0) {
      baseFiltered = baseFiltered.filter((c) =>
        matchesMop2CategorySelection(
          c,
          c.repairCounts.total,
          selectedCategories,
          certCompletoRepairs
        )
      );
    }
    if (responsable && responsable !== 'all') {
      baseFiltered = baseFiltered.filter((c) => c.responsable_cto === responsable);
    }
    if (central && central !== 'all') {
      baseFiltered = baseFiltered.filter((c) => c.central === central);
    }
    if (search) {
      baseFiltered = baseFiltered.filter(
        (c) =>
          (c.sigest || '').toLowerCase().includes(search) ||
          (c.poligono || '').toLowerCase().includes(search) ||
          (c.cto || '').toLowerCase().includes(search) ||
          (c.central || '').toLowerCase().includes(search) ||
          (c.responsable_cto || '').toLowerCase().includes(search)
      );
    }

    // 6. Calcular métricas sobre los registros filtrados visibles
    const metrics: Mop2Metrics = {
      total: baseFiltered.length,
      withOpenRepairs: baseFiltered.filter((c) => c.repairCounts.open > 0).length,
      blockedByRepairs: baseFiltered.filter((c) => c.activityReadiness === 'blocked').length,
      enabledAfterRepairs: baseFiltered.filter((c) => c.activityReadiness === 'enabled').length,
      verifyClosure: baseFiltered.filter((c) => c.needsClosureVerification).length,
      pendingInstallation: baseFiltered.filter((c) => !c.isInstCompleted && !c.needsClosureVerification).length,
      pendingCertification: baseFiltered.filter(
        (c) => c.isInstCompleted && !c.isCertCompleted && !c.needsClosureVerification
      ).length
    };

    // 7. Aplicar filtro de métrica interactiva
    let finalFiltered = baseFiltered;
    if (metricFilter === 'blocked') {
      finalFiltered = baseFiltered.filter((c) => c.activityReadiness === 'blocked');
    } else if (metricFilter === 'enabled') {
      finalFiltered = baseFiltered.filter((c) => c.activityReadiness === 'enabled');
    } else if (metricFilter === 'with_repairs') {
      finalFiltered = baseFiltered.filter((c) => c.repairCounts.open > 0);
    } else if (metricFilter === 'verify_closure') {
      finalFiltered = baseFiltered.filter((c) => c.needsClosureVerification);
    } else if (metricFilter === 'pending_inst') {
      finalFiltered = baseFiltered.filter((c) => !c.isInstCompleted && !c.needsClosureVerification);
    } else if (metricFilter === 'pending_cert') {
      finalFiltered = baseFiltered.filter(
        (c) => c.isInstCompleted && !c.isCertCompleted && !c.needsClosureVerification
      );
    }

    // 8. Ordenamiento
    const dir = sortDirection === 'asc' ? 1 : -1;
    finalFiltered.sort((a, b) => {
      if (sortColumn === 'reparos') {
        if (a.needsClosureVerification !== b.needsClosureVerification) {
          return (a.needsClosureVerification ? -1 : 1) * dir;
        }
        if (a.repairCounts.open !== b.repairCounts.open) {
          return (b.repairCounts.open - a.repairCounts.open) * dir;
        }
        return (b.repairCounts.total - a.repairCounts.total) * dir;
      }
      if (sortColumn === 'central') {
        return (a.central || '').localeCompare(b.central || '', 'es') * dir;
      }
      if (sortColumn === 'cto') {
        return (a.cto || '').localeCompare(b.cto || '', 'es', { numeric: true }) * dir;
      }
      if (sortColumn === 'responsable') {
        return (a.responsable_cto || '').localeCompare(b.responsable_cto || '', 'es') * dir;
      }
      if (sortColumn === 'f_certif_hub') {
        const toSortVal = (v?: string | null) => {
          const s = (v || '').trim();
          if (!s) return '';
          const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
          if (m) return `${m[3]}-${m[2]}-${m[1]}`;
          return s;
        };
        const va = toSortVal(a.f_certif_hub);
        const vb = toSortVal(b.f_certif_hub);
        if (!va && !vb) return 0;
        if (!va) return 1;
        if (!vb) return -1;
        return va.localeCompare(vb, 'es') * dir;
      }
      // Por defecto: Sigest -> Polígono -> CTO
      const cmpSigest = (a.sigest || '').localeCompare(b.sigest || '', 'es', { numeric: true });
      if (cmpSigest !== 0) return cmpSigest * dir;
      const cmpPol = (a.poligono || '').localeCompare(b.poligono || '', 'es', { numeric: true });
      if (cmpPol !== 0) return cmpPol * dir;
      return (a.cto || '').localeCompare(b.cto || '', 'es', { numeric: true }) * dir;
    });

    const total = finalFiltered.length;
    const fromIdx = (page - 1) * pageSize;
    const paginated = finalFiltered.slice(fromIdx, fromIdx + pageSize);

    // 9. Identificar reparos históricos abiertos SIN vinculación directa a ninguna CTO
    //    para los SIGEST / Polígonos presentes en la página actual (exclusivamente informativo,
    //    no altera repairCounts, bloqueos, permanencia ni métricas).
    const normalizeGroupKey = (sig?: string | null, pol?: string | null) =>
      `${(sig || '').trim().toUpperCase()}|${(pol || '').trim().toUpperCase()}`;

    const pageGroupKeys = new Set<string>();
    paginated.forEach((c) => {
      const k = normalizeGroupKey(c.sigest, c.poligono);
      if (k !== '|') pageGroupKeys.add(k);
    });

    const historicalByGroup = new Map<string, Mop2HistoricalRepair[]>();

    if (pageGroupKeys.size > 0) {
      const [projectsRes, typesRes] = await Promise.all([
        fetchAllRows<{ id: string; sigest: string; poligono: string }>((from, to) =>
          supabase.from('projects').select('id, sigest, poligono').range(from, to)
        ),
        supabase.from('repair_types').select('id, name')
      ]);

      const projectKeyById = new Map<string, string>();
      const matchingProjectIds: string[] = [];

      if (!projectsRes.error) {
        projectsRes.data.forEach((p) => {
          const k = normalizeGroupKey(p.sigest, p.poligono);
          if (pageGroupKeys.has(k)) {
            projectKeyById.set(p.id, k);
            matchingProjectIds.push(p.id);
          }
        });
      }

      if (matchingProjectIds.length > 0) {
        const typeMap = new Map<string, string>();
        (typesRes.data || []).forEach((t: any) => typeMap.set(t.id, t.name));

        // Conjunto exacto de reparos que ya poseen al menos una vinculación directa a una CTO
        const linkedRepairIds = new Set<string>(links.map((l) => l.repair_id));

        const BATCH = 200;
        for (let i = 0; i < matchingProjectIds.length; i += BATCH) {
          const batchProjIds = matchingProjectIds.slice(i, i + BATCH);
          const repRes = await fetchAllRows<{
            id: string;
            project_id: string;
            repair_type_id?: string | null;
            description: string;
            current_status_id: string;
            created_at: string;
          }>((from, to) =>
            supabase
              .from('repairs')
              .select('id, project_id, repair_type_id, description, current_status_id, created_at')
              .in('project_id', batchProjIds)
              .range(from, to)
          );

          if (!repRes.error) {
            repRes.data.forEach((r) => {
              // Excluir reparos que ya tienen vinculación directa con alguna CTO
              if (linkedRepairIds.has(r.id)) return;

              const st = statusMap.get(r.current_status_id) || {
                name: 'PENDIENTE',
                category: 'pending'
              };
              // Excluir reparos ya finalizados/cerrados en Reparos original
              if (classifyRepairStatusBucket(st.name, st.category) === 'closed') return;

              const gKey = projectKeyById.get(r.project_id);
              if (!gKey) return;

              if (!historicalByGroup.has(gKey)) {
                historicalByGroup.set(gKey, []);
              }
              historicalByGroup.get(gKey)!.push({
                id: r.id,
                repair_type_name: (r.repair_type_id && typeMap.get(r.repair_type_id)) || 'Otro',
                description: r.description,
                status_name: st.name,
                status_category: (st.category || 'pending') as StatusCategory,
                created_at: r.created_at
              });
            });
          }
        }

        // Ordenar reparos históricos de cada polígono del más reciente al más antiguo
        historicalByGroup.forEach((list) => {
          list.sort(
            (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
        });
      }
    }

    // 10. Calcular la última observación de reparo vinculado para cada CTO de la página
    //     (se usa en UI solo como respaldo cuando mop_ctos.observacion está vacía).
    const pageCtoIdsSet = new Set<string>(paginated.map((c) => c.id));
    const repairIdsByPageCto = new Map<string, string[]>();
    const uniquePageRepairIdsSet = new Set<string>();

    links.forEach((l) => {
      if (!pageCtoIdsSet.has(l.mop_cto_id)) return;
      if (!repairIdsByPageCto.has(l.mop_cto_id)) {
        repairIdsByPageCto.set(l.mop_cto_id, []);
      }
      repairIdsByPageCto.get(l.mop_cto_id)!.push(l.repair_id);
      uniquePageRepairIdsSet.add(l.repair_id);
    });

    const latestRepairObsByCto = new Map<string, Mop2RepairObservationPreview>();
    const uniquePageRepairIds = Array.from(uniquePageRepairIdsSet);

    if (uniquePageRepairIds.length > 0) {
      const linkedRepairsMap = new Map<
        string,
        {
          id: string;
          description: string;
          observaciones?: string | null;
          created_at: string;
          updated_at?: string | null;
          isClosed: boolean;
        }
      >();
      const eventsByRepair = new Map<
        string,
        Array<{
          id: string;
          repair_id: string;
          event_type: string;
          notes?: string | null;
          created_at: string;
        }>
      >();

      const BATCH = 200;
      for (let i = 0; i < uniquePageRepairIds.length; i += BATCH) {
        const batchIds = uniquePageRepairIds.slice(i, i + BATCH);
        const [repDetailRes, repEventsRes] = await Promise.all([
          supabase
            .from('repairs')
            .select('id, description, observaciones, current_status_id, created_at, updated_at')
            .in('id', batchIds),
          fetchAllRows<{
            id: string;
            repair_id: string;
            event_type: string;
            notes?: string | null;
            created_at: string;
          }>((from, to) =>
            supabase
              .from('repair_events')
              .select('id, repair_id, event_type, notes, created_at')
              .in('repair_id', batchIds)
              .order('created_at', { ascending: false })
              .range(from, to)
          )
        ]);

        (repDetailRes.data || []).forEach((r: any) => {
          const st = statusMap.get(r.current_status_id);
          const isClosed = classifyRepairStatusBucket(st?.name, st?.category) === 'closed';
          linkedRepairsMap.set(r.id, {
            id: r.id,
            description: r.description || '',
            observaciones: r.observaciones || null,
            created_at: r.created_at,
            updated_at: r.updated_at || null,
            isClosed
          });
        });

        if (!repEventsRes.error) {
          repEventsRes.data.forEach((ev) => {
            if (!eventsByRepair.has(ev.repair_id)) {
              eventsByRepair.set(ev.repair_id, []);
            }
            eventsByRepair.get(ev.repair_id)!.push(ev);
          });
        }
      }

      repairIdsByPageCto.forEach((repIds, ctoId) => {
        // Prioridad 1: última acción operativa registrada (event_type !== 'creation') con detalle
        let bestAction: Mop2RepairObservationPreview | null = null;
        for (const rId of repIds) {
          const evs = eventsByRepair.get(rId) || [];
          for (const ev of evs) {
            if (ev.event_type === 'creation') continue;
            const noteText = (ev.notes || '').trim();
            if (!noteText) continue;
            if (
              !bestAction ||
              new Date(ev.created_at).getTime() > new Date(bestAction.created_at).getTime()
            ) {
              bestAction = {
                text: noteText,
                source: 'action',
                repair_id: rId,
                event_type: ev.event_type as EventType,
                created_at: ev.created_at
              };
            }
          }
        }

        if (bestAction) {
          latestRepairObsByCto.set(ctoId, bestAction);
          return;
        }

        // Prioridad 2: nota general o descripción del último reparo vinculado (abiertos primero)
        const reps = repIds
          .map((id) => linkedRepairsMap.get(id))
          .filter((r): r is NonNullable<typeof r> => Boolean(r))
          .sort((a, b) => {
            if (a.isClosed !== b.isClosed) return a.isClosed ? 1 : -1;
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
          });

        for (const r of reps) {
          const obsText = (r.observaciones || '').trim();
          if (obsText) {
            latestRepairObsByCto.set(ctoId, {
              text: obsText,
              source: 'repair_note',
              repair_id: r.id,
              event_type: null,
              created_at: r.updated_at || r.created_at
            });
            return;
          }
          const descText = (r.description || '').trim();
          if (descText) {
            latestRepairObsByCto.set(ctoId, {
              text: descText,
              source: 'repair_description',
              repair_id: r.id,
              event_type: null,
              created_at: r.created_at
            });
            return;
          }
        }
      });
    }

    const enrichedPaginated: Mop2BoardCto[] = paginated.map((c) => {
      const gKey = normalizeGroupKey(c.sigest, c.poligono);
      const hist = historicalByGroup.get(gKey);
      const latestRepObs = latestRepairObsByCto.get(c.id) || null;
      return {
        ...c,
        ...(hist && hist.length > 0 ? { historicalRepairs: hist } : {}),
        ...(latestRepObs ? { latestRepairObservation: latestRepObs } : {})
      };
    });

    let lastImportDate: string | null = histRes.data?.created_at || null;
    if (!lastImportDate && visibleAll.length > 0) {
      lastImportDate = visibleAll[0].fecha_ultima_importacion || null;
    }

    return NextResponse.json({
      data: enrichedPaginated,
      total,
      metrics,
      filterOptions: {
        responsables: Array.from(respSet).sort((a, b) => a.localeCompare(b, 'es')),
        centrales: Array.from(centSet).sort((a, b) => a.localeCompare(b, 'es'))
      },
      lastImportDate,
      migrationPending
    });
  } catch (err: any) {
    console.error('GET /api/mop2/ctos error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error al consultar CTOs de Pendiente MOP 2.0.' },
      { status: 500 }
    );
  }
}
