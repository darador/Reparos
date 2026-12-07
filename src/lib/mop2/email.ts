import { Mop2ObrasEmailRepair } from '@/lib/mop2/types';

export interface ObrasEmailValidationResult {
  valid: boolean;
  error?: string;
  polygonKey?: string;
  sigest?: string;
  poligono?: string;
  central?: string;
}

export interface GeneratedObrasEmail {
  subject: string;
  body: string;
  fullText: string;
}

export function normalizeObrasPolygonKey(sigest?: string | null, poligono?: string | null): string {
  return `${(sigest || '').trim().toUpperCase()}|${(poligono || '').trim().toUpperCase()}`;
}

export function deduplicateCtoNumbers(ctoNumbers: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const raw of ctoNumbers) {
    const clean = (raw || '').trim();
    if (!clean) continue;
    const norm = clean.toUpperCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    unique.push(clean);
  }

  return unique.sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
}

/**
 * Valida que haya al menos un reparo seleccionado y que TODOS pertenezcan
 * exactamente al mismo SIGEST / Polígono (no se permite combinar polígonos distintos).
 */
export function validateObrasEmailSelection(
  repairs: Mop2ObrasEmailRepair[]
): ObrasEmailValidationResult {
  if (!repairs || repairs.length === 0) {
    return {
      valid: false,
      error: 'Seleccione al menos un reparo para generar el correo.'
    };
  }

  const keys = new Set<string>();
  for (const r of repairs) {
    const key = r.polygon_key || normalizeObrasPolygonKey(r.sigest, r.poligono);
    keys.add(key);
  }

  if (keys.size > 1) {
    return {
      valid: false,
      error:
        'No se pueden combinar reparos de diferentes SIGEST / Polígonos en un mismo correo. Seleccione reparos pertenecientes al mismo polígono.'
    };
  }

  const first = repairs[0];
  const central =
    repairs.map((r) => (r.central || '').trim()).find((c) => Boolean(c)) || 'Sin especificar';

  return {
    valid: true,
    polygonKey: first.polygon_key || normalizeObrasPolygonKey(first.sigest, first.poligono),
    sigest: (first.sigest || '').trim(),
    poligono: (first.poligono || '').trim(),
    central
  };
}

/**
 * Genera el asunto y cuerpo consolidado del correo para Obras respetando exactamente
 * el formato solicitado (sin modificar datos ni inventar asociaciones CTO).
 */
export function generateObrasEmail(repairs: Mop2ObrasEmailRepair[]): GeneratedObrasEmail {
  const validation = validateObrasEmailSelection(repairs);
  if (!validation.valid) {
    throw new Error(validation.error || 'Selección de reparos inválida.');
  }

  const sigest = validation.sigest || '-';
  const poligono = validation.poligono || '-';
  const central = validation.central || 'Sin especificar';

  const subject = `Reparos pendientes – SIGEST ${sigest} / Polígono ${poligono}`;

  const blocks = repairs.map((repair, idx) => {
    const num = idx + 1;
    const typeName = (repair.repair_type_name || 'Otro').trim();
    const desc = (repair.description || '').trim();
    const extraObs = (repair.observaciones || '').trim();
    const obsCombined =
      desc && extraObs && extraObs.toLowerCase() !== desc.toLowerCase()
        ? `${desc} — ${extraObs}`
        : desc || extraObs || 'Sin detalle registrado';

    const uniqueCtos = deduplicateCtoNumbers(repair.cto_numbers || []);
    const ctoSection =
      uniqueCtos.length > 0
        ? [`CTO afectadas (${uniqueCtos.length}):`, ...uniqueCtos.map((cto) => `- ${cto}`)].join('\n')
        : [
            'CTO afectadas (0):',
            '- Reparo de polígono sin CTO identificadas (reparo histórico)'
          ].join('\n');

    return [
      `${num}. ${typeName}`,
      '',
      `Observaciones: ${obsCombined}`,
      '',
      ctoSection
    ].join('\n');
  });

  const body = [
    'Buen día,',
    '',
    'Se registraron los siguientes reparos para el proyecto:',
    '',
    `SIGEST: ${sigest}`,
    `Polígono: ${poligono}`,
    `Central: ${central}`,
    '',
    blocks.join('\n\n'),
    '',
    'Saludos.'
  ].join('\n');

  const fullText = `Asunto: ${subject}\n\n${body}`;

  return { subject, body, fullText };
}
