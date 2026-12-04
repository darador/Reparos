'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { RepairType } from '@/lib/types/database';
import {
  classifyRepairStatusBucket,
  evaluateMop2ActivityReadiness,
  getMop2ActionTypeMeta,
  MOP2_FIXED_RESPONSIBLES,
  MOP2_OTHER_RESPONSIBLE_VALUE,
  MOP2_VERIFY_CLOSURE_EXPLANATION
} from '@/lib/mop2/rules';
import { Mop2BoardCto, Mop2ExistingRepairCandidate, Mop2LinkedRepair, Mop2RepairActionEvent } from '@/lib/mop2/types';
import { mop2Service } from '@/lib/mop2/service';
import { StatusBadge } from '@/components/shared/Badges';
import { formatDateTime } from '@/lib/utils';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  ExternalLink,
  History,
  Layers,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Unlink,
  User,
  Wrench,
  X
} from 'lucide-react';

interface Mop2CtoRepairsModalProps {
  cto: Mop2BoardCto | null;
  isOpen: boolean;
  onClose: () => void;
  canEdit: boolean;
  repairTypes: RepairType[];
  onDataChanged: () => void;
}

type ModalTab = 'list' | 'create' | 'link';

export function Mop2CtoRepairsModal({
  cto,
  isOpen,
  onClose,
  canEdit,
  repairTypes,
  onDataChanged
}: Mop2CtoRepairsModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('list');
  const [repairs, setRepairs] = useState<Mop2LinkedRepair[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [createdRepairId, setCreatedRepairId] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState<boolean>(false);

  // Confirmación inline de desvinculación
  const [confirmUnlinkId, setConfirmUnlinkId] = useState<string | null>(null);
  const [isUnlinking, setIsUnlinking] = useState<boolean>(false);

  // Edición inline de observaciones de un reparo (sin modificar repairs.description)
  const [editingObsRepairId, setEditingObsRepairId] = useState<string | null>(null);
  const [editingObsText, setEditingObsText] = useState<string>('');
  const [isSavingRepairObs, setIsSavingRepairObs] = useState<boolean>(false);

  // Control de historial de acciones anteriores desplegado por reparo
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});

  // Formulario simplificado de creación individual
  const [selectedTypeId, setSelectedTypeId] = useState<string>('');
  const [responsibleChoice, setResponsibleChoice] = useState<string>('');
  const [customResponsibleName, setCustomResponsibleName] = useState<string>('');
  const [observation, setObservation] = useState<string>('');
  const [isCreating, setIsCreating] = useState<boolean>(false);

  // Búsqueda y vinculación de reparos existentes / históricos
  const [existingCandidates, setExistingCandidates] = useState<Mop2ExistingRepairCandidate[]>([]);
  const [isLoadingExisting, setIsLoadingExisting] = useState<boolean>(false);
  const [existingSearch, setExistingSearch] = useState<string>('');
  const [onlySameProject, setOnlySameProject] = useState<boolean>(true);
  const [linkingRepairId, setLinkingRepairId] = useState<string | null>(null);

  const loadCtoRepairs = async () => {
    if (!cto) return;
    setIsLoading(true);
    setErrorMsg(null);
    const res = await mop2Service.getRepairsForCto(cto.id);
    setRepairs(res.repairs);
    setMigrationPending(res.migrationPending);
    if (res.error) setErrorMsg(res.error);
    setIsLoading(false);
  };

  const loadExistingCandidates = async (searchVal: string, sameProj: boolean) => {
    if (!cto) return;
    setIsLoadingExisting(true);
    const res = await mop2Service.getExistingRepairsForLinking({
      ctoId: cto.id,
      sigest: cto.sigest,
      poligono: cto.poligono,
      search: searchVal,
      onlySameProject: sameProj
    });
    setExistingCandidates(res.repairs);
    if (res.migrationPending) setMigrationPending(true);
    setIsLoadingExisting(false);
  };

  useEffect(() => {
    if (!isOpen || !cto) return;
    setActiveTab('list');
    setErrorMsg(null);
    setSuccessMsg(null);
    setCreatedRepairId(null);
    setConfirmUnlinkId(null);
    setEditingObsRepairId(null);
    setEditingObsText('');
    setExpandedHistoryIds({});
    setSelectedTypeId('');
    setResponsibleChoice('');
    setCustomResponsibleName('');
    setObservation('');
    setExistingSearch('');
    setOnlySameProject(true);
    loadCtoRepairs();
  }, [isOpen, cto?.id]);

  useEffect(() => {
    if (!isOpen || !cto || activeTab !== 'link') return;
    const timer = setTimeout(() => {
      loadExistingCandidates(existingSearch, onlySameProject);
    }, 200);
    return () => clearTimeout(timer);
  }, [isOpen, cto?.id, activeTab, existingSearch, onlySameProject]);

  useEffect(() => {
    if (!isOpen || !cto) return;
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadCtoRepairs();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isOpen, cto?.id]);

  if (!isOpen || !cto) return null;

  let pendingCount = 0;
  let verificationCount = 0;
  let closedCount = 0;
  repairs.forEach((r) => {
    const bucket = classifyRepairStatusBucket(r.status_name, r.status_category);
    if (bucket === 'closed') closedCount += 1;
    else if (bucket === 'verification') verificationCount += 1;
    else pendingCount += 1;
  });

  const openCount = pendingCount + verificationCount;
  const liveReadiness = evaluateMop2ActivityReadiness({
    total: repairs.length,
    pending: pendingCount,
    verification: verificationCount,
    closed: closedCount
  });
  const showVerifyClosureBanner =
    (cto.isInstCompleted && cto.isCertCompleted && openCount > 0) ||
    (cto.needsClosureVerification && openCount > 0);

  const handleCreateIndividual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || isCreating) return;
    if (!selectedTypeId) {
      setErrorMsg('Seleccione un Tipo de Reparo del catálogo.');
      return;
    }
    if (!responsibleChoice) {
      setErrorMsg('Seleccione un Responsable del reparo.');
      return;
    }
    if (responsibleChoice === MOP2_OTHER_RESPONSIBLE_VALUE && !customResponsibleName.trim()) {
      setErrorMsg('Ingrese el nombre del responsable personalizado.');
      return;
    }
    if (!observation.trim()) {
      setErrorMsg('La descripción del problema es obligatoria.');
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    setIsCreating(true);

    const res = await mop2Service.createRepairWithCtoLinks({
      ctoIds: [cto.id],
      repairTypeId: selectedTypeId,
      observation: observation.trim(),
      linkType: 'individual',
      responsibleChoice,
      customResponsibleName:
        responsibleChoice === MOP2_OTHER_RESPONSIBLE_VALUE ? customResponsibleName.trim() : undefined
    });

    setIsCreating(false);

    if (!res.success) {
      setErrorMsg(res.error || 'No se pudo crear el reparo.');
      if (res.migrationPending) setMigrationPending(true);
      return;
    }

    setSelectedTypeId('');
    setResponsibleChoice('');
    setCustomResponsibleName('');
    setObservation('');
    setCreatedRepairId(res.repairId || null);
    setSuccessMsg(
      `Reparo #${(res.repairId || '').slice(0, 8)} creado, asignado a ${res.responsibleName || 'responsable'} y vinculado a la CTO ${cto.cto}.`
    );
    setActiveTab('list');
    await loadCtoRepairs();
    onDataChanged();
  };

  const handleSaveRepairObs = async (repairId: string) => {
    if (!canEdit || isSavingRepairObs) return;
    setIsSavingRepairObs(true);
    setErrorMsg(null);
    const res = await mop2Service.updateRepairObservaciones(repairId, editingObsText);
    setIsSavingRepairObs(false);

    if (!res.success) {
      setErrorMsg(res.error || 'No se pudo guardar la observación del reparo.');
      return;
    }

    setEditingObsRepairId(null);
    setEditingObsText('');
    setSuccessMsg('Observaciones del reparo actualizadas sin modificar la descripción original.');
    setCreatedRepairId(repairId);
    await loadCtoRepairs();
  };

  const handleLinkExisting = async (repairId: string) => {
    if (!canEdit || linkingRepairId) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setLinkingRepairId(repairId);

    const res = await mop2Service.linkExistingRepairToCtos({
      repairId,
      ctoIds: [cto.id],
      linkType: 'manual'
    });

    setLinkingRepairId(null);

    if (!res.success) {
      setErrorMsg(res.error || 'No se pudo vincular el reparo seleccionado.');
      return;
    }

    setCreatedRepairId(repairId);
    setSuccessMsg(`Reparo #${repairId.slice(0, 8)} vinculado explícitamente a la CTO ${cto.cto}.`);
    await Promise.all([
      loadCtoRepairs(),
      loadExistingCandidates(existingSearch, onlySameProject)
    ]);
    onDataChanged();
  };

  const toggleHistoryExpanded = (repairId: string) => {
    setExpandedHistoryIds((prev) => ({
      ...prev,
      [repairId]: !prev[repairId]
    }));
  };

  const renderActionResponsible = (ev: Mop2RepairActionEvent) => {
    const prev = ev.previous_responsible_name;
    const next = ev.new_responsible_name;
    if (prev && next && prev !== next) {
      return (
        <span className="inline-flex items-center gap-1 text-slate-700">
          <User className="h-3 w-3 text-slate-400 shrink-0" />
          <span className="text-slate-500">Responsable:</span>
          <span className="text-slate-500 line-through">{prev}</span>
          <ArrowRight className="h-2.5 w-2.5 text-slate-400 shrink-0" />
          <strong className="text-slate-900">{next}</strong>
        </span>
      );
    }
    const single = next || prev;
    if (!single) return null;
    return (
      <span className="inline-flex items-center gap-1 text-slate-700">
        <User className="h-3 w-3 text-slate-400 shrink-0" />
        <span className="text-slate-500">Responsable:</span>
        <strong className="text-slate-900">{single}</strong>
      </span>
    );
  };

  const handleUnlink = async (repairId: string) => {
    if (!canEdit || isUnlinking) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsUnlinking(true);

    const res = await mop2Service.unlinkRepairFromCto(repairId, cto.id);
    setIsUnlinking(false);
    setConfirmUnlinkId(null);

    if (!res.success) {
      setErrorMsg(res.error || 'No se pudo desvincular la CTO.');
      return;
    }

    setCreatedRepairId(null);
    setSuccessMsg(
      `CTO ${cto.cto} desvinculada del reparo #${repairId.slice(0, 8)}. El reparo original se conserva intacto en Reparos.`
    );
    await loadCtoRepairs();
    onDataChanged();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-slate-300 shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header oscuro consistente con Reparos */}
        <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-blue-600 p-1.5 rounded shrink-0">
              <Wrench className="h-4 w-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold tracking-tight">Reparos de CTO {cto.cto}</h2>
                <span className="text-[11px] font-mono bg-slate-800 border border-slate-700 px-2 py-0.5 rounded text-blue-300">
                  SIGEST {cto.sigest} / Polígono {cto.poligono}
                </span>
                {showVerifyClosureBanner && (
                  <span className="inline-flex items-center gap-1 bg-amber-500 text-white text-[10px] font-extrabold px-2 py-0.5 rounded uppercase">
                    <AlertTriangle className="h-3 w-3" />
                    <span>VERIFICAR CIERRE</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                Central: {cto.central || '-'} · Pelo: {cto.pelo || '-'} · Responsable CTO:{' '}
                {cto.responsable_cto || 'Sin asignar'}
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

        {/* Franja de actividades secuenciales de la CTO */}
        <div className="bg-slate-50 border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              <span className="text-slate-500">Instalación TOA:</span>{' '}
              <strong className={cto.isInstCompleted ? 'text-emerald-700' : 'text-slate-800'}>
                {cto.instalacion_toa || '-'}
              </strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              <span className="text-slate-500">Certificación TOA:</span>{' '}
              <strong className={cto.isCertCompleted ? 'text-emerald-700' : 'text-slate-800'}>
                {cto.certificacion_toa || '-'}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            <span className="bg-white border border-slate-300 px-2 py-0.5 rounded text-slate-700 font-bold">
              Total: {repairs.length}
            </span>
            <span className="bg-amber-50 border border-amber-300 px-2 py-0.5 rounded text-amber-900 font-bold">
              Pendientes: {pendingCount}
            </span>
            <span className="bg-blue-50 border border-blue-300 px-2 py-0.5 rounded text-blue-900 font-bold">
              Verif. Resuelto: {verificationCount}
            </span>
            <span className="bg-slate-100 border border-slate-300 px-2 py-0.5 rounded text-slate-700 font-bold">
              Finalizados: {closedCount}
            </span>
          </div>
        </div>

        {/* Estado consolidado en tiempo real con la misma nomenclatura de Reparos */}
        {!isLoading && (
          <div
            className={`border-b px-4 py-2 text-xs flex items-center justify-between gap-2 shrink-0 ${
              liveReadiness === 'blocked'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : liveReadiness === 'enabled'
                ? 'bg-blue-50 border-blue-200 text-blue-950'
                : 'bg-slate-50/70 border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-2 flex-wrap">
              {liveReadiness === 'blocked' ? (
                <>
                  <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold uppercase">
                    PENDIENTE
                  </span>
                  <span>
                    Tiene <strong>{pendingCount}</strong> reparo(s) en estado <strong>PENDIENTE</strong>. Mientras exista al menos un reparo pendiente, prevalece <strong>PENDIENTE</strong>.
                  </span>
                </>
              ) : liveReadiness === 'enabled' ? (
                <>
                  <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-100 text-blue-900 border border-blue-300 text-[10px] font-bold uppercase">
                    VERIFICACIÓN RESUELTO
                  </span>
                  <span>
                    Todos los reparos asociados están en <strong>VERIFICACIÓN RESUELTO</strong> o <strong>FINALIZADO</strong>. Puede retomar instalación y/o certificación (estas actividades continúan siendo independientes).
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300 text-[10px] font-semibold uppercase">
                    DISPONIBLE
                  </span>
                  <span>
                    Sin reparos asociados. Disponible según el estado de sus actividades de instalación y certificación.
                  </span>
                </>
              )}
            </div>
          </div>
        )}

        {/* Alerta contextual VERIFICAR CIERRE */}
        {showVerifyClosureBanner && (
          <div className="bg-amber-50 border-b border-amber-300 px-4 py-2.5 text-xs text-amber-950 flex items-start gap-2.5 shrink-0">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-extrabold uppercase tracking-wide text-[11px] text-amber-900">
                VERIFICAR CIERRE — {MOP2_VERIFY_CLOSURE_EXPLANATION}
              </p>
              <p className="text-[11px] text-amber-800">
                Esta alerta operativa no cierra automáticamente el reparo. Verifique en terreno y gestione su finalización desde el circuito habitual del módulo <strong>Reparos</strong>.
              </p>
            </div>
          </div>
        )}

        {/* Pestañas internas del modal */}
        <div className="flex items-center gap-1 px-4 pt-2 border-b border-slate-200 bg-white shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('list');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'list'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>Reparos Asociados ({repairs.length})</span>
          </button>

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('create');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'create'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Crear Reparo Individual</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('link');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'link'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Vincular Reparo Existente</span>
              </button>
            </>
          )}
        </div>

        {/* Cuerpo con scroll */}
        <div className="p-4 overflow-y-auto flex-1 space-y-3">
          {migrationPending && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 p-3 rounded text-xs flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Migración SQL pendiente en Supabase</p>
                <p className="mt-0.5">
                  Ejecute <code className="font-mono bg-amber-100 px-1 rounded">supabase/migration_add_mop2_repair_links.sql</code> en el SQL Editor de Supabase.
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="bg-red-50 border border-red-200 text-red-800 px-3 py-2 rounded text-xs font-medium flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-3 py-2 rounded text-xs font-medium flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{successMsg}</span>
              </div>
              {createdRepairId && (
                <Link
                  href={`/reparos/${createdRepairId}`}
                  className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:underline shrink-0"
                >
                  <span>Ver en Reparos</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
              )}
            </div>
          )}

          {/* TAB 1: LISTADO DE REPAROS ASOCIADOS */}
          {activeTab === 'list' && (
            <div className="space-y-2.5">
              {cto.observacion && (
                <div className="bg-slate-50 border border-slate-200 rounded px-3 py-2 text-xs text-slate-700 flex items-start gap-2">
                  <MessageSquare className="h-3.5 w-3.5 text-slate-500 mt-0.5 shrink-0" />
                  <div>
                    <span className="font-bold text-slate-800">Observación de la CTO:</span>{' '}
                    <span>{cto.observacion}</span>
                  </div>
                </div>
              )}

              {isLoading ? (
                <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  <span>Consultando reparos vinculados desde el módulo Reparos...</span>
                </div>
              ) : repairs.length === 0 ? (
                <div className="bg-slate-50 border border-slate-200 rounded p-6 text-center space-y-2">
                  <Wrench className="h-7 w-7 text-slate-400 mx-auto" />
                  <p className="text-xs font-semibold text-slate-700">
                    Esta CTO no tiene reparos vinculados actualmente
                  </p>
                  <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                    Los reparos históricos no se asocian automáticamente. Si existe un problema que impide la instalación, puede crear un nuevo reparo individual o vincular uno existente.
                  </p>
                  {canEdit && (
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('create')}
                        className="inline-flex items-center gap-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded shadow-xs cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Crear Reparo Individual</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('link')}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 px-3 py-1.5 rounded border border-slate-300 cursor-pointer"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Vincular Existente</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                repairs.map((r) => {
                  const isMassive = r.link_type === 'masiva' || r.linked_ctos_count > 1;
                  const isConfirmingUnlink = confirmUnlinkId === r.repair_id;
                  const isEditingThisObs = editingObsRepairId === r.repair_id;
                  const latestAction = r.latest_action || null;
                  const actionHistory = r.action_history || [];
                  const previousActions = latestAction
                    ? actionHistory.filter((ev) => ev.id !== latestAction.id)
                    : actionHistory;
                  const isHistoryExpanded = !!expandedHistoryIds[r.repair_id];
                  const latestActionMeta = latestAction
                    ? getMop2ActionTypeMeta(latestAction.event_type, latestAction.verification_result)
                    : null;

                  return (
                    <div
                      key={r.link_id}
                      className="border border-slate-200 rounded-md p-3 bg-white hover:border-slate-300 transition-colors space-y-2.5 shadow-2xs"
                    >
                      {/* Fila superior: ID, Tipo, Estado real, Badge Individual/Masivo */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="bg-slate-900 text-white font-mono font-bold text-[11px] px-2 py-0.5 rounded">
                            REPARO #{r.repair_id.slice(0, 8)}
                          </span>
                          <span className="font-bold text-xs text-slate-900 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                            {r.repair_type_name}
                          </span>
                          <StatusBadge name={r.status_name} category={r.status_category} />
                          {isMassive ? (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 px-1.5 py-0.5 rounded"
                              title="Reparo masivo compartido entre múltiples CTOs"
                            >
                              <Layers className="h-3 w-3 text-blue-600" />
                              <span>Masivo ({r.linked_ctos_count} CTOs)</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 px-1.5 py-0.5 rounded">
                              {r.link_type === 'manual' ? 'Vinculado manualmente' : 'Individual'}
                            </span>
                          )}
                        </div>

                        <Link
                          href={`/reparos/${r.repair_id}`}
                          className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded transition-colors"
                          title="Abrir la ficha original del reparo en el módulo Reparos"
                        >
                          <span>Ver en Reparos</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>

                      {/* Descripción original del problema */}
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Descripción del problema
                        </span>
                        <p className="text-xs text-slate-900 bg-slate-50 border border-slate-200/80 rounded p-2 whitespace-pre-wrap leading-relaxed font-medium">
                          {r.description}
                        </p>
                      </div>

                      {/* ÚLTIMA ACCIÓN REGISTRADA (consultada en tiempo real desde public.repair_events) */}
                      <div
                        className={`rounded border p-2.5 space-y-2 ${
                          latestActionMeta
                            ? latestActionMeta.boxClass
                            : 'bg-slate-50/50 border-slate-200/80'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                              <History className="h-3 w-3 text-blue-600 shrink-0" />
                              <span>ÚLTIMA ACCIÓN REGISTRADA</span>
                            </span>
                            {latestActionMeta && (
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wide ${latestActionMeta.badgeClass}`}
                              >
                                {latestActionMeta.label}
                              </span>
                            )}
                          </div>

                          {latestAction && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-600">
                              <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                              <span>{formatDateTime(latestAction.created_at)}</span>
                            </span>
                          )}
                        </div>

                        {latestAction ? (
                          <>
                            <div className="bg-white/95 border border-slate-200/80 rounded p-2">
                              {latestAction.notes && latestAction.notes.trim() ? (
                                <p className="text-xs text-slate-900 whitespace-pre-wrap leading-relaxed font-medium">
                                  {latestAction.notes}
                                </p>
                              ) : (
                                <p className="text-xs text-slate-400 italic">
                                  Sin detalle adicional ingresado en esta acción.
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-600">
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                {renderActionResponsible(latestAction)}
                                {latestAction.created_by && (
                                  <span>
                                    Registrado por:{' '}
                                    <strong className="text-slate-800">{latestAction.created_by}</strong>
                                  </span>
                                )}
                              </div>

                              {previousActions.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => toggleHistoryExpanded(r.repair_id)}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                                >
                                  {isHistoryExpanded ? (
                                    <>
                                      <ChevronUp className="h-3.5 w-3.5" />
                                      <span>Ocultar historial anterior</span>
                                    </>
                                  ) : (
                                    <>
                                      <ChevronDown className="h-3.5 w-3.5" />
                                      <span>
                                        Ver acciones anteriores ({previousActions.length})
                                      </span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-slate-400 italic">
                              Sin acciones registradas aún en el historial de Reparos.
                            </span>
                            {previousActions.length > 0 && (
                              <button
                                type="button"
                                onClick={() => toggleHistoryExpanded(r.repair_id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                              >
                                {isHistoryExpanded ? (
                                  <>
                                    <ChevronUp className="h-3.5 w-3.5" />
                                    <span>Ocultar historial</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3.5 w-3.5" />
                                    <span>Ver historial ({previousActions.length})</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        )}

                        {/* Historial desplegable de acciones anteriores */}
                        {isHistoryExpanded && previousActions.length > 0 && (
                          <div className="pt-2 mt-1 border-t border-slate-200/80 space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                              Acciones anteriores registradas ({previousActions.length})
                            </span>
                            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                              {previousActions.map((ev) => {
                                const evMeta = getMop2ActionTypeMeta(ev.event_type, ev.verification_result);
                                return (
                                  <div
                                    key={ev.id}
                                    className="bg-white border border-slate-200 rounded p-2 space-y-1 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                      <span
                                        className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wide ${evMeta.badgeClass}`}
                                      >
                                        {evMeta.label}
                                      </span>
                                      <span className="text-[10px] font-mono text-slate-500">
                                        {formatDateTime(ev.created_at)}
                                      </span>
                                    </div>
                                    {ev.notes && ev.notes.trim() && (
                                      <p className="text-[11px] text-slate-800 whitespace-pre-wrap leading-relaxed">
                                        {ev.notes}
                                      </p>
                                    )}
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
                                      {renderActionResponsible(ev)}
                                      {ev.created_by && (
                                        <span>
                                          Registrado por:{' '}
                                          <strong className="text-slate-700">{ev.created_by}</strong>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Observaciones del reparo (independiente de la descripción original) */}
                      <div className="bg-slate-50/70 border border-slate-200/70 rounded p-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                            <MessageSquare className="h-3 w-3 text-slate-400" />
                            <span>Observaciones / Avances del reparo</span>
                          </span>
                          {canEdit && !isEditingThisObs && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingObsRepairId(r.repair_id);
                                setEditingObsText(r.observaciones || '');
                              }}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 hover:underline cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>{r.observaciones ? 'Editar observación' : 'Agregar observación'}</span>
                            </button>
                          )}
                        </div>

                        {isEditingThisObs ? (
                          <div className="space-y-1.5">
                            <textarea
                              rows={2}
                              value={editingObsText}
                              onChange={(e) => setEditingObsText(e.target.value)}
                              placeholder="Aclaraciones o avances sobre la resolución (no modifica la descripción original)..."
                              className="w-full text-xs p-2 border border-blue-300 rounded bg-white focus:ring-1 focus:ring-blue-500"
                            />
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isSavingRepairObs}
                                onClick={() => {
                                  setEditingObsRepairId(null);
                                  setEditingObsText('');
                                }}
                                className="px-2 py-1 text-[11px] text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={isSavingRepairObs}
                                onClick={() => handleSaveRepairObs(r.repair_id)}
                                className="px-2.5 py-1 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer disabled:opacity-50"
                              >
                                {isSavingRepairObs ? 'Guardando...' : 'Guardar Observación'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p
                            className={`text-xs ${
                              r.observaciones ? 'text-slate-700 whitespace-pre-wrap' : 'text-slate-400 italic'
                            }`}
                          >
                            {r.observaciones || 'Sin observaciones adicionales registradas.'}
                          </p>
                        )}
                      </div>

                      {/* Si es un reparo masivo/compartido, mostrar CTOs afectadas */}
                      {r.linked_ctos_count > 1 && (
                        <div className="bg-blue-50/40 border border-blue-200/70 rounded p-2 space-y-1">
                          <span className="text-[10px] font-bold text-blue-900 uppercase tracking-wider flex items-center gap-1">
                            <Layers className="h-3 w-3 text-blue-600" />
                            <span>CTOs asociadas a este reparo masivo ({r.linked_ctos_count}):</span>
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {r.linked_ctos.map((lc) => (
                              <span
                                key={lc.id}
                                className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${
                                  lc.id === cto.id
                                    ? 'bg-blue-600 text-white border-blue-700 font-bold'
                                    : 'bg-white text-slate-700 border-slate-300'
                                }`}
                              >
                                {lc.cto}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Metadatos (Responsable asignado destacado + fechas + desvinculación) */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-500">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-slate-800">
                            <User className="h-3 w-3 text-blue-600" />
                            <span className="text-slate-500">Responsable:</span>{' '}
                            <strong>{r.responsible_name || 'Sin asignar'}</strong>
                          </span>
                          <span>
                            Creado: <strong className="font-mono text-slate-700">{formatDateTime(r.created_at)}</strong>
                          </span>
                          <span>
                            Vinculado por: <strong className="text-slate-700">{r.linked_by}</strong>
                          </span>
                        </div>

                        {canEdit && (
                          <div>
                            {isConfirmingUnlink ? (
                              <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 px-2 py-1 rounded">
                                <span className="text-[10px] font-semibold text-red-800">
                                  ¿Desvincular esta CTO? (No borra el reparo)
                                </span>
                                <button
                                  type="button"
                                  disabled={isUnlinking}
                                  onClick={() => handleUnlink(r.repair_id)}
                                  className="px-2 py-0.5 bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold rounded cursor-pointer disabled:opacity-50"
                                >
                                  {isUnlinking ? 'Quitando...' : 'Sí, desvincular'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isUnlinking}
                                  onClick={() => setConfirmUnlinkId(null)}
                                  className="px-1.5 py-0.5 bg-white hover:bg-slate-100 text-slate-700 text-[10px] rounded border border-slate-300 cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmUnlinkId(r.repair_id)}
                                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-red-700 hover:bg-red-50 px-2 py-0.5 rounded transition-colors cursor-pointer"
                                title="Quitar relación con esta CTO sin eliminar el reparo original"
                              >
                                <Unlink className="h-3 w-3" />
                                <span>Desvincular CTO</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 2: FORMULARIO DE CREACIÓN INDIVIDUAL CON RESPONSABLE OBLIGATORIO */}
          {activeTab === 'create' && canEdit && (
            <form onSubmit={handleCreateIndividual} className="space-y-4">
              {/* Datos automáticos de la CTO */}
              <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                  Datos completados automáticamente desde la CTO
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="bg-white border border-slate-200 rounded p-2">
                    <span className="text-[10px] text-slate-400 block uppercase">SIGEST</span>
                    <strong className="font-mono text-slate-900">{cto.sigest}</strong>
                  </div>
                  <div className="bg-white border border-slate-200 rounded p-2">
                    <span className="text-[10px] text-slate-400 block uppercase">Polígono</span>
                    <strong className="font-mono text-blue-700">{cto.poligono}</strong>
                  </div>
                  <div className="bg-white border border-slate-200 rounded p-2">
                    <span className="text-[10px] text-slate-400 block uppercase">CTO</span>
                    <strong className="font-mono text-slate-900">{cto.cto}</strong>
                  </div>
                  <div className="bg-white border border-slate-200 rounded p-2">
                    <span className="text-[10px] text-slate-400 block uppercase">Responsable CTO</span>
                    <strong className="text-slate-800 truncate block" title={cto.responsable_cto || 'Sin asignar'}>
                      {cto.responsable_cto || 'Sin asignar'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Tipo de reparo + Responsable del reparo (obligatorio, cerca de descripción) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tipo de Reparo <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    disabled={isCreating}
                    value={selectedTypeId}
                    onChange={(e) => setSelectedTypeId(e.target.value)}
                    className="w-full text-xs px-3 py-2 border border-slate-300 rounded bg-white text-slate-900 focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="">-- Seleccionar Tipo de Reparo --</option>
                    {repairTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Responsable del reparo <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    disabled={isCreating}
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

              {/* Campo obligatorio para "Otro responsable…" */}
              {responsibleChoice === MOP2_OTHER_RESPONSIBLE_VALUE && (
                <div className="bg-blue-50/50 border border-blue-200 rounded p-2.5">
                  <label className="block text-xs font-bold text-blue-900 mb-1">
                    Nombre del responsable <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isCreating}
                    value={customResponsibleName}
                    onChange={(e) => setCustomResponsibleName(e.target.value)}
                    placeholder="Ingrese el nombre del responsable a asignar..."
                    className="w-full text-xs px-3 py-2 border border-blue-300 rounded bg-white text-slate-900 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              )}

              {/* Descripción del problema (obligatoria -> repairs.description) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Descripción del problema <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={4}
                  disabled={isCreating}
                  value={observation}
                  onChange={(e) => setObservation(e.target.value)}
                  placeholder={`Describa el inconveniente que afecta la CTO ${cto.cto} (se guardará como descripción original del reparo)...`}
                  className="w-full text-xs p-2.5 border border-slate-300 rounded bg-white text-slate-900 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => setActiveTab('list')}
                  className="px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100 rounded border border-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded shadow-xs cursor-pointer"
                >
                  {isCreating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{isCreating ? 'Creando reparo...' : 'Crear y Vincular Reparo'}</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: VINCULAR REPARO EXISTENTE / HISTÓRICO */}
          {activeTab === 'link' && canEdit && (
            <div className="space-y-3">
              <div className="bg-slate-50 border border-slate-200 rounded p-2.5 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={existingSearch}
                      onChange={(e) => setExistingSearch(e.target.value)}
                      placeholder="Buscar reparo por descripción, tipo, ID, SIGEST o polígono..."
                      className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white focus:ring-1 focus:ring-blue-500"
                    />
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none shrink-0">
                    <input
                      type="checkbox"
                      checked={onlySameProject}
                      onChange={(e) => setOnlySameProject(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 h-3.5 w-3.5"
                    />
                    <span>
                      Solo SIGEST {cto.sigest} / Polígono {cto.poligono}
                    </span>
                  </label>
                </div>
                <p className="text-[11px] text-slate-500">
                  Operación explícita: seleccione un reparo existente o histórico del módulo Reparos para asociarlo a la CTO <strong>{cto.cto}</strong>.
                </p>
              </div>

              {isLoadingExisting ? (
                <div className="py-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  <span>Buscando reparos existentes...</span>
                </div>
              ) : existingCandidates.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded p-6 text-center text-xs text-slate-500 space-y-1.5">
                  <p className="font-semibold text-slate-700">
                    No se encontraron reparos para los criterios actuales
                  </p>
                  {onlySameProject && (
                    <button
                      type="button"
                      onClick={() => setOnlySameProject(false)}
                      className="text-blue-600 hover:underline font-semibold cursor-pointer"
                    >
                      Buscar en todos los SIGEST y Polígonos
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  {existingCandidates.map((cand) => {
                    const isLinkingThis = linkingRepairId === cand.id;
                    return (
                      <div
                        key={cand.id}
                        className="border border-slate-200 rounded p-2.5 bg-white hover:border-blue-300 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="bg-slate-800 text-white font-mono text-[10px] font-bold px-1.5 py-0.5 rounded">
                              #{cand.id.slice(0, 8)}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.2 rounded">
                              {cand.sigest} / {cand.poligono}
                            </span>
                            <span className="text-xs font-semibold text-slate-800">
                              {cand.repair_type_name}
                            </span>
                            <StatusBadge name={cand.status_name} category={cand.status_category} />
                            {cand.linked_ctos_count > 0 && (
                              <span className="text-[10px] font-mono bg-slate-100 border border-slate-200 text-slate-600 px-1.5 py-0.2 rounded">
                                {cand.linked_ctos_count} CTO(s)
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-700 line-clamp-2">{cand.description}</p>
                          <div className="text-[10px] text-slate-400 font-mono">
                            Creado: {formatDateTime(cand.created_at)}
                            {cand.responsible_name ? ` · Resp: ${cand.responsible_name}` : ''}
                          </div>
                        </div>

                        <div className="shrink-0">
                          {cand.already_linked_to_cto ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Ya vinculado</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(linkingRepairId)}
                              onClick={() => handleLinkExisting(cand.id)}
                              className="inline-flex items-center gap-1 text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white px-3 py-1.5 rounded shadow-2xs transition-colors cursor-pointer"
                            >
                              {isLinkingThis ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Link2 className="h-3.5 w-3.5" />
                              )}
                              <span>{isLinkingThis ? 'Vinculando...' : 'Vincular'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-4 py-2.5 flex items-center justify-between shrink-0 text-xs">
          <span className="text-[11px] text-slate-500">
            Los estados se consultan en tiempo real desde el módulo Reparos original.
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
