import { INITIAL_REPAIR_TYPES } from '@/lib/constants/initial-data';
import {
  CreateMop2RepairPayload,
  CreateMop2RepairResult,
  LinkExistingRepairPayload,
  Mop2CtoRepairCount,
  Mop2CtoWithCounts,
  Mop2ExistingRepairCandidate,
  Mop2LinkedRepair,
  Mop2PolygonOption
} from '@/lib/mop2/types';
import { repository } from '@/lib/store/repository';
import { createClient } from '@/lib/supabase/client';
import { MopCto, RepairType } from '@/lib/types/database';

class Mop2Service {
  /**
   * Obtiene el resumen de cantidad de reparos (totales, abiertos, finalizados, masivos)
   * para un lote de CTOs visibles en tabla.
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
   * Crea un reparo (individual o masivo) de forma transaccional desde el backend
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

      // Mantener sincronizada la memoria de Reparos sin modificar repository.ts
      try {
        await repository.syncWithSupabase();
      } catch {
        // No bloquear si falla la sincronización en segundo plano
      }

      return {
        success: true,
        repairId: json.repairId,
        projectId: json.projectId,
        linkedCount: json.linkedCount
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Error de conexión al crear el reparo.'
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
        .map((c) => ({
          ...c,
          repairCounts: counts[c.id] || { total: 0, open: 0, closed: 0, hasMassive: false }
        }))
        .sort((a, b) => a.cto.localeCompare(b.cto, 'es', { numeric: true }));
    } catch (err) {
      console.warn('getActiveCtosByPolygon exception:', err);
      return [];
    }
  }
}

export const mop2Service = new Mop2Service();
