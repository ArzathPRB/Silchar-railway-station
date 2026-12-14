import type { MasterPlanConfig } from '../types/masterPlan';
import type {
  BottleneckReportItem,
  CirculationMetrics,
  CirculationOriginHub,
  CirculationSimConfig,
  ComputedRouteSummary,
  ConflictZoneReportItem,
  NavEdge,
  NavGraph,
  NavNode,
  NavZoneType,
} from '../types/circulation';
import { densityToLosGrade } from '../types/circulation';
import type { ParametricConfig } from '../types/station';

export interface ShortestPathResult {
  nodeIds: string[];
  edges: NavEdge[];
  distanceM: number;
  travelTimeSec: number;
}

export interface PathQueryOptions {
  accessibleOnly?: boolean;
  avoidRoadCrossings?: boolean;
  walkingSpeedMps: number;
}

/**
 * Constructs a 3D spatial navigation graph directly from the active station
 * parametric dimensions and master-plan approach/plaza layout.
 */
export function buildStationNavGraph(
  params: ParametricConfig,
  masterPlan: MasterPlanConfig,
): NavGraph {
  const L = params.stationLength;
  const W = params.stationWidth;
  const H = params.buildingHeight;
  const pfCount = params.platformCount;
  const pfW = params.platformWidth;

  const concourseY = 0.65;
  const mezzanineY = Math.max(5.6, Math.min(7.2, H * 0.44)) + 0.25;
  const fobY = 6.35 + 0.25;
  const platformY = 0.98;
  const plazaY = 0.40;
  const roadY = 0.22;

  const trackCorridorW = 8.4;
  const platformCentersZ: number[] = [];
  for (let i = 0; i < pfCount; i++) {
    platformCentersZ.push(-W * 0.5 - pfW * 0.5 - i * (pfW + trackCorridorW));
  }

  const nodes = new Map<string, NavNode>();
  const edges: NavEdge[] = [];
  const adjacency = new Map<string, Array<{ edge: NavEdge; neighborId: string }>>();

  const addNode = (
    id: string,
    label: string,
    x: number,
    y: number,
    z: number,
    zone: NavZoneType,
    platformIndex?: number,
  ) => {
    const node: NavNode = { id, label, x, y, z, zone, platformIndex };
    nodes.set(id, node);
    adjacency.set(id, []);
  };

  const addEdge = (
    id: string,
    aId: string,
    bId: string,
    clearWidthM: number,
    opts?: {
      accessible?: boolean;
      speedMultiplier?: number;
      dwellPenaltySec?: number;
      zone?: NavZoneType;
      label?: string;
    },
  ) => {
    const a = nodes.get(aId);
    const b = nodes.get(bId);
    if (!a || !b) return;
    const distanceM = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const edge: NavEdge = {
      id,
      from: aId,
      to: bId,
      distanceM,
      clearWidthM,
      accessible: opts?.accessible ?? true,
      speedMultiplier: opts?.speedMultiplier ?? 1.0,
      dwellPenaltySec: opts?.dwellPenaltySec ?? 0,
      zone: opts?.zone ?? b.zone,
      label: opts?.label ?? `${a.label} ↔ ${b.label}`,
    };
    edges.push(edge);
    adjacency.get(aId)!.push({ edge, neighborId: bId });
    adjacency.get(bId)!.push({ edge, neighborId: aId });
  };

  // --- 1. Multi-Modal Hubs, Approach & Drop-Off Crossings (South) ---
  const dropOffZ = W * 0.5 + 31.5;
  const crossingZ = W * 0.5 + 26.8;
  const approachShiftX = masterPlan.alignment.approachOffsetX;
  const parkingZ = W * 0.5 + 48.0;

  addNode('BUS_BAY', 'City Bus Terminal Bay', -L * 0.32, roadY, dropOffZ, 'mobility');
  addNode('TAXI_DROP', 'Central Taxi Drop-Off', 0, roadY, dropOffZ, 'mobility');
  addNode('AUTO_STAND', 'East Auto-Rickshaw Stand', L * 0.32, roadY, dropOffZ, 'mobility');
  addNode('PARKING_LOT', 'Surface Parking & Solar Carport', approachShiftX * 0.35, roadY, parkingZ, 'mobility');

  addNode('CROSSING_WEST', 'West Drop-Off Zebra Crossing', -L * 0.28, roadY, crossingZ, 'roadCrossing');
  addNode('CROSSING_CENTER', 'Central Drop-Off Zebra Crossing', 0, roadY, crossingZ, 'roadCrossing');
  addNode('CROSSING_EAST', 'East Drop-Off Zebra Crossing', L * 0.28, roadY, crossingZ, 'roadCrossing');

  // --- 2. Civic Arrival & Departure Plazas ---
  addNode('PLAZA_WEST', 'West Arrival Promenade', -L * 0.26, plazaY, W * 0.5 + 16.5, 'plaza');
  addNode('PLAZA_CENTER', 'Civic Forecourt & Monolith', 0, plazaY, W * 0.5 + 13.5, 'plaza');
  addNode('PLAZA_EAST', 'East Departure Promenade', L * 0.26, plazaY, W * 0.5 + 16.5, 'plaza');

  addNode('SAFE_PLAZA_SOUTH', 'South Open Plaza Assembly', 0, plazaY, W * 0.5 + 22.0, 'safeAssembly');
  addNode('SAFE_WEST_REFUGE', 'West Perimeter Assembly Zone', -L * 0.5 - 12, plazaY, W * 0.5 + 8.0, 'safeAssembly');
  addNode('SAFE_EAST_REFUGE', 'East Perimeter Assembly Zone', L * 0.5 + 12, plazaY, W * 0.5 + 8.0, 'safeAssembly');

  // --- 3. Station Portals, Ticketing Hall & Double-Height Concourse ---
  addNode('PORTAL_WEST', 'West Concourse Portal', -L * 0.24, concourseY, W * 0.5 + 1.2, 'portal');
  addNode('PORTAL_CENTER', 'Grand Central Portal', 0, concourseY, W * 0.5 + 1.2, 'portal');
  addNode('PORTAL_EAST', 'East Departure Portal', L * 0.24, concourseY, W * 0.5 + 1.2, 'portal');

  addNode('TICKETING_HALL', 'West Ticketing Hall & Kiosks', -L * 0.24, concourseY, W * 0.14 + 2.4, 'ticketing');
  addNode('CONCOURSE_CENTER', 'Central Concourse Spine', 0, concourseY, W * 0.08, 'concourse');
  addNode('WAITING_EAST', 'East Concourse Waiting Hall', L * 0.22, concourseY, W * 0.04, 'concourse');
  addNode('CONC_STAIR_FOOT', 'Concourse Stair / Escalator Foot', 0, concourseY, -W * 0.04 + 9.4, 'stair');
  addNode('CONC_LIFT_BOT', 'Concourse Accessible Lift (Lower)', -7.5, concourseY, -W * 0.10, 'lift');

  // --- 4. Upper Mezzanine & Foot Overbridge (FOB) ---
  addNode('MEZZ_CONCOURSE', 'Mezzanine & FOB Gateway', 0, fobY, -W * 0.16, 'mezzanine');
  addNode('CONC_LIFT_TOP', 'Mezzanine Accessible Lift (Upper)', -7.5, fobY, -W * 0.16, 'lift');

  // --- 5. Platforms & Vertical Circulation Cores ---
  for (let i = 0; i < pfCount; i++) {
    const pz = platformCentersZ[i];
    const pfNum = i + 1;
    addNode(`FOB_PF_${i}`, `FOB Node · PF ${pfNum}`, 0, fobY, pz, 'fob', i);
    addNode(`LIFT_TOP_${i}`, `PF ${pfNum} Glass Lift (Top)`, 4.95, fobY, pz, 'lift', i);
    addNode(`LIFT_BOT_${i}`, `PF ${pfNum} Glass Lift (Deck)`, 4.95, platformY, pz, 'lift', i);
    addNode(`STAIR_TOP_${i}`, `PF ${pfNum} Staircase (Top)`, 3.1, fobY, pz + 1.6, 'stair', i);
    addNode(`STAIR_BOT_${i}`, `PF ${pfNum} Staircase (Deck)`, 16.5, platformY, pz + 1.6, 'stair', i);
    addNode(`RAMP_TOP_${i}`, `PF ${pfNum} Accessible Ramp (Top)`, -3.7, fobY, pz, 'ramp', i);
    addNode(`RAMP_BOT_${i}`, `PF ${pfNum} Accessible Ramp (Deck)`, -23.7, platformY, pz, 'ramp', i);

    addNode(`PF_MID_${i}`, `Platform ${pfNum} Central Zone`, 0, platformY, pz, 'platform', i);
    addNode(`PF_WEST_${i}`, `Platform ${pfNum} West Boarding`, -L * 0.34, platformY, pz, 'platform', i);
    addNode(`PF_EAST_${i}`, `Platform ${pfNum} East Boarding`, L * 0.34, platformY, pz, 'platform', i);
  }

  // --- Connect Multimodal <-> Crossings <-> Plazas ---
  addEdge('E_BUS_XW', 'BUS_BAY', 'CROSSING_WEST', 4.2, { zone: 'roadCrossing', label: 'Bus Bay Crosswalk' });
  addEdge('E_TAXI_XC', 'TAXI_DROP', 'CROSSING_CENTER', 5.0, { zone: 'roadCrossing', label: 'Taxi Curb Crosswalk' });
  addEdge('E_AUTO_XE', 'AUTO_STAND', 'CROSSING_EAST', 4.2, { zone: 'roadCrossing', label: 'Auto Stand Crosswalk' });
  addEdge('E_PARK_TAXI', 'PARKING_LOT', 'TAXI_DROP', 4.5, { zone: 'mobility', label: 'Parking Spine Walkway' });
  addEdge('E_PARK_XW', 'PARKING_LOT', 'CROSSING_WEST', 3.6, { zone: 'roadCrossing', label: 'West Parking Crosswalk' });

  addEdge('E_XW_PLZW', 'CROSSING_WEST', 'PLAZA_WEST', 6.5, { zone: 'plaza', label: 'West Plaza Approach' });
  addEdge('E_XC_PLZC', 'CROSSING_CENTER', 'PLAZA_CENTER', 8.0, { zone: 'plaza', label: 'Central Forecourt Axis' });
  addEdge('E_XC_SAFES', 'CROSSING_CENTER', 'SAFE_PLAZA_SOUTH', 8.0, { zone: 'plaza' });
  addEdge('E_PLZC_SAFES', 'PLAZA_CENTER', 'SAFE_PLAZA_SOUTH', 12.0, { zone: 'plaza', label: 'South Forecourt Egress' });
  addEdge('E_XE_PLZE', 'CROSSING_EAST', 'PLAZA_EAST', 6.5, { zone: 'plaza', label: 'East Plaza Approach' });

  addEdge('E_PLZW_PLZC', 'PLAZA_WEST', 'PLAZA_CENTER', 10.0, { zone: 'plaza' });
  addEdge('E_PLZC_PLZE', 'PLAZA_CENTER', 'PLAZA_EAST', 10.0, { zone: 'plaza' });
  addEdge('E_PLZW_SAFEW', 'PLAZA_WEST', 'SAFE_WEST_REFUGE', 6.0, { zone: 'plaza' });
  addEdge('E_PLZE_SAFEE', 'PLAZA_EAST', 'SAFE_EAST_REFUGE', 6.0, { zone: 'plaza' });

  // --- Connect Plazas <-> Station Portals <-> Concourse ---
  addEdge('E_PLZW_PORTW', 'PLAZA_WEST', 'PORTAL_WEST', 7.2, { zone: 'portal', label: 'West Portal Terrace' });
  addEdge('E_PLZC_PORTC', 'PLAZA_CENTER', 'PORTAL_CENTER', 10.5, { zone: 'portal', label: 'Grand Portal Steps & Ramp' });
  addEdge('E_PLZE_PORTE', 'PLAZA_EAST', 'PORTAL_EAST', 7.2, { zone: 'portal', label: 'East Portal Terrace' });

  addEdge('E_PORTW_TICKET', 'PORTAL_WEST', 'TICKETING_HALL', 6.4, {
    zone: 'ticketing',
    dwellPenaltySec: 14,
    label: 'West Entry → Ticketing Queue',
  });
  addEdge('E_PORTC_CONC', 'PORTAL_CENTER', 'CONCOURSE_CENTER', 10.0, {
    zone: 'concourse',
    label: 'Grand Atrium Spine',
  });
  addEdge('E_PORTE_WAIT', 'PORTAL_EAST', 'WAITING_EAST', 6.8, {
    zone: 'concourse',
    label: 'East Departure Hall',
  });

  addEdge('E_TICKET_CONC', 'TICKETING_HALL', 'CONCOURSE_CENTER', 5.8, {
    zone: 'ticketing',
    dwellPenaltySec: 12,
    label: 'Ticketing Counter Throat',
  });
  addEdge('E_CONC_WAIT', 'CONCOURSE_CENTER', 'WAITING_EAST', 8.5, {
    zone: 'concourse',
    label: 'East Waiting Spine',
  });
  addEdge('E_PORTC_TICKET', 'PORTAL_CENTER', 'TICKETING_HALL', 7.0, {
    zone: 'ticketing',
    dwellPenaltySec: 12,
    label: 'Central Entry → Ticketing',
  });

  // --- Ground Concourse <-> Upper Mezzanine (Stairs + Accessible Lift) ---
  addEdge('E_CONC_STAIRF', 'CONCOURSE_CENTER', 'CONC_STAIR_FOOT', 4.8, { zone: 'concourse' });
  addEdge('E_STAIRF_MEZZ', 'CONC_STAIR_FOOT', 'MEZZ_CONCOURSE', 4.2, {
    accessible: false,
    speedMultiplier: 0.62,
    zone: 'stair',
    label: 'Grand Concourse Escalator/Stair',
  });
  addEdge('E_CONC_LIFTB', 'CONCOURSE_CENTER', 'CONC_LIFT_BOT', 3.4, { zone: 'concourse' });
  addEdge('E_TICKET_LIFTB', 'TICKETING_HALL', 'CONC_LIFT_BOT', 3.8, { zone: 'concourse' });
  addEdge('E_CONCLIFT_VERT', 'CONC_LIFT_BOT', 'CONC_LIFT_TOP', 2.0, {
    accessible: true,
    speedMultiplier: 0.55,
    dwellPenaltySec: 7.5,
    zone: 'lift',
    label: 'Concourse Accessible Lift',
  });
  addEdge('E_CONCLIFTT_MEZZ', 'CONC_LIFT_TOP', 'MEZZ_CONCOURSE', 3.8, {
    zone: 'mezzanine',
    label: 'Mezzanine Lift Landing',
  });

  // --- Platform 1 Direct Grade Connectivity (accessible concourse-to-PF1 gates) ---
  if (pfCount >= 1) {
    addEdge('E_TICKET_PF1W', 'TICKETING_HALL', 'PF_WEST_0', 4.5, {
      accessible: true,
      speedMultiplier: 0.92,
      zone: 'portal',
      label: 'West Grade Gate → Platform 1',
    });
    addEdge('E_WAIT_PF1E', 'WAITING_EAST', 'PF_EAST_0', 4.5, {
      accessible: true,
      speedMultiplier: 0.92,
      zone: 'portal',
      label: 'East Grade Gate → Platform 1',
    });
    addEdge('E_PF1W_SAFEW', 'PF_WEST_0', 'SAFE_WEST_REFUGE', 4.0, {
      accessible: true,
      zone: 'safeAssembly',
      label: 'PF 1 West Emergency Gate',
    });
    addEdge('E_PF1E_SAFEE', 'PF_EAST_0', 'SAFE_EAST_REFUGE', 4.0, {
      accessible: true,
      zone: 'safeAssembly',
      label: 'PF 1 East Emergency Gate',
    });
  }

  // --- FOB Skybridge Spine & Per-Platform Vertical Cores ---
  const fobW = 6.2;
  for (let i = 0; i < pfCount; i++) {
    const pfNum = i + 1;
    if (i === 0) {
      addEdge('E_MEZZ_FOB0', 'MEZZ_CONCOURSE', 'FOB_PF_0', fobW, {
        zone: 'fob',
        label: 'FOB Skybridge Entry Span',
      });
    } else {
      addEdge(`E_FOB_${i - 1}_${i}`, `FOB_PF_${i - 1}`, `FOB_PF_${i}`, fobW, {
        zone: 'fob',
        label: `FOB Span (PF ${i} → PF ${pfNum})`,
      });
    }

    // Lift core (accessible, vertical)
    addEdge(`E_FOB_LIFT_${i}`, `FOB_PF_${i}`, `LIFT_TOP_${i}`, 2.6, { zone: 'fob' });
    addEdge(`E_LIFT_VERT_${i}`, `LIFT_TOP_${i}`, `LIFT_BOT_${i}`, 2.0, {
      accessible: true,
      speedMultiplier: 0.55,
      dwellPenaltySec: 8.5,
      zone: 'lift',
      label: `PF ${pfNum} Panoramic Lift`,
    });
    addEdge(`E_LIFT_PF_${i}`, `LIFT_BOT_${i}`, `PF_MID_${i}`, 3.0, { zone: 'platform' });

    // Staircase core (non-accessible, 2.2m clear width)
    addEdge(`E_FOB_STAIR_${i}`, `FOB_PF_${i}`, `STAIR_TOP_${i}`, 2.6, { zone: 'fob' });
    addEdge(`E_STAIR_FLIGHT_${i}`, `STAIR_TOP_${i}`, `STAIR_BOT_${i}`, 2.2, {
      accessible: false,
      speedMultiplier: 0.64,
      zone: 'stair',
      label: `PF ${pfNum} Staircase`,
    });
    addEdge(`E_STAIR_PF_${i}`, `STAIR_BOT_${i}`, `PF_MID_${i}`, Math.max(3.2, pfW * 0.5), {
      zone: 'platform',
    });
    addEdge(`E_STAIR_PFE_${i}`, `STAIR_BOT_${i}`, `PF_EAST_${i}`, Math.max(3.2, pfW * 0.55), {
      zone: 'platform',
    });

    // Accessible Ramp core (accessible, 1.85m clear width)
    addEdge(`E_FOB_RAMP_${i}`, `FOB_PF_${i}`, `RAMP_TOP_${i}`, 2.4, { zone: 'fob' });
    addEdge(`E_RAMP_SLOPE_${i}`, `RAMP_TOP_${i}`, `RAMP_BOT_${i}`, 1.85, {
      accessible: true,
      speedMultiplier: 0.78,
      zone: 'ramp',
      label: `PF ${pfNum} Accessible Ramp`,
    });
    addEdge(`E_RAMP_PF_${i}`, `RAMP_BOT_${i}`, `PF_MID_${i}`, Math.max(3.2, pfW * 0.5), {
      zone: 'platform',
    });
    addEdge(`E_RAMP_PFW_${i}`, `RAMP_BOT_${i}`, `PF_WEST_${i}`, Math.max(3.2, pfW * 0.55), {
      zone: 'platform',
    });

    // Longitudinal along platform deck
    addEdge(`E_PF_WM_${i}`, `PF_WEST_${i}`, `PF_MID_${i}`, Math.max(3.5, pfW * 0.65), {
      zone: 'platform',
      label: `Platform ${pfNum} West Spine`,
    });
    addEdge(`E_PF_ME_${i}`, `PF_MID_${i}`, `PF_EAST_${i}`, Math.max(3.5, pfW * 0.65), {
      zone: 'platform',
      label: `Platform ${pfNum} East Spine`,
    });
  }

  return { nodes, edges, adjacency };
}

/**
 * Dijkstra shortest-path solver on the 3D navigation graph.
 * Minimizes effective travel time (distance / (speed * speedMultiplier) + dwellPenaltySec).
 */
export function findShortestPath(
  graph: NavGraph,
  startId: string,
  goalIds: string[],
  options: PathQueryOptions,
): ShortestPathResult | null {
  if (!graph.nodes.has(startId)) return null;
  const goalSet = new Set(goalIds.filter((g) => graph.nodes.has(g)));
  if (goalSet.size === 0) return null;

  const distCost = new Map<string, number>();
  const distMeters = new Map<string, number>();
  const prevNode = new Map<string, string>();
  const prevEdge = new Map<string, NavEdge>();
  const visited = new Set<string>();

  for (const id of graph.nodes.keys()) {
    distCost.set(id, Infinity);
    distMeters.set(id, Infinity);
  }
  distCost.set(startId, 0);
  distMeters.set(startId, 0);

  // Small graph (~30-60 nodes), deterministic priority scan
  while (visited.size < graph.nodes.size) {
    let curr: string | null = null;
    let bestCost = Infinity;
    for (const [id, cost] of distCost.entries()) {
      if (!visited.has(id) && cost < bestCost) {
        bestCost = cost;
        curr = id;
      }
    }
    if (!curr || bestCost === Infinity) break;
    if (goalSet.has(curr)) {
      // Reconstruct path
      const nodeIds: string[] = [];
      const pathEdges: NavEdge[] = [];
      let trace: string | undefined = curr;
      while (trace) {
        nodeIds.unshift(trace);
        const e = prevEdge.get(trace);
        if (e) pathEdges.unshift(e);
        trace = prevNode.get(trace);
      }
      return {
        nodeIds,
        edges: pathEdges,
        distanceM: distMeters.get(curr) ?? 0,
        travelTimeSec: bestCost,
      };
    }

    visited.add(curr);
    const neighbors = graph.adjacency.get(curr) ?? [];
    for (const { edge, neighborId } of neighbors) {
      if (visited.has(neighborId)) continue;
      if (options.accessibleOnly && !edge.accessible) continue;
      if (options.avoidRoadCrossings && edge.zone === 'roadCrossing') continue;

      const effSpeed = Math.max(0.25, options.walkingSpeedMps * edge.speedMultiplier);
      const edgeCost = edge.distanceM / effSpeed + edge.dwellPenaltySec;
      const altCost = bestCost + edgeCost;

      if (altCost < (distCost.get(neighborId) ?? Infinity)) {
        distCost.set(neighborId, altCost);
        distMeters.set(neighborId, (distMeters.get(curr) ?? 0) + edge.distanceM);
        prevNode.set(neighborId, curr);
        prevEdge.set(neighborId, edge);
      }
    }
  }

  return null;
}

function hubToNodeId(hub: CirculationOriginHub): string {
  switch (hub) {
    case 'bus':
      return 'BUS_BAY';
    case 'auto':
      return 'AUTO_STAND';
    case 'parking':
      return 'PARKING_LOT';
    case 'taxi':
    default:
      return 'TAXI_DROP';
  }
}

function pathToPoints(graph: NavGraph, nodeIds: string[]): Array<{ x: number; y: number; z: number }> {
  const pts: Array<{ x: number; y: number; z: number }> = [];
  for (const id of nodeIds) {
    const n = graph.nodes.get(id);
    if (n) pts.push({ x: n.x, y: n.y, z: n.z });
  }
  return pts;
}

function concatPaths(
  first: ShortestPathResult | null,
  second: ShortestPathResult | null,
): ShortestPathResult | null {
  if (!first || !second) return null;
  const nodeIds = [...first.nodeIds, ...second.nodeIds.slice(1)];
  const edges = [...first.edges, ...second.edges];
  return {
    nodeIds,
    edges,
    distanceM: first.distanceM + second.distanceM,
    travelTimeSec: first.travelTimeSec + second.travelTimeSec,
  };
}

/**
 * Computes deterministic Dijkstra routes, per-edge flow loading, bottleneck ranking,
 * and pedestrian-vehicular conflict estimates from actual geometry & parameters.
 */
export function computeCirculationAnalytics(
  graph: NavGraph,
  config: CirculationSimConfig,
  params: ParametricConfig,
  liveDensityStats?: {
    meanDensityPaxPerM2: number;
    peakDensityPaxPerM2: number;
    simElapsedSec: number;
  },
): {
  metrics: CirculationMetrics;
  routePathsByPlatform: {
    arrival: ShortestPathResult[];
    departure: ShortestPathResult[];
    ticketingToPlatform: ShortestPathResult[];
    accessible: ShortestPathResult[];
    evacuation: ShortestPathResult[];
  };
} {
  const pfCount = params.platformCount;
  const targetIdx =
    config.targetPlatformIndex === 'all'
      ? Math.min(pfCount - 1, Math.floor(pfCount * 0.5))
      : Math.min(pfCount - 1, Math.max(0, config.targetPlatformIndex));

  const originId = hubToNodeId(config.originHub);
  const walkSpeed = config.walkingSpeedMps;
  const wheelSpeed = Math.max(0.65, walkSpeed * 0.78);

  const arrivalPaths: ShortestPathResult[] = [];
  const departurePaths: ShortestPathResult[] = [];
  const ticketingPaths: ShortestPathResult[] = [];
  const accessiblePaths: ShortestPathResult[] = [];
  const evacuationPaths: ShortestPathResult[] = [];

  for (let i = 0; i < pfCount; i++) {
    const pfMid = `PF_MID_${i}`;
    const pfEast = `PF_EAST_${i}`;
    const pfWest = `PF_WEST_${i}`;

    // Arrival: Platform -> Concourse -> West Promenade -> Bus / Taxi
    const arr = findShortestPath(graph, pfMid, ['BUS_BAY', 'TAXI_DROP'], {
      walkingSpeedMps: walkSpeed,
    });
    if (arr) arrivalPaths.push(arr);

    // Direct Departure: Origin Hub -> Platform
    const dep = findShortestPath(graph, originId, [pfMid, pfEast], {
      walkingSpeedMps: walkSpeed,
    });
    if (dep) departurePaths.push(dep);

    // Explicit Entry -> Ticketing -> Target Platform chain
    const leg1 = findShortestPath(graph, originId, ['TICKETING_HALL'], {
      walkingSpeedMps: walkSpeed,
    });
    const leg2 = findShortestPath(graph, 'TICKETING_HALL', [pfMid], {
      walkingSpeedMps: walkSpeed,
    });
    const ttp = concatPaths(leg1, leg2);
    if (ttp) ticketingPaths.push(ttp);

    // Accessible Wheelchair Route: Entry -> Ticketing -> Accessible Lift/Ramp -> Platform
    const accLeg1 = findShortestPath(graph, originId, ['TICKETING_HALL'], {
      accessibleOnly: true,
      walkingSpeedMps: wheelSpeed,
    });
    const accLeg2 = findShortestPath(graph, 'TICKETING_HALL', [pfMid], {
      accessibleOnly: true,
      walkingSpeedMps: wheelSpeed,
    });
    const acc = concatPaths(accLeg1, accLeg2);
    if (acc) accessiblePaths.push(acc);

    // Emergency Evacuation: Platform -> Safe Assembly (avoiding vehicular crossings where possible)
    const evac = findShortestPath(
      graph,
      i === 0 ? pfWest : pfMid,
      ['SAFE_WEST_REFUGE', 'SAFE_EAST_REFUGE', 'SAFE_PLAZA_SOUTH'],
      {
        avoidRoadCrossings: true,
        walkingSpeedMps: walkSpeed * 1.18,
      },
    );
    if (evac) evacuationPaths.push(evac);
  }

  // Pick representative routes for target platform
  const repArrival = arrivalPaths[targetIdx] ?? arrivalPaths[0] ?? null;
  const repDeparture = departurePaths[targetIdx] ?? departurePaths[0] ?? null;
  const repTicketing = ticketingPaths[targetIdx] ?? ticketingPaths[0] ?? null;
  const repAccessible = accessiblePaths[targetIdx] ?? accessiblePaths[0] ?? null;
  const repEvacuation = evacuationPaths[targetIdx] ?? evacuationPaths[0] ?? null;

  const routes: ComputedRouteSummary[] = [];
  if (repArrival) {
    routes.push({
      id: 'arrival',
      label: `Arrival · PF ${targetIdx + 1} → City Transit`,
      colorHex: '#38BDF8',
      nodeIds: repArrival.nodeIds,
      points: pathToPoints(graph, repArrival.nodeIds),
      distanceM: Number(repArrival.distanceM.toFixed(1)),
      estimatedTimeSec: Math.round(repArrival.travelTimeSec),
      accessible: false,
      includesTicketing: false,
    });
  }
  if (repDeparture) {
    routes.push({
      id: 'departure',
      label: `Direct Departure → PF ${targetIdx + 1}`,
      colorHex: '#34D399',
      nodeIds: repDeparture.nodeIds,
      points: pathToPoints(graph, repDeparture.nodeIds),
      distanceM: Number(repDeparture.distanceM.toFixed(1)),
      estimatedTimeSec: Math.round(repDeparture.travelTimeSec),
      accessible: false,
      includesTicketing: false,
    });
  }
  if (repTicketing) {
    routes.push({
      id: 'ticketingToPlatform',
      label: `Entry → Ticketing → PF ${targetIdx + 1}`,
      colorHex: '#818CF8',
      nodeIds: repTicketing.nodeIds,
      points: pathToPoints(graph, repTicketing.nodeIds),
      distanceM: Number(repTicketing.distanceM.toFixed(1)),
      estimatedTimeSec: Math.round(repTicketing.travelTimeSec),
      accessible: false,
      includesTicketing: true,
    });
  }
  if (repAccessible) {
    routes.push({
      id: 'accessible',
      label: `Accessible (Wheelchair) → PF ${targetIdx + 1}`,
      colorHex: '#F59E0B',
      nodeIds: repAccessible.nodeIds,
      points: pathToPoints(graph, repAccessible.nodeIds),
      distanceM: Number(repAccessible.distanceM.toFixed(1)),
      estimatedTimeSec: Math.round(repAccessible.travelTimeSec),
      accessible: true,
      includesTicketing: true,
    });
  }
  if (repEvacuation) {
    routes.push({
      id: 'evacuation',
      label: `Emergency Egress (PF ${targetIdx + 1} → Refuge)`,
      colorHex: '#EF4444',
      nodeIds: repEvacuation.nodeIds,
      points: pathToPoints(graph, repEvacuation.nodeIds),
      distanceM: Number(repEvacuation.distanceM.toFixed(1)),
      estimatedTimeSec: Math.round(repEvacuation.travelTimeSec),
      accessible: false,
      includesTicketing: false,
    });
  }

  // --- Deterministic Edge Flow Loading & Bottleneck Computation ---
  // Scenario demand factor maps active agent count to illustrative throughput (pax/min)
  const scenarioPulse =
    config.scenario === 'evacuation'
      ? 2.25
      : config.scenario === 'peak'
        ? 1.45
        : 0.65;
  const totalThroughputPaxPerMin = config.passengerCount * scenarioPulse;

  const edgeFlow = new Map<string, number>();
  for (const e of graph.edges) edgeFlow.set(e.id, 0);

  const distributeFlow = (pathList: ShortestPathResult[], share: number) => {
    if (pathList.length === 0 || share <= 0) return;
    if (config.targetPlatformIndex === 'all') {
      const perPfFlow = (totalThroughputPaxPerMin * share) / pathList.length;
      for (const path of pathList) {
        for (const e of path.edges) {
          edgeFlow.set(e.id, (edgeFlow.get(e.id) ?? 0) + perPfFlow);
        }
      }
    } else {
      const chosen = pathList[targetIdx] ?? pathList[0];
      const flow = totalThroughputPaxPerMin * share;
      for (const e of chosen.edges) {
        edgeFlow.set(e.id, (edgeFlow.get(e.id) ?? 0) + flow);
      }
    }
  };

  if (config.scenario === 'evacuation') {
    distributeFlow(evacuationPaths, 0.88);
    distributeFlow(accessiblePaths, 0.12);
  } else {
    distributeFlow(arrivalPaths, 0.34);
    distributeFlow(departurePaths, 0.28);
    distributeFlow(ticketingPaths, 0.28);
    distributeFlow(accessiblePaths, 0.10);
  }

  const bottlenecks: BottleneckReportItem[] = [];
  let sumDensity = 0;
  let activeEdgeCount = 0;
  let maxCalcDensity = 0;

  for (const edge of graph.edges) {
    const flow = edgeFlow.get(edge.id) ?? 0;
    if (flow <= 0.1) continue;

    // Practical pedestrian flow capacity: ~55 pax/min/m clear width level, reduced on stairs/ramps/lifts
    const baseUnitCap =
      edge.zone === 'lift'
        ? 22
        : edge.zone === 'stair'
          ? 38
          : edge.zone === 'ramp'
            ? 44
            : edge.zone === 'ticketing'
              ? 40
              : 54;
    const speedFactor = Math.max(0.6, walkSpeed / 1.25);
    const capacityPaxPerMin = Math.max(12, edge.clearWidthM * baseUnitCap * speedFactor);
    const utilizationRatio = flow / capacityPaxPerMin;

    const effSpeed = Math.max(0.3, walkSpeed * edge.speedMultiplier);
    const densityPaxPerM2 = flow / (60 * edge.clearWidthM * effSpeed);

    sumDensity += densityPaxPerM2;
    activeEdgeCount += 1;
    if (densityPaxPerM2 > maxCalcDensity) maxCalcDensity = densityPaxPerM2;

    if (utilizationRatio >= 0.48 || edge.zone === 'stair' || edge.zone === 'lift' || edge.zone === 'ticketing') {
      const nA = graph.nodes.get(edge.from);
      const nB = graph.nodes.get(edge.to);
      if (!nA || !nB) continue;
      const severity: 'moderate' | 'high' | 'critical' =
        utilizationRatio >= 1.05 || densityPaxPerM2 >= 1.4
          ? 'critical'
          : utilizationRatio >= 0.72 || densityPaxPerM2 >= 0.85
            ? 'high'
            : 'moderate';

      bottlenecks.push({
        id: `BN-${edge.id}`,
        edgeId: edge.id,
        label: edge.label,
        zone: edge.zone,
        x: (nA.x + nB.x) * 0.5,
        y: (nA.y + nB.y) * 0.5,
        z: (nA.z + nB.z) * 0.5,
        clearWidthM: Number(edge.clearWidthM.toFixed(1)),
        flowPaxPerMin: Math.round(flow),
        capacityPaxPerMin: Math.round(capacityPaxPerMin),
        utilizationRatio: Number(utilizationRatio.toFixed(2)),
        densityPaxPerM2: Number(densityPaxPerM2.toFixed(2)),
        severity,
      });
    }
  }

  bottlenecks.sort((a, b) => b.utilizationRatio - a.utilizationRatio);
  const topBottlenecks = bottlenecks.slice(0, 6);

  // --- Pedestrian–Vehicular Conflict Zones ---
  const conflictCrossings = [
    { id: 'CONF-WEST', nodeId: 'CROSSING_WEST', label: 'West Bus Bay Zebra Crossing', vehZone: 'City Bus Loop' },
    { id: 'CONF-CENTER', nodeId: 'CROSSING_CENTER', label: 'Central Forecourt Taxi Crossing', vehZone: 'Taxi Drop-Off Lane' },
    { id: 'CONF-EAST', nodeId: 'CROSSING_EAST', label: 'East Auto-Rickshaw Crossing', vehZone: 'Auto-Rickshaw Bay' },
  ];

  const conflicts: ConflictZoneReportItem[] = conflictCrossings.map((c) => {
    const node = graph.nodes.get(c.nodeId)!;
    const adj = graph.adjacency.get(c.nodeId) ?? [];
    let crossingFlow = 0;
    for (const { edge } of adj) {
      if (edge.zone === 'roadCrossing') {
        crossingFlow += edgeFlow.get(edge.id) ?? 0;
      }
    }
    const pedCrossingPerMin = Math.round(crossingFlow);
    const riskLevel: 'low' | 'moderate' | 'elevated' =
      pedCrossingPerMin >= 70 ? 'elevated' : pedCrossingPerMin >= 25 ? 'moderate' : 'low';
    return {
      id: c.id,
      label: c.label,
      x: node.x,
      y: node.y,
      z: node.z,
      pedCrossingPerMin,
      vehicularZone: c.vehZone,
      riskLevel,
    };
  });

  const meanDensity =
    liveDensityStats && liveDensityStats.meanDensityPaxPerM2 > 0
      ? Number(liveDensityStats.meanDensityPaxPerM2.toFixed(2))
      : Number((activeEdgeCount > 0 ? sumDensity / activeEdgeCount : 0.15).toFixed(2));
  const peakDensity =
    liveDensityStats && liveDensityStats.peakDensityPaxPerM2 > 0
      ? Number(Math.max(liveDensityStats.peakDensityPaxPerM2, maxCalcDensity).toFixed(2))
      : Number(maxCalcDensity.toFixed(2));

  const metrics: CirculationMetrics = {
    scenario: config.scenario,
    activeAgents: config.passengerCount,
    simElapsedSec: liveDensityStats?.simElapsedSec ?? 0,
    routes,
    primaryDistanceM: Number((repTicketing?.distanceM ?? repDeparture?.distanceM ?? 0).toFixed(1)),
    primaryWalkTimeSec: Math.round(repTicketing?.travelTimeSec ?? repDeparture?.travelTimeSec ?? 0),
    arrivalDistanceM: Number((repArrival?.distanceM ?? 0).toFixed(1)),
    arrivalWalkTimeSec: Math.round(repArrival?.travelTimeSec ?? 0),
    accessibleDistanceM: Number((repAccessible?.distanceM ?? 0).toFixed(1)),
    accessibleWalkTimeSec: Math.round(repAccessible?.travelTimeSec ?? 0),
    evacuationDistanceM: Number((repEvacuation?.distanceM ?? 0).toFixed(1)),
    evacuationWalkTimeSec: Math.round(repEvacuation?.travelTimeSec ?? 0),
    meanDensityPaxPerM2: meanDensity,
    peakDensityPaxPerM2: peakDensity,
    losGrade: densityToLosGrade(peakDensity),
    bottlenecks: topBottlenecks,
    conflicts,
    navNodeCount: graph.nodes.size,
    navEdgeCount: graph.edges.length,
  };

  return {
    metrics,
    routePathsByPlatform: {
      arrival: arrivalPaths,
      departure: departurePaths,
      ticketingToPlatform: ticketingPaths,
      accessible: accessiblePaths,
      evacuation: evacuationPaths,
    },
  };
}
