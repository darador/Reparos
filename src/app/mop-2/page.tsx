'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { MopReportModal } from '@/components/mop/MopReportModal';
import { Mop2BulkRepairModal } from '@/components/mop2/Mop2BulkRepairModal';
import { Mop2CtoRepairsModal } from '@/components/mop2/Mop2CtoRepairsModal';
import { Mop2Filters } from '@/components/mop2/Mop2Filters';
import { Mop2MetricStrip } from '@/components/mop2/Mop2MetricStrip';
import { Mop2ObrasEmailModal } from '@/components/mop2/Mop2ObrasEmailModal';
import { Mop2Table } from '@/components/mop2/Mop2Table';
import { LoadingState } from '@/components/shared/LoadingState';
import { AuthRole, getStoredAuthUser, resolveClientAuthUser } from '@/lib/auth';
import { normalizeObrasPolygonKey } from '@/lib/mop2/email';
import {
  formatMop2ResponsableName,
  MOP2_CERT_COMPLETO_CATEGORY,
  MOP2_TAB_CATEGORIES,
  MOP2_VERIFY_CLOSURE_EXPLANATION,
  Mop2TabCategoryId
} from '@/lib/mop2/rules';
import { mop2Service } from '@/lib/mop2/service';
import {
  Mop2BoardCto,
  Mop2CertCompletoRepairsFilter,
  Mop2MetricFilterKey,
  Mop2Metrics
} from '@/lib/mop2/types';
import { createClient as createBrowserClient } from '@/lib/supabase/client';
import { MopCto, RepairType } from '@/lib/types/database';
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  FileText,
  GitBranch,
  Layers,
  LogIn,
  Mail
} from 'lucide-react';

function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return '-';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '-';
    return (
      d.toLocaleDateString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }) + ' hs'
    );
  } catch {
    return '-';
  }
}

export default function PendienteMop2Page() {
  const [ctos, setCtos] = useState<Mop2BoardCto[]>([]);
  const [migrationPending, setMigrationPending] = useState<boolean>(false);
  const [totalRecords, setTotalRecords] = useState<number>(0);
  const [lastImportDate, setLastImportDate] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<Mop2Metrics>({
    total: 0,
    withOpenRepairs: 0,
    blockedByRepairs: 0,
    enabledAfterRepairs: 0,
    verifyClosure: 0,
    pendingInstallation: 0,
    pendingCertification: 0
  });
  const [filterOptions, setFilterOptions] = useState<{ responsables: string[]; centrales: string[] }>({
    responsables: [],
    centrales: []
  });
  const [repairTypes, setRepairTypes] = useState<RepairType[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authRole, setAuthRole] = useState<AuthRole | null>(null);
  const isAdmin = authRole === 'ADMIN';
  const canOperateMop2 = authRole === 'ADMIN' || authRole === 'OPERADOR_MOP';

  // Filtros (selección múltiple de pestañas + CERT COMPLETO con subfiltros)
  const [search, setSearch] = useState<string>('');
  const [selectedCategories, setSelectedCategories] = useState<Mop2TabCategoryId[]>([]);
  const [certCompletoRepairs, setCertCompletoRepairs] = useState<Mop2CertCompletoRepairsFilter>('all');
  const [responsable, setResponsable] = useState<string>('all');
  const [central, setCentral] = useState<string>('all');
  const [activeMetricFilter, setActiveMetricFilter] = useState<Mop2MetricFilterKey>('all');

  // Paginación y ordenamiento
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [sortColumn, setSortColumn] = useState<string>('sigest');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  // Modales específicos de MOP 2.0
  const [selectedCtoForRepairs, setSelectedCtoForRepairs] = useState<Mop2BoardCto | null>(null);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState<boolean>(false);
  const [isObrasEmailOpen, setIsObrasEmailOpen] = useState<boolean>(false);

  // Reporte
  const [isReportOpen, setIsReportOpen] = useState<boolean>(false);
  const [reportCtos, setReportCtos] = useState<MopCto[]>([]);
  const [isLoadingReport, setIsLoadingReport] = useState<boolean>(false);

  useEffect(() => {
    const stored = getStoredAuthUser();
    setAuthRole(stored?.role || null);

    let active = true;
    const syncAuth = async () => {
      const resolved = await resolveClientAuthUser();
      if (active) setAuthRole(resolved?.role || null);
    };
    syncAuth();

    const supabase = createBrowserClient();
    if (supabase) {
      const {
        data: { subscription }
      } = supabase.auth.onAuthStateChange(() => {
        syncAuth();
      });

      return () => {
        active = false;
        subscription.unsubscribe();
      };
    }

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    mop2Service.getRepairTypesCatalog().then(setRepairTypes);
  }, []);

  const loadData = async () => {
    setIsLoading(true);

    const res = await mop2Service.getMop2BoardCtos({
      categorias: selectedCategories,
      certCompletoRepairs,
      responsable,
      central,
      search,
      metricFilter: activeMetricFilter,
      page: currentPage,
      pageSize,
      sortColumn,
      sortDirection
    });

    setCtos(res.data);
    setTotalRecords(res.total);
    setMetrics(res.metrics);
    setFilterOptions(res.filterOptions);
    setMigrationPending(res.migrationPending);
    if (res.lastImportDate) {
      setLastImportDate(res.lastImportDate);
    }

    // Mantener actualizado el objeto seleccionado si el modal está abierto
    setSelectedCtoForRepairs((prev) => {
      if (!prev) return null;
      const updated = res.data.find((item) => item.id === prev.id);
      return updated || prev;
    });

    setIsLoading(false);
  };

  useEffect(() => {
    loadData();
  }, [
    selectedCategories,
    certCompletoRepairs,
    responsable,
    central,
    activeMetricFilter,
    search,
    currentPage,
    pageSize,
    sortColumn,
    sortDirection
  ]);

  // Sincronización en tiempo real al regresar a la pestaña (ej. luego de cambiar estados en /reparos/[id])
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadData();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [
    selectedCategories,
    certCompletoRepairs,
    responsable,
    central,
    activeMetricFilter,
    search,
    currentPage,
    pageSize,
    sortColumn,
    sortDirection
  ]);

  const handleOpenReport = async () => {
    setIsLoadingReport(true);
    setIsReportOpen(true);

    const res = await mop2Service.getMop2BoardCtos({
      categorias: selectedCategories,
      certCompletoRepairs,
      responsable,
      central,
      search,
      metricFilter: activeMetricFilter,
      page: 1,
      pageSize: 10000,
      sortColumn,
      sortDirection
    });

    setReportCtos(res.data);
    setIsLoadingReport(false);
  };

  const getActiveFiltersList = () => {
    const list: string[] = ['Vista: Pendiente MOP 2.0'];
    if (search.trim()) list.push(`Búsqueda: "${search.trim()}"`);
    if (selectedCategories.length > 0) {
      const labels = selectedCategories.map((id) => {
        const match = MOP2_TAB_CATEGORIES.find((c) => c.id === id);
        return match ? match.label : id;
      });
      list.push(`Pestañas: ${labels.join(' + ')}`);
      if (selectedCategories.includes(MOP2_CERT_COMPLETO_CATEGORY)) {
        const subLabel =
          certCompletoRepairs === 'with'
            ? 'CON REPARO'
            : certCompletoRepairs === 'without'
            ? 'SIN REPARO'
            : 'CON REPARO + SIN REPARO';
        list.push(`CERT COMPLETO: ${subLabel}`);
      }
    }
    if (responsable !== 'all') {
      list.push(`Responsable CTO: ${formatMop2ResponsableName(responsable) || responsable}`);
    }
    if (central !== 'all') list.push(`Central: ${central}`);
    if (activeMetricFilter !== 'all') {
      if (activeMetricFilter === 'blocked') list.push('Estado Reparo: PENDIENTE');
      if (activeMetricFilter === 'enabled') list.push('Estado Reparo: VERIFICACIÓN RESUELTO');
      if (activeMetricFilter === 'with_repairs') list.push('Métrica: Con Reparos Abiertos');
      if (activeMetricFilter === 'verify_closure') list.push('Alerta: VERIFICAR CIERRE');
      if (activeMetricFilter === 'pending_inst') list.push('Métrica: Inst. Pendiente');
      if (activeMetricFilter === 'pending_cert') list.push('Métrica: Cert. Pendiente');
    }
    return list;
  };

  const handleToggleCategory = (catId: Mop2TabCategoryId) => {
    setSelectedCategories((prev) => {
      const exists = prev.includes(catId);
      const next = exists ? prev.filter((c) => c !== catId) : [...prev, catId];
      // Al ingresar a CERT COMPLETO, seleccionar por defecto CON REPARO y SIN REPARO
      if (!exists && catId === MOP2_CERT_COMPLETO_CATEGORY) {
        setCertCompletoRepairs('all');
      }
      // Si al desmarcar no queda ninguna categoría activa, vuelve a TODAS ([])
      if (next.length === 0) {
        setCertCompletoRepairs('all');
      }
      return next;
    });
    setCurrentPage(1);
  };

  const handleSelectAllCategories = () => {
    setSelectedCategories([]);
    setCertCompletoRepairs('all');
    setCurrentPage(1);
  };

  const handleResetFilters = () => {
    setSearch('');
    setSelectedCategories([]);
    setCertCompletoRepairs('all');
    setResponsable('all');
    setCentral('all');
    setActiveMetricFilter('all');
    setCurrentPage(1);
  };

  const handleMetricFilterChange = (filterKey: Mop2MetricFilterKey) => {
    setActiveMetricFilter(filterKey);
    setCurrentPage(1);
  };

  const handleSortChange = (column: string) => {
    if (sortColumn === column) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
    setCurrentPage(1);
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 border border-slate-200 rounded shadow-2xs">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-blue-600" />
              <span>Pendiente MOP 2.0 — CTOs y Trazabilidad de Reparos</span>
            </h1>
            <span className="text-[11px] bg-blue-100 text-blue-900 border border-blue-300 px-2 py-0.5 rounded font-mono font-bold">
              v2.0
            </span>
            {metrics.verifyClosure > 0 && (
              <button
                type="button"
                onClick={() => handleMetricFilterChange('verify_closure')}
                className="inline-flex items-center gap-1 text-[11px] bg-amber-500 hover:bg-amber-600 text-white px-2 py-0.5 rounded font-bold shadow-2xs transition-colors cursor-pointer"
                title={MOP2_VERIFY_CLOSURE_EXPLANATION}
              >
                <AlertTriangle className="h-3 w-3" />
                <span>{metrics.verifyClosure} VERIFICAR CIERRE</span>
              </button>
            )}
            {lastImportDate && (
              <span
                className="inline-flex items-center gap-1.5 text-xs bg-slate-50 text-slate-700 border border-slate-300 px-2.5 py-0.5 rounded font-medium shadow-2xs"
                title="Fecha y hora de la última importación de datos desde el archivo Excel MOP"
              >
                <CalendarClock className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                <span className="text-slate-500 uppercase tracking-wider text-[10px] font-bold">
                  Última actualización:
                </span>
                <strong className="font-mono text-slate-900">{formatDateTime(lastImportDate)}</strong>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Seguimiento operativo de CTOs con trazabilidad N:M hacia Reparos. Una CTO permanece visible mientras tenga instalación, certificación o reparos pendientes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsObrasEmailOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs bg-white hover:bg-blue-50 text-blue-800 px-3 py-1.5 rounded font-bold border border-blue-300 shadow-2xs transition-colors cursor-pointer"
            title="Generar correo consolidado a Obras seleccionando reparos de un mismo SIGEST / Polígono"
          >
            <Mail className="h-3.5 w-3.5 text-blue-600" />
            <span>Generar correo a Obras</span>
          </button>

          <button
            type="button"
            onClick={handleOpenReport}
            disabled={isLoadingReport}
            className="inline-flex items-center gap-1.5 text-xs bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-1.5 rounded font-semibold border border-slate-300 shadow-2xs transition-colors cursor-pointer"
            title="Generar vista previa y reporte en texto o tabla para copiar y pegar en mail / Outlook"
          >
            <FileText className="h-3.5 w-3.5 text-slate-600" />
            <span>{isLoadingReport ? 'Generando...' : 'Generar reporte'}</span>
          </button>

          {canOperateMop2 ? (
            <button
              type="button"
              onClick={() => setIsBulkModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 rounded shadow-xs transition-colors cursor-pointer"
              title="Crear un único reparo en Reparos y vincularlo a múltiples CTOs de un mismo SIGEST y Polígono"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Nuevo Reparo Masivo</span>
            </button>
          ) : (
            <Link
              href="/login?redirectTo=/mop-2"
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded shadow-xs transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Iniciar Sesión para Gestionar</span>
            </Link>
          )}
        </div>
      </div>

      {/* Aviso si falta ejecutar la migración SQL */}
      {migrationPending && (
        <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded p-3 text-xs flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Pendiente ejecutar la migración SQL en Supabase</p>
            <p className="text-[11px] text-amber-900 mt-0.5">
              Ejecute <code className="font-mono bg-amber-100 px-1 py-0.2 rounded">supabase/migration_add_mop2_repair_links.sql</code> en Supabase para habilitar las relaciones N:M.
            </p>
          </div>
        </div>
      )}

      {/* KPI Metric Strip exclusivo de MOP 2.0 (con VERIFICAR CIERRE) */}
      <Mop2MetricStrip
        metrics={metrics}
        activeFilter={activeMetricFilter}
        onFilterChange={handleMetricFilterChange}
      />

      {/* Filtros de MOP 2.0 (pestañas multi-selección + CERT COMPLETO) */}
      <Mop2Filters
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setCurrentPage(1);
        }}
        selectedCategories={selectedCategories}
        onToggleCategory={handleToggleCategory}
        onSelectAllCategories={handleSelectAllCategories}
        certCompletoRepairs={certCompletoRepairs}
        onCertCompletoRepairsChange={(val) => {
          setCertCompletoRepairs(val);
          setCurrentPage(1);
        }}
        responsable={responsable}
        onResponsableChange={(val) => {
          setResponsable(val);
          setCurrentPage(1);
        }}
        central={central}
        onCentralChange={(val) => {
          setCentral(val);
          setCurrentPage(1);
        }}
        responsablesList={filterOptions.responsables}
        centralesList={filterOptions.centrales}
        hasActiveMetricFilter={activeMetricFilter !== 'all'}
        onResetFilters={handleResetFilters}
      />

      {/* Tabla Pendiente MOP 2.0 (9 columnas sin Estado + VERIFICAR CIERRE) */}
      {isLoading && ctos.length === 0 ? (
        <LoadingState
          title="Cargando Pendiente MOP 2.0..."
          message="Evaluando actividades TOA, reparos asociados y alertas de cierre..."
        />
      ) : (
        <Mop2Table
          ctos={ctos}
          totalRecords={totalRecords}
          currentPage={currentPage}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSortChange={handleSortChange}
          onRefresh={loadData}
          onOpenRepairs={(cto) => setSelectedCtoForRepairs(cto)}
          canEditObservacion={canOperateMop2}
          canOpenReparos={isAdmin}
          isLoading={isLoading}
        />
      )}

      {/* Modal de gestión de reparos asociados a una CTO */}
      <Mop2CtoRepairsModal
        cto={selectedCtoForRepairs}
        isOpen={Boolean(selectedCtoForRepairs)}
        onClose={() => setSelectedCtoForRepairs(null)}
        canEdit={canOperateMop2}
        canEditRepairObs={isAdmin}
        canOpenReparos={isAdmin}
        repairTypes={repairTypes}
        onDataChanged={loadData}
      />

      {/* Modal de generación de correo consolidado a Obras */}
      <Mop2ObrasEmailModal
        isOpen={isObrasEmailOpen}
        onClose={() => setIsObrasEmailOpen(false)}
        initialPolygonKey={
          (() => {
            const keys = Array.from(
              new Set(ctos.map((c) => normalizeObrasPolygonKey(c.sigest, c.poligono)))
            ).filter((k) => k !== '|');
            return keys.length === 1 ? keys[0] : null;
          })()
        }
      />

      {/* Modal de creación de reparo masivo */}
      <Mop2BulkRepairModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        repairTypes={repairTypes}
        onCreated={loadData}
      />

      {/* Modal de Reporte reutilizado (solo presentación de Responsable CTO formateada para MOP 2.0) */}
      <MopReportModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        ctos={(reportCtos.length > 0 ? reportCtos : ctos).map((c) => ({
          ...c,
          responsable_cto: c.responsable_cto ? formatMop2ResponsableName(c.responsable_cto) : c.responsable_cto
        }))}
        activeFilters={getActiveFiltersList()}
        viewMode="vigentes"
      />
    </div>
  );
}
