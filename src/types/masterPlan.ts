export interface SitePoint2D {
  x: number; // meters, +X = East, -X = West
  z: number; // meters, +Z = South (City), -Z = North (Rail Corridor)
}

export interface SetbackConfig {
  frontSouth: number; // meters from South (city road) boundary
  rearNorth: number; // meters from North (rail corridor) boundary
  westSide: number; // meters from West boundary
  eastSide: number; // meters from East boundary
}

export interface AlignmentCorrectionConfig {
  railBearingDeg: number; // -20 to +20 deg manual correction around E-W axis
  railOffsetZ: number; // -25 to +25 m North-South shift of existing track centerline
  approachAngleDeg: number; // -35 to +35 deg manual correction of main approach road
  approachOffsetX: number; // -45 to +45 m East-West offset of approach junction
  approachWidthM: number; // 12 to 28 m carriageway width
}

export interface ReferenceUnderlayConfig {
  imageDataUrl: string | null;
  fileName: string | null;
  naturalWidth: number;
  naturalHeight: number;
  widthMeters: number; // real-world width represented by the image in meters
  offsetX: number; // meters
  offsetZ: number; // meters
  rotationDeg: number; // degrees clockwise in plan
  opacity: number; // 0.05 to 1.0
  visible: boolean;
}

export interface MasterPlanLayerToggles {
  showExisting: boolean;
  showProposed: boolean;
  showApproachRoads: boolean;
  showPlazas: boolean;
  showMultimodal: boolean;
  showCirculation: boolean;
  showParking: boolean;
  showPlatformConnectivity: boolean;
  showLandscapeBuffers: boolean;
  showBoundariesAndSetbacks: boolean;
}

export interface MasterPlanConfig {
  siteBoundary: SitePoint2D[]; // Ordered clockwise/CCW polygon vertices in meters
  setbacks: SetbackConfig;
  alignment: AlignmentCorrectionConfig;
  underlay: ReferenceUnderlayConfig;
  layers: MasterPlanLayerToggles;
}

export interface SiteComputedMetrics {
  siteAreaM2: number;
  siteAreaHectares: number;
  sitePerimeterM: number;
  buildableAreaM2: number;
  proposedStationFootprintM2: number;
  groundCoveragePercent: number;
  setbackCompliant: boolean;
  minClearanceM: number;
}

export type MasterPlanToolMode = 'pan' | 'editBoundary' | 'measure' | 'calibrate';

export const DEFAULT_SITE_BOUNDARY: SitePoint2D[] = [
  { x: -115, z: -72 },
  { x: 115, z: -72 },
  { x: 122, z: 96 },
  { x: -122, z: 96 },
];

export const DEFAULT_MASTER_PLAN_CONFIG: MasterPlanConfig = {
  siteBoundary: DEFAULT_SITE_BOUNDARY.map((p) => ({ ...p })),
  setbacks: {
    frontSouth: 12,
    rearNorth: 9,
    westSide: 10,
    eastSide: 10,
  },
  alignment: {
    railBearingDeg: 0,
    railOffsetZ: 0,
    approachAngleDeg: 0,
    approachOffsetX: 0,
    approachWidthM: 20,
  },
  underlay: {
    imageDataUrl: null,
    fileName: null,
    naturalWidth: 0,
    naturalHeight: 0,
    widthMeters: 360,
    offsetX: 0,
    offsetZ: 12,
    rotationDeg: 0,
    opacity: 0.65,
    visible: true,
  },
  layers: {
    showExisting: true,
    showProposed: true,
    showApproachRoads: true,
    showPlazas: true,
    showMultimodal: true,
    showCirculation: true,
    showParking: true,
    showPlatformConnectivity: true,
    showLandscapeBuffers: true,
    showBoundariesAndSetbacks: true,
  },
};

export const MASTER_PLAN_DISCLAIMER =
  'Illustrative conceptual site context only. Site boundaries, setback lines, approach roads, and railway alignments are unverified geometry and must be manually corrected or calibrated against an official survey/satellite underlay.';

/**
 * Shoelace polygon area in square meters
 */
export function computePolygonAreaM2(pts: SitePoint2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return Math.abs(sum) * 0.5;
}

export function computePolygonPerimeterM(pts: SitePoint2D[]): number {
  if (pts.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return total;
}

/**
 * Compute an inward-offset setback polygon from an arbitrary convex/near-convex polygon
 * using directional setbacks (North = -Z, South = +Z, West = -X, East = +X).
 */
export function computeSetbackPolygon(
  pts: SitePoint2D[],
  setbacks: SetbackConfig,
): SitePoint2D[] {
  if (pts.length < 3) return [];
  // Ensure consistent winding (clockwise in XZ where area > 0 with signed sum)
  let signedArea = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    signedArea += a.x * b.z - b.x * a.z;
    cx += a.x;
    cz += a.z;
  }
  cx /= pts.length;
  cz /= pts.length;

  const lines: Array<{ px: number; pz: number; dx: number; dz: number }> = [];

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const len = Math.hypot(ex, ez) || 1;
    // Candidate inward normal pointing toward centroid
    let nx = -ez / len;
    let nz = ex / len;
    const midX = (a.x + b.x) * 0.5;
    const midZ = (a.z + b.z) * 0.5;
    if (nx * (cx - midX) + nz * (cz - midZ) < 0) {
      nx = -nx;
      nz = -nz;
    }

    // Blend directional setback based on outward normal orientation (-nx, -nz)
    const outX = -nx;
    const outZ = -nz;
    const sbH = outX < 0 ? setbacks.westSide * Math.abs(outX) : setbacks.eastSide * Math.abs(outX);
    const sbV = outZ < 0 ? setbacks.rearNorth * Math.abs(outZ) : setbacks.frontSouth * Math.abs(outZ);
    const dist = Math.hypot(sbH, sbV) || (sbH + sbV);

    lines.push({
      px: a.x + nx * dist,
      pz: a.z + nz * dist,
      dx: ex / len,
      dz: ez / len,
    });
  }

  const out: SitePoint2D[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l1 = lines[(i - 1 + lines.length) % lines.length];
    const l2 = lines[i];
    const det = l1.dx * l2.dz - l1.dz * l2.dx;
    if (Math.abs(det) < 1e-4) {
      out.push({ x: l2.px, z: l2.pz });
    } else {
      const rx = l2.px - l1.px;
      const rz = l2.pz - l1.pz;
      const t = (rx * l2.dz - rz * l2.dx) / det;
      out.push({
        x: l1.px + l1.dx * t,
        z: l1.pz + l1.dz * t,
      });
    }
  }
  return out;
}

export function pointInPolygon(x: number, z: number, poly: SitePoint2D[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect =
      zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function computeSiteMetrics(
  config: MasterPlanConfig,
  stationLength: number,
  stationWidth: number,
): SiteComputedMetrics {
  const siteAreaM2 = Math.round(computePolygonAreaM2(config.siteBoundary));
  const siteAreaHectares = Number((siteAreaM2 / 10000).toFixed(2));
  const sitePerimeterM = Math.round(computePolygonPerimeterM(config.siteBoundary));
  const setbackPoly = computeSetbackPolygon(config.siteBoundary, config.setbacks);
  const buildableAreaM2 = Math.round(computePolygonAreaM2(setbackPoly));

  // Station concourse + side retail pavilions footprint
  const wingW = 14;
  const wingD = Math.min(18, stationWidth * 0.62);
  const proposedStationFootprintM2 = Math.round(
    stationLength * stationWidth + 2 * wingW * wingD,
  );

  const groundCoveragePercent =
    siteAreaM2 > 0
      ? Number(((proposedStationFootprintM2 / siteAreaM2) * 100).toFixed(1))
      : 0;

  // Check if the 4 corners of the station + retail wings fall inside the setback polygon
  const halfX = stationLength * 0.5 + wingW + 1.5;
  const halfZ = stationWidth * 0.5;
  const testCorners: SitePoint2D[] = [
    { x: -stationLength * 0.5, z: -halfZ },
    { x: stationLength * 0.5, z: -halfZ },
    { x: -halfX, z: halfZ },
    { x: halfX, z: halfZ },
  ];
  const setbackCompliant =
    setbackPoly.length >= 3 &&
    testCorners.every((c) => pointInPolygon(c.x, c.z, setbackPoly));

  // Estimate min clearance from station footprint corners to site boundary edges
  let minClearanceM = Infinity;
  for (const c of testCorners) {
    for (let i = 0; i < config.siteBoundary.length; i++) {
      const a = config.siteBoundary[i];
      const b = config.siteBoundary[(i + 1) % config.siteBoundary.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.z - a.z) * dz) / l2));
      const px = a.x + t * dx;
      const pz = a.z + t * dz;
      const d = Math.hypot(c.x - px, c.z - pz);
      if (d < minClearanceM) minClearanceM = d;
    }
  }

  return {
    siteAreaM2,
    siteAreaHectares,
    sitePerimeterM,
    buildableAreaM2,
    proposedStationFootprintM2,
    groundCoveragePercent,
    setbackCompliant,
    minClearanceM: Number((Number.isFinite(minClearanceM) ? minClearanceM : 0).toFixed(1)),
  };
}

const MP_STORAGE_KEY = 'scl_station_masterplan_v2';

export function loadMasterPlanConfig(): MasterPlanConfig {
  try {
    const raw = window.localStorage.getItem(MP_STORAGE_KEY);
    if (!raw) return structuredCloneSafe(DEFAULT_MASTER_PLAN_CONFIG);
    const parsed = JSON.parse(raw) as Partial<MasterPlanConfig>;
    return {
      siteBoundary:
        Array.isArray(parsed.siteBoundary) && parsed.siteBoundary.length >= 3
          ? parsed.siteBoundary.map((p) => ({
              x: typeof p?.x === 'number' ? p.x : 0,
              z: typeof p?.z === 'number' ? p.z : 0,
            }))
          : DEFAULT_SITE_BOUNDARY.map((p) => ({ ...p })),
      setbacks: {
        ...DEFAULT_MASTER_PLAN_CONFIG.setbacks,
        ...(parsed.setbacks || {}),
      },
      alignment: {
        ...DEFAULT_MASTER_PLAN_CONFIG.alignment,
        ...(parsed.alignment || {}),
      },
      underlay: {
        ...DEFAULT_MASTER_PLAN_CONFIG.underlay,
        ...(parsed.underlay || {}),
      },
      layers: {
        ...DEFAULT_MASTER_PLAN_CONFIG.layers,
        ...(parsed.layers || {}),
      },
    };
  } catch {
    return structuredCloneSafe(DEFAULT_MASTER_PLAN_CONFIG);
  }
}

export function saveMasterPlanConfig(config: MasterPlanConfig): void {
  try {
    // Save metadata and small underlays; if a huge image exceeds quota, save without imageDataUrl
    const serialized = JSON.stringify(config);
    window.localStorage.setItem(MP_STORAGE_KEY, serialized);
  } catch {
    try {
      const compact: MasterPlanConfig = {
        ...config,
        underlay: {
          ...config.underlay,
          imageDataUrl: null,
          fileName: null,
        },
      };
      window.localStorage.setItem(MP_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore private browsing quota errors
    }
  }
}

function structuredCloneSafe<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}
