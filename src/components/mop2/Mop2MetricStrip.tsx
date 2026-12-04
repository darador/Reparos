'use client';

import React from 'react';
import { MOP2_VERIFY_CLOSURE_EXPLANATION } from '@/lib/mop2/rules';
import { Mop2MetricFilterKey, Mop2Metrics } from '@/lib/mop2/types';
import { AlertTriangle, CheckCircle2, Lock, Radio } from 'lucide-react';

interface Mop2MetricStripProps {
  metrics: Mop2Metrics;
  activeFilter: Mop2MetricFilterKey;
  onFilterChange: (key: Mop2MetricFilterKey) => void;
}

export function Mop2MetricStrip({
  metrics,
  activeFilter,
  onFilterChange
}: Mop2MetricStripProps) {
  const handleClick = (key: Mop2MetricFilterKey) => {
    if (activeFilter === key && key !== 'all') {
      onFilterChange('all');
    } else {
      onFilterChange(key);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded px-4 py-2.5 shadow-2xs flex flex-wrap items-center gap-y-2 gap-x-3 text-xs text-slate-700">
      {/* Total CTO visibles en MOP 2.0 */}
      <div
        onClick={() => handleClick('all')}
        className={`flex items-center gap-2 px-2.5 py-1 rounded transition-all select-none cursor-pointer hover:bg-slate-100/90 active:scale-98 ${
          activeFilter === 'all' ? 'bg-slate-100 ring-1 ring-slate-400/50 shadow-2xs font-bold' : ''
        }`}
        title="Ver todas las CTOs pendientes en MOP 2.0"
      >
        <Radio className="h-3.5 w-3.5 text-blue-600" />
        <span className="font-semibold text-slate-900 text-sm font-mono">{metrics.total}</span>
        <span className="text-slate-500 uppercase tracking-wider text-[11px]">Total CTO</span>
      </div>

      <div className="h-4 w-px bg-slate-200 hidden sm:block" />

      {/* Bloqueadas por reparos PENDIENTE */}
      <div
        onClick={() => handleClick('blocked')}
        className={`flex items-center gap-2 px-2.5 py-1 rounded transition-all select-none cursor-pointer hover:bg-rose-50/90 active:scale-98 ${
          activeFilter === 'blocked' ? 'bg-rose-100/90 ring-2 ring-rose-500/70 shadow-2xs' : ''
        }`}
        title="CTOs bloqueadas: tienen al menos un reparo asociado en estado PENDIENTE"
      >
        <Lock className="h-3.5 w-3.5 text-rose-600" />
        <span
          className={`font-semibold text-sm px-1.5 py-0.5 rounded font-mono transition-colors ${
            activeFilter === 'blocked'
              ? 'bg-rose-600 text-white shadow-2xs'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {metrics.blockedByRepairs}
        </span>
        <span className={`font-medium ${activeFilter === 'blocked' ? 'text-rose-900 font-bold' : 'text-slate-700'}`}>
          Bloqueadas
        </span>
      </div>

      <div className="h-4 w-px bg-slate-200 hidden sm:block" />

      {/* Habilitadas (todos los reparos en VERIFICACIÓN RESUELTO o FINALIZADO) */}
      <div
        onClick={() => handleClick('enabled')}
        className={`flex items-center gap-2 px-2.5 py-1 rounded transition-all select-none cursor-pointer hover:bg-emerald-50/90 active:scale-98 ${
          activeFilter === 'enabled' ? 'bg-emerald-100/90 ring-2 ring-emerald-500/70 shadow-2xs' : ''
        }`}
        title="CTOs habilitadas para trabajar: todos sus reparos asociados están en VERIFICACIÓN RESUELTO o FINALIZADO"
      >
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
        <span
          className={`font-semibold text-sm px-1.5 py-0.5 rounded font-mono transition-colors ${
            activeFilter === 'enabled'
              ? 'bg-emerald-600 text-white shadow-2xs'
              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          }`}
        >
          {metrics.enabledAfterRepairs}
        </span>
        <span className={`font-medium ${activeFilter === 'enabled' ? 'text-emerald-900 font-bold' : 'text-slate-700'}`}>
          Habilitadas
        </span>
      </div>

      <div className="h-4 w-px bg-slate-200 hidden sm:block" />

      {/* Alerta operativa VERIFICAR CIERRE */}
      <div
        onClick={() => handleClick('verify_closure')}
        className={`flex items-center gap-2 px-2.5 py-1 rounded transition-all select-none cursor-pointer hover:bg-amber-50/90 active:scale-98 ${
          activeFilter === 'verify_closure'
            ? 'bg-amber-100 ring-2 ring-amber-500/80 shadow-2xs'
            : metrics.verifyClosure > 0
            ? 'bg-amber-50/70 border border-amber-200'
            : ''
        }`}
        title={MOP2_VERIFY_CLOSURE_EXPLANATION}
      >
        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
        <span
          className={`font-semibold text-sm px-1.5 py-0.5 rounded font-mono transition-colors ${
            activeFilter === 'verify_closure'
              ? 'bg-amber-600 text-white shadow-2xs'
              : 'bg-amber-100 text-amber-900 border border-amber-300'
          }`}
        >
          {metrics.verifyClosure}
        </span>
        <span
          className={`font-bold uppercase tracking-wide text-[11px] ${
            activeFilter === 'verify_closure' ? 'text-amber-950' : 'text-amber-900'
          }`}
        >
          Verificar Cierre
        </span>
      </div>

      <div className="h-4 w-px bg-slate-200 hidden sm:block" />

      {/* Instalación Pendiente */}
      <div
        onClick={() => handleClick('pending_inst')}
        className={`flex items-center gap-2 px-2.5 py-1 rounded transition-all select-none cursor-pointer hover:bg-slate-100 active:scale-98 ${
          activeFilter === 'pending_inst' ? 'bg-blue-50 ring-2 ring-blue-500/60 shadow-2xs' : ''
        }`}
        title="CTOs con actividad de Instalación TOA aún pendiente"
      >
        <span
          className={`font-semibold text-sm px-1.5 py-0.5 rounded font-mono transition-colors ${
            activeFilter === 'pending_inst'
              ? 'bg-blue-600 text-white shadow-2xs'
              : 'bg-slate-100 text-slate-800 border border-slate-200'
          }`}
        >
          {metrics.pendingInstallation}
        </span>
        <span className={`font-medium ${activeFilter === 'pending_inst' ? 'text-blue-900 font-bold' : 'text-slate-600'}`}>
          Inst. Pendiente
        </span>
      </div>

      <div className="h-4 w-px bg-slate-200 hidden sm:block" />

      {/* Certificación Pendiente */}
      <div
        onClick={() => handleClick('pending_cert')}
        className={`flex items-center gap-2 px-2.5 py-1 rounded transition-all select-none cursor-pointer hover:bg-slate-100 active:scale-98 ${
          activeFilter === 'pending_cert' ? 'bg-indigo-50 ring-2 ring-indigo-500/60 shadow-2xs' : ''
        }`}
        title="CTOs con Instalación TOA completa y Certificación TOA pendiente"
      >
        <span
          className={`font-semibold text-sm px-1.5 py-0.5 rounded font-mono transition-colors ${
            activeFilter === 'pending_cert'
              ? 'bg-indigo-600 text-white shadow-2xs'
              : 'bg-slate-100 text-slate-800 border border-slate-200'
          }`}
        >
          {metrics.pendingCertification}
        </span>
        <span className={`font-medium ${activeFilter === 'pending_cert' ? 'text-indigo-900 font-bold' : 'text-slate-600'}`}>
          Cert. Pendiente
        </span>
      </div>
    </div>
  );
}
