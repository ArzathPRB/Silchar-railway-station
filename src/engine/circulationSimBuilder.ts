import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MasterPlanConfig } from '../types/masterPlan';
import type {
  CirculationMetrics,
  CirculationSimConfig,
  HeatmapHoverSample,
  NavGraph,
  RouteCategoryId,
} from '../types/circulation';
import { densityToLosGrade } from '../types/circulation';
import type { ParametricConfig } from '../types/station';
import {
  buildStationNavGraph,
  computeCirculationAnalytics,
  type ShortestPathResult,
} from './circulationGraph';
import type { BuiltStationModel } from './stationBuilder';

interface AgentInstance {
  category: RouteCategoryId;
  points: THREE.Vector3[];
  cumDist: number[];
  totalDist: number;
  progressM: number;
  speedFactor: number;
  lateralOffset: number;
  isWheelchair: boolean;
  color: THREE.Color;
}

export interface BuiltCirculationSim {
  rootGroup: THREE.Group;
  heatmapTargets: THREE.Object3D[];
  rebuild: (
    model: BuiltStationModel,
    params: ParametricConfig,
    masterPlan: MasterPlanConfig,
    config: CirculationSimConfig,
  ) => CirculationMetrics;
  applyConfig: (config: CirculationSimConfig) => CirculationMetrics;
  resetSimulation: () => void;
  step: (dt: number, config: CirculationSimConfig) => boolean; // returns true if metrics updated
  getMetrics: () => CirculationMetrics;
  sampleHeatmapAt: (x: number, z: number) => HeatmapHoverSample | null;
  dispose: () => void;
}

const MAX_WALK_AGENTS = 400;
const MAX_WHEEL_AGENTS = 80;

// Deterministic hash [0, 1)
function detHash(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function buildWalkerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const baseRing = new THREE.CylinderGeometry(0.28, 0.30, 0.06, 8);
  baseRing.translate(0, 0.03, 0);
  parts.push(baseRing);

  const legs = new THREE.CylinderGeometry(0.14, 0.17, 0.72, 7);
  legs.translate(0, 0.40, 0);
  parts.push(legs);

  const torso = new THREE.CylinderGeometry(0.21, 0.16, 0.62, 8);
  torso.translate(0, 1.04, 0);
  parts.push(torso);

  const head = new THREE.SphereGeometry(0.16, 8, 6);
  head.translate(0, 1.50, 0);
  parts.push(head);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildWheelchairGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Chassis base
  const chassis = new THREE.BoxGeometry(0.62, 0.14, 0.72);
  chassis.translate(0, 0.35, 0);
  parts.push(chassis);

  // Left & Right rear wheels
  for (const sx of [-0.34, 0.34]) {
    const wheel = new THREE.CylinderGeometry(0.28, 0.28, 0.07, 10);
    wheel.rotateZ(Math.PI * 0.5);
    wheel.translate(sx, 0.28, -0.08);
    parts.push(wheel);
  }

  // Seat back
  const backrest = new THREE.BoxGeometry(0.54, 0.52, 0.10);
  backrest.translate(0, 0.68, -0.28);
  parts.push(backrest);

  // Seated passenger torso & head
  const torso = new THREE.CylinderGeometry(0.18, 0.17, 0.54, 7);
  torso.translate(0, 0.72, -0.04);
  parts.push(torso);

  const head = new THREE.SphereGeometry(0.15, 8, 6);
  head.translate(0, 1.14, -0.02);
  parts.push(head);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

export function createCirculationSimulation(): BuiltCirculationSim {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'V3_Circulation_Intelligence';
  rootGroup.visible = false;

  const arrivalGroup = new THREE.Group();
  const departureGroup = new THREE.Group();
  const ticketingGroup = new THREE.Group();
  const accessibleGroup = new THREE.Group();
  const evacuationGroup = new THREE.Group();
  const navGraphGroup = new THREE.Group();
  const conflictsGroup = new THREE.Group();
  const bottlenecksGroup = new THREE.Group();
  const heatmapGroup = new THREE.Group();
  const agentsGroup = new THREE.Group();

  rootGroup.add(
    navGraphGroup,
    heatmapGroup,
    arrivalGroup,
    departureGroup,
    ticketingGroup,
    accessibleGroup,
    evacuationGroup,
    conflictsGroup,
    bottlenecksGroup,
    agentsGroup,
  );

  // Persistent agent InstancedMeshes
  const walkGeo = buildWalkerGeometry();
  const wheelGeo = buildWheelchairGeometry();
  const agentMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.08,
  });

  const walkInst = new THREE.InstancedMesh(walkGeo, agentMat, MAX_WALK_AGENTS);
  walkInst.frustumCulled = false;
  walkInst.castShadow = false;
  walkInst.count = 0;

  const wheelInst = new THREE.InstancedMesh(wheelGeo, agentMat, MAX_WHEEL_AGENTS);
  wheelInst.frustumCulled = false;
  wheelInst.castShadow = false;
  wheelInst.count = 0;

  agentsGroup.add(walkInst, wheelInst);

  // Dynamic Heatmap Texture & Planes
  const heatCanvas = document.createElement('canvas');
  heatCanvas.width = 160;
  heatCanvas.height = 160;
  const heatCtx = heatCanvas.getContext('2d')!;
  const heatTexture = new THREE.CanvasTexture(heatCanvas);
  heatTexture.colorSpace = THREE.SRGBColorSpace;
  heatTexture.minFilter = THREE.LinearFilter;
  heatTexture.magFilter = THREE.LinearFilter;

  const heatMat = new THREE.MeshBasicMaterial({
    map: heatTexture,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });

  const groundHeatGeo = new THREE.PlaneGeometry(1, 1);
  groundHeatGeo.rotateX(-Math.PI * 0.5);
  const groundHeatMesh = new THREE.Mesh(groundHeatGeo, heatMat);
  groundHeatMesh.position.set(0, 0.76, 0);
  heatmapGroup.add(groundHeatMesh);

  // Secondary elevated FOB/Mezzanine heatmap strip
  const fobHeatCanvas = document.createElement('canvas');
  fobHeatCanvas.width = 48;
  fobHeatCanvas.height = 128;
  const fobHeatCtx = fobHeatCanvas.getContext('2d')!;
  const fobHeatTexture = new THREE.CanvasTexture(fobHeatCanvas);
  fobHeatTexture.colorSpace = THREE.SRGBColorSpace;
  const fobHeatMat = new THREE.MeshBasicMaterial({
    map: fobHeatTexture,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });
  const fobHeatGeo = new THREE.PlaneGeometry(1, 1);
  fobHeatGeo.rotateX(-Math.PI * 0.5);
  const fobHeatMesh = new THREE.Mesh(fobHeatGeo, fobHeatMat);
  heatmapGroup.add(fobHeatMesh);

  const heatmapTargets: THREE.Object3D[] = [groundHeatMesh, fobHeatMesh];

  // Tracked per-rebuild disposables
  let rebuildGeos: THREE.BufferGeometry[] = [];
  let rebuildMats: THREE.Material[] = [];
  let conflictRings: THREE.Mesh[] = [];
  let bottleneckBeacons: THREE.Mesh[] = [];

  // Cached state for simulation & rebuilding
  let cachedModel: BuiltStationModel | null = null;
  let cachedParams: ParametricConfig | null = null;
  let cachedMasterPlan: MasterPlanConfig | null = null;
  let cachedConfig: CirculationSimConfig | null = null;
  let currentGraph: NavGraph | null = null;
  let currentMetrics: CirculationMetrics | null = null;
  let agents: AgentInstance[] = [];
  let simElapsedSec = 0;

  // Heatmap grid bounds in world meters
  const GRID_W = 80;
  const GRID_H = 80;
  const densityGrid = new Float32Array(GRID_W * GRID_H);
  const smoothedGrid = new Float32Array(GRID_W * GRID_H);
  let heatMinX = -100;
  let heatMaxX = 100;
  let heatMinZ = -90;
  let heatMaxZ = 75;
  let lastMeanDensity = 0.2;
  let lastPeakDensity = 0.4;
  let heatRedrawAccum = 0;
  let metricsNotifyAccum = 0;

  // Scratch objects (zero GC in loop)
  const _pos = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3(1, 1, 1);
  const _mat4 = new THREE.Matrix4();
  const _axisZ = new THREE.Vector3(0, 0, 1);

  const clearRebuildGroups = () => {
    [
      arrivalGroup,
      departureGroup,
      ticketingGroup,
      accessibleGroup,
      evacuationGroup,
      navGraphGroup,
      conflictsGroup,
      bottlenecksGroup,
    ].forEach((g) => {
      while (g.children.length > 0) g.remove(g.children[0]);
    });
    rebuildGeos.forEach((g) => g.dispose());
    rebuildMats.forEach((m) => m.dispose());
    rebuildGeos = [];
    rebuildMats = [];
    conflictRings = [];
    bottleneckBeacons = [];
  };

  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    rebuildGeos.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    rebuildMats.push(m);
    return m;
  };

  const buildPathTube = (
    targetGroup: THREE.Group,
    path: ShortestPathResult,
    colorHex: number,
    radius: number,
    opacity: number,
    yLift: number,
  ) => {
    if (!currentGraph || path.nodeIds.length < 2) return;
    const pts: THREE.Vector3[] = [];
    for (const id of path.nodeIds) {
      const n = currentGraph.nodes.get(id);
      if (n) pts.push(new THREE.Vector3(n.x, n.y + yLift, n.z));
    }
    if (pts.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.18);
    const tubeGeo = trackG(new THREE.TubeGeometry(curve, Math.max(24, pts.length * 10), radius, 8, false));
    const tubeMat = trackM(
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity,
      }),
    );
    targetGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
  };

  const populateAgents = (
    routePaths: {
      arrival: ShortestPathResult[];
      departure: ShortestPathResult[];
      ticketingToPlatform: ShortestPathResult[];
      accessible: ShortestPathResult[];
      evacuation: ShortestPathResult[];
    },
    config: CirculationSimConfig,
  ) => {
    agents = [];
    if (!currentGraph) return;

    const makeAgent = (
      category: RouteCategoryId,
      path: ShortestPathResult,
      idx: number,
      totalInCat: number,
      isWheelchair: boolean,
      colorHex: number,
    ): AgentInstance | null => {
      const pts: THREE.Vector3[] = [];
      for (const nid of path.nodeIds) {
        const n = currentGraph!.nodes.get(nid);
        if (n) pts.push(new THREE.Vector3(n.x, n.y, n.z));
      }
      if (pts.length < 2) return null;

      const cumDist: number[] = [0];
      let totalDist = 0;
      for (let k = 1; k < pts.length; k++) {
        totalDist += pts[k - 1].distanceTo(pts[k]);
        cumDist.push(totalDist);
      }
      if (totalDist < 1) return null;

      const phase = ((idx + detHash(idx * 17 + 3) * 0.65) / Math.max(1, totalInCat)) % 1;
      const lateralOffset = (detHash(idx * 31 + 7) - 0.5) * 2.2;
      const speedVar = 0.88 + detHash(idx * 47 + 11) * 0.24;

      return {
        category,
        points: pts,
        cumDist,
        totalDist,
        progressM: phase * totalDist,
        speedFactor: (isWheelchair ? 0.78 : 1.0) * speedVar,
        lateralOffset,
        isWheelchair,
        color: new THREE.Color(colorHex),
      };
    };

    const pickPath = (list: ShortestPathResult[], idx: number): ShortestPathResult | null => {
      if (list.length === 0) return null;
      if (config.targetPlatformIndex !== 'all') {
        const clamped = Math.min(list.length - 1, Math.max(0, config.targetPlatformIndex));
        return list[clamped];
      }
      return list[idx % list.length];
    };

    const N = Math.min(MAX_WALK_AGENTS + MAX_WHEEL_AGENTS, config.passengerCount);
    const categories: Array<{
      cat: RouteCategoryId;
      share: number;
      list: ShortestPathResult[];
      wheel: boolean;
      color: number;
    }> =
      config.scenario === 'evacuation'
        ? [
            { cat: 'evacuation', share: 0.88, list: routePaths.evacuation, wheel: false, color: 0xef4444 },
            { cat: 'accessible', share: 0.12, list: routePaths.accessible, wheel: true, color: 0xf59e0b },
          ]
        : [
            { cat: 'arrival', share: 0.34, list: routePaths.arrival, wheel: false, color: 0x38bdf8 },
            { cat: 'departure', share: 0.28, list: routePaths.departure, wheel: false, color: 0x34d399 },
            { cat: 'ticketingToPlatform', share: 0.26, list: routePaths.ticketingToPlatform, wheel: false, color: 0x818cf8 },
            { cat: 'accessible', share: 0.12, list: routePaths.accessible, wheel: true, color: 0xf59e0b },
          ];

    let globalIdx = 0;
    for (const c of categories) {
      const count = Math.max(2, Math.round(N * c.share));
      for (let i = 0; i < count; i++) {
        const path = pickPath(c.list, i);
        if (!path) continue;
        const ag = makeAgent(c.cat, path, globalIdx++, count, c.wheel, c.color);
        if (ag) agents.push(ag);
      }
    }
  };

  const samplePathPoint = (ag: AgentInstance, outPos: THREE.Vector3, outDir: THREE.Vector3) => {
    const d = ag.progressM % ag.totalDist;
    const cum = ag.cumDist;
    let seg = 0;
    for (let i = 1; i < cum.length; i++) {
      if (d <= cum[i]) {
        seg = i - 1;
        break;
      }
    }
    const segLen = Math.max(0.001, cum[seg + 1] - cum[seg]);
    const t = THREE.MathUtils.clamp((d - cum[seg]) / segLen, 0, 1);
    const a = ag.points[seg];
    const b = ag.points[seg + 1];

    outPos.lerpVectors(a, b, t);
    outDir.subVectors(b, a);
    const len = outDir.length();
    if (len > 0.001) outDir.divideScalar(len);
    else outDir.set(0, 0, 1);

    // Subtle lateral lane offset perpendicular in XZ plane
    const perpX = -outDir.z;
    const perpZ = outDir.x;
    outPos.x += perpX * ag.lateralOffset;
    outPos.z += perpZ * ag.lateralOffset;
  };

  const redrawHeatmapTextures = (config: CirculationSimConfig) => {
    // Accumulate agent positions + analytical corridor glow onto densityGrid
    densityGrid.fill(0);
    const spanX = Math.max(1, heatMaxX - heatMinX);
    const spanZ = Math.max(1, heatMaxZ - heatMinZ);
    const cellW = spanX / GRID_W;
    const cellH = spanZ / GRID_H;
    const cellArea = cellW * cellH;

    // Scenario demand scalar converts simulated sprite count to illustrative crowd density (pax/m²)
    const demandMultiplier =
      config.scenario === 'evacuation'
        ? 4.6
        : config.scenario === 'peak'
          ? 3.4
          : 1.5;

    for (const ag of agents) {
      samplePathPoint(ag, _pos, _dir);
      const gx = Math.floor(((_pos.x - heatMinX) / spanX) * GRID_W);
      const gz = Math.floor(((_pos.z - heatMinZ) / spanZ) * GRID_H);
      if (gx < 1 || gx >= GRID_W - 1 || gz < 1 || gz >= GRID_H - 1) continue;

      // 3x3 Gaussian splat kernel
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const weight = dx === 0 && dz === 0 ? 0.44 : dx === 0 || dz === 0 ? 0.10 : 0.04;
          const idx = (gz + dz) * GRID_W + (gx + dx);
          densityGrid[idx] += (weight * demandMultiplier) / Math.max(1, cellArea * 0.28);
        }
      }
    }

    let sumD = 0;
    let nonZero = 0;
    let peakD = 0;
    for (let i = 0; i < densityGrid.length; i++) {
      smoothedGrid[i] = smoothedGrid[i] * 0.65 + densityGrid[i] * 0.35;
      const v = smoothedGrid[i];
      if (v > 0.04) {
        sumD += v;
        nonZero++;
        if (v > peakD) peakD = v;
      }
    }
    lastMeanDensity = nonZero > 0 ? sumD / nonZero : 0.14;
    lastPeakDensity = peakD;

    // Paint CanvasTexture
    const img = heatCtx.createImageData(GRID_W, GRID_H);
    const data = img.data;
    for (let z = 0; z < GRID_H; z++) {
      for (let x = 0; x < GRID_W; x++) {
        const val = smoothedGrid[z * GRID_W + x];
        const norm = THREE.MathUtils.clamp(val / 2.2, 0, 1);
        const p = (z * GRID_W + x) * 4;
        if (norm < 0.03) {
          data[p] = 0;
          data[p + 1] = 0;
          data[p + 2] = 0;
          data[p + 3] = 0;
          continue;
        }
        // Cool Cyan -> Emerald -> Amber -> Crimson gradient
        let r = 0;
        let g = 0;
        let b = 0;
        if (norm < 0.35) {
          const t = norm / 0.35;
          r = Math.round(56 * (1 - t) + 52 * t);
          g = Math.round(189 * (1 - t) + 211 * t);
          b = Math.round(248 * (1 - t) + 153 * t);
        } else if (norm < 0.7) {
          const t = (norm - 0.35) / 0.35;
          r = Math.round(52 * (1 - t) + 245 * t);
          g = Math.round(211 * (1 - t) + 158 * t);
          b = Math.round(153 * (1 - t) + 11 * t);
        } else {
          const t = (norm - 0.7) / 0.3;
          r = Math.round(245 * (1 - t) + 239 * t);
          g = Math.round(158 * (1 - t) + 68 * t);
          b = Math.round(11 * (1 - t) + 68 * t);
        }
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = Math.round(THREE.MathUtils.clamp(55 + norm * 175, 0, 225));
      }
    }

    // Draw scaled into 160x160 smooth canvas
    const off = document.createElement('canvas');
    off.width = GRID_W;
    off.height = GRID_H;
    off.getContext('2d')!.putImageData(img, 0, 0);

    heatCtx.clearRect(0, 0, heatCanvas.width, heatCanvas.height);
    heatCtx.imageSmoothingEnabled = true;
    heatCtx.drawImage(off, 0, 0, heatCanvas.width, heatCanvas.height);
    heatTexture.needsUpdate = true;

    // Also project central FOB corridor slice into FOB heatmap strip
    fobHeatCtx.clearRect(0, 0, fobHeatCanvas.width, fobHeatCanvas.height);
    const midX = Math.floor(GRID_W * 0.42);
    const sliceW = Math.max(8, Math.floor(GRID_W * 0.16));
    fobHeatCtx.drawImage(
      off,
      midX,
      0,
      sliceW,
      Math.floor(GRID_H * 0.65),
      0,
      0,
      fobHeatCanvas.width,
      fobHeatCanvas.height,
    );
    fobHeatTexture.needsUpdate = true;
  };

  const updateAgentMatrices = (elapsedSec: number, config: CirculationSimConfig) => {
    let walkIdx = 0;
    let wheelIdx = 0;
    const layers = config.layers;

    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      const catVisible =
        (ag.category === 'arrival' && layers.showArrival) ||
        (ag.category === 'departure' && layers.showDeparture) ||
        (ag.category === 'ticketingToPlatform' && layers.showTicketingPath) ||
        (ag.category === 'accessible' && layers.showAccessible) ||
        (ag.category === 'evacuation' && layers.showEvacuation);

      if (!catVisible) continue;

      samplePathPoint(ag, _pos, _dir);
      const bob = config.isPlaying ? Math.abs(Math.sin(elapsedSec * 5.2 + i)) * 0.06 : 0;
      _pos.y += bob;

      _dir.y = 0;
      if (_dir.lengthSq() > 0.0001) {
        _dir.normalize();
        _quat.setFromUnitVectors(_axisZ, _dir);
      } else {
        _quat.identity();
      }

      if (ag.isWheelchair) {
        if (wheelIdx < MAX_WHEEL_AGENTS) {
          _scale.setScalar(1.0);
          _mat4.compose(_pos, _quat, _scale);
          wheelInst.setMatrixAt(wheelIdx, _mat4);
          wheelInst.setColorAt(wheelIdx, ag.color);
          wheelIdx++;
        }
      } else if (walkIdx < MAX_WALK_AGENTS) {
        const hScale = 0.92 + detHash(i * 19 + 5) * 0.14;
        _scale.set(hScale, hScale, hScale);
        _mat4.compose(_pos, _quat, _scale);
        walkInst.setMatrixAt(walkIdx, _mat4);
        walkInst.setColorAt(walkIdx, ag.color);
        walkIdx++;
      }
    }

    walkInst.count = walkIdx;
    walkInst.instanceMatrix.needsUpdate = true;
    if (walkInst.instanceColor) walkInst.instanceColor.needsUpdate = true;

    wheelInst.count = wheelIdx;
    wheelInst.instanceMatrix.needsUpdate = true;
    if (wheelInst.instanceColor) wheelInst.instanceColor.needsUpdate = true;
  };

  const applyLayerVisibility = (config: CirculationSimConfig) => {
    const l = config.layers;
    arrivalGroup.visible = l.showArrival;
    departureGroup.visible = l.showDeparture;
    ticketingGroup.visible = l.showTicketingPath;
    accessibleGroup.visible = l.showAccessible;
    evacuationGroup.visible = l.showEvacuation || config.scenario === 'evacuation';
    conflictsGroup.visible = l.showConflicts;
    heatmapGroup.visible = l.showHeatmap;
    bottlenecksGroup.visible = l.showBottlenecks;
    agentsGroup.visible = l.showAgents;
    navGraphGroup.visible = l.showNavGraph;
  };

  const rebuild = (
    model: BuiltStationModel,
    params: ParametricConfig,
    masterPlan: MasterPlanConfig,
    config: CirculationSimConfig,
  ): CirculationMetrics => {
    cachedModel = model;
    cachedParams = params;
    cachedMasterPlan = masterPlan;
    cachedConfig = config;

    clearRebuildGroups();
    currentGraph = buildStationNavGraph(params, masterPlan);

    const { stationLength: L, stationWidth: W, platformCentersZ, fobElevation } = model.bounds;
    const farthestPz = platformCentersZ[platformCentersZ.length - 1] ?? -W * 0.5 - 10;

    heatMinX = -L * 0.5 - 32;
    heatMaxX = L * 0.5 + 32;
    heatMinZ = farthestPz - 10;
    heatMaxZ = W * 0.5 + 56;
    const heatSpanX = heatMaxX - heatMinX;
    const heatSpanZ = heatMaxZ - heatMinZ;

    groundHeatMesh.scale.set(heatSpanX, 1, heatSpanZ);
    groundHeatMesh.position.set((heatMinX + heatMaxX) * 0.5, 0.74, (heatMinZ + heatMaxZ) * 0.5);

    const fobStartZ = -W * 0.16;
    const fobEndZ = farthestPz - 1.5;
    fobHeatMesh.scale.set(6.4, 1, Math.abs(fobEndZ - fobStartZ));
    fobHeatMesh.position.set(0, fobElevation + 0.30, (fobStartZ + fobEndZ) * 0.5);

    const analytics = computeCirculationAnalytics(currentGraph, config, params);
    const { routePathsByPlatform } = analytics;

    // 1. Render Shortest-Path Route Ribbons
    for (const p of routePathsByPlatform.arrival) {
      buildPathTube(arrivalGroup, p, 0x38bdf8, 0.22, 0.45, 0.25);
    }
    for (const p of routePathsByPlatform.departure) {
      buildPathTube(departureGroup, p, 0x34d399, 0.22, 0.45, 0.32);
    }
    const targetIdx =
      config.targetPlatformIndex === 'all'
        ? Math.min(routePathsByPlatform.ticketingToPlatform.length - 1, Math.floor(params.platformCount * 0.5))
        : Math.min(routePathsByPlatform.ticketingToPlatform.length - 1, Math.max(0, config.targetPlatformIndex));
    if (routePathsByPlatform.ticketingToPlatform[targetIdx]) {
      buildPathTube(
        ticketingGroup,
        routePathsByPlatform.ticketingToPlatform[targetIdx],
        0x818cf8,
        0.34,
        0.72,
        0.44,
      );
    }
    for (const p of routePathsByPlatform.accessible) {
      buildPathTube(accessibleGroup, p, 0xf59e0b, 0.22, 0.58, 0.38);
    }
    for (const p of routePathsByPlatform.evacuation) {
      buildPathTube(evacuationGroup, p, 0xef4444, 0.26, 0.62, 0.48);
    }

    // 2. Render Topological Navigation Graph
    const graphPts: number[] = [];
    for (const edge of currentGraph.edges) {
      const a = currentGraph.nodes.get(edge.from);
      const b = currentGraph.nodes.get(edge.to);
      if (!a || !b) continue;
      graphPts.push(a.x, a.y + 0.15, a.z, b.x, b.y + 0.15, b.z);
    }
    const graphGeo = trackG(new THREE.BufferGeometry());
    graphGeo.setAttribute('position', new THREE.Float32BufferAttribute(graphPts, 3));
    const graphMat = trackM(
      new THREE.LineBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.55,
      }),
    );
    navGraphGroup.add(new THREE.LineSegments(graphGeo, graphMat));

    const nodeSphereGeo = trackG(new THREE.SphereGeometry(0.45, 8, 6));
    const nodeMat = trackM(new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
    const nodeInst = new THREE.InstancedMesh(nodeSphereGeo, nodeMat, currentGraph.nodes.size);
    const nm = new THREE.Matrix4();
    let ni = 0;
    for (const node of currentGraph.nodes.values()) {
      nm.makeTranslation(node.x, node.y + 0.15, node.z);
      nodeInst.setMatrixAt(ni++, nm);
    }
    nodeInst.instanceMatrix.needsUpdate = true;
    nodeInst.computeBoundingSphere();
    navGraphGroup.add(nodeInst);

    // 3. Pedestrian-Vehicular Conflict Zone Markers
    const ringGeo = trackG(new THREE.RingGeometry(2.6, 3.3, 24));
    ringGeo.rotateX(-Math.PI * 0.5);
    const beaconGeo = trackG(new THREE.OctahedronGeometry(0.85, 0));
    for (const c of analytics.metrics.conflicts) {
      const col = c.riskLevel === 'elevated' ? 0xfb7185 : c.riskLevel === 'moderate' ? 0xf59e0b : 0x38bdf8;
      const ringMat = trackM(
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
        }),
      );
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(c.x, 0.25, c.z);
      conflictsGroup.add(ring);
      conflictRings.push(ring);

      const beacon = new THREE.Mesh(
        beaconGeo,
        trackM(new THREE.MeshBasicMaterial({ color: col, wireframe: true })),
      );
      beacon.position.set(c.x, 2.8, c.z);
      conflictsGroup.add(beacon);
      conflictRings.push(beacon);
    }

    // 4. Identified Circulation Bottleneck Markers
    const bnRingGeo = trackG(new THREE.RingGeometry(2.1, 2.75, 24));
    bnRingGeo.rotateX(-Math.PI * 0.5);
    const bnPinGeo = trackG(new THREE.CylinderGeometry(0.14, 0.14, 4.2, 8));
    for (const bn of analytics.metrics.bottlenecks) {
      const col =
        bn.severity === 'critical' ? 0xef4444 : bn.severity === 'high' ? 0xf97316 : 0xfbbf24;
      const mat = trackM(
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
        }),
      );
      const rMesh = new THREE.Mesh(bnRingGeo, mat);
      rMesh.position.set(bn.x, bn.y + 0.18, bn.z);
      bottlenecksGroup.add(rMesh);
      bottleneckBeacons.push(rMesh);

      const pin = new THREE.Mesh(bnPinGeo, mat);
      pin.position.set(bn.x, bn.y + 2.2, bn.z);
      bottlenecksGroup.add(pin);
    }

    // 5. Populate Agents & Initial Heatmap
    populateAgents(routePathsByPlatform, config);
    smoothedGrid.fill(0);
    redrawHeatmapTextures(config);
    updateAgentMatrices(simElapsedSec, config);
    applyLayerVisibility(config);

    currentMetrics = computeCirculationAnalytics(currentGraph, config, params, {
      meanDensityPaxPerM2: lastMeanDensity,
      peakDensityPaxPerM2: lastPeakDensity,
      simElapsedSec,
    }).metrics;

    return currentMetrics;
  };

  const applyConfig = (config: CirculationSimConfig): CirculationMetrics => {
    const prev = cachedConfig;
    cachedConfig = config;
    const needsRecompute =
      !prev ||
      prev.scenario !== config.scenario ||
      prev.passengerCount !== config.passengerCount ||
      prev.walkingSpeedMps !== config.walkingSpeedMps ||
      prev.targetPlatformIndex !== config.targetPlatformIndex ||
      prev.originHub !== config.originHub;

    if (needsRecompute && cachedModel && cachedParams && cachedMasterPlan) {
      return rebuild(cachedModel, cachedParams, cachedMasterPlan, config);
    }

    applyLayerVisibility(config);
    updateAgentMatrices(simElapsedSec, config);
    if (currentGraph && cachedParams) {
      currentMetrics = computeCirculationAnalytics(currentGraph, config, cachedParams, {
        meanDensityPaxPerM2: lastMeanDensity,
        peakDensityPaxPerM2: lastPeakDensity,
        simElapsedSec,
      }).metrics;
    }
    return currentMetrics!;
  };

  const resetSimulation = () => {
    simElapsedSec = 0;
    smoothedGrid.fill(0);
    if (cachedModel && cachedParams && cachedMasterPlan && cachedConfig) {
      rebuild(cachedModel, cachedParams, cachedMasterPlan, cachedConfig);
    }
  };

  const step = (dt: number, config: CirculationSimConfig): boolean => {
    cachedConfig = config;
    if (!rootGroup.visible || !config.isPlaying || !currentGraph || !cachedParams) {
      return false;
    }

    const simDt = dt * config.simSpeed;
    simElapsedSec += simDt;

    const spanX = Math.max(1, heatMaxX - heatMinX);
    const spanZ = Math.max(1, heatMaxZ - heatMinZ);

    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      samplePathPoint(ag, _pos, _dir);
      const gx = THREE.MathUtils.clamp(
        Math.floor(((_pos.x - heatMinX) / spanX) * GRID_W),
        0,
        GRID_W - 1,
      );
      const gz = THREE.MathUtils.clamp(
        Math.floor(((_pos.z - heatMinZ) / spanZ) * GRID_H),
        0,
        GRID_H - 1,
      );
      const localDensity = smoothedGrid[gz * GRID_W + gx];
      // Weidmann / Fruin-inspired speed reduction under crowd density
      const congestionFactor = Math.max(0.38, 1 - localDensity * 0.22);
      const speed = config.walkingSpeedMps * ag.speedFactor * congestionFactor;
      ag.progressM = (ag.progressM + speed * simDt) % ag.totalDist;
    }

    updateAgentMatrices(simElapsedSec, config);

    // Pulse conflict & bottleneck beacons subtly
    const pulse = 0.92 + Math.sin(simElapsedSec * 3.8) * 0.14;
    for (const r of conflictRings) {
      r.scale.setScalar(pulse);
      r.rotation.y = simElapsedSec * 0.9;
    }
    for (const b of bottleneckBeacons) {
      b.scale.setScalar(1.0 + Math.sin(simElapsedSec * 4.2) * 0.12);
    }

    heatRedrawAccum += dt;
    if (heatRedrawAccum >= 0.14) {
      heatRedrawAccum = 0;
      redrawHeatmapTextures(config);
    }

    metricsNotifyAccum += dt;
    if (metricsNotifyAccum >= 0.5) {
      metricsNotifyAccum = 0;
      currentMetrics = computeCirculationAnalytics(currentGraph, config, cachedParams, {
        meanDensityPaxPerM2: lastMeanDensity,
        peakDensityPaxPerM2: lastPeakDensity,
        simElapsedSec: Number(simElapsedSec.toFixed(1)),
      }).metrics;
      return true;
    }

    return false;
  };

  const sampleHeatmapAt = (x: number, z: number): HeatmapHoverSample | null => {
    if (x < heatMinX || x > heatMaxX || z < heatMinZ || z > heatMaxZ) return null;
    const gx = THREE.MathUtils.clamp(
      Math.floor(((x - heatMinX) / (heatMaxX - heatMinX)) * GRID_W),
      0,
      GRID_W - 1,
    );
    const gz = THREE.MathUtils.clamp(
      Math.floor(((z - heatMinZ) / (heatMaxZ - heatMinZ)) * GRID_H),
      0,
      GRID_H - 1,
    );
    const density = Number(smoothedGrid[gz * GRID_W + gx].toFixed(2));
    const W = cachedParams?.stationWidth ?? 32;
    let zoneHint = 'Station Precinct';
    if (z > W * 0.5 + 24) zoneHint = 'Drop-Off Loop & Crossings';
    else if (z > W * 0.5) zoneHint = 'Arrival / Departure Forecourt';
    else if (z > -W * 0.5) zoneHint = 'Concourse / Ticketing Hall';
    else zoneHint = 'Rail Platforms / FOB Corridor';

    return {
      x: Number(x.toFixed(1)),
      z: Number(z.toFixed(1)),
      densityPaxPerM2: density,
      losGrade: densityToLosGrade(density),
      zoneHint,
    };
  };

  const getMetrics = (): CirculationMetrics => {
    if (currentMetrics) return currentMetrics;
    return {
      scenario: 'peak',
      activeAgents: 0,
      simElapsedSec: 0,
      routes: [],
      primaryDistanceM: 0,
      primaryWalkTimeSec: 0,
      arrivalDistanceM: 0,
      arrivalWalkTimeSec: 0,
      accessibleDistanceM: 0,
      accessibleWalkTimeSec: 0,
      evacuationDistanceM: 0,
      evacuationWalkTimeSec: 0,
      meanDensityPaxPerM2: 0,
      peakDensityPaxPerM2: 0,
      losGrade: 'A',
      bottlenecks: [],
      conflicts: [],
      navNodeCount: 0,
      navEdgeCount: 0,
    };
  };

  const dispose = () => {
    clearRebuildGroups();
    walkGeo.dispose();
    wheelGeo.dispose();
    agentMat.dispose();
    groundHeatGeo.dispose();
    fobHeatGeo.dispose();
    heatMat.dispose();
    fobHeatMat.dispose();
    heatTexture.dispose();
    fobHeatTexture.dispose();
  };

  return {
    rootGroup,
    heatmapTargets,
    rebuild,
    applyConfig,
    resetSimulation,
    step,
    getMetrics,
    sampleHeatmapAt,
    dispose,
  };
}
