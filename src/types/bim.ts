export const BIM_CATEGORIES = [
  'Walls',
  'Floors',
  'Roofs',
  'Columns',
  'Beams',
  'Doors',
  'Windows',
  'Structural trusses',
  'Platforms',
  'Railway tracks',
  'Landscape',
  'Circulation elements',
] as const;

export type BimCategory = (typeof BIM_CATEGORIES)[number];

export const BIM_LEVELS = [
  'Level 0 · Site (+0.00m)',
  'Level 0 · Concourse (+0.60m)',
  'Level 0 · Platform (+0.95m)',
  'Level 1 · Mezzanine (+5.90m)',
  'Level 1 · FOB (+6.35m)',
  'Roof Level (+13.50m+)',
] as const;

export type BimLevel = (typeof BIM_LEVELS)[number];

export type BimMaterialGroup =
  | 'concrete'
  | 'steel'
  | 'glazing'
  | 'roofing'
  | 'landscape'
  | 'paving'
  | 'rail'
  | 'other';

export const BIM_CATEGORY_COLORS: Record<BimCategory, string> = {
  Walls: '#E07A5F',
  Floors: '#8D99AE',
  Roofs: '#D97742',
  Columns: '#38BDF8',
  Beams: '#60A5FA',
  Doors: '#FBBF24',
  Windows: '#67E8F9',
  'Structural trusses': '#A78BFA',
  Platforms: '#F472B6',
  'Railway tracks': '#94A3B8',
  Landscape: '#34D399',
  'Circulation elements': '#FACC15',
};

export const BIM_CATEGORY_TO_IFC: Record<BimCategory, string> = {
  Walls: 'IfcWall',
  Floors: 'IfcSlab',
  Roofs: 'IfcRoof',
  Columns: 'IfcColumn',
  Beams: 'IfcBeam',
  Doors: 'IfcDoor',
  Windows: 'IfcWindow',
  'Structural trusses': 'IfcMember',
  Platforms: 'IfcSlab',
  'Railway tracks': 'IfcRail',
  Landscape: 'IfcGeographicElement',
  'Circulation elements': 'IfcStair',
};

export interface QtoRatesInr {
  concretePerM3: number;
  steelPerTonne: number;
  floorPerM2: number;
  roofPerM2: number;
  glazingPerM2: number;
  landscapePerM2: number;
  platformPerM2: number;
  trackPerMeter: number;
}

export const DEFAULT_QTO_RATES_INR: QtoRatesInr = {
  concretePerM3: 8400,
  steelPerTonne: 108000,
  floorPerM2: 3250,
  roofPerM2: 5600,
  glazingPerM2: 7800,
  landscapePerM2: 1450,
  platformPerM2: 4900,
  trackPerMeter: 24500,
};

export interface QtoScheduleItem {
  id: string;
  label: string;
  categoryScope: string;
  quantity: number;
  unit: string;
  rateKey: keyof QtoRatesInr | null;
  unitRateInr: number | null;
  estimatedCostInr: number;
  derivationNote: string;
}

export interface QtoReport {
  items: QtoScheduleItem[];
  concreteVolumeM3: number;
  structuralSteelTonnes: number;
  structuralSteelVolumeM3: number;
  floorAreaM2: number;
  roofAreaM2: number;
  glazingAreaM2: number;
  landscapeAreaM2: number;
  elementCountTotal: number;
  categoryCounts: Record<BimCategory, number>;
  totalEstimatedCostInr: number;
  disclaimer: string;
}

export type BimQaSeverity = 'pass' | 'warning' | 'error';

export type BimQaCheckType =
  | 'duplicate_id'
  | 'missing_metadata'
  | 'invalid_dimensions'
  | 'missing_material'
  | 'geometric_clash'
  | 'unclassified_elements';

export interface BimQaIssue {
  id: string;
  checkType: BimQaCheckType;
  title: string;
  severity: BimQaSeverity;
  detail: string;
  affectedIds: string[];
  focusId?: string;
}

export interface BimQaReport {
  timestampIso: string;
  totalElementsChecked: number;
  totalSceneMeshesChecked: number;
  passCount: number;
  warningCount: number;
  errorCount: number;
  clashPairsCount: number;
  unclassifiedMeshesCount: number;
  issues: BimQaIssue[];
}

export interface IfcValidationResult {
  valid: boolean;
  schema: string;
  entityCount: number;
  spatialContainmentCount: number;
  errors: string[];
}

export const BIM_QTO_DISCLAIMER =
  'Conceptual geometric model quantities derived from 3D BIM meshes & parametric ratios. Preliminary INR rates are user-editable conceptual allowances—not validated BOQ or construction tender quantities.';

const QTO_RATES_STORAGE_KEY = 'scl_bim_qto_rates_v5';

export function loadQtoRatesInr(): QtoRatesInr {
  try {
    const raw = window.localStorage.getItem(QTO_RATES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_QTO_RATES_INR };
    const p = JSON.parse(raw) as Partial<QtoRatesInr>;
    const num = (v: unknown, fb: number) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fb;
    return {
      concretePerM3: num(p.concretePerM3, DEFAULT_QTO_RATES_INR.concretePerM3),
      steelPerTonne: num(p.steelPerTonne, DEFAULT_QTO_RATES_INR.steelPerTonne),
      floorPerM2: num(p.floorPerM2, DEFAULT_QTO_RATES_INR.floorPerM2),
      roofPerM2: num(p.roofPerM2, DEFAULT_QTO_RATES_INR.roofPerM2),
      glazingPerM2: num(p.glazingPerM2, DEFAULT_QTO_RATES_INR.glazingPerM2),
      landscapePerM2: num(p.landscapePerM2, DEFAULT_QTO_RATES_INR.landscapePerM2),
      platformPerM2: num(p.platformPerM2, DEFAULT_QTO_RATES_INR.platformPerM2),
      trackPerMeter: num(p.trackPerMeter, DEFAULT_QTO_RATES_INR.trackPerMeter),
    };
  } catch {
    return { ...DEFAULT_QTO_RATES_INR };
  }
}

export function saveQtoRatesInr(rates: QtoRatesInr): void {
  try {
    window.localStorage.setItem(QTO_RATES_STORAGE_KEY, JSON.stringify(rates));
  } catch {
    // ignore storage limits
  }
}

export function formatInrCompact(amount: number): string {
  if (!Number.isFinite(amount)) return '₹0';
  if (amount >= 1e7) {
    return `₹${(amount / 1e7).toFixed(2)} Cr`;
  }
  if (amount >= 1e5) {
    return `₹${(amount / 1e5).toFixed(2)} L`;
  }
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}
