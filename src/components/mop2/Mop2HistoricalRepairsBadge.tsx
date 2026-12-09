'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Mop2HistoricalRepair } from '@/lib/mop2/types';
import { StatusBadge } from '@/components/shared/Badges';
import { formatDateTime } from '@/lib/utils';
import { Clock, ExternalLink, History } from 'lucide-react';

interface Mop2HistoricalRepairsBadgeProps {
  sigest: string;
  poligono: string;
  repairs: Mop2HistoricalRepair[];
  canOpenReparos?: boolean;
}

function supportsNativePopoverHint(): boolean {
  if (typeof document === 'undefined') return false;
  const probe = document.createElement('div') as HTMLElement & { popover?: string };
  if (!('popover' in probe)) return false;
  probe.popover = 'hint';
  return probe.popover === 'hint';
}

function supportsNativeInterestInvokers(): boolean {
  if (typeof window === 'undefined' || typeof HTMLButtonElement === 'undefined') return false;
  return 'interestForElement' in HTMLButtonElement.prototype;
}

function supportsNativeAnchorPositionArea(): boolean {
  if (typeof window === 'undefined' || typeof CSS === 'undefined' || !CSS.supports) return false;
  return CSS.supports('position-area: block-end');
}

export function Mop2HistoricalRepairsBadge({
  sigest,
  poligono,
  repairs,
  canOpenReparos = false
}: Mop2HistoricalRepairsBadgeProps) {
  const reactId = useId();
  const popoverId = `mop2-hist-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinnedByClickRef = useRef<boolean>(false);

  const [isOpen, setIsOpen] = useState(false);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  // Fallback de posicionamiento en viewport SOLO para navegadores sin CSS Anchor Positioning
  const applyFallbackPosition = useCallback(() => {
    const trigger = triggerRef.current;
    const pop = popoverRef.current;
    if (!trigger || !pop || supportsNativeAnchorPositionArea()) return;

    const rect = trigger.getBoundingClientRect();
    const popWidth = Math.min(384, window.innerWidth - 16);
    const estimatedHeight = Math.min(340, pop.offsetHeight || 260);

    let left = rect.left;
    if (left + popWidth > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - popWidth - 8);
    }

    const spaceBelow = window.innerHeight - rect.bottom;
    let top = rect.bottom + 6;
    if (spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight + 12) {
      top = Math.max(8, rect.top - estimatedHeight - 6);
    }

    pop.style.position = 'fixed';
    pop.style.inset = 'auto';
    pop.style.margin = '0';
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }, []);

  const clearFallbackPosition = useCallback(() => {
    const pop = popoverRef.current;
    if (!pop || supportsNativeAnchorPositionArea()) return;
    pop.style.position = '';
    pop.style.inset = '';
    pop.style.margin = '';
    pop.style.left = '';
    pop.style.top = '';
  }, []);

  const openPopoverSafe = useCallback(() => {
    const pop = popoverRef.current as (HTMLDivElement & { showPopover?: () => void }) | null;
    if (!pop || typeof pop.showPopover !== 'function') return;
    try {
      if (!pop.matches(':popover-open')) {
        pop.showPopover();
      }
      applyFallbackPosition();
    } catch {
      // Ignorar si ya está abierto o si el navegador no soporta showPopover
    }
  }, [applyFallbackPosition]);

  const closePopoverSafe = useCallback(() => {
    const pop = popoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    if (!pop || typeof pop.hidePopover !== 'function') return;
    try {
      if (pop.matches(':popover-open')) {
        pop.hidePopover();
      }
    } catch {
      // Ignorar si ya está cerrado
    }
  }, []);

  // Sincronizar aria-expanded desde el evento nativo `toggle` y degradar `hint` -> `auto` en `beforetoggle` si falta soporte
  useEffect(() => {
    const pop = popoverRef.current as (HTMLDivElement & { popover?: string }) | null;
    if (!pop) return;

    const hintSupported = supportsNativePopoverHint();

    const handleBeforeToggle = (e: Event) => {
      const te = e as ToggleEvent;
      if (te.newState === 'open') {
        if (!hintSupported && pop.getAttribute('popover') === 'hint') {
          pop.popover = 'auto';
        }
        applyFallbackPosition();
      }
    };

    const handleToggle = (e: Event) => {
      const te = e as ToggleEvent;
      const nowOpen = te.newState === 'open';
      setIsOpen(nowOpen);
      if (nowOpen) {
        requestAnimationFrame(() => applyFallbackPosition());
      } else {
        pinnedByClickRef.current = false;
        clearFallbackPosition();
      }
    };

    pop.addEventListener('beforetoggle', handleBeforeToggle);
    pop.addEventListener('toggle', handleToggle);
    return () => {
      pop.removeEventListener('beforetoggle', handleBeforeToggle);
      pop.removeEventListener('toggle', handleToggle);
      clearTimers();
    };
  }, [applyFallbackPosition, clearFallbackPosition, clearTimers]);

  if (!repairs || repairs.length === 0) return null;

  const scheduleOpen = () => {
    if (supportsNativeInterestInvokers()) return;
    clearTimers();
    openTimerRef.current = setTimeout(() => {
      openPopoverSafe();
    }, 120);
  };

  const scheduleClose = () => {
    if (supportsNativeInterestInvokers() || pinnedByClickRef.current) return;
    clearTimers();
    closeTimerRef.current = setTimeout(() => {
      closePopoverSafe();
    }, 180);
  };

  const handleTriggerBlur = (e: React.FocusEvent<HTMLButtonElement>) => {
    if (popoverRef.current?.contains(e.relatedTarget as Node)) return;
    scheduleClose();
  };

  const handlePopoverBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null;
    if (popoverRef.current?.contains(next) || triggerRef.current?.contains(next)) return;
    scheduleClose();
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    clearTimers();
    pinnedByClickRef.current = true;
    openPopoverSafe();
  };

  return (
    <span className="inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        {...({
          interestfor: popoverId,
          popovertarget: popoverId,
          popovertargetaction: 'show'
        } as Record<string, string>)}
        aria-label={`Reparos históricos abiertos (${repairs.length}) en SIGEST ${sigest} / Polígono ${poligono}`}
        aria-expanded={isOpen}
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        onFocus={scheduleOpen}
        onBlur={handleTriggerBlur}
        onClick={handleClick}
        className="mop2-historical-trigger inline-flex items-center justify-center bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-900 border border-rose-300 hover:border-rose-400 font-mono font-extrabold text-[10px] leading-none px-1.5 py-0.5 rounded shadow-2xs cursor-pointer transition-colors"
      >
        R
      </button>

      <div
        ref={popoverRef}
        id={popoverId}
        role="tooltip"
        {...({ popover: 'hint' } as Record<string, string>)}
        onMouseEnter={clearTimers}
        onMouseLeave={scheduleClose}
        onBlur={handlePopoverBlur}
        className="mop2-historical-popover w-[360px] max-w-[calc(100vw-16px)] rounded-md border border-slate-300 bg-white text-slate-800 shadow-xl p-0 font-sans text-left"
      >
        {/* Header del popover */}
        <div className="bg-slate-900 text-white px-3 py-2 flex items-center justify-between gap-2 rounded-t-[5px]">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-rose-400 shrink-0" />
              <span className="text-[11px] font-bold tracking-tight">
                Reparos históricos abiertos ({repairs.length})
              </span>
            </div>
            <p className="text-[10px] text-slate-300 font-mono mt-0.5">
              SIGEST {sigest} / Polígono {poligono}
            </p>
          </div>
          <span className="text-[9px] font-semibold uppercase tracking-wide bg-rose-500/20 text-rose-200 border border-rose-400/40 px-1.5 py-0.5 rounded shrink-0">
            Sin CTO
          </span>
        </div>

        {/* Listado de reparos históricos abiertos del polígono */}
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-200/80">
          {repairs.map((r) => (
            <div key={r.id} className="p-2.5 space-y-1.5 bg-white hover:bg-slate-50/70 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {canOpenReparos ? (
                    <Link
                      href={`/reparos/${r.id}`}
                      className="inline-flex items-center gap-1 bg-slate-900 hover:bg-blue-700 text-white font-mono font-bold text-[10px] px-1.5 py-0.5 rounded transition-colors"
                      title="Abrir ficha del reparo en el módulo Reparos"
                    >
                      <span>REPARO #{r.id.slice(0, 8)}</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </Link>
                  ) : (
                    <span className="inline-flex items-center bg-slate-900 text-white font-mono font-bold text-[10px] px-1.5 py-0.5 rounded">
                      REPARO #{r.id.slice(0, 8)}
                    </span>
                  )}
                  <span className="text-[11px] font-bold text-slate-900">
                    {r.repair_type_name}
                  </span>
                </div>
                <StatusBadge name={r.status_name} category={r.status_category} />
              </div>

              <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed bg-slate-50 border border-slate-200/70 rounded px-2 py-1.5">
                {r.description}
              </p>

              <div className="flex items-center gap-1 text-[10px] text-slate-500 font-mono">
                <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                <span>Creado: {formatDateTime(r.created_at)}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="bg-slate-50 border-t border-slate-200 px-3 py-1.5 text-[10px] text-slate-500 rounded-b-[5px]">
          Referencia informativa del polígono · No bloquea ni vincula automáticamente esta CTO.
        </div>
      </div>
    </span>
  );
}
