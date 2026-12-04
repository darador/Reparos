import { classifyRepairStatusBucket, Mop2RepairStateBucket } from '@/lib/mop2/rules';
import { isMigrationMissingError } from '@/lib/mop2/server-auth';
import { Mop2CtoRepairCount } from '@/lib/mop2/types';
import { createClient } from '@/lib/supabase/server';
import { NextRequest, NextResponse } from 'next/server';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawIds: unknown[] = Array.isArray(body?.ctoIds) ? body.ctoIds : [];
    const ctoIds = Array.from(
      new Set(
        rawIds.filter((id): id is string => typeof id === 'string' && UUID_REGEX.test(id))
      )
    );

    if (ctoIds.length === 0) {
      return NextResponse.json({ counts: {}, migrationPending: false });
    }

    const supabase = createClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase no está configurado en el servidor.' },
        { status: 500 }
      );
    }

    // 1. Obtener vínculos de las CTOs solicitadas
    const { data: links, error: linksErr } = await supabase
      .from('repair_cto_links')
      .select('repair_id, mop_cto_id, link_type')
      .in('mop_cto_id', ctoIds);

    if (linksErr) {
      if (isMigrationMissingError(linksErr)) {
        return NextResponse.json({ counts: {}, migrationPending: true });
      }
      return NextResponse.json({ error: linksErr.message }, { status: 500 });
    }

    if (!links || links.length === 0) {
      return NextResponse.json({ counts: {}, migrationPending: false });
    }

    const repairIds = Array.from(new Set(links.map((l) => l.repair_id)));

    // 2. Consultar estado real de los reparos + conteo total de CTOs por reparo
    const [repairsRes, statusesRes, peerLinksRes] = await Promise.all([
      supabase.from('repairs').select('id, current_status_id').in('id', repairIds),
      supabase.from('repair_statuses').select('id, name, category'),
      supabase.from('repair_cto_links').select('repair_id, mop_cto_id').in('repair_id', repairIds)
    ]);

    const statusMap = new Map<string, { name: string; category: string }>();
    (statusesRes.data || []).forEach((s: any) => {
      statusMap.set(s.id, { name: s.name, category: s.category });
    });

    const repairBucketMap = new Map<string, Mop2RepairStateBucket>();
    (repairsRes.data || []).forEach((r: any) => {
      const st = statusMap.get(r.current_status_id);
      repairBucketMap.set(r.id, classifyRepairStatusBucket(st?.name, st?.category));
    });

    const repairCtoCountMap = new Map<string, number>();
    (peerLinksRes.data || []).forEach((pl: any) => {
      repairCtoCountMap.set(pl.repair_id, (repairCtoCountMap.get(pl.repair_id) || 0) + 1);
    });

    const counts: Record<string, Mop2CtoRepairCount> = {};

    links.forEach((l: any) => {
      const bucket = repairBucketMap.get(l.repair_id);
      if (!bucket) return;
      const peerCount = repairCtoCountMap.get(l.repair_id) || 1;
      const isMassive = l.link_type === 'masiva' || peerCount > 1;

      if (!counts[l.mop_cto_id]) {
        counts[l.mop_cto_id] = {
          total: 0,
          open: 0,
          pending: 0,
          verification: 0,
          closed: 0,
          hasMassive: false
        };
      }
      counts[l.mop_cto_id].total += 1;
      if (bucket === 'closed') {
        counts[l.mop_cto_id].closed += 1;
      } else if (bucket === 'verification') {
        counts[l.mop_cto_id].verification += 1;
        counts[l.mop_cto_id].open += 1;
      } else {
        counts[l.mop_cto_id].pending += 1;
        counts[l.mop_cto_id].open += 1;
      }
      if (isMassive) {
        counts[l.mop_cto_id].hasMassive = true;
      }
    });

    return NextResponse.json({ counts, migrationPending: false });
  } catch (err: any) {
    console.error('POST /api/mop2/summary error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al obtener resumen de reparos por CTO.' },
      { status: 500 }
    );
  }
}
