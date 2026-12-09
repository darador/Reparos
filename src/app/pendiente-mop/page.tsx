'use client';

import React, { useEffect, useState } from 'react';
import { MopTable } from '@/lib/../components/mop/MopTable';
import { MopFilters } from '@/lib/../components/mop/MopFilters';
import { MopMetricFilterKey, MopMetricStrip } from '@/lib/../components/mop/MopMetricStrip';
import { LoadingState } from '@/lib/../components/shared/LoadingState';
import { mopService } from '@/lib/mop/service';
import { MopCto, MopMetrics } from '@/lib/types/database';
import { Network, UploadCloud, FileText, Archive, Radio, LogIn, CalendarClock } from 'lucide-react';
import Link from 'next/link';
import { AuthRole, getStoredAuthUser, resolveClientAuthUser } from '@/lib/auth';
import { createClient as createBrowserClient } from '@/lib/supabase/client';
import { MopReportModal } from '@/components/mop/MopReportModal';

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

export default function PendienteMopPage() {
  const [viewMode, setViewMode] = useState<'vigentes' | 'cerradas'>('vigentes');
  const [ctos, setCtos] = useState<MopCto[]>([]);
  const [totalRecords, setTotalRecords] = useState<number>(0);
  const [lastImportDate, setLastImportDate] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<MopMetrics>({
    total: 0,
    pendientes: 0,
    completadas: 0,
    conReparo: 0,
    ausentes: 0,
    cerradas: 0
  });
  const [filterOptions, setFilterOptions] = useState<{ responsables: string[]; centrales: string[] }>({
    responsables: [],
    centrales: []
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authRole, setAuthRole] = useState<AuthRole | null>(null);
  const isAdmin = authRole === 'ADMIN';

  // Filtros
  const [search, setSearch] = useState<string>('');
  const [category, setCategory] = useState<string>('all');
  const [responsable, setResponsable] = useState<string>('all');
  const [central, setCentral] = useState<string>('all');
  const [estado, setEstado] = useState<string>('all');

  // Métrica activa (filtro interactivo)
  const [activeMetricFilter, setActiveMetricFilter] = useState<MopMetricFilterKey>('all');

  // Paginación y ordenamiento
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [sortColumn, setSortColumn] = useState<string>('sigest');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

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
      const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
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

  const handleOpenReport = async () => {
    setIsLoadingReport(true);
    setIsReportOpen(true);

    let effectiveEstado = estado;
    if (activeMetricFilter === 'pendientes') {
      effectiveEstado = 'PENDIENTE';
    } else if (activeMetricFilter === 'completadas') {
      effectiveEstado = 'COMPLETADO';
    } else if (activeMetricFilter === 'con_reparo') {
      effectiveEstado = 'CON REPARO';
    }

    const res = await mopService.getMopCtos({
      viewMode,
      categoria: category,
      responsable,
      central,
      estado: effectiveEstado,
      search,
      page: 1,
      pageSize: 10000,
      sortColumn,
      sortDirection
    });

    setReportCtos(res.data);
    setIsLoadingReport(false);
  };

  const getActiveFiltersList = () => {
    const list: string[] = [];
    if (viewMode === 'cerradas') list.push('Vista: Historial Cerradas por Actualización');
    else list.push('Vista: CTOs Vigentes');
    if (search.trim()) list.push(`Búsqueda: "${search.trim()}"`);
    if (category !== 'all') list.push(`Pestaña: ${category}`);
    if (responsable !== 'all') list.push(`Responsable: ${responsable}`);
    if (central !== 'all') list.push(`Central: ${central}`);
    if (estado !== 'all') list.push(`Estado: ${estado}`);
    if (activeMetricFilter !== 'all') {
      if (activeMetricFilter === 'pendientes') list.push('Métrica: Pendientes');
      if (activeMetricFilter === 'completadas') list.push('Métrica: Completadas');
      if (activeMetricFilter === 'con_reparo') list.push('Métrica: Con Reparo');
    }
    return list;
  };

  const loadData = async () => {
    setIsLoading(true);

    let effectiveEstado = estado;
    if (activeMetricFilter === 'pendientes') {
      effectiveEstado = 'PENDIENTE';
    } else if (activeMetricFilter === 'completadas') {
      effectiveEstado = 'COMPLETADO';
    } else if (activeMetricFilter === 'con_reparo') {
      effectiveEstado = 'CON REPARO';
    }

    const res = await mopService.getMopCtos({
      viewMode,
      categoria: category,
      responsable,
      central,
      estado: effectiveEstado,
      search,
      page: currentPage,
      pageSize,
      sortColumn,
      sortDirection
    });

    setCtos(res.data);
    setTotalRecords(res.total);
    setMetrics(res.metrics);
    setFilterOptions(res.filterOptions);
    if (res.lastImportDate) {
      setLastImportDate(res.lastImportDate);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadData();
  }, [viewMode, category, responsable, central, estado, activeMetricFilter, search, currentPage, pageSize, sortColumn, sortDirection]);

  const handleResetFilters = () => {
    setSearch('');
    setCategory('all');
    setResponsable('all');
    setCentral('all');
    setEstado('all');
    setActiveMetricFilter('all');
    setCurrentPage(1);
  };

  const handleMetricFilterChange = (filterKey: MopMetricFilterKey) => {
    setActiveMetricFilter(filterKey);
    setCurrentPage(1);
  };

  const handleSortChange = (column: string) => {
    if (sortColumn === column) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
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
              <Network className="h-4 w-4 text-blue-600" />
              <span>Pendiente MOP — Gestión y Seguimiento de CTOs</span>
            </h1>
            <span className="text-[11px] bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded font-mono font-bold">
              {metrics.pendientes} pendientes
            </span>
            {lastImportDate && (
              <span
                className="inline-flex items-center gap-1.5 text-xs bg-slate-50 text-slate-700 border border-slate-300 px-2.5 py-0.5 rounded font-medium shadow-2xs"
                title="Fecha y hora de la última importación de datos desde el archivo Excel MOP"
              >
                <CalendarClock className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                <span className="text-slate-500 uppercase tracking-wider text-[10px] font-bold">Última actualización:</span>
                <strong className="font-mono text-slate-900">{formatDateTime(lastImportDate)}</strong>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Consulta y trazabilidad operativa de cajas terminales ópticas importadas desde MOP por responsable y central.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleOpenReport}
            disabled={isLoadingReport}
            className="inline-flex items-center gap-1.5 text-xs bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-1.5 rounded font-semibold border border-slate-300 shadow-2xs transition-colors cursor-pointer"
            title="Generar vista previa y reporte en texto o tabla para copiar y pegar en mail / Outlook"
          >
            <FileText className="h-3.5 w-3.5 text-slate-600" />
            <span>{isLoadingReport ? 'Generando...' : 'Generar reporte'}</span>
          </button>

          {isAdmin ? (
            <Link
              href="/carga-mop"
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded shadow-xs transition-colors"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Importar Excel MOP</span>
            </Link>
          ) : !authRole ? (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded shadow-xs transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Iniciar Sesión para Editar</span>
            </Link>
          ) : null}
        </div>
      </div>

      {/* Selector de Pestañas de Vista: CTOs Vigentes vs Historial Cerradas por Actualización */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => {
            setViewMode('vigentes');
            setActiveMetricFilter('all');
            setCurrentPage(1);
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold border-b-2 transition-all cursor-pointer ${
            viewMode === 'vigentes'
              ? 'border-blue-600 text-blue-700 bg-blue-50/50'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
        >
          <Radio className="h-4 w-4 text-blue-600" />
          <span>CTOs Vigentes</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-blue-100 text-blue-800 font-bold">
            {metrics.total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewMode('cerradas');
            setActiveMetricFilter('all');
            setCurrentPage(1);
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold border-b-2 transition-all cursor-pointer ${
            viewMode === 'cerradas'
              ? 'border-slate-800 text-slate-900 bg-slate-100'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
          title="Consultar historial de CTOs que dejaron de figurar en el Excel y fueron cerradas operativamente"
        >
          <Archive className="h-4 w-4 text-slate-500" />
          <span>Historial Cerradas por Actualización</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-slate-200 text-slate-800 font-bold">
            {metrics.cerradas}
          </span>
        </button>
      </div>

      {/* Banner Informativo si se consulta el Historial de Cerradas */}
      {viewMode === 'cerradas' && (
        <div className="bg-slate-50 border border-slate-300 rounded p-3 text-xs text-slate-700 flex items-start gap-2.5">
          <Archive className="h-4 w-4 text-slate-500 mt-0.5 shrink-0" />
          <div className="space-y-0.5">
            <p className="font-bold text-slate-900">
              Historial de CTOs Cerradas por Actualización ({totalRecords} registros)
            </p>
            <p className="text-slate-600 text-[11px]">
              Estos registros corresponden a CTOs que figuraban en importaciones anteriores y ya no están presentes en el último Excel importado (trabajos ejecutados y cerrados operativamente). Se conservan su último estado operativo, observaciones y trazabilidad de fechas. Si alguna vuelve a aparecer en un archivo futuro, se reactivará automáticamente conservando su estado y observación.
            </p>
          </div>
        </div>
      )}

      {/* KPI Metric Strip */}
      <MopMetricStrip
        metrics={metrics}
        activeFilter={activeMetricFilter}
        onFilterChange={handleMetricFilterChange}
        viewMode={viewMode}
        onSwitchViewMode={setViewMode}
      />

      {/* Filtros avanzados */}
      <MopFilters
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setCurrentPage(1);
        }}
        category={category}
        onCategoryChange={(val) => {
          setCategory(val);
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
        estado={estado}
        onEstadoChange={(val) => {
          setEstado(val);
          setActiveMetricFilter('all');
          setCurrentPage(1);
        }}
        responsablesList={filterOptions.responsables}
        centralesList={filterOptions.centrales}
        onResetFilters={handleResetFilters}
      />

      {/* Tabla con estados de carga */}
      {isLoading && ctos.length === 0 ? (
        <LoadingState
          title={viewMode === 'cerradas' ? "Cargando historial de cerradas..." : "Cargando CTOs vigentes..."}
          message="Consultando registros y estados desde la base de datos."
        />
      ) : (
        <MopTable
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
          isLoading={isLoading}
          viewMode={viewMode}
          canEdit={isAdmin}
        />
      )}

      {/* Modal de Reporte */}
      <MopReportModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        ctos={reportCtos.length > 0 ? reportCtos : ctos}
        activeFilters={getActiveFiltersList()}
        viewMode={viewMode}
      />
    </div>
  );
}
