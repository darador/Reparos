import {
  Mop2ActivityReadiness,
  Mop2CertCompletoRepairsFilter,
  Mop2CtoRepairCount
} from '@/lib/mop2/types';
import { EventType, MopCategory, MopCto, VerificationResult } from '@/lib/types/database';

export const MOP2_CERT_COMPLETO_CATEGORY = 'CERT COMPLETO' as const;

export type Mop2TabCategoryId = MopCategory | typeof MOP2_CERT_COMPLETO_CATEGORY;

export const MOP2_TAB_CATEGORIES: ReadonlyArray<{ id: Mop2TabCategoryId; label: string }> = [
  { id: 'Certifcar', label: 'Certificar' },
  { id: 'Instalar y Certificar', label: 'Instalar y Certificar' },
  { id: 'Adelantar', label: 'Adelantar' },
  { id: 'Dem Trab Ter', label: 'Dem Trab Ter' },
  { id: 'Demorado', label: 'Demorado' },
  { id: MOP2_CERT_COMPLETO_CATEGORY, label: MOP2_CERT_COMPLETO_CATEGORY }
];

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
}

/**
 * Traduce el event_type real de public.repair_events a una descripción comprensible
 * de la acción realizada, sin repetir el nombre técnico del estado del reparo.
 */
export function getMop2ActionTypeMeta(
  eventType: EventType | string,
  verificationResult?: VerificationResult | string | null
): Mop2ActionTypeMeta {
  if (eventType === 'resolution') {
    return { label: 'Trabajo realizado por el sector' };
  }

  if (eventType === 'closure') {
    return { label: 'Verificación conforme y cierre del reparo' };
  }

  if (
    eventType === 'reiteration' ||
    (eventType === 'verification' && verificationResult === 'no_solucionado')
  ) {
    return { label: 'Reiteración por falla persistente' };
  }

  if (eventType === 'verification' && verificationResult === 'solucionado') {
    return { label: 'Verificación con resultado solucionado' };
  }

  switch (eventType) {
    case 'verification':
      return { label: 'Verificación de trabajo en terreno' };
    case 'reclaim':
      return { label: 'Reclamo o pedido de avance' };
    case 'assignment':
    case 'derivation':
      return { label: 'Reasignación de responsable' };
    case 'follow_up':
      return { label: 'Seguimiento / novedad operativa' };
    case 'response':
      return { label: 'Respuesta registrada' };
    case 'creation':
      return { label: 'Creación inicial del reparo' };
    default:
      return { label: 'Acción registrada' };
  }
}

/**
 * Determina el responsable de una acción puntual del historial sin confundirlo
 * con el responsable actual del reparo.
 * - En "resolution" (Trabajo realizado por el sector): el responsable de la acción es quien ejecutó
 *   el trabajo (previous_responsible_name), reservando el destino de derivación como responsable actual.
 * - En "assignment" / "derivation": muestra el cambio de responsable.
 * - En el resto de las acciones: prioriza quien tenía el reparo al registrar la acción.
 */
export function getMop2ActionResponsibleText(ev: {
  event_type: EventType | string;
  previous_responsible_name?: string | null;
  new_responsible_name?: string | null;
}): string | null {
  const prev = ev.previous_responsible_name?.trim() || null;
  const next = ev.new_responsible_name?.trim() || null;

  if (ev.event_type === 'assignment' || ev.event_type === 'derivation') {
    if (prev && next && prev !== next) return `${prev} → ${next}`;
    return next || prev;
  }

  if (ev.event_type === 'creation') {
    return next || prev;
  }

  return prev || next;
}

const COMPOUND_SURNAME_PARTICLES = new Set([
  'DE',
  'DEL',
  'DI',
  'DA',
  'LA',
  'LAS',
  'LOS',
  'SAN',
  'SANTA',
  'VAN',
  'VON',
  'MC',
  'MAC'
]);

function normalizeUpperPreserveEnie(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .replace(/[ÁÀÄÂ]/g, 'A')
    .replace(/[ÉÈËÊ]/g, 'E')
    .replace(/[ÍÌÏÎ]/g, 'I')
    .replace(/[ÓÒÖÔ]/g, 'O')
    .replace(/[ÚÙÜÛ]/g, 'U');
}

function formatPersonNameShort(rawPerson: string): string {
  const cleaned = rawPerson.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  // Formato con coma: "Apellido(s), Nombre(s)" -> "APELLIDO(S) PRIMER_NOMBRE"
  if (cleaned.includes(',')) {
    const [rawSurname, ...rest] = cleaned.split(',');
    const surname = normalizeUpperPreserveEnie(rawSurname || '');
    const givenPart = normalizeUpperPreserveEnie(rest.join(' '));
    const firstGiven = givenPart ? givenPart.split(' ')[0] : '';

    if (surname && firstGiven) return `${surname} ${firstGiven}`;
    return surname || firstGiven;
  }

  // Formato sin coma: "APELLIDO(S) NOMBRE(S)"
  const tokens = normalizeUpperPreserveEnie(cleaned).split(' ').filter(Boolean);
  if (tokens.length <= 2) {
    return tokens.join(' ');
  }

  // Preservar apellidos compuestos con partículas iniciales (DE LIO, DI PASQUO, DE LA CRUZ, SAN MARTIN, etc.)
  let idx = 0;
  while (idx < tokens.length - 1 && COMPOUND_SURNAME_PARTICLES.has(tokens[idx])) {
    idx += 1;
  }

  const surnameTokens = tokens.slice(0, idx + 1);
  const firstGiven = tokens[idx + 1];
  return firstGiven ? `${surnameTokens.join(' ')} ${firstGiven}` : surnameTokens.join(' ');
}

/**
 * Formatea únicamente para presentación el nombre de un responsable en Pendiente MOP 2.0
 * bajo la regla APELLIDO + PRIMER NOMBRE (en mayúsculas, sin alterar datos originales en BD).
 * Ejemplos:
 * - "Albanese, Jesus Maria" -> "ALBANESE JESUS"
 * - "Amigo, Sebastian" -> "AMIGO SEBASTIAN"
 * - "De Lio, Mariano Jose" -> "DE LIO MARIANO"
 * - "Obras / DE LIO MARIANO" -> "Obras / DE LIO MARIANO"
 */
export function formatMop2ResponsableName(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (trimmed.includes('→')) {
    return trimmed
      .split('→')
      .map((part) => formatMop2ResponsableName(part))
      .join(' → ');
  }

  if (trimmed.includes('/')) {
    const slashIdx = trimmed.indexOf('/');
    const prefix = trimmed.slice(0, slashIdx).trim();
    const person = trimmed.slice(slashIdx + 1).trim();
    const formattedPerson = formatPersonNameShort(person);
    return prefix && formattedPerson ? `${prefix} / ${formattedPerson}` : formattedPerson || prefix;
  }

  return formatPersonNameShort(trimmed);
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2199) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(year, month - 1, day);
  return (
    !isNaN(d.getTime()) &&
    d.getFullYear() === year &&
    d.getMonth() === month - 1 &&
    d.getDate() === day
  );
}

/**
 * Valida si la columna "5 - F. CERT. HUB" (f_certif_hub) contiene una fecha válida.
 * No calcula ni modifica valores originales ni consulta certificación CTO (TOA).
 */
export function hasValidCertHubDate(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = String(value).trim();
  if (!trimmed) return false;

  // Formato DD/MM/AAAA o DD-MM-AAAA (con hora opcional)
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[\sT].*)?$/);
  if (dmyMatch) {
    return isValidCalendarDate(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]));
  }

  // Formato ISO AAAA-MM-DD (con hora opcional)
  const ymdMatch = trimmed.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[\sT].*)?$/);
  if (ymdMatch) {
    return isValidCalendarDate(Number(ymdMatch[1]), Number(ymdMatch[2]), Number(ymdMatch[3]));
  }

  // Serial numérico de fecha Excel sin formatear (rango válido 1954-2119)
  if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    return Number.isFinite(num) && num > 20000 && num < 80000;
  }

  return false;
}

/**
 * Evalúa si una CTO cumple la selección múltiple de pestañas (unión OR)
 * incluyendo la categoría virtual "CERT COMPLETO" y sus subfiltros CON REPARO / SIN REPARO.
 * IMPORTANTE: utiliza exclusivamente repairCounts.total (relaciones reales en repair_cto_links),
 * nunca reparos históricos del polígono sin CTO vinculada.
 */
export function matchesMop2CategorySelection(
  cto: Pick<MopCto, 'categoria_origen' | 'f_certif_hub'>,
  repairCountsTotal: number,
  selectedCategories: string[],
  certCompletoRepairs: Mop2CertCompletoRepairsFilter = 'all'
): boolean {
  // Sin categorías seleccionadas => TODAS (incluye registros con y sin F. CERT. HUB)
  if (!selectedCategories || selectedCategories.length === 0) {
    return true;
  }

  const normalizedSelected = selectedCategories
    .map((c) => c.trim())
    .filter((c) => c && c.toLowerCase() !== 'all');

  if (normalizedSelected.length === 0) {
    return true;
  }

  for (const cat of normalizedSelected) {
    if (cat.toUpperCase() === MOP2_CERT_COMPLETO_CATEGORY) {
      if (!hasValidCertHubDate(cto.f_certif_hub)) continue;
      if (certCompletoRepairs === 'with' && repairCountsTotal > 0) return true;
      if (certCompletoRepairs === 'without' && repairCountsTotal === 0) return true;
      if (certCompletoRepairs === 'all') return true;
      continue;
    }

    if (cto.categoria_origen === cat) {
      return true;
    }
  }

  return false;
}
