'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { StatusBadge } from '@/components/shared/Badges';
import {
  generateObrasEmail,
  validateObrasEmailSelection
} from '@/lib/mop2/email';
import { mop2Service } from '@/lib/mop2/service';
import { Mop2ObrasEmailPolygon, Mop2ObrasEmailRepair } from '@/lib/mop2/types';
import { formatDateTime } from '@/lib/utils';
import {
  AlertCircle,
  Check,
  CheckSquare,
  Copy,
  History,
  Layers,
  Loader2,
  Mail,
  RotateCcw,
  Search,
  Square,
  X
} from 'lucide-react';

interface Mop2ObrasEmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPolygonKey?: string | null;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function Mop2ObrasEmailModal({
  isOpen,
  onClose,
  initialPolygonKey
}: Mop2ObrasEmailModalProps) {
  const [polygons, setPolygons] = useState<Mop2ObrasEmailPolygon[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [polygonSwitchNotice, setPolygonSwitchNotice] = useState<string | null>(null);
  const [includeClosed, setIncludeClosed] = useState(false);

  const [polygonSearch, setPolygonSearch] = useState('');
  const [selectedPolygonKey, setSelectedPolygonKey] = useState<string>('');
  const [selectedRepairIds, setSelectedRepairIds] = useState<string[]>([]);

  // Vista previa editable
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [isManuallyEdited, setIsManuallyEdited] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'subject' | 'body' | 'full' | null>(null);

  const loadPolygons = async (withClosed: boolean) => {
    setIsLoading(true);
    setErrorMsg(null);
    const res = await mop2Service.getObrasEmailPolygons(withClosed);
    if (res.error) {
      setErrorMsg(res.error);
      setPolygons([]);
    } else {
      setPolygons(res.polygons);
      setSelectedPolygonKey((prev) => {
        if (prev && res.polygons.some((p) => p.polygon_key === prev)) return prev;
        if (initialPolygonKey && res.polygons.some((p) => p.polygon_key === initialPolygonKey)) {
          return initialPolygonKey;
        }
        return res.polygons[0]?.polygon_key || '';
      });
    }
    setIsLoading(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    setPolygonSearch('');
    setSelectedRepairIds([]);
    setPolygonSwitchNotice(null);
    setErrorMsg(null);
    setSubject('');
    setBody('');
    setIsManuallyEdited(false);
    setCopiedTarget(null);
    setIncludeClosed(false);
    loadPolygons(false);
  }, [isOpen, initialPolygonKey]);

  const handleToggleIncludeClosed = async (checked: boolean) => {
    setIncludeClosed(checked);
    setSelectedRepairIds([]);
    setPolygonSwitchNotice(null);
    await loadPolygons(checked);
  };

  const filteredPolygons = useMemo(() => {
    const q = polygonSearch.trim().toLowerCase();
    if (!q) return polygons;
    return polygons.filter(
      (p) =>
        p.sigest.toLowerCase().includes(q) ||
        p.poligono.toLowerCase().includes(q) ||
        (p.central || '').toLowerCase().includes(q)
    );
  }, [polygons, polygonSearch]);

  const activePolygon = useMemo(
    () => polygons.find((p) => p.polygon_key === selectedPolygonKey) || null,
    [polygons, selectedPolygonKey]
  );

  const selectedRepairs = useMemo(() => {
    if (!activePolygon) return [];
    const idSet = new Set(selectedRepairIds);
    return activePolygon.repairs.filter((r) => idSet.has(r.id));
  }, [activePolygon, selectedRepairIds]);

  // Regenerar asunto y cuerpo automáticamente cada vez que cambia la selección de reparos
  useEffect(() => {
    if (selectedRepairs.length === 0) {
      setSubject('');
      setBody('');
      setIsManuallyEdited(false);
      return;
    }

    const validation = validateObrasEmailSelection(selectedRepairs);
    if (!validation.valid) {
      setErrorMsg(validation.error || 'Selección inválida.');
      return;
    }

    const generated = generateObrasEmail(selectedRepairs);
    setSubject(generated.subject);
    setBody(generated.body);
    setIsManuallyEdited(false);
    setErrorMsg(null);
  }, [selectedRepairs]);

  if (!isOpen) return null;

  const handleSelectPolygon = (newKey: string) => {
    if (newKey === selectedPolygonKey) return;
    if (selectedRepairIds.length > 0) {
      setPolygonSwitchNotice(
        'Se limpió la selección anterior: no está permitido combinar reparos de diferentes SIGEST / Polígonos en un mismo correo.'
      );
    } else {
      setPolygonSwitchNotice(null);
    }
    setSelectedPolygonKey(newKey);
    setSelectedRepairIds([]);
    setErrorMsg(null);
    setCopiedTarget(null);
  };

  const handleToggleRepair = (repair: Mop2ObrasEmailRepair) => {
    setPolygonSwitchNotice(null);
    setErrorMsg(null);
    setCopiedTarget(null);

    setSelectedRepairIds((prev) => {
      if (prev.includes(repair.id)) {
        return prev.filter((id) => id !== repair.id);
      }

      // Validación defensiva de mismo SIGEST / Polígono
      const candidateList = [...selectedRepairs, repair];
      const validation = validateObrasEmailSelection(candidateList);
      if (!validation.valid) {
        setErrorMsg(validation.error || 'No se pueden combinar reparos de distintos polígonos.');
        return prev;
      }

      return [...prev, repair.id];
    });
  };

  const handleSelectAllInPolygon = () => {
    if (!activePolygon) return;
    setPolygonSwitchNotice(null);
    setErrorMsg(null);
    setSelectedRepairIds(activePolygon.repairs.map((r) => r.id));
  };

  const handleClearSelection = () => {
    setSelectedRepairIds([]);
    setPolygonSwitchNotice(null);
    setErrorMsg(null);
    setCopiedTarget(null);
  };

  const handleRestoreGenerated = () => {
    if (selectedRepairs.length === 0) return;
    const generated = generateObrasEmail(selectedRepairs);
    setSubject(generated.subject);
    setBody(generated.body);
    setIsManuallyEdited(false);
  };

  const handleCopy = async (target: 'subject' | 'body' | 'full') => {
    if (selectedRepairs.length === 0) return;
    const content =
      target === 'subject'
        ? subject
        : target === 'body'
        ? body
        : `Asunto: ${subject}\n\n${body}`;

    const ok = await copyTextToClipboard(content);
    if (ok) {
      setCopiedTarget(target);
      setTimeout(() => setCopiedTarget((cur) => (cur === target ? null : cur)), 2000);
    } else {
      setErrorMsg('No se pudo acceder al portapapeles. Copie el texto manualmente desde la vista previa.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-slate-300 shadow-2xl max-w-6xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header oscuro consistente con FTTH REPAROS */}
        <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-blue-600 p-1.5 rounded shrink-0">
              <Mail className="h-4 w-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold tracking-tight">Generar correo a Obras</h2>
              <p className="text-[11px] text-slate-300 truncate">
                Seleccione uno o varios reparos de un mismo SIGEST / Polígono para generar y copiar un correo consolidado.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Alertas de error o cambio de polígono */}
        {(errorMsg || polygonSwitchNotice) && (
          <div className="px-4 pt-3 space-y-2 shrink-0">
            {errorMsg && (
              <div className="bg-red-50 border border-red-200 text-red-800 px-3 py-2 rounded text-xs font-medium flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            {polygonSwitchNotice && (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 rounded text-xs font-medium flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>{polygonSwitchNotice}</span>
              </div>
            )}
          </div>
        )}

        {/* Contenido principal en 2 columnas */}
        <div className="flex-1 overflow-y-auto p-4">
          {isLoading ? (
            <div className="py-16 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              <span>Consultando reparos y CTOs vinculadas desde Reparos...</span>
            </div>
          ) : polygons.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200 rounded p-8 text-center space-y-2">
              <Mail className="h-7 w-7 text-slate-400 mx-auto" />
              <p className="text-xs font-semibold text-slate-700">
                No se encontraron reparos pendientes para generar correos
              </p>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includeClosed}
                  onChange={(e) => handleToggleIncludeClosed(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                />
                <span>Incluir reparos finalizados</span>
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* PANEL IZQUIERDO: Selección de SIGEST / Polígono y Reparos */}
              <div className="lg:col-span-7 space-y-3">
                {/* Selector de SIGEST / Polígono */}
                <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                      1. Seleccionar SIGEST / Polígono
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeClosed}
                        onChange={(e) => handleToggleIncludeClosed(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                      />
                      <span>Incluir finalizados</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="relative sm:col-span-5">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={polygonSearch}
                        onChange={(e) => setPolygonSearch(e.target.value)}
                        placeholder="Filtrar SIGEST, Polígono o Central..."
                        className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div className="sm:col-span-7">
                      <select
                        value={selectedPolygonKey}
                        onChange={(e) => handleSelectPolygon(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs font-semibold text-slate-900 bg-white focus:ring-1 focus:ring-blue-500"
                      >
                        {filteredPolygons.length === 0 ? (
                          <option value="">Sin polígonos coincidentes</option>
                        ) : (
                          filteredPolygons.map((p) => (
                            <option key={p.polygon_key} value={p.polygon_key}>
                              SIGEST {p.sigest} / Polígono {p.poligono}
                              {p.central ? ` (${p.central})` : ''} — {p.repairs_count} reparo(s)
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500">
                    Todos los reparos incluidos en un correo deben pertenecer al mismo SIGEST / Polígono.
                  </p>
                </div>

                {/* Lista de reparos del polígono seleccionado */}
                {activePolygon && (
                  <div className="border border-slate-200 rounded bg-white overflow-hidden">
                    <div className="bg-slate-100/80 border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-800">
                          2. Seleccionar reparos ({selectedRepairs.length}/{activePolygon.repairs.length})
                        </span>
                        <span className="font-mono text-[11px] text-blue-800 bg-blue-50 border border-blue-200 px-1.5 py-0.2 rounded font-semibold">
                          SIGEST {activePolygon.sigest} / {activePolygon.poligono}
                        </span>
                        {activePolygon.central && (
                          <span className="text-[11px] text-slate-500">
                            Central: <strong className="text-slate-700">{activePolygon.central}</strong>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSelectAllInPolygon}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          <CheckSquare className="h-3.5 w-3.5" />
                          <span>Seleccionar todos</span>
                        </button>
                        {selectedRepairIds.length > 0 && (
                          <button
                            type="button"
                            onClick={handleClearSelection}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
                          >
                            <Square className="h-3.5 w-3.5" />
                            <span>Limpiar</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="divide-y divide-slate-200/80 max-h-[430px] overflow-y-auto">
                      {activePolygon.repairs.map((repair) => {
                        const checked = selectedRepairIds.includes(repair.id);
                        return (
                          <label
                            key={repair.id}
                            className={`block p-3 cursor-pointer transition-colors ${
                              checked ? 'bg-blue-50/50 hover:bg-blue-50/80' : 'bg-white hover:bg-slate-50/80'
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleRepair(repair)}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0 cursor-pointer"
                              />

                              <div className="min-w-0 flex-1 space-y-1.5">
                                {/* Encabezado del reparo */}
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="bg-slate-900 text-white font-mono font-bold text-[10px] px-1.5 py-0.5 rounded">
                                      REPARO #{repair.id.slice(0, 8)}
                                    </span>
                                    <span className="font-bold text-xs text-slate-900">
                                      {repair.repair_type_name}
                                    </span>
                                    <StatusBadge
                                      name={repair.status_name}
                                      category={repair.status_category}
                                    />
                                    {repair.is_historical_unlinked ? (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded">
                                        <History className="h-2.5 w-2.5" />
                                        <span>Histórico · Sin CTO</span>
                                      </span>
                                    ) : repair.is_massive ? (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 px-1.5 py-0.5 rounded">
                                        <Layers className="h-2.5 w-2.5" />
                                        <span>Masivo ({repair.ctos_count} CTOs)</span>
                                      </span>
                                    ) : (
                                      <span className="text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded">
                                        Individual ({repair.ctos_count} CTO)
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] font-mono text-slate-400">
                                    {formatDateTime(repair.created_at)}
                                  </span>
                                </div>

                                {/* Descripción del problema */}
                                <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed bg-slate-50 border border-slate-200/70 rounded px-2 py-1.5">
                                  {repair.description}
                                </p>

                                {/* Observaciones adicionales si existen */}
                                {repair.observaciones && repair.observaciones.trim() && (
                                  <p className="text-[11px] text-slate-600">
                                    <strong className="text-slate-700">Observaciones:</strong>{' '}
                                    {repair.observaciones}
                                  </p>
                                )}

                                {/* CTOs afectadas */}
                                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                                    CTO afectadas ({repair.ctos_count}):
                                  </span>
                                  {repair.ctos_count > 0 ? (
                                    repair.cto_numbers.map((ctoNum) => (
                                      <span
                                        key={ctoNum}
                                        className="font-mono text-[10px] font-semibold bg-white text-slate-800 border border-slate-300 px-1.5 py-0.2 rounded"
                                      >
                                        {ctoNum}
                                      </span>
                                    ))
                                  ) : (
                                    <span className="text-[11px] italic text-rose-700">
                                      Reparo de polígono sin CTO identificadas
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* PANEL DERECHO: Vista previa editable y copiado */}
              <div className="lg:col-span-5 flex flex-col border border-slate-200 rounded bg-slate-50/70 overflow-hidden">
                <div className="bg-slate-100 border-b border-slate-200 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    3. Vista previa editable del correo
                  </span>
                  {isManuallyEdited && selectedRepairs.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRestoreGenerated}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                      title="Volver al texto generado automáticamente"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Restablecer</span>
                    </button>
                  )}
                </div>

                {selectedRepairs.length === 0 ? (
                  <div className="flex-1 p-8 flex flex-col items-center justify-center text-center text-xs text-slate-500 space-y-2">
                    <Mail className="h-8 w-8 text-slate-300" />
                    <p className="font-semibold text-slate-700">
                      Seleccione uno o varios reparos del listado
                    </p>
                    <p className="text-[11px] max-w-xs">
                      El asunto y cuerpo del correo consolidado se generarán automáticamente aquí para que pueda revisarlos, editarlos y copiarlos.
                    </p>
                  </div>
                ) : (
                  <div className="p-3 flex-1 flex flex-col space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                          Asunto
                        </label>
                        <button
                          type="button"
                          onClick={() => handleCopy('subject')}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-blue-700 cursor-pointer"
                        >
                          {copiedTarget === 'subject' ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              <span className="text-emerald-700">Asunto copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copiar asunto</span>
                            </>
                          )}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={subject}
                        onChange={(e) => {
                          setSubject(e.target.value);
                          setIsManuallyEdited(true);
                        }}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs font-semibold text-slate-900 bg-white focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                    <div className="flex-1 flex flex-col">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                          Cuerpo del correo
                        </label>
                        <button
                          type="button"
                          onClick={() => handleCopy('body')}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-blue-700 cursor-pointer"
                        >
                          {copiedTarget === 'body' ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              <span className="text-emerald-700">Cuerpo copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copiar cuerpo</span>
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        value={body}
                        onChange={(e) => {
                          setBody(e.target.value);
                          setIsManuallyEdited(true);
                        }}
                        rows={15}
                        className="w-full flex-1 min-h-[280px] p-2.5 border border-slate-300 rounded text-xs font-sans text-slate-900 bg-white leading-relaxed focus:ring-1 focus:ring-blue-500 resize-y"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => handleCopy('body')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors cursor-pointer"
                      >
                        {copiedTarget === 'body' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedTarget === 'body' ? 'Cuerpo copiado' : 'Copiar cuerpo'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopy('full')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded shadow-xs transition-colors cursor-pointer"
                      >
                        {copiedTarget === 'full' ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {copiedTarget === 'full'
                            ? '¡Correo completo copiado!'
                            : 'Copiar correo completo'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          <span className="text-[11px] text-slate-500">
            Solo generación y vista previa editable — el sistema no envía correos automáticamente ni modifica los reparos.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 bg-white border border-slate-300 rounded transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
