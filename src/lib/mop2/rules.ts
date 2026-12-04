import { Mop2ActivityReadiness, Mop2CtoRepairCount } from '@/lib/mop2/types';
import { EventType, MopCto, VerificationResult } from '@/lib/types/database';

/**
 * Lista exclusiva de responsables permitidos en el selector "Responsable del reparo"
 * de Pendiente MOP 2.0 (más la opción "Otro responsable…").
 */
export const MOP2_FIXED_RESPONSIBLES = [
  'Obras / ALI EDUARDO',
  'Obras / DE LIO MARIANO',
  'Obras / DI PASQUO EMILIO',
  'Obras / LUTZ MARIA',
  'KOZDRON MATIAS'
] as const;

export const MOP2_OTHER_RESPONSIBLE_VALUE = '__OTHER__';

export const MOP2_VERIFY_CLOSURE_EXPLANATION =
  'Instalación y certificación figuran completas, pero existe un reparo pendiente de cierre.';

export type Mop2RepairStateBucket = 'pending' | 'verification' | 'closed';

/**
 * Clasifica el estado real de un reparo proveniente de public.repair_statuses
 * respetando exactamente los 3 estados del módulo Reparos original:
 * - PENDIENTE -> 'pending' (bloquea CTO)
 * - VERIFICACIÓN RESUELTO -> 'verification' (habilita CTO para retomar actividades, sigue abierto)
 * - FINALIZADO -> 'closed' (cerrado)
 */
export function classifyRepairStatusBucket(
  name?: string | null,
  category?: string | null
): Mop2RepairStateBucket {
  const normName = (name || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const normCat = (category || '').trim().toLowerCase();

  if (normCat === 'closed' || normName === 'FINALIZADO' || normName === 'CERRADO') {
    return 'closed';
  }
  if (
    normCat === 'resolved' ||
    normName === 'VERIFICACION RESUELTO' ||
    normName === 'RESUELTO'
  ) {
    return 'verification';
  }
  return 'pending';
}

/**
 * Determina la habilitación operativa de una CTO según todos sus reparos asociados:
 * - Sin reparos asociados -> 'available' (disponible según sus actividades)
 * - Al menos un reparo en PENDIENTE -> 'blocked' (bloqueada)
 * - Todos los reparos en VERIFICACIÓN RESUELTO o FINALIZADO -> 'enabled' (habilitada para trabajar)
 */
export function evaluateMop2ActivityReadiness(
  counts?: Pick<Mop2CtoRepairCount, 'total' | 'pending' | 'verification' | 'closed'>
): Mop2ActivityReadiness {
  const total = counts?.total ?? 0;
  const pending = counts?.pending ?? 0;

  if (total === 0) {
    return 'available';
  }
  if (pending > 0) {
    return 'blocked';
  }
  return 'enabled';
}

/**
 * Determina si una actividad TOA (Instalación o Certificación) figura como completada.
 */
export function isToaActivityCompleted(value?: string | null): boolean {
  if (!value) return false;
  const norm = value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return (
    norm === 'completado' ||
    norm === 'completada' ||
    norm === 'completo' ||
    norm === 'completa'
  );
}

export interface Mop2CtoPermanenceEvaluation {
  isInstCompleted: boolean;
  isCertCompleted: boolean;
  isClosedByMop: boolean;
  activitiesCompleted: boolean;
  openRepairsCount: number;
  shouldRemainVisible: boolean;
  needsClosureVerification: boolean;
  activityReadiness: Mop2ActivityReadiness;
}

/**
 * Regla de permanencia, habilitación operativa y alerta VERIFICAR CIERRE de Pendiente MOP 2.0:
 * - Una CTO desaparece SOLO cuando Instalación y Certificación están completas (o cerrada en MOP)
 *   Y NO tiene ningún reparo abierto (ni PENDIENTE ni VERIFICACIÓN RESUELTO).
 * - Si Instalación y Certificación están completas (o cerrada en MOP) pero existe al menos un
 *   reparo abierto (no FINALIZADO), la CTO permanece visible con alerta VERIFICAR CIERRE.
 * - La habilitación operativa depende exclusivamente de si algún reparo sigue en PENDIENTE.
 */
export function evaluateMop2CtoPermanence(
  cto: Pick<MopCto, 'instalacion_toa' | 'certificacion_toa' | 'is_ausente' | 'is_cerrado_por_actualizacion'>,
  counts?: Mop2CtoRepairCount
): Mop2CtoPermanenceEvaluation {
  const isInstCompleted = isToaActivityCompleted(cto.instalacion_toa);
  const isCertCompleted = isToaActivityCompleted(cto.certificacion_toa);
  const isClosedByMop = Boolean(cto.is_cerrado_por_actualizacion ?? cto.is_ausente);
  const openRepairsCount = counts?.open ?? 0;

  const activitiesCompleted = (isInstCompleted && isCertCompleted) || isClosedByMop;
  const shouldRemainVisible = !activitiesCompleted || openRepairsCount > 0;
  const needsClosureVerification = activitiesCompleted && openRepairsCount > 0;
  const activityReadiness = evaluateMop2ActivityReadiness(counts);

  return {
    isInstCompleted,
    isCertCompleted,
    isClosedByMop,
    activitiesCompleted,
    openRepairsCount,
    shouldRemainVisible,
    needsClosureVerification,
    activityReadiness
  };
}

export interface Mop2ActionTypeMeta {
  label: string;
  badgeClass: string;
  boxClass: string;
}

/**
 * Mapea el event_type real almacenado en public.repair_events a la etiqueta operativa
 * utilizada en el formulario Registrar Acción / Evento del módulo Reparos.
 */
export function getMop2ActionTypeMeta(
  eventType: EventType | string,
  verificationResult?: VerificationResult | string | null
): Mop2ActionTypeMeta {
  if (eventType === 'resolution') {
    return {
      label: 'VERIFICAR RESUELTO',
      badgeClass: 'bg-blue-100 text-blue-900 border-blue-300',
      boxClass: 'bg-blue-50/50 border-blue-200'
    };
  }

  if (eventType === 'closure') {
    return {
      label: 'FINALIZADO',
      badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      boxClass: 'bg-emerald-50/40 border-emerald-200'
    };
  }

  if (
    eventType === 'reiteration' ||
    (eventType === 'verification' && verificationResult === 'no_solucionado')
  ) {
    return {
      label: 'VUELVE REITERADO A PENDIENTE',
      badgeClass: 'bg-red-100 text-red-900 border-red-300',
      boxClass: 'bg-red-50/40 border-red-200'
    };
  }

  if (eventType === 'verification' && verificationResult === 'solucionado') {
    return {
      label: 'VERIFICACIÓN SOLUCIONADO',
      badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      boxClass: 'bg-emerald-50/40 border-emerald-200'
    };
  }

  switch (eventType) {
    case 'verification':
      return {
        label: 'VERIFICACIÓN DE TRABAJO',
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
        boxClass: 'bg-amber-50/40 border-amber-200'
      };
    case 'reclaim':
      return {
        label: 'RECLAMO / REITERACIÓN DE AVANCE',
        badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
        boxClass: 'bg-orange-50/40 border-orange-200'
      };
    case 'assignment':
    case 'derivation':
      return {
        label: 'CAMBIO / REASIGNACIÓN DE RESPONSABLE',
        badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
        boxClass: 'bg-slate-50 border-slate-200'
      };
    case 'follow_up':
      return {
        label: 'PENDIENTE OTROS (SEGUIMIENTO)',
        badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
        boxClass: 'bg-slate-50 border-slate-200'
      };
    case 'response':
      return {
        label: 'RESPUESTA RECIBIDA',
        badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-300',
        boxClass: 'bg-slate-50 border-slate-200'
      };
    case 'creation':
      return {
        label: 'REPARO CREADO',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
        boxClass: 'bg-slate-50/70 border-slate-200'
      };
    default:
      return {
        label: String(eventType || 'ACCIÓN').toUpperCase(),
        badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
        boxClass: 'bg-slate-50 border-slate-200'
      };
  }
}
