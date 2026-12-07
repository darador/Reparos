import { EventType, MopCto, RepairPriority, RepairStatus, RepairType, StatusCategory, VerificationResult } from '@/lib/types/database';

export type RepairCtoLinkType = 'individual' | 'masiva' | 'manual';

export interface LinkedCtoRef {
  id: string;
  cto: string;
  sigest: string;
  poligono: string;
  pelo?: string | null;
  responsable_cto?: string | null;
}

export interface Mop2RepairActionEvent {
  id: string;
  event_type: EventType;
  verification_result?: VerificationResult | null;
  notes?: string | null;
  previous_responsible_name?: string | null;
  new_responsible_name?: string | null;
  previous_status_name?: string | null;
  previous_status_category?: StatusCategory | null;
  new_status_name?: string | null;
  new_status_category?: StatusCategory | null;
  created_at: string;
  created_by?: string | null;
}

export interface Mop2LinkedRepair {
  link_id: string;
  repair_id: string;
  mop_cto_id: string;
  link_type: RepairCtoLinkType;
  linked_at: string;
  linked_by: string;
  // Datos consultados en tiempo real desde public.repairs y catálogos originales
  description: string;
  observaciones?: string | null;
  priority: RepairPriority;
  created_at: string;
  fecha_informado: string;
  created_by?: string | null;
  repair_type_id?: string | null;
  repair_type_name: string;
  status_id: string;
  status_name: string;
  status_category: StatusCategory;
  responsible_id?: string | null;
  responsible_name?: string | null;
  project_id: string;
  project_sigest?: string | null;
  project_poligono?: string | null;
  // Trazabilidad de CTOs compartidas (para identificar claramente reparos masivos vs individuales)
  linked_ctos: LinkedCtoRef[];
  linked_ctos_count: number;
  // Acciones / eventos consultados directamente desde public.repair_events
  latest_action?: Mop2RepairActionEvent | null;
  action_history: Mop2RepairActionEvent[];
}

export type Mop2ActivityReadiness = 'available' | 'blocked' | 'enabled';

export interface Mop2CtoRepairCount {
  total: number;
  open: number;
  pending: number;
  verification: number;
  closed: number;
  hasMassive: boolean;
}

export interface Mop2HistoricalRepair {
  id: string;
  repair_type_name: string;
  description: string;
  status_name: string;
  status_category: StatusCategory;
  created_at: string;
}

export interface Mop2RepairObservationPreview {
  text: string;
  source: 'action' | 'repair_note' | 'repair_description';
  repair_id: string;
  event_type?: EventType | null;
  created_at: string;
}

export interface Mop2BoardCto extends MopCto {
  repairCounts: Mop2CtoRepairCount;
  activityReadiness: Mop2ActivityReadiness;
  needsClosureVerification: boolean;
  isInstCompleted: boolean;
  isCertCompleted: boolean;
  historicalRepairs?: Mop2HistoricalRepair[];
  latestRepairObservation?: Mop2RepairObservationPreview | null;
}

export interface Mop2Metrics {
  total: number;
  withOpenRepairs: number;
  blockedByRepairs: number;
  enabledAfterRepairs: number;
  verifyClosure: number;
  pendingInstallation: number;
  pendingCertification: number;
}

export type Mop2MetricFilterKey =
  | 'all'
  | 'blocked'
  | 'enabled'
  | 'with_repairs'
  | 'verify_closure'
  | 'pending_inst'
  | 'pending_cert';

export type Mop2CertCompletoRepairsFilter = 'all' | 'with' | 'without';

export interface Mop2ExistingRepairCandidate {
  id: string;
  project_id: string;
  sigest: string;
  poligono: string;
  central?: string | null;
  description: string;
  observaciones?: string | null;
  priority: RepairPriority;
  repair_type_name: string;
  status_name: string;
  status_category: StatusCategory;
  responsible_name?: string | null;
  created_at: string;
  fecha_informado: string;
  already_linked_to_cto: boolean;
  linked_ctos_count: number;
  same_project: boolean;
}

export interface CreateMop2RepairPayload {
  ctoIds: string[];
  repairTypeId: string;
  observation: string;
  linkType: 'individual' | 'masiva';
  responsibleChoice: string;
  customResponsibleName?: string;
}

export interface CreateMop2RepairResult {
  success: boolean;
  repairId?: string;
  projectId?: string;
  linkedCount?: number;
  responsibleId?: string;
  responsibleName?: string;
  error?: string;
  migrationPending?: boolean;
}

export interface LinkExistingRepairPayload {
  repairId: string;
  ctoIds: string[];
  linkType?: RepairCtoLinkType;
}

export interface Mop2PolygonOption {
  key: string;
  sigest: string;
  poligono: string;
  central?: string | null;
  ctosCount: number;
}

export interface Mop2CtoWithCounts extends MopCto {
  repairCounts?: Mop2CtoRepairCount;
  needsClosureVerification?: boolean;
}

export type Mop2CatalogData = {
  repairTypes: RepairType[];
  repairStatuses: RepairStatus[];
};

export interface Mop2ObrasEmailRepair {
  id: string;
  project_id: string;
  sigest: string;
  poligono: string;
  polygon_key: string;
  central?: string | null;
  repair_type_name: string;
  description: string;
  observaciones?: string | null;
  status_name: string;
  status_category: StatusCategory;
  responsible_name?: string | null;
  created_at: string;
  cto_numbers: string[];
  ctos_count: number;
  is_massive: boolean;
  is_historical_unlinked: boolean;
}

export interface Mop2ObrasEmailPolygon {
  polygon_key: string;
  sigest: string;
  poligono: string;
  central?: string | null;
  repairs_count: number;
  repairs: Mop2ObrasEmailRepair[];
}
