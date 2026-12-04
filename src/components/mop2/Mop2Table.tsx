'use client';

import React, { useState } from 'react';
import { mopService } from '@/lib/mop/service';
import { MOP2_VERIFY_CLOSURE_EXPLANATION } from '@/lib/mop2/rules';
import { Mop2BoardCto } from '@/lib/mop2/types';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Layers,
  Lock,
  MessageSquare,
  Radio,
  Wrench
} from 'lucide-react';

interface Mop2TableProps {
  ctos: Mop2BoardCto[];
  totalRecords: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  sortColumn: string;
  sortDirection: 'asc' | 'desc';
  onSortChange: (column: string) => void;
  onRefresh: () => void;
  onOpenRepairs: (cto: Mop2BoardCto) => void;
  isLoading?: boolean;
}

// Misma paleta de agrupación por proyecto utilizada en RepairTable.tsx
const GROUP_THEMES = [
  { border: 'border-l-indigo-600' },
  { border: 'border-l-emerald-600' },
  { border: 'border-l-violet-600' },
  { border: 'border-l-amber-500' },
  { border: 'border-l-teal-600' },
  { border: 'border-l-rose-500' },
  { border: 'border-l-cyan-600' },
  { border: 'border-l-blue-600' },
];

function getProjectGroupKey(sigest?: string | null, poligono?: string | null): string {
  return `${(sigest || '').trim().toUpperCase()}|${(poligono || '').trim().toUpperCase()}`;
}

// Índice determinístico por clave SIGEST + POLÍGONO para mantener el mismo color
// incluso al filtrar, cambiar de página u ordenar por otras columnas.
function getGroupThemeIndex(groupKey: string): number {
  let hash = 0;
  for (let i = 0; i < groupKey.length; i++) {
    hash = (hash * 31 + groupKey.charCodeAt(i)) >>> 0;
  }
  return hash % GROUP_THEMES.length;
}

function isToaActivityPending(value?: string | null): boolean {
  if (!value) return false;
  const norm = value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return norm === 'pendiente';
}

function getToaActivityBadgeClass(isCompleted: boolean, value?: string | null): string {
  if (isCompleted) {
    return 'inline-block font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded text-[11px] whitespace-nowrap';
  }
  if (isToaActivityPending(value)) {
    return 'inline-block font-semibold text-amber-800 bg-amber-50/90 border border-amber-200/90 px-1.5 py-0.5 rounded text-[11px] whitespace-nowrap';
  }
  return 'text-slate-700 whitespace-nowrap';
}

export function Mop2Table({
  ctos,
  totalRecords,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  sortColumn,
  sortDirection,
  onSortChange,
  onRefresh,
  onOpenRepairs,
  isLoading = false
}: Mop2TableProps) {
  const [editingObservacionCto, setEditingObservacionCto] = useState<Mop2BoardCto | null>(null);
  const [observacionText, setObservacionText] = useState<string>('');
  const [isSavingObs, setIsSavingObs] = useState<boolean>(false);

  const handleOpenObservacion = (cto: Mop2BoardCto) => {
    setEditingObservacionCto(cto);
    setObservacionText(cto.observacion || '');
  };

  const handleSaveObservacion = async () => {
    if (!editingObservacionCto) return;
    setIsSavingObs(true);
    await mopService.updateMopObservacion(editingObservacionCto.id, observacionText);
    setIsSavingObs(false);
    setEditingObservacionCto(null);
    onRefresh();
  };

  const totalPages = Math.ceil(totalRecords / pageSize) || 1;

  const renderSortHeader = (column: string, label: string, className: string = '') => {
    const isActive = sortColumn === column;
    return (
      <th
        onClick={() => onSortChange(column)}
        className={`cursor-pointer select-none group hover:bg-slate-200/80 transition-colors ${className}`}
        title={`Ordenar por ${label}`}
      >
        <div className="flex items-center gap-1 font-semibold">
          <span>{label}</span>
          {!isActive && <ArrowUpDown className="h-3 w-3 text-slate-400 group-hover:text-slate-600 transition-colors" />}
          {isActive && sortDirection === 'asc' && <ArrowUp className="h-3.5 w-3.5 text-blue-600 font-bold" />}
          {isActive && sortDirection === 'desc' && <ArrowDown className="h-3.5 w-3.5 text-blue-600 font-bold" />}
        </div>
      </th>
    );
  };

  if (ctos.length === 0 && !isLoading) {
    return (
      <div className="bg-white border border-slate-200 rounded p-8 text-center text-slate-500">
        <Radio className="h-8 w-8 mx-auto text-slate-400 mb-2" />
        <p className="font-medium text-slate-700">No se encontraron registros de CTO para los criterios actuales</p>
        <p className="text-xs text-slate-500 mt-1">
          Las CTOs con instalación y certificación completas sin reparos pendientes desaparecen automáticamente de este tablero.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="data-table-container">
        <table className="data-table">
          <thead>
            <tr>
              {renderSortHeader('sigest', '1. Sigest CTO / Polígono', 'min-w-[145px]')}
              {renderSortHeader('central', '2. Central', 'min-w-[95px]')}
              {renderSortHeader('cto', '3. CTO', 'min-w-[90px]')}
              <th>4. Pelo</th>
              <th>5. Instalación CTO (TOA)</th>
              <th>6. Certificación CTO (TOA)</th>
              {renderSortHeader('responsable', '7. Responsable CTO', 'min-w-[130px]')}
              <th className="min-w-[175px]">8. Observación</th>
              {renderSortHeader('reparos', '9. Reparos', 'min-w-[165px]')}
            </tr>
          </thead>
          <tbody>
            {ctos.map((cto, index) => {
              const isEven = index % 2 === 0;
              const counts = cto.repairCounts || {
                total: 0,
                open: 0,
                pending: 0,
                verification: 0,
                closed: 0,
                hasMassive: false
              };
              const needsVerify = cto.needsClosureVerification;
              const readiness = cto.activityReadiness || 'available';

              // Agrupación visual determinística por SIGEST + POLÍGONO (mismo patrón que RepairTable)
              const groupKey = getProjectGroupKey(cto.sigest, cto.poligono);
              const prevGroupKey =
                index > 0
                  ? getProjectGroupKey(ctos[index - 1].sigest, ctos[index - 1].poligono)
                  : null;
              const isFirstRowOfGroup = index > 0 && groupKey !== prevGroupKey;
              const groupTheme = GROUP_THEMES[getGroupThemeIndex(groupKey)];

              const rowBgClass = needsVerify
                ? 'bg-amber-50/75 hover:bg-amber-100/60'
                : isEven
                ? 'bg-slate-50/70 hover:bg-blue-50/30'
                : 'bg-white hover:bg-blue-50/30';

              const topBorderClass = isFirstRowOfGroup
                ? 'border-t-2 border-t-slate-400/80 border-b border-b-slate-100'
                : 'border-b border-b-slate-100';

              return (
                <tr
                  key={cto.id}
                  className={`${rowBgClass} border-l-4 ${groupTheme.border} ${topBorderClass} transition-colors`}
                >
                  {/* 1. Sigest / Polígono */}
                  <td>
                    <div className="flex items-center gap-1 font-mono">
                      <span className="font-extrabold text-slate-900 text-xs tracking-tight">
                        {cto.sigest}
                      </span>
                      <span className="text-slate-300 font-sans text-xs">/</span>
                      <span className="font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1 py-0.2 rounded text-[11px] shadow-2xs">
                        {cto.poligono}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5 font-sans">
                      Pestaña: <span className="font-medium text-slate-600">{cto.categoria_origen}</span>
                    </div>
                  </td>

                  {/* 2. Central */}
                  <td className="font-medium text-slate-800">{cto.central || '-'}</td>

                  {/* 3. CTO */}
                  <td>
                    <span className="font-bold font-mono text-slate-900 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded text-xs">
                      {cto.cto}
                    </span>
                  </td>

                  {/* 4. Pelo */}
                  <td className="font-mono text-slate-700 text-xs">{cto.pelo || '-'}</td>

                  {/* 5. Instalación CTO (TOA) */}
                  <td className="text-xs">
                    <span className={getToaActivityBadgeClass(cto.isInstCompleted, cto.instalacion_toa)}>
                      {cto.instalacion_toa || '-'}
                    </span>
                  </td>

                  {/* 6. Certificación CTO (TOA) */}
                  <td className="text-xs">
                    <span className={getToaActivityBadgeClass(cto.isCertCompleted, cto.certificacion_toa)}>
                      {cto.certificacion_toa || '-'}
                    </span>
                  </td>

                  {/* 7. Responsable CTO */}
                  <td>
                    {cto.responsable_cto ? (
                      <span className="font-semibold text-slate-800 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded text-xs">
                        {cto.responsable_cto}
                      </span>
                    ) : (
                      <span className="text-slate-400 text-xs italic">Sin asignar</span>
                    )}
                  </td>

                  {/* 8. Observación (conservada, independiente de repairs.description) */}
                  <td>
                    <div className="flex items-center justify-between gap-1 max-w-[230px]">
                      <span
                        className={`text-xs truncate cursor-pointer hover:underline ${
                          cto.observacion ? 'text-slate-800' : 'text-slate-400 italic'
                        }`}
                        onClick={() => handleOpenObservacion(cto)}
                        title={
                          cto.observacion
                            ? `${cto.observacion} (haz clic para editar/ver)`
                            : 'Sin observación (haz clic para agregar)'
                        }
                      >
                        {cto.observacion || 'Sin observación'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOpenObservacion(cto)}
                        className="p-1 hover:bg-slate-200 rounded text-slate-500 hover:text-blue-600 transition-colors shrink-0 cursor-pointer"
                        title={cto.observacion ? 'Editar observación' : 'Agregar observación'}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>

                  {/* 9. Reparos + Habilitación Operativa + Alerta VERIFICAR CIERRE */}
                  <td>
                    <div className="flex flex-col items-start gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenRepairs(cto)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-bold border transition-all cursor-pointer shadow-2xs ${
                          needsVerify
                            ? 'bg-amber-100 hover:bg-amber-200 text-amber-950 border-amber-400'
                            : readiness === 'blocked'
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-300'
                            : readiness === 'enabled' && counts.verification > 0
                            ? 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-300'
                            : readiness === 'enabled'
                            ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                            : 'bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 border-slate-300 hover:border-blue-400'
                        }`}
                        title={
                          needsVerify
                            ? MOP2_VERIFY_CLOSURE_EXPLANATION
                            : readiness === 'blocked'
                            ? `CTO bloqueada: ${counts.pending} reparo(s) en PENDIENTE (${counts.total} totales). Haz clic para ver o gestionar.`
                            : readiness === 'enabled'
                            ? `CTO habilitada para trabajar: ${counts.verification} en VERIFICACIÓN RESUELTO, ${counts.closed} FINALIZADO(s). Haz clic para ver.`
                            : 'Sin reparos asociados. Disponible según sus actividades.'
                        }
                      >
                        <Wrench
                          className={`h-3.5 w-3.5 ${
                            needsVerify
                              ? 'text-amber-700'
                              : readiness === 'blocked'
                              ? 'text-rose-600'
                              : readiness === 'enabled' && counts.verification > 0
                              ? 'text-blue-600'
                              : readiness === 'enabled'
                              ? 'text-emerald-600'
                              : 'text-slate-500'
                          }`}
                        />
                        <span>Reparos</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-extrabold ${
                            needsVerify
                              ? 'bg-amber-600 text-white'
                              : readiness === 'blocked'
                              ? 'bg-rose-600 text-white'
                              : readiness === 'enabled' && counts.verification > 0
                              ? 'bg-blue-600 text-white'
                              : readiness === 'enabled'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {counts.total}
                        </span>
                        {counts.hasMassive && (
                          <span
                            className="inline-flex items-center text-blue-700"
                            title="Incluye al menos un reparo masivo compartido con otras CTOs"
                          >
                            <Layers className="h-3 w-3" />
                          </span>
                        )}
                      </button>

                      {/* Indicador de habilitación operativa (Bloqueada / Habilitada / Disponible) */}
                      <div className="flex flex-wrap items-center gap-1">
                        {readiness === 'blocked' && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 border border-rose-300 text-[10px] font-bold uppercase tracking-wide whitespace-nowrap"
                            title={`CTO bloqueada por ${counts.pending} reparo(s) en PENDIENTE. No habilitada para retomar actividades.`}
                          >
                            <Lock className="h-2.5 w-2.5 shrink-0" />
                            <span>Bloqueada</span>
                          </span>
                        )}

                        {readiness === 'enabled' && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-bold uppercase tracking-wide whitespace-nowrap"
                            title={
                              counts.verification > 0
                                ? 'Actividad habilitada: todos los reparos asociados están en VERIFICACIÓN RESUELTO o FINALIZADO. Puede retomar instalación/certificación.'
                                : 'Actividad habilitada: reparos asociados finalizados. Puede continuar instalación/certificación.'
                            }
                          >
                            <CheckCircle2 className="h-2.5 w-2.5 shrink-0 text-emerald-700" />
                            <span>Habilitada</span>
                          </span>
                        )}

                        {readiness === 'available' && (
                          <span
                            className="inline-flex items-center text-[10px] font-medium text-slate-500 px-1"
                            title="Sin reparos asociados. Disponible según sus actividades de instalación y certificación."
                          >
                            Disponible
                          </span>
                        )}

                        {needsVerify && (
                          <button
                            type="button"
                            onClick={() => onOpenRepairs(cto)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-600 text-white text-[10px] font-extrabold tracking-wide uppercase shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                            title={MOP2_VERIFY_CLOSURE_EXPLANATION}
                          >
                            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                            <span>VERIFICAR CIERRE</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Barra de Paginación */}
      <div className="bg-white border border-slate-200 rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <span>
            Mostrando <strong>{ctos.length}</strong> de <strong>{totalRecords}</strong> registros
          </span>
          <span className="text-slate-300">|</span>
          <div className="flex items-center gap-1.5">
            <span>Filas por página:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                onPageChange(1);
              }}
              className="py-0.5 px-1.5 border border-slate-300 rounded text-xs bg-white text-slate-700"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span>
            Página <strong>{currentPage}</strong> de <strong>{totalPages}</strong>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onPageChange(currentPage - 1)}
              disabled={currentPage <= 1 || isLoading}
              className="p-1 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-600 transition-colors"
              title="Página anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onPageChange(currentPage + 1)}
              disabled={currentPage >= totalPages || isLoading}
              className="p-1 border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-600 transition-colors"
              title="Página siguiente"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Modal de edición de observación de CTO (no modifica repairs.description) */}
      {editingObservacionCto && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded border border-slate-300 shadow-xl max-w-md w-full p-4 space-y-3 animate-in fade-in zoom-in-95 duration-100">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <MessageSquare className="h-4 w-4 text-blue-600" />
                <span>Observación de CTO: {editingObservacionCto.cto}</span>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {editingObservacionCto.sigest} / {editingObservacionCto.poligono}
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Aclaraciones, comentarios o avances sobre la CTO:
              </label>
              <textarea
                value={observacionText}
                onChange={(e) => setObservacionText(e.target.value)}
                placeholder="Escriba aquí comentarios o avances relacionados con esta CTO..."
                rows={4}
                className="w-full p-2 border border-slate-300 rounded text-xs focus:ring-1 focus:ring-blue-500 focus:border-blue-500 bg-white text-slate-800"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Esta observación pertenece a la CTO y no sobrescribe la descripción original de los reparos asociados.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingObservacionCto(null)}
                disabled={isSavingObs}
                className="px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100 rounded border border-slate-300 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveObservacion}
                disabled={isSavingObs}
                className="px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors shadow-xs cursor-pointer"
              >
                {isSavingObs ? 'Guardando...' : 'Guardar Observación'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
