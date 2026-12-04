'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RepairType } from '@/lib/types/database';
import {
  formatMop2ResponsableName,
  MOP2_FIXED_RESPONSIBLES,
  MOP2_OTHER_RESPONSIBLE_VALUE
} from '@/lib/mop2/rules';
import { Mop2CtoWithCounts, Mop2PolygonOption } from '@/lib/mop2/types';
import { mop2Service } from '@/lib/mop2/service';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  ExternalLink,
  Layers,
  Loader2,
  Search,
  Square,
  User,
  Wrench,
  X
} from 'lucide-react';

interface Mop2BulkRepairModalProps {
  isOpen: boolean;
  onClose: () => void;
  repairTypes: RepairType[];
  onCreated: () => void;
}

export function Mop2BulkRepairModal({
  isOpen,
  onClose,
  repairTypes,
  onCreated
}: Mop2BulkRepairModalProps) {
  const [polygons, setPolygons] = useState<Mop2PolygonOption[]>([]);
  const [isLoadingPolygons, setIsLoadingPolygons] = useState<boolean>(false);
  const [polygonSearch, setPolygonSearch] = useState<string>('');
  const [selectedPolygonKey, setSelectedPolygonKey] = useState<string>('');

  const [polygonCtos, setPolygonCtos] = useState<Mop2CtoWithCounts[]>([]);
  const [isLoadingCtos, setIsLoadingCtos] = useState<boolean>(false);
  const [ctoSearch, setCtoSearch] = useState<string>('');
  const [selectedCtoIds, setSelectedCtoIds] = useState<string[]>([]);

  const [repairTypeId, setRepairTypeId] = useState<string>('');
  const [responsibleChoice, setResponsibleChoice] = useState<string>('');
  const [customResponsibleName, setCustomResponsibleName] = useState<string>('');
  const [observation, setObservation] = useState<string>('');

  // Paso de confirmación explícita
  const [isConfirmStep, setIsConfirmStep] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    repairId: string;
    linkedCount: number;
    sigest: string;
    poligono: string;
    typeName: string;
    responsibleName: string;
    ctoNumbers: string[];
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPolygonSearch('');
    setSelectedPolygonKey('');
    setPolygonCtos([]);
    setCtoSearch('');
    setSelectedCtoIds([]);
    setRepairTypeId('');
    setResponsibleChoice('');
    setCustomResponsibleName('');
    setObservation('');
    setIsConfirmStep(false);
    setIsSubmitting(false);
    setErrorMsg(null);
    setCreatedResult(null);

    setIsLoadingPolygons(true);
    mop2Service.getActivePolygons().then((list) => {
      setPolygons(list);
      setIsLoadingPolygons(false);
    });
  }, [isOpen]);

  const selectedPolygon = useMemo(
    () => polygons.find((p) => p.key === selectedPolygonKey) || null,
    [polygons, selectedPolygonKey]
  );

  useEffect(() => {
    if (!selectedPolygon) {
      setPolygonCtos([]);
      setSelectedCtoIds([]);
      return;
    }

    setIsLoadingCtos(true);
    setErrorMsg(null);
    setIsConfirmStep(false);
    mop2Service.getActiveCtosByPolygon(selectedPolygon.sigest, selectedPolygon.poligono).then((list) => {
      setPolygonCtos(list);
      setSelectedCtoIds(list.map((c) => c.id));
      setIsLoadingCtos(false);
    });
  }, [selectedPolygonKey]);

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

  const filteredCtos = useMemo(() => {
    const q = ctoSearch.trim().toLowerCase();
    if (!q) return polygonCtos;
    return polygonCtos.filter(
      (c) =>
        c.cto.toLowerCase().includes(q) ||
        (c.pelo || '').toLowerCase().includes(q) ||
        (c.responsable_cto || '').toLowerCase().includes(q) ||
        formatMop2ResponsableName(c.responsable_cto).toLowerCase().includes(q)
    );
  }, [polygonCtos, ctoSearch]);

  if (!isOpen) return null;

  const toggleCto = (id: string) => {
    setSelectedCtoIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllVisible = () => {
    const visibleIds = filteredCtos.map((c) => c.id);
    setSelectedCtoIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
  };

  const deselectAllVisible = () => {
    const visibleSet = new Set(filteredCtos.map((c) => c.id));
    setSelectedCtoIds((prev) => prev.filter((id) => !visibleSet.has(id)));
  };

  const selectedCtoObjects = polygonCtos.filter((c) => selectedCtoIds.includes(c.id));
  const selectedTypeObj = repairTypes.find((t) => t.id === repairTypeId);
  const resolvedResponsibleLabel =
    responsibleChoice === MOP2_OTHER_RESPONSIBLE_VALUE
      ? customResponsibleName.trim()
      : responsibleChoice;

  const handleGoToConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!selectedPolygon) {
      setErrorMsg('Debe seleccionar un SIGEST y Polígono.');
      return;
    }
    if (selectedCtoIds.length === 0) {
      setErrorMsg('Debe seleccionar al menos una CTO afectada.');
      return;
    }
    if (!repairTypeId) {
      setErrorMsg('Debe seleccionar el Tipo de Reparo.');
      return;
    }
    if (!responsibleChoice) {
      setErrorMsg('Debe seleccionar un Responsable del reparo.');
      return;
    }
    if (responsibleChoice === MOP2_OTHER_RESPONSIBLE_VALUE && !customResponsibleName.trim()) {
      setErrorMsg('Debe ingresar el nombre del responsable personalizado.');
      return;
    }
    if (!observation.trim()) {
      setErrorMsg('Debe ingresar la descripción única para el reparo.');
      return;
    }
    setIsConfirmStep(true);
  };

  const handleConfirmMassiveCreation = async () => {
    if (isSubmitting || !selectedPolygon || selectedCtoIds.length === 0) return;
    setIsSubmitting(true);
    setErrorMsg(null);

    const res = await mop2Service.createRepairWithCtoLinks({
      ctoIds: selectedCtoIds,
      repairTypeId,
      observation: observation.trim(),
      linkType: selectedCtoIds.length === 1 ? 'individual' : 'masiva',
      responsibleChoice,
      customResponsibleName:
        responsibleChoice === MOP2_OTHER_RESPONSIBLE_VALUE ? customResponsibleName.trim() : undefined
    });

    setIsSubmitting(false);

    if (!res.success || !res.repairId) {
      setErrorMsg(res.error || 'Ocurrió un error al crear el reparo masivo.');
      setIsConfirmStep(false);
      return;
    }

    setCreatedResult({
      repairId: res.repairId,
      linkedCount: res.linkedCount || selectedCtoIds.length,
      sigest: selectedPolygon.sigest,
      poligono: selectedPolygon.poligono,
      typeName: selectedTypeObj?.name || 'Reparo',
      responsibleName: res.responsibleName || resolvedResponsibleLabel,
      ctoNumbers: selectedCtoObjects.map((c) => c.cto)
    });
    onCreated();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-slate-300 shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="bg-amber-500 p-1.5 rounded">
              <Layers className="h-4 w-4 text-slate-950" />
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight">
                Crear Reparo Masivo — Múltiples CTOs
              </h2>
              <p className="text-[11px] text-slate-400">
                Genera un único reparo con un responsable común en el módulo Reparos y lo vincula transaccionalmente a todas las CTOs afectadas.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Contenido */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {errorMsg && (
            <div className="bg-red-50 border border-red-200 text-red-800 px-3 py-2 rounded text-xs font-medium flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* ESTADO DE ÉXITO FINAL */}
          {createdResult ? (
            <div className="bg-emerald-50 border border-emerald-300 rounded-md p-5 space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-emerald-950">
                    Reparo #{createdResult.repairId.slice(0, 8)} — {createdResult.typeName} creado con éxito
                  </h3>
                  <p className="text-xs text-emerald-800">
                    Se creó <strong>1 único reparo</strong> en el módulo <strong>Reparos</strong> para{' '}
                    <span className="font-mono font-bold">
                      SIGEST {createdResult.sigest} / Polígono {createdResult.poligono}
                    </span>
                    , asignado a <strong>{createdResult.responsibleName}</strong> y vinculado a{' '}
                    <strong>{createdResult.linkedCount} CTO(s)</strong>.
                  </p>
                </div>
              </div>

              <div className="bg-white border border-emerald-200 rounded p-3 space-y-1.5">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block">
                  CTOs relacionadas ({createdResult.ctoNumbers.length}):
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                  {createdResult.ctoNumbers.map((num) => (
                    <span
                      key={num}
                      className="font-mono text-xs font-bold bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-slate-800"
                    >
                      {num}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <Link
                  href={`/reparos/${createdResult.repairId}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded shadow-xs"
                >
                  <span>Abrir Ficha en Reparos</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded cursor-pointer"
                >
                  Volver a Pendiente MOP 2.0
                </button>
              </div>
            </div>
          ) : isConfirmStep && selectedPolygon ? (
            /* PANTALLA DE CONFIRMACIÓN EXPLÍCITA */
            <div className="space-y-4">
              <div className="bg-amber-50 border border-amber-300 rounded-md p-3.5 text-xs text-amber-950 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 text-amber-600" />
                  <span>Confirmación de Operación Masiva Transaccional</span>
                </p>
                <p className="text-[11px] text-amber-900">
                  Verifique los datos antes de confirmar. Se generará <strong>un único reparo</strong> en el módulo Reparos (estado <strong>PENDIENTE</strong>), asignado a <strong>{resolvedResponsibleLabel}</strong> y relacionado con las <strong>{selectedCtoIds.length} CTO(s)</strong> indicadas.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Proyecto</span>
                  <strong className="font-mono text-slate-900">
                    SIGEST {selectedPolygon.sigest} / Polígono {selectedPolygon.poligono}
                  </strong>
                  {selectedPolygon.central && (
                    <span className="block text-[11px] text-slate-500 mt-0.5">{selectedPolygon.central}</span>
                  )}
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Tipo de Reparo</span>
                  <strong className="text-slate-900">{selectedTypeObj?.name || '-'}</strong>
                </div>

                <div className="bg-blue-50/70 border border-blue-200 rounded p-2.5">
                  <span className="text-[10px] text-blue-700 uppercase font-bold flex items-center gap-1">
                    <User className="h-3 w-3" />
                    <span>Responsable del reparo</span>
                  </span>
                  <strong className="text-slate-900 mt-0.5 block">{resolvedResponsibleLabel}</strong>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">CTOs afectadas</span>
                  <strong className="font-mono text-blue-700 text-sm">
                    {selectedCtoIds.length} de {polygonCtos.length} vigentes
                  </strong>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-bold text-slate-600 uppercase">Descripción única del reparo:</span>
                <div className="bg-blue-50/50 border border-blue-200 rounded p-2.5 text-xs text-slate-900 whitespace-pre-wrap">
                  {observation.trim()}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-slate-600 uppercase">
                  Listado de CTOs seleccionadas ({selectedCtoObjects.length}):
                </span>
                <div className="bg-slate-50 border border-slate-200 rounded p-2.5 flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                  {selectedCtoObjects.map((c) => (
                    <span
                      key={c.id}
                      className="font-mono text-[11px] font-bold bg-white border border-slate-300 px-2 py-0.5 rounded text-slate-800"
                    >
                      {c.cto}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setIsConfirmStep(false)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded border border-slate-300 cursor-pointer"
                >
                  ← Volver y Editar Selección
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleConfirmMassiveCreation}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded shadow-sm cursor-pointer"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Wrench className="h-4 w-4" />
                  )}
                  <span>
                    {isSubmitting
                      ? 'Registrando reparo masivo...'
                      : `Confirmar y Crear Reparo (${selectedCtoIds.length} CTOs)`}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            /* FORMULARIO DE SELECCIÓN MASIVA */
            <form onSubmit={handleGoToConfirm} className="space-y-4">
              {/* Paso 1: Seleccionar SIGEST y Polígono */}
              <div className="border border-slate-200 rounded-md p-3 bg-slate-50/70 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800">
                    1. Seleccione SIGEST y Polígono <span className="text-red-500">*</span>
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {polygons.length} polígonos con CTOs vigentes
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={polygonSearch}
                      onChange={(e) => setPolygonSearch(e.target.value)}
                      placeholder="Filtrar por SIGEST, Polígono o Central..."
                      className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white focus:ring-1 focus:ring-blue-500"
                    />
                  </div>

                  <select
                    required
                    disabled={isLoadingPolygons}
                    value={selectedPolygonKey}
                    onChange={(e) => setSelectedPolygonKey(e.target.value)}
                    className="w-full py-1.5 px-2.5 border border-slate-300 rounded text-xs bg-white font-mono text-slate-900 focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="">
                      {isLoadingPolygons
                        ? 'Cargando polígonos vigentes...'
                        : `-- Seleccionar SIGEST / Polígono (${filteredPolygons.length}) --`}
                    </option>
                    {filteredPolygons.map((p) => (
                      <option key={p.key} value={p.key}>
                        SIGEST {p.sigest} | Polígono {p.poligono} {p.central ? `(${p.central})` : ''} — {p.ctosCount} CTOs
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Paso 2: Selección de CTOs vigentes del Polígono */}
              {selectedPolygon && (
                <div className="border border-slate-200 rounded-md p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        2. Seleccione las CTOs afectadas
                      </span>
                      <span className="text-[11px] font-mono font-bold bg-blue-100 text-blue-900 px-2 py-0.5 rounded">
                        {selectedCtoIds.length} / {polygonCtos.length} seleccionadas
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={selectAllVisible}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-1 rounded border border-slate-300 cursor-pointer"
                      >
                        <CheckSquare className="h-3 w-3 text-blue-600" />
                        <span>Seleccionar todas</span>
                      </button>
                      <button
                        type="button"
                        onClick={deselectAllVisible}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-600 px-2 py-1 rounded border border-slate-300 cursor-pointer"
                      >
                        <Square className="h-3 w-3 text-slate-400" />
                        <span>Desmarcar todas</span>
                      </button>
                    </div>
                  </div>

                  {polygonCtos.length > 6 && (
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={ctoSearch}
                        onChange={(e) => setCtoSearch(e.target.value)}
                        placeholder="Filtrar CTOs dentro de este polígono por número, pelo o responsable..."
                        className="w-full pl-8 pr-2.5 py-1 border border-slate-300 rounded text-xs bg-white"
                      />
                    </div>
                  )}

                  {isLoadingCtos ? (
                    <div className="py-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                      <span>Cargando CTOs vigentes del polígono...</span>
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto border border-slate-200 rounded divide-y divide-slate-100">
                      {filteredCtos.map((c) => {
                        const checked = selectedCtoIds.includes(c.id);
                        const openRep = c.repairCounts?.open || 0;
                        return (
                          <label
                            key={c.id}
                            className={`flex items-center justify-between gap-2 px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                              checked ? 'bg-blue-50/60 hover:bg-blue-50' : 'bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCto(c.id)}
                                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-3.5 w-3.5 shrink-0"
                              />
                              <span className="font-mono font-bold text-slate-900">{c.cto}</span>
                              <span className="text-[11px] text-slate-500 font-mono">
                                Pelo: {c.pelo || '-'}
                              </span>
                              <span className="text-[11px] text-slate-500 truncate hidden sm:inline">
                                · Inst: {c.instalacion_toa || '-'} · Cert: {c.certificacion_toa || '-'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {c.responsable_cto && (
                                <span
                                  className="text-[10px] bg-slate-100 border border-slate-200 px-1.5 py-0.2 rounded text-slate-700 hidden md:inline whitespace-nowrap"
                                  title={c.responsable_cto}
                                >
                                  {formatMop2ResponsableName(c.responsable_cto)}
                                </span>
                              )}
                              {openRep > 0 && (
                                <span className="text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 px-1.5 py-0.2 rounded font-mono">
                                  {openRep} rep. abierto(s)
                                </span>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Paso 3: Tipo de reparo + Responsable del reparo (obligatorio, junto a la descripción) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    3. Tipo de Reparo <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    value={repairTypeId}
                    onChange={(e) => setRepairTypeId(e.target.value)}
                    className="w-full text-xs px-3 py-2 border border-slate-300 rounded bg-white text-slate-900 focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="">-- Seleccionar Tipo --</option>
                    {repairTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    4. Responsable del reparo <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    value={responsibleChoice}
                    onChange={(e) => {
                      setResponsibleChoice(e.target.value);
                      if (e.target.value !== MOP2_OTHER_RESPONSIBLE_VALUE) {
                        setCustomResponsibleName('');
                      }
                    }}
                    className="w-full text-xs px-3 py-2 border border-slate-300 rounded bg-white text-slate-900 focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="">-- Seleccionar Responsable --</option>
                    {MOP2_FIXED_RESPONSIBLES.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    <option value={MOP2_OTHER_RESPONSIBLE_VALUE}>Otro responsable…</option>
                  </select>
                </div>
              </div>

              {responsibleChoice === MOP2_OTHER_RESPONSIBLE_VALUE && (
                <div className="bg-blue-50/50 border border-blue-200 rounded p-2.5">
                  <label className="block text-xs font-bold text-blue-900 mb-1">
                    Nombre del responsable <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={customResponsibleName}
                    onChange={(e) => setCustomResponsibleName(e.target.value)}
                    placeholder="Ingrese el nombre del responsable para todo el reparo masivo..."
                    className="w-full text-xs px-3 py-2 border border-blue-300 rounded bg-white text-slate-900 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              )}

              {/* Descripción única */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  5. Descripción Única del Problema <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={observation}
                  onChange={(e) => setObservation(e.target.value)}
                  placeholder="Ej.: HUB sin potencia en cámara 14, afecta todas las CTOs seleccionadas del polígono..."
                  className="w-full text-xs p-2 border border-slate-300 rounded bg-white text-slate-900 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100 rounded border border-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!selectedPolygon || selectedCtoIds.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded shadow-xs cursor-pointer"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Revisar y Confirmar ({selectedCtoIds.length} CTOs) →</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
