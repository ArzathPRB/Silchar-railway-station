export type CirculationScenario = 'peak' | 'offpeak' | 'evacuation';

export type CirculationOriginHub = 'taxi' | 'bus' | 'auto' | 'parking';

export interface CirculationLayerToggles {
  showArrival: boolean;
  showDeparture: boolean;
  showTicketingPath: boolean;
  showAccessible: boolean;
  showEvacuation: boolean;
  showConflicts: boolean;
  showHeatmap: boolean;
  showBottlenecks: boolean;
  showAgents: boolean;
  showNavGraph: boolean;
}

export interface CirculationSimConfig {
  scenario: CirculationScenario;
  passengerCount: number; // 40 - 400 active simulated agents
  walkingSpeedMps: number; // 0.75 - 1.80 m/s nominal unimpeded speed
  targetPlatformIndex: number | 'all'; // 'all' or 0..(platformCount-1)
  originHub: CirculationOriginHub;
  isPlaying: boolean;
  simSpeed: 0.5 | 1 | 2 | 4;
  layers: CirculationLayerToggles;
}

export type NavZoneType =
  | 'mobility'
  | 'roadCrossing'
  | 'plaza'
  | 'portal'
  | 'ticketing'
  | 'concourse'
  | 'mezzanine'
  | 'fob'
  | 'stair'
  | 'ramp'
  | 'lift'
  | 'platform'
  | 'safeAssembly';

export interface NavNode {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  zone: NavZoneType;
  platformIndex?: number;
}

export interface NavEdge {
  id: string;
  from: string;
  to: string;
  distanceM: number;
  clearWidthM: number;
  accessible: boolean;
  speedMultiplier: number; // e.g., 1.0 level, 0.62 stair, 0.78 ramp, 0.55 lift effective
  dwellPenaltySec: number; // e.g., lift wait / ticketing queue dwell
  zone: NavZoneType;
  label: string;
}

export interface NavGraph {
  nodes: Map<string, NavNode>;
  edges: NavEdge[];
  adjacency: Map<string, Array<{ edge: NavEdge; neighborId: string }>>;
}

export type RouteCategoryId =
  | 'arrival'
  | 'departure'
  | 'ticketingToPlatform'
  | 'accessible'
  | 'evacuation';

export interface ComputedRouteSummary {
  id: RouteCategoryId;
  label: string;
  colorHex: string;
  nodeIds: string[];
  points: Array<{ x: number; y: number; z: number }>;
  distanceM: number;
  estimatedTimeSec: number;
  accessible: boolean;
  includesTicketing: boolean;
}

export interface BottleneckReportItem {
  id: string;
  edgeId: string;
  label: string;
  zone: NavZoneType;
  x: number;
  y: number;
  z: number;
  clearWidthM: number;
  flowPaxPerMin: number;
  capacityPaxPerMin: number;
  utilizationRatio: number; // > 1.0 means over practical capacity
  densityPaxPerM2: number;
  severity: 'moderate' | 'high' | 'critical';
}

export interface ConflictZoneReportItem {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  pedCrossingPerMin: number;
  vehicularZone: string;
  riskLevel: 'low' | 'moderate' | 'elevated';
}

export interface HeatmapHoverSample {
  x: number;
  z: number;
  densityPaxPerM2: number;
  losGrade: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  zoneHint: string;
}

export interface CirculationMetrics {
  scenario: CirculationScenario;
  activeAgents: number;
  simElapsedSec: number;
  routes: ComputedRouteSummary[];
  primaryDistanceM: number; // Entry -> Ticketing -> Target Platform shortest distance
  primaryWalkTimeSec: number; // Entry -> Ticketing -> Target Platform walk time
  arrivalDistanceM: number;
  arrivalWalkTimeSec: number;
  accessibleDistanceM: number;
  accessibleWalkTimeSec: number;
  evacuationDistanceM: number;
  evacuationWalkTimeSec: number;
  meanDensityPaxPerM2: number;
  peakDensityPaxPerM2: number;
  losGrade: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  bottlenecks: BottleneckReportItem[];
  conflicts: ConflictZoneReportItem[];
  navNodeCount: number;
  navEdgeCount: number;
}

export const CIRCULATION_DISCLAIMER =
  'Illustrative pedestrian simulation calculated from the parametric 3D geometry and user-defined parameters. Not a certified railway capacity, Fruin LOS, or NFPA/NBC life-safety evacuation assessment.';

export const DEFAULT_CIRCULATION_CONFIG: CirculationSimConfig = {
  scenario: 'peak',
  passengerCount: 220,
  walkingSpeedMps: 1.25,
  targetPlatformIndex: 'all',
  originHub: 'taxi',
  isPlaying: true,
  simSpeed: 1,
  layers: {
    showArrival: true,
    showDeparture: true,
    showTicketingPath: true,
    showAccessible: true,
    showEvacuation: false,
    showConflicts: true,
    showHeatmap: true,
    showBottlenecks: true,
    showAgents: true,
    showNavGraph: false,
  },
};

const CIRC_STORAGE_KEY = 'scl_station_circulation_v3';

export function loadCirculationConfig(): CirculationSimConfig {
  try {
    const raw = window.localStorage.getItem(CIRC_STORAGE_KEY);
    if (!raw) return cloneDefaultCirc();
    const p = JSON.parse(raw) as Partial<CirculationSimConfig>;
    const scenario: CirculationScenario =
      p.scenario === 'peak' || p.scenario === 'offpeak' || p.scenario === 'evacuation'
        ? p.scenario
        : 'peak';
    const originHub: CirculationOriginHub =
      p.originHub === 'taxi' ||
      p.originHub === 'bus' ||
      p.originHub === 'auto' ||
      p.originHub === 'parking'
        ? p.originHub
        : 'taxi';
    const simSpeed =
      p.simSpeed === 0.5 || p.simSpeed === 1 || p.simSpeed === 2 || p.simSpeed === 4
        ? p.simSpeed
        : 1;
    const layers: CirculationLayerToggles = {
      ...DEFAULT_CIRCULATION_CONFIG.layers,
      ...(p.layers ?? {}),
    };
    return {
      scenario,
      passengerCount: clampNum(p.passengerCount, 40, 400, DEFAULT_CIRCULATION_CONFIG.passengerCount),
      walkingSpeedMps: clampNum(
        p.walkingSpeedMps,
        0.75,
        1.8,
        DEFAULT_CIRCULATION_CONFIG.walkingSpeedMps,
      ),
      targetPlatformIndex:
        p.targetPlatformIndex === 'all' || typeof p.targetPlatformIndex === 'number'
          ? p.targetPlatformIndex
          : 'all',
      originHub,
      isPlaying: typeof p.isPlaying === 'boolean' ? p.isPlaying : true,
      simSpeed,
      layers,
    };
  } catch {
    return cloneDefaultCirc();
  }
}

export function saveCirculationConfig(config: CirculationSimConfig): void {
  try {
    window.localStorage.setItem(CIRC_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota errors
  }
}

function cloneDefaultCirc(): CirculationSimConfig {
  return {
    ...DEFAULT_CIRCULATION_CONFIG,
    layers: { ...DEFAULT_CIRCULATION_CONFIG.layers },
  };
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

export function densityToLosGrade(densityPaxPerM2: number): 'A' | 'B' | 'C' | 'D' | 'E' | 'F' {
  if (densityPaxPerM2 < 0.27) return 'A';
  if (densityPaxPerM2 < 0.43) return 'B';
  if (densityPaxPerM2 < 0.72) return 'C';
  if (densityPaxPerM2 < 1.08) return 'D';
  if (densityPaxPerM2 < 2.17) return 'E';
  return 'F';
}
