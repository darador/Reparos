import { Mop2ActivityReadiness, Mop2CtoRepairCount } from '@/lib/mop2/types';
import { MopCto } from '@/lib/types/database';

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
