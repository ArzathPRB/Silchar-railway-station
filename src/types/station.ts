import type { BimCategory, BimLevel, BimMaterialGroup } from './bim';

export type ArchitecturalConceptId = 'A' | 'B' | 'C';

export type VisualizationMode =
  | 'architecture'
  | 'structure'
  | 'circulation'
  | 'sustainability'
  | 'masterplan'
  | 'bim';

export type CameraPreset =
  | 'aerial'
  | 'front'
  | 'rear'
  | 'side'
  | 'top'
  | 'walkthrough';

export type ProjectionMode = 'perspective' | 'orthographic';

export type TimeOfDayMode = 'day' | 'night';

export type ClipAxis = 'x' | 'y' | 'z';

export type LayerKey =
  | 'roof'
  | 'structure'
  | 'facade'
  | 'interior'
  | 'platforms'
  | 'trains'
  | 'fob'
  | 'retail'
  | 'plazas'
  | 'vehicles'
  | 'landscape'
  | 'drainage'
  | 'people'
  | 'context'
  | 'existingContext'
  | 'siteBoundaries';

export interface ParametricConfig {
  stationLength: number; // meters (80 - 168)
  stationWidth: number; // meters (24 - 44)
  buildingHeight: number; // meters (10 - 19)
  roofCurvature: number; // 0.0 - 1.0 normalized wave/arch amplitude
  roofSlope: number; // 0.0 - 0.30 transverse rise/run roof pitch slope
  roofOverhang: number; // meters (2.5 - 9.0) monsoon eave cantilever
  baySpacing: number; // meters (8 - 16) structural grid spacing
  platformCount: number; // count (2 - 6)
  platformLength: number; // meters (140 - 240) platform deck length
  platformWidth: number; // meters (6.0 - 11.0)
  facadeTransparency: number; // 0.25 - 0.90 glazing openness / opening ratio
  canopyCoverage: number; // 0.35 - 1.00 platform shelter coverage ratio
  landscapeDensity: number; // 0.20 - 1.00 tropical vegetation density
}

export interface SustainabilityConfig {
  solarHour: number; // 6.5 - 17.5 local solar time
  season: 'monsoon' | 'winter' | 'equinox';
  showRainwater: boolean;
  showShading: boolean;
  annualRainfallMm: number; // mm/yr editable rainfall assumption (Silchar baseline ~3180)
  runoffCoefficient: number; // 0.50 - 0.95 roof catchment runoff coefficient
}

export interface SectionClipConfig {
  enabled: boolean;
  axis: ClipAxis;
  position: number; // normalized -1 to 1
  invert: boolean;
}

export type LayerVisibility = Record<LayerKey, boolean>;

export interface LayerDefinition {
  key: LayerKey;
  label: string;
  group: 'Station Building' | 'Rail Infrastructure' | 'Site & Mobility';
  bimPrefix: string;
}

export interface BimMetadata {
  id: string;
  name: string;
  category: BimCategory;
  ifcClass: string;
  family: string;
  typeName: string;
  level: BimLevel;
  layer: LayerKey;
  system: string;
  material: string;
  materialGroup: BimMaterialGroup;
  dimensions: string;
  dimensionsMeters: { length: number; width: number; height: number };
  surfaceAreaM2: number;
  volumeM3: number;
  quantityCount: number;
  quantityUnit: string;
  coordinates: { x: number; y: number; z: number };
  quantityLabel: string;
  quantityValue: string;
  properties: Array<{ label: string; value: string }>;
  notes: string;
}

export interface StationMetrics {
  grossFloorAreaM2: number;
  buildingFootprintM2: number;
  roofSurfaceAreaM2: number;
  facadeSurfaceAreaM2: number;
  structuralBays: number;
  columnCount: number;
  structuralSpanM: number;
  coveredPlatformAreaM2: number;
  landscapeCoveragePercent: number;
  landscapeAreaM2: number;
  overhangAreaM2: number;
  estimatedSteelTonnes: number;
  estimatedConcreteM3: number;
  glazingAreaM2: number;
  platformTotalLengthM: number;
  monsoonCatchmentKLD: number; // Illustrative conceptual estimate (kL/day peak monsoon)
  annualHarvestML: number; // Illustrative annual rainwater potential (Million Litres)
  treeCount: number;
}

export interface ConceptDefinition {
  id: ArchitecturalConceptId;
  shortLabel: string;
  name: string;
  subtitle: string;
  summary: string;
  paletteSwatches: string[];
  recommendedParams: ParametricConfig;
}

export const LAYER_DEFINITIONS: LayerDefinition[] = [
  { key: 'roof', label: 'Parametric Roof Shell', group: 'Station Building', bimPrefix: 'SCL-ROF' },
  { key: 'structure', label: 'Trusses & Y-Columns', group: 'Station Building', bimPrefix: 'SCL-STR' },
  { key: 'facade', label: 'Glass & Screen Façade', group: 'Station Building', bimPrefix: 'SCL-FAC' },
  { key: 'interior', label: 'Concourse, Ticketing & Waiting', group: 'Station Building', bimPrefix: 'SCL-INT' },
  { key: 'retail', label: 'Commercial & Retail Wings', group: 'Station Building', bimPrefix: 'SCL-RET' },
  { key: 'drainage', label: 'Monsoon Gutters & Cisterns', group: 'Station Building', bimPrefix: 'SCL-DRN' },
  { key: 'platforms', label: 'Platforms, Tracks & OHE', group: 'Rail Infrastructure', bimPrefix: 'SCL-PLT' },
  { key: 'fob', label: 'Foot Overbridge, Lifts & Ramps', group: 'Rail Infrastructure', bimPrefix: 'SCL-FOB' },
  { key: 'trains', label: 'Rolling Stock (Coaches)', group: 'Rail Infrastructure', bimPrefix: 'SCL-TRN' },
  { key: 'plazas', label: 'Arrival & Departure Plazas', group: 'Site & Mobility', bimPrefix: 'SCL-PLZ' },
  { key: 'vehicles', label: 'Bus, Taxi & Auto-Rickshaw Bays', group: 'Site & Mobility', bimPrefix: 'SCL-MOB' },
  { key: 'landscape', label: 'Tropical Flora & Pathways', group: 'Site & Mobility', bimPrefix: 'SCL-LND' },
  { key: 'people', label: 'Human-Scale Figures', group: 'Site & Mobility', bimPrefix: 'SCL-HUM' },
  { key: 'context', label: 'Barak Valley Terrain & Roads', group: 'Site & Mobility', bimPrefix: 'SCL-SIT' },
  { key: 'existingContext', label: 'Existing Rail & Urban Context', group: 'Site & Mobility', bimPrefix: 'SCL-EXS' },
  { key: 'siteBoundaries', label: 'Site Boundaries & Setbacks', group: 'Site & Mobility', bimPrefix: 'SCL-BND' },
];

export const DEFAULT_LAYERS: LayerVisibility = {
  roof: true,
  structure: true,
  facade: true,
  interior: true,
  platforms: true,
  trains: true,
  fob: true,
  retail: true,
  plazas: true,
  vehicles: true,
  landscape: true,
  drainage: true,
  people: true,
  context: true,
  existingContext: true,
  siteBoundaries: true,
};

export const ARCHITECTURAL_CONCEPTS: Record<ArchitecturalConceptId, ConceptDefinition> = {
  A: {
    id: 'A',
    shortLabel: 'Concept A',
    name: 'Assam Contemporary Regionalism',
    subtitle: 'Terracotta jaali · Timber soffit · Monsoon double-curved eaves',
    summary:
      'Translates Barak Valley vernacular pitched roofs and woven bamboo shading into a sweeping long-span steel-and-timber canopy with warm Assam terracotta screens.',
    paletteSwatches: ['#B65A3A', '#D5C5AF', '#3B4248', '#8FA9B5'],
    recommendedParams: {
      stationLength: 120,
      stationWidth: 32,
      buildingHeight: 13.5,
      roofCurvature: 0.65,
      roofSlope: 0.14,
      roofOverhang: 6.2,
      baySpacing: 12,
      platformCount: 4,
      platformLength: 180,
      platformWidth: 8.5,
      facadeTransparency: 0.62,
      canopyCoverage: 0.84,
      landscapeDensity: 0.78,
    },
  },
  B: {
    id: 'B',
    shortLabel: 'Concept B',
    name: 'Contemporary Brutalism',
    subtitle: 'Board-formed concrete · Deep coffered ribs · Sculpted piers',
    summary:
      'Monumental monolithic cast-in-situ concrete folds, deep solar brise-soleil blades, and exposed structural V-piers engineered for Assam seismic resilience and heavy monsoon durability.',
    paletteSwatches: ['#8C8A84', '#5A5B5E', '#3A3B3E', '#768894'],
    recommendedParams: {
      stationLength: 128,
      stationWidth: 34,
      buildingHeight: 15.0,
      roofCurvature: 0.22,
      roofSlope: 0.06,
      roofOverhang: 5.5,
      baySpacing: 10,
      platformCount: 4,
      platformLength: 185,
      platformWidth: 8.5,
      facadeTransparency: 0.45,
      canopyCoverage: 0.78,
      landscapeDensity: 0.55,
    },
  },
  C: {
    id: 'C',
    shortLabel: 'Concept C',
    name: 'Performance-Driven Parametric',
    subtitle: 'Diagrid steel shell · Perforated aluminum louvers · High daylighting',
    summary:
      'Computationally sculpted free-form metallic roof shell with exposed triangulated diagrid ribs, daylight clerestory monitors, and responsive aluminum shading fins.',
    paletteSwatches: ['#D2D7DC', '#52616B', '#2C343A', '#7AB4CC'],
    recommendedParams: {
      stationLength: 136,
      stationWidth: 36,
      buildingHeight: 14.5,
      roofCurvature: 0.92,
      roofSlope: 0.16,
      roofOverhang: 7.4,
      baySpacing: 11,
      platformCount: 5,
      platformLength: 195,
      platformWidth: 9.0,
      facadeTransparency: 0.78,
      canopyCoverage: 0.9,
      landscapeDensity: 0.72,
    },
  },
};

export interface PersistedWorkspaceState {
  concept: ArchitecturalConceptId;
  params: ParametricConfig;
  timeOfDay: TimeOfDayMode;
}

const STORAGE_KEY = 'scl_station_parametric_state_v1';

export function loadPersistedState(): PersistedWorkspaceState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        concept: 'A',
        params: { ...ARCHITECTURAL_CONCEPTS.A.recommendedParams },
        timeOfDay: 'day',
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceState>;
    const concept: ArchitecturalConceptId =
      parsed.concept === 'A' || parsed.concept === 'B' || parsed.concept === 'C'
        ? parsed.concept
        : 'A';
    const base = ARCHITECTURAL_CONCEPTS[concept].recommendedParams;
    const p = parsed.params;
    return {
      concept,
      timeOfDay: parsed.timeOfDay === 'night' ? 'night' : 'day',
      params: {
        stationLength: clampNum(p?.stationLength, 80, 168, base.stationLength),
        stationWidth: clampNum(p?.stationWidth, 24, 44, base.stationWidth),
        buildingHeight: clampNum(p?.buildingHeight, 10, 19, base.buildingHeight),
        roofCurvature: clampNum(p?.roofCurvature, 0, 1, base.roofCurvature),
        roofSlope: clampNum(p?.roofSlope, 0, 0.3, base.roofSlope),
        roofOverhang: clampNum(p?.roofOverhang, 2.5, 9, base.roofOverhang),
        baySpacing: clampNum(p?.baySpacing, 8, 16, base.baySpacing),
        platformCount: Math.round(clampNum(p?.platformCount, 2, 6, base.platformCount)),
        platformLength: Math.round(clampNum(p?.platformLength, 140, 240, base.platformLength)),
        platformWidth: clampNum(p?.platformWidth, 6, 11, base.platformWidth),
        facadeTransparency: clampNum(p?.facadeTransparency, 0.25, 0.9, base.facadeTransparency),
        canopyCoverage: clampNum(p?.canopyCoverage, 0.35, 1, base.canopyCoverage),
        landscapeDensity: clampNum(p?.landscapeDensity, 0.2, 1, base.landscapeDensity),
      },
    };
  } catch {
    return {
      concept: 'A',
      params: { ...ARCHITECTURAL_CONCEPTS.A.recommendedParams },
      timeOfDay: 'day',
    };
  }
}

export function savePersistedState(state: PersistedWorkspaceState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in private contexts
  }
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

export const PORTFOLIO_INFO = {
  project: 'SCL — Gateway to Barak Valley (V4.0)',
  location: 'Silchar Railway Station (Station Code: SCL), Assam, India · 24.83°N, 92.78°E',
  category: 'Computational Parametric Design, Site Master Planning & Crowd Intelligence',
  discipline: 'Architecture × Computational Optimization × Urban Flow × BIM',
  status: 'Independent Conceptual Proof of Work (V4.0)',
  disclaimer:
    'This is an independent conceptual design study and is not an official proposal commissioned by Indian Railways or Creative Group LLP.',
  assumptionsNote:
    'All spatial dimensions, site boundaries, building setbacks, approach roads, railway alignments, pedestrian circulation simulations, solar exposure proxies, rainwater potentials, generative comparisons, and material quantities are illustrative conceptual calculations from model geometry — not certified engineering, structural safety, or energy compliance assessments.',
};
