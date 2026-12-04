'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { MopFilters } from '@/components/mop/MopFilters';
import { MopMetricFilterKey, MopMetricStrip } from '@/components/mop/MopMetricStrip';
import { MopReportModal } from '@/components/mop/MopReportModal';
import { Mop2BulkRepairModal } from '@/components/mop2/Mop2BulkRepairModal';
import { Mop2CtoRepairsModal } from '@/components/mop2/Mop2CtoRepairsModal';
import { Mop2Table } from '@/components/mop2/Mop2Table';
import { LoadingState } from '@/components/shared/LoadingState';
import { getStoredAuthUser } from '@/lib/auth';
import { mopService } from '@/lib/mop/service';
import { mop2Service } from '@/lib/mop2/service';
import { Mop2CtoRepairCount } from '@/lib/mop2/types';
import { createClient as createBrowserClient } from '@/lib/supabase/client';
import { MopCto, MopMetrics, RepairType } from '@/lib/types/database';
import {
  AlertCircle,
  CalendarClock,
  FileText,
  GitBranch,
  Layers,
  LogIn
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
  const [ctos, setCtos] = useState<MopCto[]>([]);
  const [repairCounts, setRepairCounts] = useState<Record<string, Mop2CtoRepairCount>>({});
  const [migrationPending, setMigrationPending] = useState<boolean>(false);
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
  const [repairTypes, setRepairTypes] = useState<RepairType[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);

  // Filtros (mismo comportamiento que Pendiente MOP)
  const [search, setSearch] = useState<string>('');
  const [category, setCategory] = useState<string>('all');
  const [responsable, setResponsable] = useState<string>('all');
  const [central, setCentral] = useState<string>('all');
  const [estado, setEstado] = useState<string>('all');
  const [activeMetricFilter, setActiveMetricFilter] = useState<MopMetricFilterKey>('all');

  // Paginación y ordenamiento
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [sortColumn, setSortColumn] = useState<string>('sigest');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  // Modales específicos de MOP 2.0
  const [selectedCtoForRepairs, setSelectedCtoForRepairs] = useState<MopCto | null>(null);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState<boolean>(false);

  // Reporte
  const [isReportOpen, setIsReportOpen] = useState<boolean>(false);
  const [reportCtos, setReportCtos] = useState<MopCto[]>([]);
  const [isLoadingReport, setIsLoadingReport] = useState<boolean>(false);

  useEffect(() => {
    const user = getStoredAuthUser();
    setIsAuthenticated(!!user);

    const supabase = createBrowserClient();
    if (supabase) {
      supabase.auth.getUser().then(({ data: { user: sbUser } }) => {
        setIsAuthenticated(!!sbUser || !!getStoredAuthUser());
      });

      const {
        data: { subscription }
      } = supabase.auth.onAuthStateChange((_event, session) => {
        setIsAuthenticated(!!session?.user || !!getStoredAuthUser());
      });

      return () => {
        subscription.unsubscribe();
      };
    }
  }, []);

  useEffect(() => {
    mop2Service.getRepairTypesCatalog().then(setRepairTypes);
  }, []);

  const refreshRepairCounts = async (ctoList: MopCto[]) => {
    const ids = ctoList.map((c) => c.id);
    if (ids.length === 0) {
      setRepairCounts({});
      return;
    }
    const summary = await mop2Service.getRepairCountsByCtoIds(ids);
    setRepairCounts(summary.counts);
    setMigrationPending(summary.migrationPending);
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
      viewMode: 'vigentes',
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

    await refreshRepairCounts(res.data);
    setIsLoading(false);
  };

  useEffect(() => {
    loadData();
  }, [category, responsable, central, estado, activeMetricFilter, search, currentPage, pageSize, sortColumn, sortDirection]);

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
      viewMode: 'vigentes',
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
    const list: string[] = ['Vista: Pendiente MOP 2.0 (CTOs Vigentes)'];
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
            <span className="text-[11px] bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded font-mono font-bold">
              {metrics.pendientes} pendientes
            </span>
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
            Consulta de CTOs vigentes integradas con el módulo Reparos: creación individual, reparos masivos y trazabilidad N:M sin duplicar procesos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={handleOpenReport}
            disabled={isLoadingReport}
            className="inline-flex items-center gap-1.5 text-xs bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-1.5 rounded font-semibold border border-slate-300 shadow-2xs transition-colors cursor-pointer"
            title="Generar vista previa y reporte en texto o tabla para copiar y pegar en mail / Outlook"
          >
            <FileText className="h-3.5 w-3.5 text-slate-600" />
            <span>{isLoadingReport ? 'Generando...' : 'Generar reporte'}</span>
          </button>

          {isAuthenticated ? (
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
              href="/login"
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded shadow-xs transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Iniciar Sesión para Gestionar</span>
            </Link>
          )}
        </div>
      </div>

      {/* Aviso no bloqueante si falta ejecutar la migración SQL en Supabase */}
      {migrationPending && (
        <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded p-3 text-xs flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Pendiente ejecutar la migración SQL en Supabase</p>
            <p className="text-[11px] text-amber-900 mt-0.5">
              Para activar el vínculo N:M y la creación transaccional de reparos, ejecute{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.2 rounded">
                supabase/migration_add_mop2_repair_links.sql
              </code>{' '}
              en el SQL Editor de Supabase. Mientras tanto, la consulta de CTOs sigue completamente operativa.
            </p>
          </div>
        </div>
      )}

      {/* KPI Metric Strip (CTOs Vigentes) */}
      <MopMetricStrip
        metrics={metrics}
        activeFilter={activeMetricFilter}
        onFilterChange={handleMetricFilterChange}
        viewMode="vigentes"
      />

      {/* Filtros avanzados reutilizados */}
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

      {/* Tabla Pendiente MOP 2.0 con columna REPAROS */}
      {isLoading && ctos.length === 0 ? (
        <LoadingState
          title="Cargando Pendiente MOP 2.0..."
          message="Consultando CTOs vigentes y vínculos de reparos desde Supabase."
        />
      ) : (
        <Mop2Table
          ctos={ctos}
          repairCounts={repairCounts}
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
          isLoading={isLoading}
          canEdit={isAuthenticated}
        />
      )}

      {/* Modal de gestión de reparos asociados a una CTO */}
      <Mop2CtoRepairsModal
        cto={selectedCtoForRepairs}
        isOpen={Boolean(selectedCtoForRepairs)}
        onClose={() => setSelectedCtoForRepairs(null)}
        canEdit={isAuthenticated}
        repairTypes={repairTypes}
        onDataChanged={() => refreshRepairCounts(ctos)}
      />

      {/* Modal de creación de reparo masivo */}
      <Mop2BulkRepairModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        repairTypes={repairTypes}
        onCreated={() => refreshRepairCounts(ctos)}
      />

      {/* Modal de Reporte reutilizado */}
      <MopReportModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        ctos={reportCtos.length > 0 ? reportCtos : ctos}
        activeFilters={getActiveFiltersList()}
        viewMode="vigentes"
      />
    </div>
  );
}
