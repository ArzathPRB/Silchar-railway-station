import type { ArchitecturalConceptId, ParametricConfig, StationMetrics } from './station';

export interface DesignConstraints {
  maxBuildingFootprintM2: number;
  maxBuildingHeightM: number;
  maxStructuralSpanM: number;
  minCoveredPlatformPct: number;
  minSetbackClearanceM: number;
  maxGroundCoveragePct: number;
}

export const DEFAULT_DESIGN_CONSTRAINTS: DesignConstraints = {
  maxBuildingFootprintM2: 6500,
  maxBuildingHeightM: 17.5,
  maxStructuralSpanM: 40,
  minCoveredPlatformPct: 65,
  minSetbackClearanceM: 8,
  maxGroundCoveragePct: 35,
};

export type ValidationSeverity = 'pass' | 'warning' | 'error';
export type ValidationCategory = 'geometry' | 'overlap' | 'constraint';

export interface ValidationIssue {
  id: string;
  category: ValidationCategory;
  severity: ValidationSeverity;
  title: string;
  detail: string;
  actualValue: string;
  limitValue: string;
}

export interface ValidationReport {
  status: ValidationSeverity;
  passCount: number;
  warningCount: number;
  errorCount: number;
  issues: ValidationIssue[];
}

export interface EnvironmentalMetrics {
  solarAltitudeDeg: number;
  solarAzimuthDeg: number;
  solarDirectionLabel: string;
  conceptualSolarExposureKWhM2Day: number;
  shadingEffectivenessPct: number;
  shadedPedestrianAreaM2: number;
  roofOverhangShadeM2: number;
  platformCanopyShadeM2: number;
  pergolaAndTreeShadeM2: number;
  annualRainwaterLiters: number;
  annualRainwaterML: number;
  peakMonsoonRunoffKL: number;
}

export type GenerativeAlternativeId = 'A' | 'B' | 'C';

export interface GenerativeAlternative {
  id: GenerativeAlternativeId;
  title: string;
  subtitle: string;
  objective: string;
  conceptId: ArchitecturalConceptId;
  params: ParametricConfig;
  metrics: StationMetrics;
  envMetrics: EnvironmentalMetrics;
  groundCoveragePercent: number;
  validationSummary: {
    errors: number;
    warnings: number;
  };
}

const CONSTRAINTS_STORAGE_KEY = 'scl_station_constraints_v4';

export function loadDesignConstraints(): DesignConstraints {
  try {
    const raw = window.localStorage.getItem(CONSTRAINTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DESIGN_CONSTRAINTS };
    const parsed = JSON.parse(raw) as Partial<DesignConstraints>;
    return {
      maxBuildingFootprintM2: clampConstraint(
        parsed.maxBuildingFootprintM2,
        2500,
        12000,
        DEFAULT_DESIGN_CONSTRAINTS.maxBuildingFootprintM2,
      ),
      maxBuildingHeightM: clampConstraint(
        parsed.maxBuildingHeightM,
        10,
        24,
        DEFAULT_DESIGN_CONSTRAINTS.maxBuildingHeightM,
      ),
      maxStructuralSpanM: clampConstraint(
        parsed.maxStructuralSpanM,
        20,
        50,
        DEFAULT_DESIGN_CONSTRAINTS.maxStructuralSpanM,
      ),
      minCoveredPlatformPct: clampConstraint(
        parsed.minCoveredPlatformPct,
        25,
        100,
        DEFAULT_DESIGN_CONSTRAINTS.minCoveredPlatformPct,
      ),
      minSetbackClearanceM: clampConstraint(
        parsed.minSetbackClearanceM,
        2,
        25,
        DEFAULT_DESIGN_CONSTRAINTS.minSetbackClearanceM,
      ),
      maxGroundCoveragePct: clampConstraint(
        parsed.maxGroundCoveragePct,
        10,
        75,
        DEFAULT_DESIGN_CONSTRAINTS.maxGroundCoveragePct,
      ),
    };
  } catch {
    return { ...DEFAULT_DESIGN_CONSTRAINTS };
  }
}

export function saveDesignConstraints(c: DesignConstraints): void {
  try {
    window.localStorage.setItem(CONSTRAINTS_STORAGE_KEY, JSON.stringify(c));
  } catch {
    // Ignore storage quota errors
  }
}

function clampConstraint(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

export const OPTIMIZATION_DISCLAIMER =
  'Conceptual computational geometry, solar exposure, rainwater catchment, and comparative material calculations derived strictly from current parametric geometry and explicit inputs—not certified structural engineering, wind/seismic safety, or energy compliance.';
