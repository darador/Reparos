import { INITIAL_REPAIR_TYPES } from '@/lib/constants/initial-data';
import { evaluateMop2CtoPermanence } from '@/lib/mop2/rules';
import {
  CreateMop2RepairPayload,
  CreateMop2RepairResult,
  LinkExistingRepairPayload,
  Mop2BoardCto,
  Mop2CertCompletoRepairsFilter,
  Mop2CtoRepairCount,
  Mop2CtoWithCounts,
  Mop2ExistingRepairCandidate,
  Mop2LinkedRepair,
  Mop2MetricFilterKey,
  Mop2Metrics,
  Mop2ObrasEmailPolygon,
  Mop2PolygonOption
} from '@/lib/mop2/types';
import { repository } from '@/lib/store/repository';
import { createClient } from '@/lib/supabase/client';
import { MopCto, RepairType } from '@/lib/types/database';

export interface GetMop2BoardParams {
  categoria?: string;
  categorias?: string[];
  certCompletoRepairs?: Mop2CertCompletoRepairsFilter;
  responsable?: string;
  central?: string;
  search?: string;
  metricFilter?: Mop2MetricFilterKey;
  page?: number;
  pageSize?: number;
  sortColumn?: string;
  sortDirection?: 'asc' | 'desc';
}

export interface GetMop2BoardResult {
  data: Mop2BoardCto[];
  total: number;
  metrics: Mop2Metrics;
  filterOptions: { responsables: string[]; centrales: string[] };
  lastImportDate: string | null;
  migrationPending: boolean;
  error?: string;
}

const EMPTY_METRICS: Mop2Metrics = {
  total: 0,
  withOpenRepairs: 0,
  blockedByRepairs: 0,
  enabledAfterRepairs: 0,
  verifyClosure: 0,
  pendingInstallation: 0,
  pendingCertification: 0
};

class Mop2Service {
  /**
   * Obtiene el tablero de Pendiente MOP 2.0 aplicando la regla de permanencia
   * y el indicador operativo VERIFICAR CIERRE desde el servidor.
   */
  async getMop2BoardCtos(params: GetMop2BoardParams = {}): Promise<GetMop2BoardResult> {
    const sp = new URLSearchParams();
    if (params.categorias && params.categorias.length > 0) {
      sp.set('categorias', params.categorias.join(','));
    } else if (params.categoria && params.categoria !== 'all') {
      sp.set('categoria', params.categoria);
    }
    if (params.certCompletoRepairs && params.certCompletoRepairs !== 'all') {
      sp.set('certCompletoRepairs', params.certCompletoRepairs);
    }
    if (params.responsable && params.responsable !== 'all') sp.set('responsable', params.responsable);
    if (params.central && params.central !== 'all') sp.set('central', params.central);
    if (params.search && params.search.trim()) sp.set('search', params.search.trim());
    if (params.metricFilter && params.metricFilter !== 'all') sp.set('metricFilter', params.metricFilter);
    if (params.page) sp.set('page', String(params.page));
    if (params.pageSize) sp.set('pageSize', String(params.pageSize));
    if (params.sortColumn) sp.set('sortColumn', params.sortColumn);
    if (params.sortDirection) sp.set('sortDirection', params.sortDirection);

    try {
      const res = await fetch(`/api/mop2/ctos?${sp.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        return {
          data: [],
          total: 0,
          metrics: EMPTY_METRICS,
          filterOptions: { responsables: [], centrales: [] },
          lastImportDate: null,
          migrationPending: Boolean(json.migrationPending),
          error: json.error || 'Error al cargar Pendiente MOP 2.0.'
        };
      }
      return {
        data: json.data || [],
        total: json.total || 0,
        metrics: json.metrics || EMPTY_METRICS,
        filterOptions: json.filterOptions || { responsables: [], centrales: [] },
        lastImportDate: json.lastImportDate || null,
        migrationPending: Boolean(json.migrationPending)
      };
    } catch (err: any) {
      return {
        data: [],
        total: 0,
        metrics: EMPTY_METRICS,
        filterOptions: { responsables: [], centrales: [] },
        lastImportDate: null,
        migrationPending: false,
        error: err?.message || 'Error de conexión al consultar Pendiente MOP 2.0.'
      };
    }
  }

  /**
   * Obtiene el resumen de cantidad de reparos para un lote de CTOs.
   */
  async getRepairCountsByCtoIds(
    ctoIds: string[]
  ): Promise<{ counts: Record<string, Mop2CtoRepairCount>; migrationPending: boolean }> {
    if (!ctoIds || ctoIds.length === 0) {
      return { counts: {}, migrationPending: false };
    }

    try {
      const res = await fetch('/api/mop2/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ctoIds })
      });
      const json = await res.json();
      if (!res.ok) {
        console.warn('getRepairCountsByCtoIds warning:', json.error);
        return { counts: {}, migrationPending: Boolean(json.migrationPending) };
      }
      return {
        counts: json.counts || {},
        migrationPending: Boolean(json.migrationPending)
      };
    } catch (err) {
      console.warn('getRepairCountsByCtoIds exception:', err);
      return { counts: {}, migrationPending: false };
    }
  }

  /**
   * Obtiene el detalle en tiempo real de todos los reparos vinculados a una CTO.
   */
  async getRepairsForCto(
    ctoId: string
  ): Promise<{ repairs: Mop2LinkedRepair[]; migrationPending: boolean; error?: string }> {
    try {
      const res = await fetch(`/api/mop2/cto-repairs?ctoId=${encodeURIComponent(ctoId)}`, {
        cache: 'no-store'
      });
      const json = await res.json();
      if (!res.ok) {
        return {
          repairs: [],
          migrationPending: Boolean(json.migrationPending),
          error: json.error || 'Error al obtener reparos asociados.'
        };
      }
      return {
        repairs: json.repairs || [],
        migrationPending: Boolean(json.migrationPending)
      };
    } catch (err: any) {
      return {
        repairs: [],
        migrationPending: false,
        error: err?.message || 'Error de conexión al consultar reparos.'
      };
    }
  }

  /**
   * Consulta reparos existentes (incluyendo históricos) del módulo Reparos
   * para permitir vinculación EXPLÍCITA a una CTO.
   */
  async getExistingRepairsForLinking(params: {
    ctoId: string;
    sigest?: string;
    poligono?: string;
    search?: string;
    onlySameProject?: boolean;
  }): Promise<{ repairs: Mop2ExistingRepairCandidate[]; migrationPending: boolean; error?: string }> {
    try {
      const sp = new URLSearchParams();
      sp.set('ctoId', params.ctoId);
      if (params.sigest) sp.set('sigest', params.sigest);
      if (params.poligono) sp.set('poligono', params.poligono);
      if (params.search && params.search.trim()) sp.set('search', params.search.trim());
      if (params.onlySameProject) sp.set('onlySameProject', 'true');

      const res = await fetch(`/api/mop2/existing-repairs?${sp.toString()}`, {
        cache: 'no-store'
      });
      const json = await res.json();
      if (!res.ok) {
        return {
          repairs: [],
          migrationPending: Boolean(json.migrationPending),
          error: json.error || 'Error al consultar reparos existentes.'
        };
      }
      return {
        repairs: json.repairs || [],
        migrationPending: Boolean(json.migrationPending)
      };
    } catch (err: any) {
      return {
        repairs: [],
        migrationPending: false,
        error: err?.message || 'Error de conexión al buscar reparos existentes.'
      };
    }
  }

  /**
   * Crea un reparo (individual o masivo) con responsable obligatorio desde el backend
   * y sincroniza el cache local del módulo Reparos para acceso inmediato.
   */
  async createRepairWithCtoLinks(
    payload: CreateMop2RepairPayload
  ): Promise<CreateMop2RepairResult> {
    try {
      const res = await fetch('/api/mop2/repairs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        return {
          success: false,
          error: json.error || 'No se pudo registrar el reparo.',
          migrationPending: Boolean(json.migrationPending)
        };
      }

      try {
        await repository.syncWithSupabase();
      } catch {
        // No bloquear si falla la sincronización en segundo plano
      }

      return {
        success: true,
        repairId: json.repairId,
        projectId: json.projectId,
        linkedCount: json.linkedCount,
        responsibleId: json.responsibleId,
        responsibleName: json.responsibleName
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Error de conexión al crear el reparo.'
      };
    }
  }

  /**
   * Actualiza exclusivamente las observaciones de un reparo (sin alterar repairs.description).
   */
  async updateRepairObservaciones(
    repairId: string,
    observaciones: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch('/api/mop2/repairs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repairId, observaciones })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        return {
          success: false,
          error: json.error || 'No se pudieron actualizar las observaciones del reparo.'
        };
      }
      try {
        await repository.syncWithSupabase();
      } catch {
        // Ignore
      }
      return { success: true };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Error de conexión al actualizar observaciones.'
      };
    }
  }

  /**
   * Actualiza exclusivamente la observación de una CTO en MOP 2.0 (validado en servidor: ADMIN u OPERADOR_MOP).
   */
  async updateCtoObservacion(
    ctoId: string,
    observacion: string
  ): Promise<{ success: boolean; observacion?: string | null; error?: string }> {
    try {
      const res = await fetch(`/api/mop2/ctos/${encodeURIComponent(ctoId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ observacion })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        return {
          success: false,
          error: json.error || 'No se pudo actualizar la observación de la CTO.'
        };
      }
      return { success: true, observacion: json.observacion ?? null };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Error de conexión al guardar la observación.'
      };
    }
  }

  /**
   * Vincula explícitamente un reparo existente (o histórico) a una o varias CTOs.
   */
  async linkExistingRepairToCtos(
    payload: LinkExistingRepairPayload
  ): Promise<{ success: boolean; insertedCount?: number; totalLinks?: number; error?: string }> {
    try {
      const res = await fetch('/api/mop2/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        return {
          success: false,
          error: json.error || 'No se pudo vincular el reparo.'
        };
      }
      return {
        success: true,
        insertedCount: json.insertedCount,
        totalLinks: json.totalLinks
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Error de conexión al vincular el reparo.'
      };
    }
  }

  /**
   * Desvincula una CTO de un reparo sin eliminar ni alterar el reparo original.
   */
  async unlinkRepairFromCto(
    repairId: string,
    ctoId: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch('/api/mop2/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repairId, ctoId })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        return {
          success: false,
          error: json.error || 'No se pudo desvincular la CTO del reparo.'
        };
      }
      return { success: true };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Error de conexión al desvincular la CTO.'
      };
    }
  }

  /**
   * Obtiene el catálogo oficial de Tipos de Reparo directamente desde Supabase.
   */
  async getRepairTypesCatalog(): Promise<RepairType[]> {
    const supabase = createClient();
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('repair_types')
          .select('*')
          .eq('is_active', true)
          .order('name', { ascending: true });

        if (!error && data && data.length > 0) {
          return data as RepairType[];
        }
      } catch {
        // Fallback
      }
    }
    const repoTypes = repository.getRepairTypes();
    return repoTypes.length > 0 ? repoTypes : INITIAL_REPAIR_TYPES;
  }

  /**
   * Obtiene todos los pares únicos (SIGEST + Polígono) con CTOs vigentes para
   * el selector del flujo de creación masiva (paginado en bloques de 1000).
   */
  async getActivePolygons(): Promise<Mop2PolygonOption[]> {
    const supabase = createClient();
    if (!supabase) return [];

    const map = new Map<string, Mop2PolygonOption>();
    let from = 0;
    const step = 1000;
    let hasMore = true;

    try {
      while (hasMore) {
        const { data, error } = await supabase
          .from('mop_ctos')
          .select('sigest, poligono, central')
          .eq('is_ausente', false)
          .range(from, from + step - 1);

        if (error || !data || data.length === 0) {
          hasMore = false;
          break;
        }

        data.forEach((row: any) => {
          const sigest = (row.sigest || '').trim();
          const poligono = (row.poligono || '').trim();
          if (!sigest || !poligono) return;
          const key = `${sigest.toUpperCase()}|${poligono.toUpperCase()}`;
          const existing = map.get(key);
          if (existing) {
            existing.ctosCount += 1;
            if (!existing.central && row.central) {
              existing.central = row.central;
            }
          } else {
            map.set(key, {
              key,
              sigest,
              poligono,
              central: row.central || null,
              ctosCount: 1
            });
          }
        });

        if (data.length < step) hasMore = false;
        else from += step;
      }
    } catch (err) {
      console.warn('getActivePolygons exception:', err);
    }

    return Array.from(map.values()).sort((a, b) => {
      const cmpSigest = a.sigest.localeCompare(b.sigest, 'es', { numeric: true });
      if (cmpSigest !== 0) return cmpSigest;
      return a.poligono.localeCompare(b.poligono, 'es', { numeric: true });
    });
  }

  /**
   * Obtiene todas las CTOs vigentes pertenecientes a un SIGEST + Polígono específico
   * junto con su conteo actual de reparos asociados.
   */
  async getActiveCtosByPolygon(
    sigest: string,
    poligono: string
  ): Promise<Mop2CtoWithCounts[]> {
    const supabase = createClient();
    if (!supabase) return [];

    try {
      const { data, error } = await supabase
        .from('mop_ctos')
        .select('*')
        .eq('is_ausente', false)
        .eq('sigest', sigest)
        .eq('poligono', poligono)
        .order('cto', { ascending: true });

      if (error || !data) return [];

      const ctos = data as MopCto[];
      const { counts } = await this.getRepairCountsByCtoIds(ctos.map((c) => c.id));

      return ctos
        .map((c) => {
          const repairCounts = counts[c.id] || {
            total: 0,
            open: 0,
            pending: 0,
            verification: 0,
            closed: 0,
            hasMassive: false
          };
          const ev = evaluateMop2CtoPermanence(c, repairCounts);
          return {
            ...c,
            repairCounts,
            needsClosureVerification: ev.needsClosureVerification
          };
        })
        .sort((a, b) => a.cto.localeCompare(b.cto, 'es', { numeric: true }));
    } catch (err) {
      console.warn('getActiveCtosByPolygon exception:', err);
      return [];
    }
  }

  /**
   * Obtiene los polígonos (SIGEST / Polígono) con sus reparos y CTOs vinculadas
   * para generar el correo consolidado a Obras.
   */
  async getObrasEmailPolygons(
    includeClosed = false
  ): Promise<{ polygons: Mop2ObrasEmailPolygon[]; migrationPending: boolean; error?: string }> {
    try {
      const qs = includeClosed ? '?includeClosed=true' : '';
      const res = await fetch(`/api/mop2/obras-email-data${qs}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        return {
          polygons: [],
          migrationPending: false,
          error: json.error || 'No se pudieron consultar los reparos por polígono.'
        };
      }
      return {
        polygons: json.polygons || [],
        migrationPending: Boolean(json.migrationPending)
      };
    } catch (err: any) {
      return {
        polygons: [],
        migrationPending: false,
        error: err?.message || 'Error de conexión al consultar los reparos para el correo.'
      };
    }
  }
}

export const mop2Service = new Mop2Service();
