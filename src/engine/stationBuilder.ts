import * as THREE from 'three';
import {
  BIM_CATEGORY_TO_IFC,
  type BimCategory,
  type BimLevel,
  type BimMaterialGroup,
} from '../types/bim';
import type {
  ArchitecturalConceptId,
  BimMetadata,
  LayerKey,
  ParametricConfig,
  StationMetrics,
} from '../types/station';
import { computeObjectGeometryMetrics } from './bimGeometryUtils';
import type { StationMaterialLibrary } from './materials';
import { computeRoofHeightAt } from './computationalEngine';

export interface BuiltStationModel {
  root: THREE.Group;
  layers: Record<LayerKey, THREE.Group>;
  explodeGroups: {
    roof: THREE.Group;
    structure: THREE.Group;
    fob: THREE.Group;
    facade: THREE.Group;
    interior: THREE.Group;
    retail: THREE.Group;
  };
  bimRegistry: Map<string, { meta: BimMetadata; object: THREE.Object3D }>;
  metrics: StationMetrics;
  bounds: {
    stationLength: number;
    stationWidth: number;
    buildingHeight: number;
    trackSpanZ: number;
    plazaMaxZ: number;
    platformCentersZ: number[];
    fobElevation: number;
  };
  roofHeightAt: (x: number, z: number) => number;
  dispose: () => void;
}

function seededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Helper to create a cylinder strut connecting point A to point B cleanly.
 */
function makeStrutMatrix(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  outMatrix: THREE.Matrix4,
): void {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  );
  outMatrix.compose(mid, quat, new THREE.Vector3(radius, len, radius));
}

export function buildStationModel(
  params: ParametricConfig,
  concept: ArchitecturalConceptId,
  mats: StationMaterialLibrary,
): BuiltStationModel {
  const disposables: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };

  const root = new THREE.Group();
  root.name = 'SCL_Station_Root';

  const layers: Record<LayerKey, THREE.Group> = {
    roof: new THREE.Group(),
    structure: new THREE.Group(),
    facade: new THREE.Group(),
    interior: new THREE.Group(),
    platforms: new THREE.Group(),
    trains: new THREE.Group(),
    fob: new THREE.Group(),
    retail: new THREE.Group(),
    plazas: new THREE.Group(),
    vehicles: new THREE.Group(),
    landscape: new THREE.Group(),
    drainage: new THREE.Group(),
    people: new THREE.Group(),
    context: new THREE.Group(),
    existingContext: new THREE.Group(),
    siteBoundaries: new THREE.Group(),
  };

  (Object.keys(layers) as LayerKey[]).forEach((k) => {
    layers[k].name = `Layer_${k}`;
    root.add(layers[k]);
  });

  const bimRegistry = new Map<string, { meta: BimMetadata; object: THREE.Object3D }>();

  interface RegisterBimInput {
    id: string;
    name: string;
    category: BimCategory;
    family: string;
    typeName: string;
    level: BimLevel;
    layer: LayerKey;
    system: string;
    material: string;
    materialGroup: BimMaterialGroup;
    quantityCount: number;
    quantityUnit: string;
    quantityLabel: string;
    quantityValue: string;
    properties: Array<{ label: string; value: string }>;
    notes: string;
    ifcClass?: string;
    dimensionsOverride?: string;
    thicknessHintM?: number;
    singleSideAreaFactor?: number;
    isInstancedSubset?: boolean;
  }

  const registerBim = (obj: THREE.Object3D, input: RegisterBimInput) => {
    if (!input.isInstancedSubset) {
      obj.userData.bimId = input.id;
      obj.userData.bimCategory = input.category;
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh || (child as THREE.InstancedMesh).isInstancedMesh) {
          child.layers.enable(1); // Raycastable BIM layer
          const instIds = child.userData.instanceBimIds as string[] | undefined;
          if (!instIds && !child.userData.bimId) {
            child.userData.bimId = input.id;
            child.userData.layer = input.layer;
            child.userData.bimCategory = input.category;
          }
        }
      });
    } else {
      obj.traverse((child) => {
        if ((child as THREE.InstancedMesh).isInstancedMesh) {
          child.layers.enable(1);
        }
      });
    }

    const geom = computeObjectGeometryMetrics(obj, {
      targetBimId: input.id,
      thicknessHintM: input.thicknessHintM,
      singleSideAreaFactor: input.singleSideAreaFactor,
    });

    const meta: BimMetadata = {
      id: input.id,
      name: input.name,
      category: input.category,
      ifcClass: input.ifcClass ?? BIM_CATEGORY_TO_IFC[input.category],
      family: input.family,
      typeName: input.typeName,
      level: input.level,
      layer: input.layer,
      system: input.system,
      material: input.material,
      materialGroup: input.materialGroup,
      dimensions: input.dimensionsOverride ?? geom.dimensionsText,
      dimensionsMeters: geom.dimensionsMeters,
      surfaceAreaM2: geom.surfaceAreaM2,
      volumeM3: geom.volumeM3,
      quantityCount: input.quantityCount,
      quantityUnit: input.quantityUnit,
      coordinates: geom.coordinates,
      quantityLabel: input.quantityLabel,
      quantityValue: input.quantityValue,
      properties: input.properties,
      notes: input.notes,
    };

    if (!input.isInstancedSubset) {
      obj.userData.bim = meta;
    }
    bimRegistry.set(meta.id, { meta, object: obj });
  };

  // Core derived parametric dimensions
  const L = params.stationLength;
  const W = params.stationWidth;
  const H = params.buildingHeight;
  const curv = params.roofCurvature;
  const ovh = params.roofOverhang;
  const baySpacing = params.baySpacing;
  const numBays = Math.max(4, Math.round(L / baySpacing));
  const actualBay = L / numBays;
  const roofLen = L + ovh * 2.1;
  const roofWid = W + ovh * 2.0;
  const concourseY = 0.6;
  const mezzanineY = Math.max(5.6, Math.min(7.2, H * 0.44));
  const fobElevation = 6.35;

  // Parametric surface height function shared with computational optimization engine
  const roofHeightAt = (x: number, z: number): number =>
    computeRoofHeightAt(x, z, params, concept);

  // Platform Z-layout (extending towards -Z)
  const trackCorridorW = 8.4; // Twin Indian Broad Gauge tracks + clearance
  const platformCentersZ: number[] = [];
  for (let i = 0; i < params.platformCount; i++) {
    const zCenter = -W * 0.5 - params.platformWidth * 0.5 - i * (params.platformWidth + trackCorridorW);
    platformCentersZ.push(zCenter);
  }
  const farthestPlatformEdgeZ =
    platformCentersZ[platformCentersZ.length - 1] - params.platformWidth * 0.5;
  const trackSpanZ = Math.abs(farthestPlatformEdgeZ - -W * 0.5);
  const plazaMaxZ = W * 0.5 + 64;

  // =========================================================================
  // 1. PARAMETRIC LONG-SPAN CURVED ROOF SHELL (Top Skin + Timber/Concrete Soffit + Edge Fascia + Skylights)
  // =========================================================================
  let roofSurfaceAreaM2 = 0;
  {
    const roofGroup = new THREE.Group();
    roofGroup.name = 'Main_Parametric_Roof';
    const segX = Math.max(36, numBays * 4);
    const segZ = 22;
    const shellThick = concept === 'B' ? 0.65 : 0.42;

    const buildSurfaceGeo = (yOffset: number, flipWinding: boolean) => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];

      for (let iz = 0; iz <= segZ; iz++) {
        const tz = iz / segZ;
        const z = (tz - 0.5) * roofWid;
        for (let ix = 0; ix <= segX; ix++) {
          const tx = ix / segX;
          const x = (tx - 0.5) * roofLen;
          const y = roofHeightAt(x, z) + yOffset;
          positions.push(x, y, z);
          uvs.push(tx * (roofLen / 20), tz * (roofWid / 12));
        }
      }

      const row = segX + 1;
      for (let iz = 0; iz < segZ; iz++) {
        for (let ix = 0; ix < segX; ix++) {
          const a = iz * row + ix;
          const b = a + 1;
          const c = a + row;
          const d = c + 1;
          if (!flipWinding) {
            indices.push(a, c, b, b, c, d);
          } else {
            indices.push(a, b, c, b, d, c);
          }

          if (yOffset === 0 && !flipWinding) {
            // Compute actual surface area from triangle cross products
            const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
            const bx = positions[b * 3], by = positions[b * 3 + 1], bz = positions[b * 3 + 2];
            const cx = positions[c * 3], cy = positions[c * 3 + 1], cz = positions[c * 3 + 2];
            const dx = positions[d * 3], dy = positions[d * 3 + 1], dz = positions[d * 3 + 2];
            const ux1 = bx - ax, uy1 = by - ay, uz1 = bz - az;
            const vx1 = cx - ax, vy1 = cy - ay, vz1 = cz - az;
            const c1x = uy1 * vz1 - uz1 * vy1;
            const c1y = uz1 * vx1 - ux1 * vz1;
            const c1z = ux1 * vy1 - uy1 * vx1;
            const ux2 = dx - bx, uy2 = dy - by, uz2 = dz - bz;
            const vx2 = cx - bx, vy2 = cy - by, vz2 = cz - bz;
            const c2x = uy2 * vz2 - uz2 * vy2;
            const c2y = uz2 * vx2 - ux2 * vz2;
            const c2z = ux2 * vy2 - uy2 * vx2;
            roofSurfaceAreaM2 +=
              0.5 * Math.hypot(c1x, c1y, c1z) + 0.5 * Math.hypot(c2x, c2y, c2z);
          }
        }
      }

      const geo = trackGeo(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    };

    const roofShellGroup = new THREE.Group();
    roofShellGroup.name = 'Roof_Shell_Surface';
    const topSkin = new THREE.Mesh(buildSurfaceGeo(0, false), mats.roofTop);
    topSkin.castShadow = true;
    topSkin.receiveShadow = true;
    roofShellGroup.add(topSkin);

    const soffitSkin = new THREE.Mesh(buildSurfaceGeo(-shellThick, true), mats.roofSoffit);
    soffitSkin.receiveShadow = true;
    roofShellGroup.add(soffitSkin);
    roofGroup.add(roofShellGroup);

    // Sculpted perimeter fascia edge beams enclosing the shell thickness
    const edgeBeamGroup = new THREE.Group();
    edgeBeamGroup.name = 'Roof_Perimeter_Fascia_Beams';
    const buildEdgeStrip = (pointsTop: THREE.Vector3[], thickness: number) => {
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i < pointsTop.length; i++) {
        const p = pointsTop[i];
        pos.push(p.x, p.y, p.z);
        pos.push(p.x, p.y - thickness, p.z);
      }
      for (let i = 0; i < pointsTop.length - 1; i++) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        idx.push(a, b, c, c, b, d);
      }
      const g = trackGeo(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mats.roofEdgeFascia);
      m.castShadow = true;
      return m;
    };

    const frontPts: THREE.Vector3[] = [];
    const rearPts: THREE.Vector3[] = [];
    for (let ix = 0; ix <= segX; ix++) {
      const x = (ix / segX - 0.5) * roofLen;
      frontPts.push(new THREE.Vector3(x, roofHeightAt(x, roofWid * 0.5), roofWid * 0.5));
      rearPts.push(new THREE.Vector3(x, roofHeightAt(x, -roofWid * 0.5), -roofWid * 0.5));
    }
    edgeBeamGroup.add(buildEdgeStrip(frontPts, shellThick + 0.12));
    edgeBeamGroup.add(buildEdgeStrip(rearPts.reverse(), shellThick + 0.12));

    const leftPts: THREE.Vector3[] = [];
    const rightPts: THREE.Vector3[] = [];
    for (let iz = 0; iz <= segZ; iz++) {
      const z = (iz / segZ - 0.5) * roofWid;
      leftPts.push(new THREE.Vector3(-roofLen * 0.5, roofHeightAt(-roofLen * 0.5, z), z));
      rightPts.push(new THREE.Vector3(roofLen * 0.5, roofHeightAt(roofLen * 0.5, z), z));
    }
    edgeBeamGroup.add(buildEdgeStrip(leftPts, shellThick + 0.12));
    edgeBeamGroup.add(buildEdgeStrip(rightPts.reverse(), shellThick + 0.12));

    // Station Main Fascia Sign mounted proudly at the City Entrance Overhang
    const signWidth = Math.min(26, L * 0.24);
    const signHeight = 3.2;
    const signZ = roofWid * 0.5 + 0.15;
    const signY = roofHeightAt(0, roofWid * 0.5) - 0.35;
    const signMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(signWidth, signHeight, 0.35)),
      [
        mats.roofEdgeFascia,
        mats.roofEdgeFascia,
        mats.roofEdgeFascia,
        mats.roofEdgeFascia,
        mats.signage,
        mats.roofEdgeFascia,
      ],
    );
    signMesh.position.set(0, signY, signZ);
    signMesh.castShadow = true;
    edgeBeamGroup.add(signMesh);
    roofGroup.add(edgeBeamGroup);

    // Ridge Clerestory Daylight Skylight Spine (runs along central ridge)
    const skylightGroup = new THREE.Group();
    skylightGroup.name = 'Ridge_Clerestory_Skylight';
    const skylightSegs = 24;
    const skyWidth = Math.min(4.6, W * 0.14);
    for (let i = 0; i < skylightSegs; i++) {
      const x0 = -L * 0.42 + (i / skylightSegs) * (L * 0.84);
      const x1 = -L * 0.42 + ((i + 1) / skylightSegs) * (L * 0.84);
      const xm = (x0 + x1) * 0.5;
      const ym = roofHeightAt(xm, 0) + 0.35;
      const segLen = x1 - x0;
      const glassPane = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(segLen - 0.18, 0.14, skyWidth)),
        mats.curtainGlass,
      );
      glassPane.position.set(xm, ym, 0);
      skylightGroup.add(glassPane);

      const frame = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18, 0.38, skyWidth + 0.3)),
        mats.mullionFrame,
      );
      frame.position.set(x0, ym - 0.08, 0);
      skylightGroup.add(frame);
    }
    roofGroup.add(skylightGroup);

    registerBim(roofShellGroup, {
      id: 'SCL-ROF-001',
      name:
        concept === 'A'
          ? 'Parametric Monsoon Curved Roof Shell'
          : concept === 'B'
            ? 'Board-Formed Folded Concrete Roof Plate'
            : 'Performance Diagrid Metallic Roof Shell',
      category: 'Roofs',
      ifcClass: 'IfcRoof',
      family: 'Long-Span Parametric Roof',
      typeName: `Concept ${concept} · ${shellThick.toFixed(2)}m Composite Shell`,
      level: 'Roof Level (+13.50m+)',
      layer: 'roof',
      system: 'Long-Span Enclosure',
      material:
        concept === 'A'
          ? 'Standing-Seam Zinc-Steel over Slatted Assam Timber Soffit'
          : concept === 'B'
            ? 'Post-Tensioned Architectural Concrete (M45)'
            : 'Titanium-Zinc Composite over Perforated Acoustic Lining',
      materialGroup: concept === 'B' ? 'concrete' : 'roofing',
      quantityCount: 1,
      quantityUnit: 'assembly',
      dimensionsOverride: `${roofLen.toFixed(1)} m × ${roofWid.toFixed(1)} m (Overhang ${ovh.toFixed(1)} m)`,
      thicknessHintM: shellThick,
      singleSideAreaFactor: 0.5,
      quantityLabel: 'Roof Surface Area',
      quantityValue: `${Math.round(roofSurfaceAreaM2).toLocaleString()} m²`,
      properties: [
        { label: 'Shell Depth', value: `${shellThick.toFixed(2)} m` },
        { label: 'Curvature Index', value: `${Math.round(curv * 100)}%` },
        { label: 'Seismic Zone Design', value: 'Zone V (Assam Conceptual)' },
      ],
      notes:
        'Double-curved monsoon-shedding roof geometry dynamically computed from station span, curvature, and eave overhang parameters.',
    });

    registerBim(edgeBeamGroup, {
      id: 'SCL-BEM-001',
      name: 'Roof Perimeter Edge Fascia Beams & Station Sign Fascia',
      category: 'Beams',
      ifcClass: 'IfcBeam',
      family: 'Perimeter Edge Fascia',
      typeName: `Built-Up Fascia ${Math.round((shellThick + 0.12) * 1000)}mm`,
      level: 'Roof Level (+13.50m+)',
      layer: 'roof',
      system: 'Long-Span Enclosure',
      material: concept === 'B' ? 'Architectural Concrete Edge Beam' : 'Powder-Coated Steel Fascia Box Beam',
      materialGroup: concept === 'B' ? 'concrete' : 'steel',
      quantityCount: 5,
      quantityUnit: 'beams',
      thicknessHintM: 0.35,
      quantityLabel: 'Perimeter Fascia Run',
      quantityValue: `${Math.round(2 * (roofLen + roofWid)).toLocaleString()} m`,
      properties: [
        { label: 'Signage Width', value: `${signWidth.toFixed(1)} m` },
        { label: 'Cantilever Edge', value: `${ovh.toFixed(1)} m` },
      ],
      notes: 'Continuous perimeter steel/concrete edge fascia stiffening the curved roof eaves.',
    });

    registerBim(skylightGroup, {
      id: 'SCL-WIN-004',
      name: 'Ridge Clerestory Daylight Skylight Spine',
      category: 'Windows',
      ifcClass: 'IfcWindow',
      family: 'Clerestory Skylight Monitor',
      typeName: `${skylightSegs}-Bay Ridge Glazing`,
      level: 'Roof Level (+13.50m+)',
      layer: 'roof',
      system: 'Daylighting Envelope',
      material: 'Laminated Low-E Skylight Glazing & Aluminum Frames',
      materialGroup: 'glazing',
      quantityCount: skylightSegs,
      quantityUnit: 'bays',
      singleSideAreaFactor: 0.45,
      quantityLabel: 'Skylight Aperture',
      quantityValue: `${Math.round(L * 0.84 * skyWidth).toLocaleString()} m²`,
      properties: [
        { label: 'Span Length', value: `${(L * 0.84).toFixed(1)} m` },
        { label: 'Clear Width', value: `${skyWidth.toFixed(1)} m` },
      ],
      notes: 'Central concourse daylight monitor reducing daytime artificial lighting loads.',
    });

    layers.roof.add(roofGroup);
  }

  // =========================================================================
  // 2. EXPOSED STRUCTURAL TRUSSES, PURLINS & BRANCHING Y-COLUMNS
  // =========================================================================
  let columnCount = 0;
  let totalSteelMemberLength = 0;
  {
    const structGroup = new THREE.Group();
    structGroup.name = 'Primary_Structure';
    const unitCyl = trackGeo(new THREE.CylinderGeometry(1, 1, 1, 8, 1));
    const strutMatrices: THREE.Matrix4[] = [];
    const primaryBimIds: string[] = [];
    const secondaryMatrices: THREE.Matrix4[] = [];
    const secondaryBimIds: string[] = [];
    const colBasePositions: Array<{ pos: THREE.Vector3; bimId: string }> = [];
    const tmpMat = new THREE.Matrix4();

    const trussDepth = concept === 'B' ? 1.55 : 1.25;
    const zSteps = 10;
    const colMetaList: Array<{ id: string; sideLabel: string; gridNum: number; x: number; cz: number }> = [];
    const trussMetaList: Array<{ id: string; gridNum: number; x: number; memberLen: number }> = [];
    let purlinCount = 0;
    let diagridCount = 0;

    // Transverse arched steel lattice trusses at every structural bay
    for (let ib = 0; ib <= numBays; ib++) {
      const x = -L * 0.5 + ib * actualBay;
      const trussId = `SCL-TRS-${String(ib + 1).padStart(2, '0')}`;
      const topNodes: THREE.Vector3[] = [];
      const botNodes: THREE.Vector3[] = [];
      let trussLen = 0;

      for (let iz = 0; iz <= zSteps; iz++) {
        const z = -roofWid * 0.48 + (iz / zSteps) * (roofWid * 0.96);
        const yTop = roofHeightAt(x, z) - 0.48;
        const edgeFactor = Math.abs(iz / zSteps - 0.5) * 2;
        const localDepth = trussDepth * (1 - 0.58 * edgeFactor * edgeFactor);
        topNodes.push(new THREE.Vector3(x, yTop, z));
        botNodes.push(new THREE.Vector3(x, yTop - localDepth, z));
      }

      for (let iz = 0; iz < zSteps; iz++) {
        makeStrutMatrix(topNodes[iz], topNodes[iz + 1], concept === 'B' ? 0.24 : 0.16, tmpMat);
        strutMatrices.push(tmpMat.clone());
        primaryBimIds.push(trussId);
        const segL1 = topNodes[iz].distanceTo(topNodes[iz + 1]);
        totalSteelMemberLength += segL1;
        trussLen += segL1;

        makeStrutMatrix(botNodes[iz], botNodes[iz + 1], concept === 'B' ? 0.22 : 0.15, tmpMat);
        strutMatrices.push(tmpMat.clone());
        primaryBimIds.push(trussId);
        const segL2 = botNodes[iz].distanceTo(botNodes[iz + 1]);
        totalSteelMemberLength += segL2;
        trussLen += segL2;

        makeStrutMatrix(topNodes[iz], botNodes[iz], 0.1, tmpMat);
        secondaryMatrices.push(tmpMat.clone());
        secondaryBimIds.push(trussId);
        const segL3 = topNodes[iz].distanceTo(botNodes[iz]);
        totalSteelMemberLength += segL3;
        trussLen += segL3;

        if (iz % 2 === 0) {
          makeStrutMatrix(topNodes[iz], botNodes[iz + 1], 0.095, tmpMat);
        } else {
          makeStrutMatrix(botNodes[iz], topNodes[iz + 1], 0.095, tmpMat);
        }
        secondaryMatrices.push(tmpMat.clone());
        secondaryBimIds.push(trussId);
        const segL4 = topNodes[iz].distanceTo(botNodes[iz + 1]);
        totalSteelMemberLength += segL4;
        trussLen += segL4;
      }

      trussMetaList.push({ id: trussId, gridNum: ib + 1, x, memberLen: trussLen });

      // Branching Y-Columns along Front (+Z South) and Track (-Z North) column lines
      const colSpecs: Array<{ cz: number; sideKey: 'S' | 'N'; sideLabel: string }> = [
        { cz: W * 0.44, sideKey: 'S', sideLabel: 'South Forecourt' },
        { cz: -W * 0.44, sideKey: 'N', sideLabel: 'North Trackside' },
      ];
      for (const spec of colSpecs) {
        columnCount++;
        const colId = `SCL-COL-${spec.sideKey}-${String(ib + 1).padStart(2, '0')}`;
        const baseY = concourseY;
        const roofY = roofHeightAt(x, spec.cz) - 0.55 - trussDepth * 0.72;
        const forkY = baseY + (roofY - baseY) * 0.56;
        const pBase = new THREE.Vector3(x, baseY, spec.cz);
        const pFork = new THREE.Vector3(x, forkY, spec.cz);
        colBasePositions.push({ pos: pBase, bimId: colId });
        colMetaList.push({ id: colId, sideLabel: spec.sideLabel, gridNum: ib + 1, x, cz: spec.cz });

        makeStrutMatrix(pBase, pFork, concept === 'B' ? 0.48 : 0.34, tmpMat);
        strutMatrices.push(tmpMat.clone());
        primaryBimIds.push(colId);
        totalSteelMemberLength += pBase.distanceTo(pFork) * 2.2;

        const branchOffsets: [number, number][] = [
          [-actualBay * 0.24, -2.6],
          [actualBay * 0.24, -2.6],
          [-actualBay * 0.24, 2.6],
          [actualBay * 0.24, 2.6],
        ];
        for (const [dx, dz] of branchOffsets) {
          const tx = THREE.MathUtils.clamp(x + dx, -roofLen * 0.48, roofLen * 0.48);
          const tz = THREE.MathUtils.clamp(spec.cz + dz, -roofWid * 0.46, roofWid * 0.46);
          const ty = roofHeightAt(tx, tz) - 0.55 - trussDepth * 0.68;
          makeStrutMatrix(pFork, new THREE.Vector3(tx, ty, tz), concept === 'B' ? 0.26 : 0.17, tmpMat);
          strutMatrices.push(tmpMat.clone());
          primaryBimIds.push(colId);
          totalSteelMemberLength += pFork.distanceTo(new THREE.Vector3(tx, ty, tz));
        }
      }
    }

    // Longitudinal purlins & Concept C diagrid cross-bracing
    const purlinRows = 7;
    for (let ip = 0; ip < purlinRows; ip++) {
      const z = -roofWid * 0.44 + (ip / (purlinRows - 1)) * (roofWid * 0.88);
      for (let ib = 0; ib < numBays; ib++) {
        const x0 = -L * 0.5 + ib * actualBay;
        const x1 = x0 + actualBay;
        const p0 = new THREE.Vector3(x0, roofHeightAt(x0, z) - 0.55, z);
        const p1 = new THREE.Vector3(x1, roofHeightAt(x1, z) - 0.55, z);
        makeStrutMatrix(p0, p1, 0.11, tmpMat);
        secondaryMatrices.push(tmpMat.clone());
        secondaryBimIds.push('SCL-BEM-002');
        purlinCount++;
        totalSteelMemberLength += p0.distanceTo(p1);

        if (concept === 'C' && ip < purlinRows - 1) {
          const zNext = -roofWid * 0.44 + ((ip + 1) / (purlinRows - 1)) * (roofWid * 0.88);
          const pNext = new THREE.Vector3(x1, roofHeightAt(x1, zNext) - 0.55, zNext);
          makeStrutMatrix(p0, pNext, 0.095, tmpMat);
          secondaryMatrices.push(tmpMat.clone());
          secondaryBimIds.push('SCL-TRS-DIG-01');
          diagridCount++;
        }
      }
    }

    const primaryInst = new THREE.InstancedMesh(unitCyl, mats.structuralSteel, strutMatrices.length);
    primaryInst.castShadow = true;
    primaryInst.receiveShadow = true;
    primaryInst.userData.instanceBimIds = primaryBimIds;
    primaryInst.userData.layer = 'structure';
    strutMatrices.forEach((m, i) => primaryInst.setMatrixAt(i, m));
    primaryInst.instanceMatrix.needsUpdate = true;
    primaryInst.computeBoundingSphere();
    structGroup.add(primaryInst);

    const secInst = new THREE.InstancedMesh(unitCyl, mats.structuralSecondary, secondaryMatrices.length);
    secInst.castShadow = true;
    secInst.userData.instanceBimIds = secondaryBimIds;
    secInst.userData.layer = 'structure';
    secondaryMatrices.forEach((m, i) => secInst.setMatrixAt(i, m));
    secInst.instanceMatrix.needsUpdate = true;
    secInst.computeBoundingSphere();
    structGroup.add(secInst);

    const plinthGeo = trackGeo(new THREE.CylinderGeometry(0.62, 0.82, 0.85, 8));
    const plinthInst = new THREE.InstancedMesh(plinthGeo, mats.concreteDark, colBasePositions.length);
    plinthInst.castShadow = true;
    plinthInst.receiveShadow = true;
    plinthInst.userData.instanceBimIds = colBasePositions.map((c) => c.bimId);
    plinthInst.userData.layer = 'structure';
    colBasePositions.forEach((p, i) => {
      tmpMat.makeTranslation(p.pos.x, p.pos.y + 0.42, p.pos.z);
      plinthInst.setMatrixAt(i, tmpMat);
    });
    plinthInst.instanceMatrix.needsUpdate = true;
    plinthInst.computeBoundingSphere();
    structGroup.add(plinthInst);

    // Register individual transverse trusses
    for (const tr of trussMetaList) {
      registerBim(structGroup, {
        id: tr.id,
        name: `Transverse Space-Truss · Grid ${tr.gridNum}`,
        category: 'Structural trusses',
        ifcClass: 'IfcMember',
        family: 'Arched Pratt/Warren Space-Truss',
        typeName: `Span ${W.toFixed(1)}m · Depth ${trussDepth.toFixed(2)}m`,
        level: 'Roof Level (+13.50m+)',
        layer: 'structure',
        system: 'Primary Superstructure',
        material: concept === 'B' ? 'Post-Tensioned Concrete Coffer Rib' : 'CHS Structural Steel (Fe 500)',
        materialGroup: concept === 'B' ? 'concrete' : 'steel',
        quantityCount: 1,
        quantityUnit: 'truss',
        isInstancedSubset: true,
        quantityLabel: 'Truss Member Run',
        quantityValue: `${Math.round(tr.memberLen)} lm`,
        properties: [
          { label: 'Grid X Offset', value: `${tr.x.toFixed(1)} m` },
          { label: 'Truss Depth', value: `${trussDepth.toFixed(2)} m` },
        ],
        notes: 'Long-span transverse roof truss resisting Assam wind uplift and Seismic Zone V lateral shear.',
      });
    }

    // Register individual Y-Columns
    for (const col of colMetaList) {
      registerBim(structGroup, {
        id: col.id,
        name: `${col.sideLabel} Branching Y-Column · Grid ${col.gridNum}`,
        category: 'Columns',
        ifcClass: 'IfcColumn',
        family: 'Branching Tree Column + Plinth',
        typeName: concept === 'B' ? 'Sculpted RCC V-Pier' : 'CHS Steel Tree-Column',
        level: 'Level 0 · Concourse (+0.60m)',
        layer: 'structure',
        system: 'Primary Superstructure',
        material: concept === 'B' ? 'Reinforced Concrete M45' : 'Hollow Structural Steel + RCC Pedestal',
        materialGroup: concept === 'B' ? 'concrete' : 'steel',
        quantityCount: 1,
        quantityUnit: 'column',
        isInstancedSubset: true,
        quantityLabel: 'Column Assembly',
        quantityValue: '1 Shaft + 4 Struts + Plinth',
        properties: [
          { label: 'Grid Position', value: `X ${col.x.toFixed(1)} m · Z ${col.cz.toFixed(1)} m` },
          { label: 'Foundation', value: 'RCC Pedestal (+0.60m)' },
        ],
        notes: 'Quad-branching structural column carrying roof gravity and lateral loads into concourse plinth.',
      });
    }

    // Register Longitudinal Purlins
    registerBim(structGroup, {
      id: 'SCL-BEM-002',
      name: 'Longitudinal Roof Purlins & Eave Ties',
      category: 'Beams',
      ifcClass: 'IfcBeam',
      family: 'CHS Longitudinal Purlin',
      typeName: `${purlinRows} Lines × ${numBays} Bays`,
      level: 'Roof Level (+13.50m+)',
      layer: 'structure',
      system: 'Secondary Roof Framing',
      material: 'Structural Hollow Steel Section (S355)',
      materialGroup: 'steel',
      quantityCount: purlinCount,
      quantityUnit: 'purlins',
      isInstancedSubset: true,
      quantityLabel: 'Purlin Members',
      quantityValue: `${purlinCount} Segments`,
      properties: [
        { label: 'Bay Span', value: `${actualBay.toFixed(1)} m` },
      ],
      notes: 'Longitudinal purlin grid transferring roof deck wind and dead loads to transverse trusses.',
    });

    if (concept === 'C' && diagridCount > 0) {
      registerBim(structGroup, {
        id: 'SCL-TRS-DIG-01',
        name: 'Parametric Diagrid Steel Cross-Bracing',
        category: 'Structural trusses',
        ifcClass: 'IfcMember',
        family: 'Diagrid Shell Bracing',
        typeName: 'Diagonal CHS Web Lattice',
        level: 'Roof Level (+13.50m+)',
        layer: 'structure',
        system: 'Diagrid Shell System',
        material: 'High-Strength Structural Steel (S355)',
        materialGroup: 'steel',
        quantityCount: diagridCount,
        quantityUnit: 'braces',
        isInstancedSubset: true,
        quantityLabel: 'Diagrid Braces',
        quantityValue: `${diagridCount} Diagonals`,
        properties: [
          { label: 'Concept System', value: 'Option C Performance Diagrid' },
        ],
        notes: 'Triangulated diagonal diaphragm stiffening the free-form metallic roof shell.',
      });
    }

    layers.structure.add(structGroup);
  }

  // =========================================================================
  // 3. GLASS CURTAIN WALL & TERRACOTTA / CONCRETE / ALUMINUM FAÇADE SCREENS
  // =========================================================================
  let glazingAreaM2 = 0;
  let facadeSurfaceAreaM2 = 0;
  {
    const facadeGroup = new THREE.Group();
    facadeGroup.name = 'Curtain_Wall_Facade';

    const glassPanels: Array<{ x: number; y: number; z: number; w: number; h: number; ry: number; bimId: string }> = [];
    const mullionMats: THREE.Matrix4[] = [];
    const mullionBimIds: string[] = [];
    const louverMats: THREE.Matrix4[] = [];
    const unitBox = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const tmpM = new THREE.Matrix4();
    const tmpQ = new THREE.Quaternion();
    const tmpP = new THREE.Vector3();
    const tmpS = new THREE.Vector3();

    const glassInsetZ = W * 0.47;
    const glassInsetX = L * 0.485;
    const panelStep = 3.0;
    const countX = Math.max(12, Math.round((L * 0.96) / panelStep));
    const dx = (L * 0.96) / countX;

    let southGlassArea = 0;
    let northGlassArea = 0;
    let gableGlassArea = 0;

    // Front (+Z) and Track-side (-Z) curtain walls with double-height central entrance portal door bays
    for (const side of [1, -1]) {
      const zFace = side * glassInsetZ;
      const winId = side === 1 ? 'SCL-WIN-001' : 'SCL-WIN-002';
      const walId = side === 1 ? 'SCL-WAL-001' : 'SCL-WAL-002';

      for (let i = 0; i < countX; i++) {
        const x = -L * 0.48 + (i + 0.5) * dx;
        const topY = roofHeightAt(x, zFace) - 0.72;
        const wallH = Math.max(4.5, topY - concourseY);
        const isMainPortal = Math.abs(x) < Math.min(11, L * 0.11);

        const lowerCut = isMainPortal ? 4.0 : 0;
        const paneH = Math.max(2.2, wallH - lowerCut);
        const paneY = concourseY + lowerCut + paneH * 0.5;

        glassPanels.push({ x, y: paneY, z: zFace, w: dx - 0.08, h: paneH, ry: 0, bimId: winId });
        facadeSurfaceAreaM2 += dx * wallH;
        const gArea = dx * paneH * (0.45 + params.facadeTransparency * 0.55);
        glazingAreaM2 += gArea;
        if (side === 1) southGlassArea += gArea;
        else northGlassArea += gArea;

        tmpP.set(x - dx * 0.5, concourseY + wallH * 0.5, zFace);
        tmpQ.identity();
        tmpS.set(0.14, wallH, 0.24);
        tmpM.compose(tmpP, tmpQ, tmpS);
        mullionMats.push(tmpM.clone());
        mullionBimIds.push(walId);

        for (const ty of [concourseY + 3.8, concourseY + 7.6]) {
          if (ty < topY - 0.6) {
            tmpP.set(x, ty, zFace);
            tmpS.set(dx, 0.14, 0.22);
            tmpM.compose(tmpP, tmpQ, tmpS);
            mullionMats.push(tmpM.clone());
            mullionBimIds.push(walId);
          }
        }

        const louverDensityFactor = THREE.MathUtils.clamp(1.15 - params.facadeTransparency, 0.2, 0.95);
        const finsPerPanel = Math.max(1, Math.round(louverDensityFactor * 4));
        if (!isMainPortal) {
          for (let f = 0; f < finsPerPanel; f++) {
            const fx = x - dx * 0.42 + ((f + 0.5) / finsPerPanel) * (dx * 0.84);
            const finTop = roofHeightAt(fx, zFace) - 0.78;
            const finBottom = side === 1 ? concourseY + 3.6 : concourseY + 3.9;
            const finH = Math.max(1.8, finTop - finBottom);
            const finY = finBottom + finH * 0.5;

            const finDepth = concept === 'B' ? 0.95 : concept === 'C' ? 0.65 : 0.58;
            const finThick = concept === 'B' ? 0.24 : concept === 'C' ? 0.08 : 0.16;
            const twist =
              concept === 'C'
                ? Math.sin(fx * 0.08) * 0.55
                : concept === 'A'
                  ? 0.22 * side
                  : 0;

            tmpP.set(fx, finY, zFace + side * (finDepth * 0.52));
            tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist);
            tmpS.set(finThick, finH, finDepth);
            tmpM.compose(tmpP, tmpQ, tmpS);
            louverMats.push(tmpM.clone());
          }
        }
      }
    }

    // East (+X) and West (-X) gable curtain walls
    const countZ = Math.max(6, Math.round((W * 0.94) / panelStep));
    const dz = (W * 0.94) / countZ;
    for (const endSide of [1, -1]) {
      const xFace = endSide * glassInsetX;
      for (let i = 0; i < countZ; i++) {
        const z = -W * 0.47 + (i + 0.5) * dz;
        const topY = roofHeightAt(xFace, z) - 0.72;
        const wallH = Math.max(4.5, topY - concourseY);
        glassPanels.push({
          x: xFace,
          y: concourseY + wallH * 0.5,
          z,
          w: dz - 0.08,
          h: wallH,
          ry: Math.PI * 0.5,
          bimId: 'SCL-WIN-003',
        });
        facadeSurfaceAreaM2 += dz * wallH;
        const gArea = dz * wallH * (0.45 + params.facadeTransparency * 0.55);
        glazingAreaM2 += gArea;
        gableGlassArea += gArea;

        tmpP.set(xFace, concourseY + wallH * 0.5, z - dz * 0.5);
        tmpQ.identity();
        tmpS.set(0.24, wallH, 0.14);
        tmpM.compose(tmpP, tmpQ, tmpS);
        mullionMats.push(tmpM.clone());
        mullionBimIds.push('SCL-WAL-003');
      }
    }

    // Instanced glass panes (mapped per elevation window assembly)
    const glassGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
    const glassInst = new THREE.InstancedMesh(glassGeo, mats.curtainGlass, glassPanels.length);
    glassInst.renderOrder = 2;
    glassInst.userData.instanceBimIds = glassPanels.map((gp) => gp.bimId);
    glassInst.userData.layer = 'facade';
    glassPanels.forEach((gp, idx) => {
      tmpP.set(gp.x, gp.y, gp.z);
      tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), gp.ry);
      tmpS.set(gp.w, gp.h, 1);
      tmpM.compose(tmpP, tmpQ, tmpS);
      glassInst.setMatrixAt(idx, tmpM);
    });
    glassInst.instanceMatrix.needsUpdate = true;
    glassInst.computeBoundingSphere();
    facadeGroup.add(glassInst);

    // Instanced mullions (mapped per elevation wall framing assembly)
    const mulInst = new THREE.InstancedMesh(unitBox, mats.mullionFrame, mullionMats.length);
    mulInst.castShadow = true;
    mulInst.userData.instanceBimIds = mullionBimIds;
    mulInst.userData.layer = 'facade';
    mullionMats.forEach((m, i) => mulInst.setMatrixAt(i, m));
    mulInst.instanceMatrix.needsUpdate = true;
    mulInst.computeBoundingSphere();
    facadeGroup.add(mulInst);

    // Glazed Automatic Sliding Entrance Doors at South (+Z) and North (-Z) Concourse Portals
    const doorW = Math.min(18, L * 0.18);
    const doorBayCount = 4;
    const singleBayW = doorW / doorBayCount;
    for (const side of [1, -1]) {
      const doorGroup = new THREE.Group();
      doorGroup.name = side === 1 ? 'South_Entrance_Doors' : 'North_Platform_Doors';
      const dzPos = side * glassInsetZ;
      for (let b = 0; b < doorBayCount; b++) {
        const bx = -doorW * 0.5 + (b + 0.5) * singleBayW;
        const leaf = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(singleBayW - 0.35, 3.6, 0.08)),
          mats.curtainGlass,
        );
        leaf.position.set(bx, concourseY + 1.85, dzPos + side * 0.12);
        doorGroup.add(leaf);

        const jamb = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.14, 3.85, 0.22)),
          mats.mullionFrame,
        );
        jamb.position.set(bx - singleBayW * 0.5, concourseY + 1.92, dzPos);
        doorGroup.add(jamb);
      }
      const headerBar = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(doorW + 0.3, 0.26, 0.3)),
        mats.mullionFrame,
      );
      headerBar.position.set(0, concourseY + 3.9, dzPos);
      doorGroup.add(headerBar);
      facadeGroup.add(doorGroup);

      registerBim(doorGroup, {
        id: side === 1 ? 'SCL-DOR-001' : 'SCL-DOR-002',
        name:
          side === 1
            ? 'South City Portal Automatic Sliding Doors'
            : 'North Trackside Concourse Automatic Doors',
        category: 'Doors',
        ifcClass: 'IfcDoor',
        family: 'Bi-Parting Glazed Transit Door',
        typeName: `${doorBayCount}-Bay × ${singleBayW.toFixed(1)}m × 3.8m`,
        level: 'Level 0 · Concourse (+0.60m)',
        layer: 'facade',
        system: 'Concourse Access Threshold',
        material: 'Toughened Safety Glass Leaves & Anodized Aluminum Tracks',
        materialGroup: 'glazing',
        quantityCount: doorBayCount,
        quantityUnit: 'bays',
        quantityLabel: 'Clear Portal Openings',
        quantityValue: `${doorBayCount} Auto Sliding Bays`,
        properties: [
          { label: 'Clear Width', value: `${doorW.toFixed(1)} m` },
          { label: 'Clear Height', value: '3.80 m' },
        ],
        notes: 'High-capacity automatic sliding glass entrance bays accommodating peak passenger surges.',
      });
    }

    // Instanced Terracotta / Brutalist / Parametric Shading Louvers
    const louverGroup = new THREE.Group();
    if (louverMats.length > 0) {
      const luvInst = new THREE.InstancedMesh(unitBox, mats.terracottaScreen, louverMats.length);
      luvInst.castShadow = true;
      luvInst.receiveShadow = true;
      louverMats.forEach((m, i) => luvInst.setMatrixAt(i, m));
      luvInst.instanceMatrix.needsUpdate = true;
      luvInst.computeBoundingSphere();
      louverGroup.add(luvInst);
    }

    // Sculpted Double-Height Entrance Portal Frame on City Side (+Z)
    const portalW = Math.min(22, L * 0.22);
    const portalH = Math.min(8.2, H * 0.62);
    const portalPiersGroup = new THREE.Group();
    portalPiersGroup.name = 'Entrance_Portal_Piers';
    const portalPillarGeo = trackGeo(new THREE.BoxGeometry(1.1, portalH, 3.2));
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(portalPillarGeo, mats.terracottaScreen);
      p.position.set(sx * (portalW * 0.5), concourseY + portalH * 0.5, glassInsetZ + 1.4);
      p.castShadow = true;
      p.receiveShadow = true;
      portalPiersGroup.add(p);
    }
    facadeGroup.add(portalPiersGroup);

    const portalLint = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(portalW + 2.2, 1.05, 4.2)),
      mats.roofEdgeFascia,
    );
    portalLint.position.set(0, concourseY + portalH + 0.45, glassInsetZ + 1.8);
    portalLint.castShadow = true;
    facadeGroup.add(portalLint);

    // Register Windows (South, North, Gable)
    registerBim(facadeGroup, {
      id: 'SCL-WIN-001',
      name: 'South Forecourt Curtain Wall Glazing',
      category: 'Windows',
      ifcClass: 'IfcWindow',
      family: 'Double-Height Unitized Glazing',
      typeName: `Low-E DGU · ${Math.round(params.facadeTransparency * 100)}% Openness`,
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'facade',
      system: 'Building Envelope',
      material: 'Low-E Double Glazed Units (SHGC 0.32)',
      materialGroup: 'glazing',
      quantityCount: countX,
      quantityUnit: 'panes',
      isInstancedSubset: true,
      thicknessHintM: 0.04,
      singleSideAreaFactor: 0.5,
      quantityLabel: 'South Glazed Area',
      quantityValue: `${Math.round(southGlassArea).toLocaleString()} m²`,
      properties: [
        { label: 'Mullion Module', value: `${dx.toFixed(2)} m` },
        { label: 'Openness Ratio', value: `${Math.round(params.facadeTransparency * 100)}%` },
      ],
      notes: 'City-facing acoustic double-glazed curtain wall.',
    });

    registerBim(facadeGroup, {
      id: 'SCL-WIN-002',
      name: 'North Trackside Curtain Wall Glazing',
      category: 'Windows',
      ifcClass: 'IfcWindow',
      family: 'Double-Height Unitized Glazing',
      typeName: 'Acoustic Trackside DGU',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'facade',
      system: 'Building Envelope',
      material: 'Acoustic Laminated Double Glazed Units',
      materialGroup: 'glazing',
      quantityCount: countX,
      quantityUnit: 'panes',
      isInstancedSubset: true,
      thicknessHintM: 0.04,
      singleSideAreaFactor: 0.5,
      quantityLabel: 'North Glazed Area',
      quantityValue: `${Math.round(northGlassArea).toLocaleString()} m²`,
      properties: [{ label: 'Acoustic Buffer', value: 'Railway Platform Interface' }],
      notes: 'Acoustic glazing providing visual connectivity to Platform 1 while dampening train noise.',
    });

    registerBim(facadeGroup, {
      id: 'SCL-WIN-003',
      name: 'East & West Gable Curtain Glazing',
      category: 'Windows',
      ifcClass: 'IfcWindow',
      family: 'End-Gable Curtain Glazing',
      typeName: `${countZ * 2} Gable Units`,
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'facade',
      system: 'Building Envelope',
      material: 'Low-E Double Glazed Units',
      materialGroup: 'glazing',
      quantityCount: countZ * 2,
      quantityUnit: 'panes',
      isInstancedSubset: true,
      thicknessHintM: 0.04,
      singleSideAreaFactor: 0.5,
      quantityLabel: 'Gable Glazed Area',
      quantityValue: `${Math.round(gableGlassArea).toLocaleString()} m²`,
      properties: [{ label: 'Elevations', value: 'East (+X) & West (-X)' }],
      notes: 'End-wall glazed enclosures linking main concourse to commercial retail wings.',
    });

    // Register Curtain Wall Framing & Portal Walls
    registerBim(facadeGroup, {
      id: 'SCL-WAL-001',
      name: 'South Curtain Wall Mullion & Transom Framing',
      category: 'Walls',
      ifcClass: 'IfcCurtainWall',
      family: 'Unitized Mullion Grid',
      typeName: '140×240mm Thermally Broken Frame',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'facade',
      system: 'Building Envelope',
      material: 'Powder-Coated Aluminum & Steel Reinforcing Cores',
      materialGroup: 'steel',
      quantityCount: countX,
      quantityUnit: 'bays',
      isInstancedSubset: true,
      quantityLabel: 'Wall Framing Span',
      quantityValue: `${L.toFixed(1)} m`,
      properties: [{ label: 'Module', value: `${dx.toFixed(2)} m c/c` }],
      notes: 'South elevation structural curtain wall framing supporting glazing and wind loads.',
    });

    registerBim(facadeGroup, {
      id: 'SCL-WAL-002',
      name: 'North Trackside Curtain Wall Framing',
      category: 'Walls',
      ifcClass: 'IfcCurtainWall',
      family: 'Unitized Mullion Grid',
      typeName: '140×240mm Thermally Broken Frame',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'facade',
      system: 'Building Envelope',
      material: 'Powder-Coated Aluminum & Steel Cores',
      materialGroup: 'steel',
      quantityCount: countX,
      quantityUnit: 'bays',
      isInstancedSubset: true,
      quantityLabel: 'Wall Framing Span',
      quantityValue: `${L.toFixed(1)} m`,
      properties: [{ label: 'Orientation', value: 'North Platform Side' }],
      notes: 'North elevation structural mullion and transom grid.',
    });

    registerBim(facadeGroup, {
      id: 'SCL-WAL-003',
      name: 'East & West Gable Mullion Framing',
      category: 'Walls',
      ifcClass: 'IfcCurtainWall',
      family: 'Gable Wall Grid',
      typeName: 'End-Elevation Mullion Frame',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'facade',
      system: 'Building Envelope',
      material: 'Powder-Coated Aluminum & Steel Cores',
      materialGroup: 'steel',
      quantityCount: countZ * 2,
      quantityUnit: 'bays',
      isInstancedSubset: true,
      quantityLabel: 'Gable Span',
      quantityValue: `${(W * 2).toFixed(1)} m total`,
      properties: [{ label: 'Module', value: `${dz.toFixed(2)} m` }],
      notes: 'Vertical mullion framing along east and west concourse gables.',
    });

    registerBim(portalPiersGroup, {
      id: 'SCL-WAL-005',
      name: 'South Entrance Portal Clad Piers',
      category: 'Walls',
      ifcClass: 'IfcWall',
      family: 'Portal Feature Pier',
      typeName: '1.1m × 3.2m Composite Pier',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'facade',
      system: 'Civic Entrance Portal',
      material:
        concept === 'A'
          ? 'Terracotta-Clad RCC Piers'
          : concept === 'B'
            ? 'Board-Formed Concrete Piers'
            : 'Anodized Cladding over Steel Core',
      materialGroup: 'concrete',
      quantityCount: 2,
      quantityUnit: 'piers',
      quantityLabel: 'Portal Frame Width',
      quantityValue: `${portalW.toFixed(1)} m clear`,
      properties: [{ label: 'Portal Height', value: `${portalH.toFixed(1)} m` }],
      notes: 'Monumental entrance piers framing the main Silchar city arrival threshold.',
    });

    registerBim(portalLint, {
      id: 'SCL-BEM-003',
      name: 'South Entrance Portal Lintel Header Beam',
      category: 'Beams',
      ifcClass: 'IfcBeam',
      family: 'Box Girder Portal Lintel',
      typeName: `${(portalW + 2.2).toFixed(1)}m × 1.05m`,
      level: 'Level 1 · Mezzanine (+5.90m)',
      layer: 'facade',
      system: 'Civic Entrance Portal',
      material: 'Built-Up Architectural Steel Box Beam',
      materialGroup: 'steel',
      quantityCount: 1,
      quantityUnit: 'beam',
      quantityLabel: 'Lintel Span',
      quantityValue: `${(portalW + 2.2).toFixed(1)} m`,
      properties: [{ label: 'Elevation', value: `+${(concourseY + portalH).toFixed(1)} m` }],
      notes: 'Deep architectural fascia header spanning across main concourse portal.',
    });

    registerBim(louverGroup, {
      id: 'SCL-WAL-004',
      name:
        concept === 'A'
          ? 'Assam Terracotta Solar Louver Screen'
          : concept === 'B'
            ? 'Precast Concrete Brise-Soleil Blades'
            : 'Parametric Perforated Aluminum Solar Fins',
      category: 'Walls',
      ifcClass: 'IfcWall',
      family: 'Exterior Shading Screen Wall',
      typeName: `Concept ${concept} Louver Array`,
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'facade',
      system: 'Passive Solar Control',
      material:
        concept === 'A'
          ? 'Kiln-Fired Assam Terracotta Baguettes'
          : concept === 'B'
            ? 'Precast Architectural Concrete Fins'
            : 'Anodized Perforated Aluminum Fins',
      materialGroup: concept === 'B' ? 'concrete' : concept === 'C' ? 'steel' : 'other',
      quantityCount: louverMats.length,
      quantityUnit: 'blades',
      quantityLabel: 'Shading Blades',
      quantityValue: `${louverMats.length} Units`,
      properties: [
        { label: 'Orientation', value: 'South City & North Track Elevations' },
        { label: 'Density Rule', value: 'Inverse to Façade Transparency slider' },
      ],
      notes:
        'Passive solar shading louver wall reducing tropical heat gain and glare across double-height waiting halls.',
    });

    layers.facade.add(facadeGroup, louverGroup);
  }

  // =========================================================================
  // 4. INTERIOR DOUBLE-HEIGHT CONCOURSE, MEZZANINE, TICKETING & WAITING AREAS
  // =========================================================================
  {
    const interiorGroup = new THREE.Group();
    interiorGroup.name = 'Concourse_Interior';

    const plinth = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(L + 1.2, 0.6, W + 1.2)),
      mats.concourseFloor,
    );
    plinth.position.set(0, 0.3, 0);
    plinth.receiveShadow = true;
    interiorGroup.add(plinth);

    const mezzW = W * 0.44;
    const mezzL = L * 0.72;
    const mezzSlab = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(mezzL, 0.42, mezzW)),
      mats.concretePrimary,
    );
    mezzSlab.position.set(0, mezzanineY, -W * 0.22);
    mezzSlab.castShadow = true;
    mezzSlab.receiveShadow = true;
    interiorGroup.add(mezzSlab);

    const mezzBalustradeGroup = new THREE.Group();
    mezzBalustradeGroup.name = 'Mezzanine_Glass_Balustrade';
    const mezzRail = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(mezzL, 1.15, 0.08)),
      mats.curtainGlass,
    );
    mezzRail.position.set(0, mezzanineY + 0.78, -W * 0.22 + mezzW * 0.5);
    mezzBalustradeGroup.add(mezzRail);

    const railCap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(mezzL, 0.08, 0.14)),
      mats.handrailSteel,
    );
    railCap.position.set(0, mezzanineY + 1.38, -W * 0.22 + mezzW * 0.5);
    mezzBalustradeGroup.add(railCap);
    interiorGroup.add(mezzBalustradeGroup);

    const mezzColsGroup = new THREE.Group();
    mezzColsGroup.name = 'Mezzanine_Support_Columns';
    const mezzColGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.28, mezzanineY - concourseY, 10));
    const mezzColCount = Math.max(4, Math.floor(mezzL / 14));
    for (let i = 0; i <= mezzColCount; i++) {
      const mx = -mezzL * 0.46 + (i / mezzColCount) * (mezzL * 0.92);
      const col = new THREE.Mesh(mezzColGeo, mats.structuralSecondary);
      col.position.set(mx, concourseY + (mezzanineY - concourseY) * 0.5, -W * 0.22 + mezzW * 0.44);
      col.castShadow = true;
      mezzColsGroup.add(col);
    }
    interiorGroup.add(mezzColsGroup);

    const ticketGroup = new THREE.Group();
    ticketGroup.name = 'Ticketing_Hall_Counters';
    const ticketX = -L * 0.24;
    const ticketDesk = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(14, 1.15, 2.2)),
      mats.terracottaScreen,
    );
    ticketDesk.position.set(ticketX, concourseY + 0.58, W * 0.14);
    ticketDesk.castShadow = true;
    ticketGroup.add(ticketDesk);

    const ticketBackWall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(15.5, 3.6, 0.4)),
      mats.interiorGlow,
    );
    ticketBackWall.position.set(ticketX, concourseY + 1.8, W * 0.14 - 2.6);
    ticketGroup.add(ticketBackWall);

    const ticketCanopy = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(16, 0.25, 4.2)),
      mats.roofEdgeFascia,
    );
    ticketCanopy.position.set(ticketX, concourseY + 3.6, W * 0.14 - 0.8);
    ticketGroup.add(ticketCanopy);
    interiorGroup.add(ticketGroup);

    const interiorFurnishingGroup = new THREE.Group();
    interiorFurnishingGroup.name = 'Concourse_Seating_Wayfinding';
    const depBoard = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(9.2, 4.4, 0.32)),
      [
        mats.roofEdgeFascia,
        mats.roofEdgeFascia,
        mats.roofEdgeFascia,
        mats.roofEdgeFascia,
        mats.departureBoard,
        mats.departureBoard,
      ],
    );
    depBoard.position.set(0, concourseY + 6.4, W * 0.08);
    interiorFurnishingGroup.add(depBoard);

    const benchGeo = trackGeo(new THREE.BoxGeometry(3.2, 0.55, 0.85));
    const benchMatrices: THREE.Matrix4[] = [];
    const bm = new THREE.Matrix4();
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 5; col++) {
        bm.makeTranslation(L * 0.14 + col * 4.4, concourseY + 0.28, -2.5 + row * 3.4);
        benchMatrices.push(bm.clone());
      }
    }
    for (let col = 0; col < 6; col++) {
      bm.makeTranslation(-mezzL * 0.36 + col * (mezzL * 0.14), mezzanineY + 0.48, -W * 0.22);
      benchMatrices.push(bm.clone());
    }
    const benchInst = new THREE.InstancedMesh(benchGeo, mats.concreteDark, benchMatrices.length);
    benchMatrices.forEach((m, i) => benchInst.setMatrixAt(i, m));
    benchInst.instanceMatrix.needsUpdate = true;
    benchInst.computeBoundingSphere();
    interiorFurnishingGroup.add(benchInst);

    const lightDiscGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.12, 0.45));
    const lightMats: THREE.Matrix4[] = [];
    for (let ix = -3; ix <= 3; ix++) {
      for (let iz = -1; iz <= 1; iz++) {
        const lx = ix * (L * 0.11);
        const lz = iz * (W * 0.26);
        bm.makeTranslation(lx, roofHeightAt(lx, lz) - 1.15, lz);
        lightMats.push(bm.clone());
      }
    }
    const lightInst = new THREE.InstancedMesh(lightDiscGeo, mats.lampEmissive, lightMats.length);
    lightMats.forEach((m, i) => lightInst.setMatrixAt(i, m));
    lightInst.instanceMatrix.needsUpdate = true;
    lightInst.computeBoundingSphere();
    interiorFurnishingGroup.add(lightInst);
    interiorGroup.add(interiorFurnishingGroup);

    registerBim(plinth, {
      id: 'SCL-FLR-001',
      name: 'Ground Concourse Plinth Floor Slab',
      category: 'Floors',
      ifcClass: 'IfcSlab',
      family: 'RCC Slab on Grade',
      typeName: '600mm Honed Kota Stone Slab (+0.60m)',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'interior',
      system: 'Interior Substructure',
      material: 'Reinforced Concrete M35 + Honed Kota Stone Flooring',
      materialGroup: 'concrete',
      quantityCount: 1,
      quantityUnit: 'slab',
      quantityLabel: 'Concourse Floor Area',
      quantityValue: `${Math.round(L * W).toLocaleString()} m²`,
      properties: [{ label: 'Finished Floor Level', value: '+0.60 m FFL' }],
      notes: 'Main arrival concourse slab supporting passenger halls, ticketing, and retail concourses.',
    });

    registerBim(mezzSlab, {
      id: 'SCL-FLR-002',
      name: 'Upper Mezzanine Waiting Deck Slab',
      category: 'Floors',
      ifcClass: 'IfcSlab',
      family: 'Elevated Composite Slab',
      typeName: `420mm Mezzanine Deck (+${mezzanineY.toFixed(2)}m)`,
      level: 'Level 1 · Mezzanine (+5.90m)',
      layer: 'interior',
      system: 'Interior Architecture',
      material: 'Composite Concrete-Steel Deck Slab',
      materialGroup: 'concrete',
      quantityCount: 1,
      quantityUnit: 'slab',
      quantityLabel: 'Mezzanine Area',
      quantityValue: `${Math.round(mezzL * mezzW).toLocaleString()} m²`,
      properties: [{ label: 'Elevation', value: `+${mezzanineY.toFixed(2)} m` }],
      notes: 'Upper waiting lounge linking the main concourse hall directly to the Foot Overbridge.',
    });

    registerBim(mezzBalustradeGroup, {
      id: 'SCL-WIN-006',
      name: 'Mezzanine Atrium Glazed Balustrade',
      category: 'Windows',
      ifcClass: 'IfcWindow',
      family: 'Frameless Glass Guardrail',
      typeName: '15mm Laminated Tempered Glass + SS Cap',
      level: 'Level 1 · Mezzanine (+5.90m)',
      layer: 'interior',
      system: 'Interior Safety Guard',
      material: 'Laminated Safety Glass & SS-316 Top Rail',
      materialGroup: 'glazing',
      quantityCount: 1,
      quantityUnit: 'run',
      singleSideAreaFactor: 0.5,
      quantityLabel: 'Balustrade Length',
      quantityValue: `${mezzL.toFixed(1)} m`,
      properties: [{ label: 'Guard Height', value: '1.20 m' }],
      notes: 'Transparent mezzanine edge guard maintaining sightlines across the double-height concourse.',
    });

    registerBim(mezzColsGroup, {
      id: 'SCL-COL-MEZ-01',
      name: 'Mezzanine Atrium Steel Support Columns',
      category: 'Columns',
      ifcClass: 'IfcColumn',
      family: 'CHS Circular Mezzanine Post',
      typeName: `Ø560mm Circular Steel Column (${mezzColCount + 1} Nos)`,
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'interior',
      system: 'Interior Structure',
      material: 'Structural Steel CHS (Fe 410)',
      materialGroup: 'steel',
      quantityCount: mezzColCount + 1,
      quantityUnit: 'columns',
      quantityLabel: 'Support Posts',
      quantityValue: `${mezzColCount + 1} Columns`,
      properties: [{ label: 'Clear Height', value: `${(mezzanineY - concourseY).toFixed(2)} m` }],
      notes: 'Interior colonnade supporting the elevated mezzanine departure lounge.',
    });

    registerBim(ticketGroup, {
      id: 'SCL-WAL-008',
      name: 'Ticketing Hall Partition & Service Counter',
      category: 'Walls',
      ifcClass: 'IfcWall',
      family: 'Service Core Partition & Counter',
      typeName: 'Terracotta-Clad PRS/UTS Hall',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'interior',
      system: 'Concourse Operations',
      material: 'Terracotta Cladding, Acoustic Partition & Steel Canopy',
      materialGroup: 'concrete',
      quantityCount: 1,
      quantityUnit: 'hall',
      quantityLabel: 'Ticketing Counters',
      quantityValue: '8 Counters + Self-Kiosks',
      properties: [
        { label: 'Location', value: 'West Ground Concourse' },
        { label: 'Universal Access', value: 'Lowered Wheelchair Counter Included' },
      ],
      notes: 'Integrated PRS/UTS ticketing hall with acoustic bulkhead and illuminated wayfinding fascia.',
    });

    registerBim(interiorFurnishingGroup, {
      id: 'SCL-CIR-INT-01',
      name: 'Concourse Waiting Seating, Departure Gantry & Luminaires',
      category: 'Circulation elements',
      ifcClass: 'IfcFurnishingElement',
      family: 'Passenger Concourse Fit-Out',
      typeName: 'Benches, LED Gantry & Ceiling Luminaires',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'interior',
      system: 'Passenger Wayfinding & Waiting',
      material: 'Precast Concrete Benches, LED Matrix & Aluminum Luminaire Housings',
      materialGroup: 'other',
      quantityCount: benchMatrices.length + lightMats.length + 1,
      quantityUnit: 'items',
      quantityLabel: 'Passenger Amenities',
      quantityValue: `${benchMatrices.length} Benches + LED Gantry`,
      properties: [{ label: 'Luminaires', value: `${lightMats.length} Ceiling Fixtures` }],
      notes: 'Modular waiting seating, central digital train board, and indirect roof soffit luminaires.',
    });

    layers.interior.add(interiorGroup);
  }

  // =========================================================================
  // 5. COMMERCIAL & RETAIL WINGS (East & West Flank Pavilions)
  // =========================================================================
  {
    const retailGroup = new THREE.Group();
    retailGroup.name = 'Commercial_Retail_Wings';

    const wingW = 14;
    const wingD = Math.min(18, W * 0.62);
    const wingH = 5.4;

    const retailSlabsGroup = new THREE.Group();
    retailSlabsGroup.name = 'Retail_Floor_Slabs';
    const retailDoorsGroup = new THREE.Group();
    retailDoorsGroup.name = 'Retail_Storefront_Bays';

    for (const side of [-1, 1]) {
      const wx = side * (L * 0.5 + wingW * 0.5 + 1.5);
      const wz = W * 0.16;
      const sideLabel = side === -1 ? 'West' : 'East';

      const slab = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(wingW + 0.4, 0.55, wingD + 0.4)),
        mats.concourseFloor,
      );
      slab.position.set(wx, 0.28, wz);
      slab.receiveShadow = true;
      retailSlabsGroup.add(slab);

      const wallGroup = new THREE.Group();
      wallGroup.name = `${sideLabel}_Retail_Walls`;
      const body = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(wingW, wingH, wingD)),
        mats.concretePrimary,
      );
      body.position.set(wx, concourseY + wingH * 0.5, wz);
      body.castShadow = true;
      body.receiveShadow = true;
      wallGroup.add(body);

      const band = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(wingW + 0.3, 1.35, wingD + 0.3)),
        mats.terracottaScreen,
      );
      band.position.set(wx, concourseY + wingH - 0.65, wz);
      wallGroup.add(band);
      retailGroup.add(wallGroup);

      registerBim(wallGroup, {
        id: side === -1 ? 'SCL-WAL-006' : 'SCL-WAL-007',
        name: `${sideLabel} Retail Wing Enclosure Walls`,
        category: 'Walls',
        ifcClass: 'IfcWall',
        family: 'Retail Pavilion Core',
        typeName: `${wingW.toFixed(0)}m × ${wingD.toFixed(0)}m RCC + Terracotta`,
        level: 'Level 0 · Concourse (+0.60m)',
        layer: 'retail',
        system: 'Commercial & Transit Retail',
        material: 'Architectural Concrete & Terracotta Cladding',
        materialGroup: 'concrete',
        quantityCount: 1,
        quantityUnit: 'wing',
        quantityLabel: 'Pavilion Volume',
        quantityValue: `${Math.round(wingW * wingD * wingH).toLocaleString()} m³`,
        properties: [{ label: 'Program', value: side === -1 ? 'Assam Tea Lounge & Craft' : 'Food Court & Pharmacy' }],
        notes: `${sideLabel} station-adjacent commercial pavilion enclosing transit retail units.`,
      });

      const shopfront = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(wingW - 1.2, 3.2, wingD + 0.16)),
        mats.retailGlow,
      );
      shopfront.position.set(wx, concourseY + 1.8, wz);
      retailDoorsGroup.add(shopfront);

      const canopy = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(wingW + 3.2, 0.45, wingD + 3.4)),
        mats.roofEdgeFascia,
      );
      canopy.position.set(wx, concourseY + wingH + 0.22, wz);
      canopy.castShadow = true;
      retailGroup.add(canopy);

      registerBim(canopy, {
        id: side === -1 ? 'SCL-ROF-002' : 'SCL-ROF-003',
        name: `${sideLabel} Retail Wing Monsoon Canopy Roof`,
        category: 'Roofs',
        ifcClass: 'IfcRoof',
        family: 'Cantilever Eyebrow Roof',
        typeName: '450mm Steel-Clad Flat Roof',
        level: 'Roof Level (+13.50m+)',
        layer: 'retail',
        system: 'Commercial & Transit Retail',
        material: 'Insulated Standing-Seam Metal Roof Deck',
        materialGroup: 'roofing',
        quantityCount: 1,
        quantityUnit: 'roof',
        quantityLabel: 'Canopy Plan Area',
        quantityValue: `${Math.round((wingW + 3.2) * (wingD + 3.4)).toLocaleString()} m²`,
        properties: [{ label: 'Overhang', value: '1.7 m Rain Colonnade' }],
        notes: `Cantilevered monsoon roof shelter protecting the ${sideLabel.toLowerCase()} retail colonnade.`,
      });
    }

    retailGroup.add(retailSlabsGroup, retailDoorsGroup);

    registerBim(retailSlabsGroup, {
      id: 'SCL-FLR-004',
      name: 'East & West Retail Wing Ground Slabs',
      category: 'Floors',
      ifcClass: 'IfcSlab',
      family: 'RCC Pavilion Slab',
      typeName: '550mm Plinth Slab (+0.55m)',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'retail',
      system: 'Commercial & Transit Retail',
      material: 'Reinforced Concrete M30 & Kota Pavers',
      materialGroup: 'concrete',
      quantityCount: 2,
      quantityUnit: 'slabs',
      quantityLabel: 'Retail Floor Area',
      quantityValue: `${Math.round(2 * wingW * wingD).toLocaleString()} m²`,
      properties: [{ label: 'Wings', value: 'East & West Flanking Pavilions' }],
      notes: 'Ground slabs supporting East and West station retail pavilions.',
    });

    registerBim(retailDoorsGroup, {
      id: 'SCL-DOR-003',
      name: 'Retail Pavilion Storefront Glazed Door Bays',
      category: 'Doors',
      ifcClass: 'IfcDoor',
      family: 'Commercial Storefront System',
      typeName: '3.2m Illuminated Glazed Shopfront',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'retail',
      system: 'Commercial & Transit Retail',
      material: 'Tempered Shopfront Glazing & Slim Aluminum Mullions',
      materialGroup: 'glazing',
      quantityCount: 2,
      quantityUnit: 'storefronts',
      singleSideAreaFactor: 0.45,
      quantityLabel: 'Shopfront Aperture',
      quantityValue: `${Math.round(2 * (wingW - 1.2) * 3.2 * 2).toLocaleString()} m²`,
      properties: [{ label: 'Lighting', value: 'Warm Emissive Retail Display' }],
      notes: 'Double-sided glazed storefront openings welcoming plaza and concourse pedestrians.',
    });

    layers.retail.add(retailGroup);
  }

  // =========================================================================
  // 6. RAILWAY PLATFORMS, BROAD-GAUGE TRACKS (1.676m), SLEEPERS & OHE PORTALS
  // =========================================================================
  const platformLen = Math.max(120, params.platformLength);
  const trackTotalLen = Math.max(420, platformLen + 180);
  const canopyCovRatio = THREE.MathUtils.clamp(params.canopyCoverage, 0.35, 1.0);
  const shelterLen = platformLen * canopyCovRatio;
  const shelterW = params.platformWidth * 0.86;
  {
    const railGroup = new THREE.Group();
    railGroup.name = 'Rail_Platforms_And_Tracks';

    const canopyArmsGroup = new THREE.Group();
    canopyArmsGroup.name = 'Platform_Canopy_Arms';
    let canopyArmCount = 0;

    const oheMastsGroup = new THREE.Group();
    oheMastsGroup.name = 'OHE_Portal_Masts';
    let oheMastCount = 0;

    const oheBoomsGroup = new THREE.Group();
    oheBoomsGroup.name = 'OHE_Portal_Booms';
    let oheBoomCount = 0;

    const trackCorridors: Array<{
      index: number;
      zCenter: number;
      trackZs: number[];
      ballastWidth: number;
      label: string;
    }> = [];

    for (let i = 0; i < params.platformCount; i++) {
      const pz = platformCentersZ[i];
      const pGroup = new THREE.Group();
      pGroup.name = `Platform_${i + 1}`;

      // Platform concrete deck (high-level 0.95m Indian Railways platform)
      const pDeckGroup = new THREE.Group();
      pDeckGroup.name = `Platform_Deck_${i + 1}`;
      const deck = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(platformLen, 0.95, params.platformWidth)),
        mats.platformDeck,
      );
      deck.position.set(0, 0.475, pz);
      deck.castShadow = true;
      deck.receiveShadow = true;
      pDeckGroup.add(deck);

      // Coping edge & tactile yellow safety warning lines
      const tactileGeo = trackGeo(new THREE.BoxGeometry(platformLen - 1, 0.04, 0.42));
      const edges = i === 0 ? [-1] : [-1, 1];
      for (const eSide of edges) {
        const tac = new THREE.Mesh(tactileGeo, mats.tactileYellow);
        tac.position.set(0, 0.96, pz + eSide * (params.platformWidth * 0.5 - 0.65));
        pDeckGroup.add(tac);
      }

      registerBim(pDeckGroup, {
        id: `SCL-PLT-0${i + 1}`,
        name: `Platform ${i + 1} High-Level RCC Deck`,
        category: 'Platforms',
        ifcClass: 'IfcSlab',
        family: 'Railway Passenger Platform',
        typeName: 'High-Level +0.95m RCC Deck with Tactile Strip',
        level: 'Level 0 · Platform (+0.95m)',
        layer: 'platforms',
        system: 'Rail Infrastructure',
        material: 'Precast RCC Platform Coping, Tactile Safety Tiles & Screed',
        materialGroup: 'concrete',
        dimensionsOverride: `${platformLen.toFixed(0)} m × ${params.platformWidth.toFixed(1)} m × 0.95 m`,
        quantityCount: 1,
        quantityUnit: 'platform',
        quantityLabel: 'Platform Deck Area',
        quantityValue: `${Math.round(platformLen * params.platformWidth).toLocaleString()} m²`,
        properties: [
          { label: 'Platform Height', value: '+0.95 m above Rail Top (BG Standard)' },
          { label: 'Safety Provision', value: 'Yellow Tactile Coping Strip' },
        ],
        notes: `Passenger boarding platform ${i + 1} aligned with Indian Broad Gauge (1,676 mm) corridors.`,
      });
      pGroup.add(pDeckGroup);

      // Platform Curved Shelter Canopy driven by params.canopyCoverage
      const shelterH = 5.0;
      const pCanopyGroup = new THREE.Group();
      pCanopyGroup.name = `Platform_Canopy_${i + 1}`;

      const archShape = new THREE.Shape();
      const hw = shelterW * 0.5;
      archShape.moveTo(-hw, 0);
      archShape.quadraticCurveTo(0, 0.65 + curv * 0.75, hw, 0);
      archShape.lineTo(hw, 0.16);
      archShape.quadraticCurveTo(0, 0.82 + curv * 0.75, -hw, 0.16);
      archShape.closePath();

      const canopyGeo = trackGeo(
        new THREE.ExtrudeGeometry(archShape, {
          depth: shelterLen,
          bevelEnabled: false,
          steps: 1,
        }),
      );
      canopyGeo.rotateY(Math.PI * 0.5);
      canopyGeo.translate(-shelterLen * 0.5, shelterH, pz);

      const canopyMesh = new THREE.Mesh(canopyGeo, mats.roofTop);
      canopyMesh.castShadow = true;
      canopyMesh.receiveShadow = true;
      pCanopyGroup.add(canopyMesh);

      const ledStrip = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(shelterLen * 0.9, 0.08, 0.32)),
        mats.lampEmissive,
      );
      ledStrip.position.set(0, shelterH - 0.05, pz);
      pCanopyGroup.add(ledStrip);

      registerBim(pCanopyGroup, {
        id: `SCL-ROF-PLT-0${i + 1}`,
        name: `Platform ${i + 1} Arched Shelter Canopy`,
        category: 'Roofs',
        ifcClass: 'IfcRoof',
        family: 'Platform Monsoon Canopy',
        typeName: 'Arched Insulated Roof Shell + LED Spine',
        level: 'Level 1 · Mezzanine (+5.90m)',
        layer: 'platforms',
        system: 'Platform Weather Protection',
        material: 'Standing-Seam Coated Aluminium Sheet on Purlins',
        materialGroup: 'steel',
        dimensionsOverride: `${shelterLen.toFixed(0)} m × ${shelterW.toFixed(1)} m (${Math.round(canopyCovRatio * 100)}% coverage)`,
        quantityCount: 1,
        quantityUnit: 'canopy',
        quantityLabel: 'Sheltered Platform Area',
        quantityValue: `${Math.round(shelterLen * shelterW).toLocaleString()} m²`,
        properties: [
          { label: 'Clearance Height', value: '+5.00 m above Ground' },
          { label: 'Coverage Ratio', value: `${Math.round(canopyCovRatio * 100)}%` },
        ],
        notes: `Continuous monsoon shelter canopy covering Platform ${i + 1}.`,
      });
      pGroup.add(pCanopyGroup);

      // Platform canopy columns & cross-arms
      const pColGroup = new THREE.Group();
      pColGroup.name = `Platform_Canopy_Columns_${i + 1}`;
      let pColCount = 0;

      const colStep = Math.max(10, actualBay);
      const pCols = Math.floor(shelterLen / colStep);
      const postGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.2, shelterH - 0.95, 8));
      const armGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.22, shelterW * 0.66));
      for (let ic = 0; ic <= pCols; ic++) {
        const cx = -shelterLen * 0.46 + (ic / pCols) * (shelterLen * 0.92);
        if (Math.abs(cx) < 3.6) continue;
        const post = new THREE.Mesh(postGeo, mats.structuralSteel);
        post.position.set(cx, 0.95 + (shelterH - 0.95) * 0.5, pz);
        post.castShadow = true;
        pColGroup.add(post);
        pColCount++;

        const arm = new THREE.Mesh(armGeo, mats.structuralSecondary);
        arm.position.set(cx, shelterH - 0.12, pz);
        canopyArmsGroup.add(arm);
        canopyArmCount++;
      }

      registerBim(pColGroup, {
        id: `SCL-COL-PLT-0${i + 1}`,
        name: `Platform ${i + 1} Canopy Steel Columns`,
        category: 'Columns',
        ifcClass: 'IfcColumn',
        family: 'Circular Steel Post',
        typeName: 'CHS 320–400mm Platform Canopy Stanchion',
        level: 'Level 0 · Platform (+0.95m)',
        layer: 'platforms',
        system: 'Platform Structural Support',
        material: 'Painted Structural Steel Hollow Section',
        materialGroup: 'steel',
        quantityCount: pColCount,
        quantityUnit: 'pcs',
        quantityLabel: 'Canopy Columns',
        quantityValue: `${pColCount} Stanchions`,
        properties: [{ label: 'Pitch', value: `~${colStep.toFixed(1)} m c/c` }],
        notes: `Centerline platform canopy support columns with clear FOB landing zone.`,
      });
      pGroup.add(pColGroup);

      railGroup.add(pGroup);

      if (i < params.platformCount - 1) {
        const corridorZ = (platformCentersZ[i] + platformCentersZ[i + 1]) * 0.5;
        trackCorridors.push({
          index: trackCorridors.length + 1,
          zCenter: corridorZ,
          trackZs: [corridorZ + 2.1, corridorZ - 2.1],
          ballastWidth: trackCorridorW + 0.6,
          label: `Platforms ${i + 1}–${i + 2} Twin Corridor`,
        });
      }
    }

    registerBim(canopyArmsGroup, {
      id: 'SCL-BEM-004',
      name: 'Platform Canopy Cantilever Cross-Arms',
      category: 'Beams',
      ifcClass: 'IfcBeam',
      family: 'Platform Canopy Arm',
      typeName: 'Tapered Steel Cantilever Bracket',
      level: 'Level 1 · Mezzanine (+5.90m)',
      layer: 'platforms',
      system: 'Platform Structural Support',
      material: 'Fabricated Mild Steel Bracket (IS 2062)',
      materialGroup: 'steel',
      quantityCount: canopyArmCount,
      quantityUnit: 'pcs',
      quantityLabel: 'Cross-Arms',
      quantityValue: `${canopyArmCount} Brackets`,
      properties: [{ label: 'Cantilever Span', value: `${(shelterW * 0.66).toFixed(1)} m` }],
      notes: 'Transverse cantilever arms transferring canopy roof loads to centerline platform stanchions.',
    });
    railGroup.add(canopyArmsGroup);

    // Extra outer freight/bypass track beyond last platform
    const outerCorridorZ = farthestPlatformEdgeZ - 3.0;
    trackCorridors.push({
      index: trackCorridors.length + 1,
      zCenter: outerCorridorZ,
      trackZs: [outerCorridorZ],
      ballastWidth: 4.8,
      label: 'Outer Bypass / Freight Corridor',
    });

    const trackZList: number[] = [];
    const gauge = 1.676;
    const railGeo = trackGeo(new THREE.BoxGeometry(trackTotalLen, 0.16, 0.09));
    const wireGeo = trackGeo(new THREE.BoxGeometry(trackTotalLen, 0.035, 0.035));

    for (const corr of trackCorridors) {
      const trkGroup = new THREE.Group();
      trkGroup.name = `Track_Corridor_${corr.index}`;

      const ballastBed = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(trackTotalLen, 0.24, corr.ballastWidth)),
        mats.ballast,
      );
      ballastBed.position.set(0, 0.12, corr.zCenter);
      ballastBed.receiveShadow = true;
      trkGroup.add(ballastBed);

      for (const tz of corr.trackZs) {
        trackZList.push(tz);
        for (const rs of [-0.5, 0.5]) {
          const rail = new THREE.Mesh(railGeo, mats.railSteel);
          rail.position.set(0, 0.3, tz + rs * gauge);
          trkGroup.add(rail);
        }
        const wire = new THREE.Mesh(wireGeo, mats.mullionFrame);
        wire.position.set(0, 5.55, tz);
        trkGroup.add(wire);
      }

      registerBim(trkGroup, {
        id: `SCL-TRK-0${corr.index}`,
        name: `Broad-Gauge Trackwork · ${corr.label}`,
        category: 'Railway tracks',
        ifcClass: 'IfcTrackElement',
        family: 'Indian Broad Gauge 1,676mm Track',
        typeName: '60kg UIC Rails + Crushed Ballast + 25kV Contact Wire',
        level: 'Level 0 · Site (+0.00m)',
        layer: 'platforms',
        system: 'Rail Infrastructure',
        material: '60kg/m UIC Alloy Steel Rails, Crushed Stone Ballast & Copper Contact Wire',
        materialGroup: 'steel',
        dimensionsOverride: `${trackTotalLen.toFixed(0)} m × ${corr.ballastWidth.toFixed(1)} m (${corr.trackZs.length} line${corr.trackZs.length > 1 ? 's' : ''})`,
        quantityCount: corr.trackZs.length,
        quantityUnit: 'tracks',
        quantityLabel: 'Track Alignment Length',
        quantityValue: `${Math.round(trackTotalLen * corr.trackZs.length).toLocaleString()} track-m`,
        properties: [
          { label: 'Gauge', value: '1,676 mm (Broad Gauge)' },
          { label: 'Catenary Height', value: '+5.55 m Contact Wire' },
        ],
        notes: 'Conceptual Indian Broad Gauge track corridor with ballast bed and 25kV AC overhead contact wire.',
      });
      railGroup.add(trkGroup);
    }

    // Instanced concrete sleepers across all tracks
    const sleeperStep = 1.1;
    const sleepersPerTrack = Math.floor(trackTotalLen / sleeperStep);
    const totalSleepers = sleepersPerTrack * trackZList.length;
    const sleeperGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.12, 2.5));
    const sleeperInst = new THREE.InstancedMesh(sleeperGeo, mats.sleeperConcrete, totalSleepers);
    const sm = new THREE.Matrix4();
    let sIdx = 0;
    for (const tz of trackZList) {
      for (let ix = 0; ix < sleepersPerTrack; ix++) {
        const sx = -trackTotalLen * 0.5 + ix * sleeperStep;
        sm.makeTranslation(sx, 0.22, tz);
        sleeperInst.setMatrixAt(sIdx++, sm);
      }
    }
    sleeperInst.instanceMatrix.needsUpdate = true;
    sleeperInst.computeBoundingSphere();

    registerBim(sleeperInst, {
      id: 'SCL-TRK-SLP-01',
      name: 'Prestressed Concrete (PSC) Broad-Gauge Sleepers',
      category: 'Railway tracks',
      ifcClass: 'IfcTrackElement',
      family: 'PSC Sleeper',
      typeName: '2.50m Broad-Gauge Monoblock Sleeper',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'platforms',
      system: 'Rail Infrastructure',
      material: 'M60 Prestressed Precast Concrete',
      materialGroup: 'concrete',
      quantityCount: totalSleepers,
      quantityUnit: 'pcs',
      quantityLabel: 'PSC Sleeper Count',
      quantityValue: `${totalSleepers.toLocaleString()} Units`,
      properties: [{ label: 'Track Coverage', value: `${trackZList.length} Tracks` }],
      notes: 'Instanced broad-gauge prestressed concrete track sleepers across station limits.',
    });
    railGroup.add(sleeperInst);

    // Overhead Electrification (OHE 25kV AC) Portal Masts & Cross-Booms
    const oheSpanZ = Math.abs(outerCorridorZ - platformCentersZ[0]) + 4;
    const oheMidZ = (outerCorridorZ + platformCentersZ[0]) * 0.5;
    const ohePortalSpacing = 38;
    const mastGeo = trackGeo(new THREE.BoxGeometry(0.28, 7.8, 0.28));
    const boomGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.36, oheSpanZ));
    for (let ox = -140; ox <= 140; ox += ohePortalSpacing) {
      if (Math.abs(ox) < 12) continue;
      const mastSouth = new THREE.Mesh(mastGeo, mats.structuralSecondary);
      mastSouth.position.set(ox, 3.9, platformCentersZ[0] + 1.8);
      oheMastsGroup.add(mastSouth);

      const mastNorth = new THREE.Mesh(mastGeo, mats.structuralSecondary);
      mastNorth.position.set(ox, 3.9, outerCorridorZ - 2.2);
      oheMastsGroup.add(mastNorth);
      oheMastCount += 2;

      const boom = new THREE.Mesh(boomGeo, mats.structuralSecondary);
      boom.position.set(ox, 7.6, oheMidZ);
      oheBoomsGroup.add(boom);
      oheBoomCount++;
    }

    registerBim(oheMastsGroup, {
      id: 'SCL-COL-OHE-01',
      name: '25kV OHE Traction Portal Masts',
      category: 'Columns',
      ifcClass: 'IfcColumn',
      family: 'OHE Portal Mast',
      typeName: 'Galvanized Steel Traction Mast (7.8m)',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'platforms',
      system: 'Rail Traction Electrification',
      material: 'Hot-Dip Galvanized Structural Steel',
      materialGroup: 'steel',
      quantityCount: oheMastCount,
      quantityUnit: 'pcs',
      quantityLabel: 'OHE Portal Masts',
      quantityValue: `${oheMastCount} Masts`,
      properties: [{ label: 'Voltage', value: '25kV AC Single-Phase' }],
      notes: 'Trackside traction masts supporting overhead catenary cross-booms.',
    });
    registerBim(oheBoomsGroup, {
      id: 'SCL-BEM-006',
      name: '25kV OHE Transverse Portal Booms',
      category: 'Beams',
      ifcClass: 'IfcBeam',
      family: 'OHE Portal Cross-Boom',
      typeName: 'Galvanized Overhead Traction Boom',
      level: 'Level 1 · FOB (+6.35m)',
      layer: 'platforms',
      system: 'Rail Traction Electrification',
      material: 'Hot-Dip Galvanized Structural Steel',
      materialGroup: 'steel',
      quantityCount: oheBoomCount,
      quantityUnit: 'pcs',
      quantityLabel: 'OHE Cross-Booms',
      quantityValue: `${oheBoomCount} Portal Spans`,
      properties: [{ label: 'Clear Portal Span', value: `${oheSpanZ.toFixed(1)} m` }],
      notes: 'Transverse overhead gantry beams spanning across broad-gauge platform tracks.',
    });
    railGroup.add(oheMastsGroup, oheBoomsGroup);

    layers.platforms.add(railGroup);

    // =========================================================================
    // 7. COMPOSITE MULTI-PART RAILWAY COACHES & LOCOMOTIVES (ROLLING STOCK)
    // =========================================================================
    const trainsGroup = new THREE.Group();
    trainsGroup.name = 'Rolling_Stock';

    const buildTrainConsist = (
      trackZ: number,
      xOffset: number,
      coachCount: number,
      facingDir: 1 | -1,
    ) => {
      const consist = new THREE.Group();
      const coachLen = 21.5;
      const coachW = 3.15;
      const coachH = 3.35;
      const floorY = 1.08;
      const gap = 0.55;

      const bodyGeo = trackGeo(new THREE.BoxGeometry(coachLen, coachH, coachW));
      const roofGeo = trackGeo(new THREE.CylinderGeometry(coachW * 0.49, coachW * 0.5, coachLen, 10, 1, false, 0, Math.PI));
      roofGeo.rotateZ(Math.PI * 0.5);
      roofGeo.scale(1, 0.24, 1);
      const stripeGeo = trackGeo(new THREE.BoxGeometry(coachLen + 0.04, 0.56, coachW + 0.06));
      const winBandGeo = trackGeo(new THREE.BoxGeometry(coachLen - 2.4, 0.92, coachW + 0.05));
      const hvacGeo = trackGeo(new THREE.BoxGeometry(3.4, 0.34, 1.8));
      const bogieGeo = trackGeo(new THREE.BoxGeometry(3.2, 0.58, 2.35));
      const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 2.55, 12));
      wheelGeo.rotateX(Math.PI * 0.5);

      const totalLen = coachCount * (coachLen + gap);
      for (let c = 0; c < coachCount; c++) {
        const cx = xOffset - totalLen * 0.5 + (c + 0.5) * (coachLen + gap);
        const coach = new THREE.Group();
        coach.position.set(cx, 0, trackZ);

        // Main hull
        const hull = new THREE.Mesh(bodyGeo, mats.trainBody);
        hull.position.y = floorY + coachH * 0.5;
        hull.castShadow = true;
        hull.receiveShadow = true;
        coach.add(hull);

        // Rounded aerodynamic roof shell
        const roof = new THREE.Mesh(roofGeo, mats.trainRoof);
        roof.position.y = floorY + coachH;
        coach.add(roof);

        // Indian Railways Express livery stripe
        const stripe = new THREE.Mesh(stripeGeo, mats.trainStripe);
        stripe.position.y = floorY + 0.72;
        coach.add(stripe);

        // Continuous tinted window band (glows softly at night)
        const win = new THREE.Mesh(winBandGeo, mats.trainWindow);
        win.position.y = floorY + 2.05;
        coach.add(win);

        // Twin Rooftop AC HVAC Pods
        for (const hx of [-5.8, 5.8]) {
          const hvac = new THREE.Mesh(hvacGeo, mats.structuralSecondary);
          hvac.position.set(hx, floorY + coachH + 0.42, 0);
          coach.add(hvac);
        }

        // Underframe Bogies & Steel Wheels
        for (const bx of [-7.2, 7.2]) {
          const bogie = new THREE.Mesh(bogieGeo, mats.mullionFrame);
          bogie.position.set(bx, 0.72, 0);
          coach.add(bogie);
          for (const wx of [-1.05, 1.05]) {
            const wh = new THREE.Mesh(wheelGeo, mats.railSteel);
            wh.position.set(bx + wx, 0.65, 0);
            coach.add(wh);
          }
        }

        // Aerodynamic Nose Cone & Headlights on Leading/Trailing Cab
        const isLead = (facingDir === 1 && c === coachCount - 1) || (facingDir === -1 && c === 0);
        if (isLead) {
          const noseGeo = trackGeo(new THREE.ConeGeometry(coachW * 0.52, 4.2, 6));
          noseGeo.rotateZ(-facingDir * Math.PI * 0.5);
          noseGeo.scale(1, 0.85, 0.95);
          const nose = new THREE.Mesh(noseGeo, mats.trainBody);
          nose.position.set(facingDir * (coachLen * 0.5 + 1.75), floorY + coachH * 0.46, 0);
          nose.castShadow = true;
          coach.add(nose);

          // Twin LED Headlights
          const hlGeo = trackGeo(new THREE.BoxGeometry(0.25, 0.32, 0.42));
          for (const hz of [-0.75, 0.75]) {
            const hl = new THREE.Mesh(hlGeo, mats.trainHeadlight);
            hl.position.set(facingDir * (coachLen * 0.5 + 2.55), floorY + 0.95, hz);
            coach.add(hl);
          }

          // Roof Pantograph reaching toward 25kV OHE wire
          const panto = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(1.4, 0.95, 1.5)),
            mats.handrailSteel,
          );
          panto.position.set(-facingDir * 3.5, floorY + coachH + 0.78, 0);
          coach.add(panto);
        }

        consist.add(coach);
      }
      return consist;
    };

    if (trackZList.length > 0) {
      trainsGroup.add(buildTrainConsist(trackZList[0], -12, 5, 1));
    }
    if (trackZList.length > 2) {
      trainsGroup.add(buildTrainConsist(trackZList[2], 18, 4, -1));
    }

    const coachCountTotal = trackZList.length > 2 ? 9 : 5;
    registerBim(trainsGroup, {
      id: 'SCL-TRK-TRN-01',
      name: 'LHB / Semi-High-Speed Passenger Consists',
      category: 'Railway tracks',
      ifcClass: 'IfcTransportElement',
      family: 'Rolling Stock Reference',
      typeName: 'Broad-Gauge LHB / Semi-HS Passenger Set',
      level: 'Level 0 · Platform (+0.95m)',
      layer: 'trains',
      system: 'Rolling Stock Reference',
      material: 'Stainless Steel Coach Shell, Tinted Safety Glazing & Steel Bogies',
      materialGroup: 'steel',
      dimensionsOverride: '21.5 m Coach Length × 3.15 m Width × 4.2 m Height (Broad Gauge)',
      quantityCount: coachCountTotal,
      quantityUnit: 'coaches',
      quantityLabel: 'Stationed Coaches',
      quantityValue: trackZList.length > 2 ? '9 Coaches (2 Consists)' : '5 Coaches (1 Consist)',
      properties: [
        { label: 'Clearance Check', value: 'Verified under +6.35 m FOB Soffit' },
        { label: 'Traction', value: '25kV AC Roof Pantograph' },
      ],
      notes: 'Composite multi-part Indian Railways passenger train sets for human-scale and clearance validation.',
    });

    layers.trains.add(trainsGroup);
  }

  // =========================================================================
  // 8. PASSENGER FOOT OVERBRIDGE (FOB), GLASS LIFTS, STAIRS & ACCESSIBLE RAMPS
  // =========================================================================
  {
    const fobGroup = new THREE.Group();
    fobGroup.name = 'Foot_Overbridge_And_Vertical_Circulation';

    const fobW = 6.2;
    const fobStartZ = -W * 0.16; // Starts seamlessly inside Upper Mezzanine Concourse
    const fobEndZ = platformCentersZ[platformCentersZ.length - 1] - 1.5;
    const fobLenZ = Math.abs(fobEndZ - fobStartZ);
    const fobMidZ = (fobStartZ + fobEndZ) * 0.5;
    const fobH = 3.4;

    // Main Elevated Skybridge Deck
    const deckMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(fobW, 0.42, fobLenZ)),
      mats.fobDeck,
    );
    deckMesh.position.set(0, fobElevation, fobMidZ);
    deckMesh.castShadow = true;
    deckMesh.receiveShadow = true;
    registerBim(deckMesh, {
      id: 'SCL-CIR-FOB-01',
      name: 'Passenger Foot Overbridge (FOB) Deck',
      category: 'Circulation elements',
      ifcClass: 'IfcBridge',
      family: 'Elevated Skybridge Deck',
      typeName: 'Composite Concrete-Steel Skybridge Deck (+6.35m)',
      level: 'Level 1 · FOB (+6.35m)',
      layer: 'fob',
      system: 'Elevated Pedestrian Skybridge',
      material: 'Anti-Skid Granite Screed over Composite Steel Deck',
      materialGroup: 'concrete',
      dimensionsOverride: `${fobLenZ.toFixed(1)} m Span × ${fobW.toFixed(1)} m Clear Width × 0.42 m`,
      quantityCount: 1,
      quantityUnit: 'span',
      quantityLabel: 'Skybridge Deck Area',
      quantityValue: `${Math.round(fobLenZ * fobW).toLocaleString()} m²`,
      properties: [{ label: 'Clearance Above Rail', value: `+${(fobElevation - 0.42).toFixed(2)} m` }],
      notes: 'Elevated passenger skybridge spanning continuously from station mezzanine across all broad-gauge rail corridors.',
    });
    fobGroup.add(deckMesh);

    // Glazed Side Enclosures & Curved Monsoon Roof Canopy over FOB
    const fobGlassGroup = new THREE.Group();
    fobGlassGroup.name = 'FOB_Glazed_Sides';
    for (const sx of [-1, 1]) {
      const sideGlass = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.1, fobH - 0.5, fobLenZ)),
        mats.curtainGlass,
      );
      sideGlass.position.set(sx * (fobW * 0.5 - 0.08), fobElevation + fobH * 0.5, fobMidZ);
      fobGlassGroup.add(sideGlass);
    }
    registerBim(fobGlassGroup, {
      id: 'SCL-WIN-005',
      name: 'FOB Glazed Side Safety Enclosures',
      category: 'Windows',
      ifcClass: 'IfcWindow',
      family: 'FOB Acoustic Glazing',
      typeName: 'Tempered Safety Glass Screen',
      level: 'Level 1 · FOB (+6.35m)',
      layer: 'fob',
      system: 'Elevated Pedestrian Skybridge',
      material: '15mm Laminated Tempered Safety Glass',
      materialGroup: 'glazing',
      singleSideAreaFactor: 0.5,
      quantityCount: 2,
      quantityUnit: 'elevations',
      quantityLabel: 'FOB Glazing Area',
      quantityValue: `${Math.round(2 * fobLenZ * (fobH - 0.5)).toLocaleString()} m²`,
      properties: [{ label: 'Weather Protection', value: 'Monsoon Wind-Driven Rain Barrier' }],
      notes: 'Transparent wind and rain enclosure screens along both flanks of the elevated skybridge.',
    });
    fobGroup.add(fobGlassGroup);

    const fobRoof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(fobW + 1.4, 0.28, fobLenZ + 1.2)),
      mats.roofTop,
    );
    fobRoof.position.set(0, fobElevation + fobH + 0.14, fobMidZ);
    fobRoof.castShadow = true;
    registerBim(fobRoof, {
      id: 'SCL-ROF-004',
      name: 'FOB Skybridge Monsoon Roof Canopy',
      category: 'Roofs',
      ifcClass: 'IfcRoof',
      family: 'Skybridge Roof Canopy',
      typeName: 'Insulated Standing-Seam Canopy',
      level: 'Roof Level (+13.50m+)',
      layer: 'fob',
      system: 'Elevated Pedestrian Skybridge',
      material: 'Insulated Coated Metal Deck',
      materialGroup: 'steel',
      quantityCount: 1,
      quantityUnit: 'canopy',
      quantityLabel: 'FOB Roof Area',
      quantityValue: `${Math.round((fobW + 1.4) * (fobLenZ + 1.2)).toLocaleString()} m²`,
      properties: [{ label: 'Soffit Height', value: `+${(fobElevation + fobH).toFixed(2)} m` }],
      notes: 'Continuous protective roof enclosure crowning the Foot Overbridge.',
    });
    fobGroup.add(fobRoof);

    // Exposed Twin Steel Warren Side Trusses along FOB length
    const unitCyl = trackGeo(new THREE.CylinderGeometry(1, 1, 1, 6));
    const fobStruts: THREE.Matrix4[] = [];
    const fm = new THREE.Matrix4();
    const trussStep = 4.5;
    const tSegs = Math.max(4, Math.round(fobLenZ / trussStep));
    const tDz = fobLenZ / tSegs;
    for (const sx of [-1, 1]) {
      const fx = sx * (fobW * 0.5 + 0.08);
      for (let i = 0; i < tSegs; i++) {
        const z0 = fobStartZ - i * tDz;
        const z1 = z0 - tDz;
        const yBot = fobElevation + 0.1;
        const yTop = fobElevation + fobH;
        makeStrutMatrix(new THREE.Vector3(fx, yBot, z0), new THREE.Vector3(fx, yBot, z1), 0.11, fm);
        fobStruts.push(fm.clone());
        makeStrutMatrix(new THREE.Vector3(fx, yTop, z0), new THREE.Vector3(fx, yTop, z1), 0.11, fm);
        fobStruts.push(fm.clone());
        makeStrutMatrix(new THREE.Vector3(fx, yBot, z0), new THREE.Vector3(fx, yTop, z0), 0.09, fm);
        fobStruts.push(fm.clone());
        if (i % 2 === 0) {
          makeStrutMatrix(new THREE.Vector3(fx, yBot, z0), new THREE.Vector3(fx, yTop, z1), 0.08, fm);
        } else {
          makeStrutMatrix(new THREE.Vector3(fx, yTop, z0), new THREE.Vector3(fx, yBot, z1), 0.08, fm);
        }
        fobStruts.push(fm.clone());
      }
    }
    const fobTrussInst = new THREE.InstancedMesh(unitCyl, mats.structuralSteel, fobStruts.length);
    fobTrussInst.castShadow = true;
    fobStruts.forEach((m, i) => fobTrussInst.setMatrixAt(i, m));
    fobTrussInst.instanceMatrix.needsUpdate = true;
    fobTrussInst.computeBoundingSphere();
    registerBim(fobTrussInst, {
      id: 'SCL-TRS-FOB-01',
      name: 'FOB Twin Steel Warren Side Trusses',
      category: 'Structural trusses',
      ifcClass: 'IfcMember',
      family: 'FOB Warren Truss',
      typeName: 'Tubular Steel Warren Side Truss',
      level: 'Level 1 · FOB (+6.35m)',
      layer: 'fob',
      system: 'Elevated Pedestrian Skybridge',
      material: 'Structural Tubular Steel (Fe 410)',
      materialGroup: 'steel',
      quantityCount: fobStruts.length,
      quantityUnit: 'members',
      quantityLabel: 'Truss Members',
      quantityValue: `${fobStruts.length} Struts`,
      properties: [{ label: 'Truss Depth', value: `${(fobH - 0.1).toFixed(2)} m` }],
      notes: 'Long-span exposed twin Warren trusses carrying FOB deck over active railway tracks.',
    });
    fobGroup.add(fobTrussInst);

    // FOB Support Piers
    const fobPiersGroup = new THREE.Group();
    fobPiersGroup.name = 'FOB_Support_Piers';

    // Vertical Circulation Cores at EVERY Platform: Panoramic Glass Lift + Staircase + Accessible Ramp
    const verticalGroup = new THREE.Group();
    verticalGroup.name = 'Vertical_Circulation_Cores';
    const liftShaftH = fobElevation + fobH + 0.6;
    const liftGlassGeo = trackGeo(new THREE.BoxGeometry(2.6, liftShaftH - 0.95, 2.6));
    const liftCabGeo = trackGeo(new THREE.BoxGeometry(2.0, 2.4, 2.0));
    const liftFrameGeo = trackGeo(new THREE.BoxGeometry(0.16, liftShaftH - 0.95, 0.16));

    for (let i = 0; i < params.platformCount; i++) {
      const pz = platformCentersZ[i];

      // 1. Panoramic Glass Lift Core (+X side of FOB)
      const liftGroup = new THREE.Group();
      liftGroup.name = `Platform_${i + 1}_Lift_Core`;
      const lx = fobW * 0.5 + 1.85;
      const liftMesh = new THREE.Mesh(liftGlassGeo, mats.curtainGlass);
      liftMesh.position.set(lx, 0.95 + (liftShaftH - 0.95) * 0.5, pz);
      liftGroup.add(liftMesh);

      const cab = new THREE.Mesh(liftCabGeo, mats.interiorGlow);
      cab.position.set(lx, 2.4 + (i % 2) * 2.8, pz);
      liftGroup.add(cab);

      for (const cx of [-1.25, 1.25]) {
        for (const cz of [-1.25, 1.25]) {
          const post = new THREE.Mesh(liftFrameGeo, mats.mullionFrame);
          post.position.set(lx + cx, 0.95 + (liftShaftH - 0.95) * 0.5, pz + cz);
          liftGroup.add(post);
        }
      }
      registerBim(liftGroup, {
        id: `SCL-CIR-LFT-0${i + 1}`,
        name: `Platform ${i + 1} Panoramic Glass Lift Core`,
        category: 'Circulation elements',
        ifcClass: 'IfcTransportElement',
        family: 'Panoramic Elevator Core',
        typeName: '16-Passenger Glazed Steel Lift Shaft',
        level: 'Level 0 · Platform (+0.95m)',
        layer: 'fob',
        system: 'Universal Vertical Circulation',
        material: 'Powder-Coated Steel Frame & Laminated Safety Glass',
        materialGroup: 'glazing',
        quantityCount: 1,
        quantityUnit: 'core',
        quantityLabel: 'Lift Travel Height',
        quantityValue: `${(fobElevation - 0.95).toFixed(2)} m`,
        properties: [{ label: 'Capacity', value: '16-Passenger (Illustrative)' }],
        notes: `Barrier-free panoramic elevator linking Platform ${i + 1} with the elevated FOB.`,
      });
      verticalGroup.add(liftGroup);

      // 2. Stepped Staircase Descending along +X from FOB
      const stairGroup = new THREE.Group();
      stairGroup.name = `Platform_${i + 1}_Staircase`;
      const stairLen = 11.5;
      const stairRise = fobElevation - 0.95;
      const stairAngle = Math.atan2(stairRise, stairLen);
      const stairHyp = Math.hypot(stairLen, stairRise);
      const stairSlab = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(stairHyp, 0.36, 2.2)),
        mats.concretePrimary,
      );
      stairSlab.position.set(fobW * 0.5 + 3.4 + stairLen * 0.5, 0.95 + stairRise * 0.5, pz + 1.6);
      stairSlab.rotation.z = -stairAngle;
      stairSlab.castShadow = true;
      stairGroup.add(stairSlab);

      const stairRail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(stairHyp, 0.95, 0.08)),
        mats.handrailSteel,
      );
      stairRail.position.set(fobW * 0.5 + 3.4 + stairLen * 0.5, 1.48 + stairRise * 0.5, pz + 2.65);
      stairRail.rotation.z = -stairAngle;
      stairGroup.add(stairRail);

      registerBim(stairGroup, {
        id: `SCL-CIR-STR-0${i + 1}`,
        name: `Platform ${i + 1} FOB Staircase`,
        category: 'Circulation elements',
        ifcClass: 'IfcStair',
        family: 'Platform Transfer Stair',
        typeName: '2.2m Precast Concrete Stair Flight + SS Rail',
        level: 'Level 0 · Platform (+0.95m)',
        layer: 'fob',
        system: 'Universal Vertical Circulation',
        material: 'Precast RCC Stringer Flight & Brushed Stainless Handrail',
        materialGroup: 'concrete',
        quantityCount: 1,
        quantityUnit: 'flight',
        quantityLabel: 'Flight Run',
        quantityValue: `${stairLen.toFixed(1)} m`,
        properties: [{ label: 'Clear Width', value: '2.20 m' }],
        notes: `Primary stair flight connecting Platform ${i + 1} to the FOB concourse spine.`,
      });
      verticalGroup.add(stairGroup);

      // 3. Universal Accessible Ramp (along -X side of FOB)
      const rampGroup = new THREE.Group();
      rampGroup.name = `Platform_${i + 1}_Accessible_Ramp`;
      const rampRun = 20.0;
      const rampRise = fobElevation - 0.95;
      const rampAngle = Math.atan2(rampRise, rampRun);
      const rampHyp = Math.hypot(rampRun, rampRise);
      const rampDeck = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(rampHyp, 0.3, 1.85)),
        mats.fobDeck,
      );
      rampDeck.position.set(-(fobW * 0.5 + 0.6 + rampRun * 0.5), 0.95 + rampRise * 0.5, pz);
      rampDeck.rotation.z = rampAngle;
      rampDeck.castShadow = true;
      rampGroup.add(rampDeck);

      for (const rz of [-0.9, 0.9]) {
        const rampGuard = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(rampHyp, 0.92, 0.07)),
          mats.handrailSteel,
        );
        rampGuard.position.set(-(fobW * 0.5 + 0.6 + rampRun * 0.5), 1.42 + rampRise * 0.5, pz + rz);
        rampGuard.rotation.z = rampAngle;
        rampGroup.add(rampGuard);
      }

      registerBim(rampGroup, {
        id: `SCL-CIR-RMP-0${i + 1}`,
        name: `Platform ${i + 1} Accessible Pedestrian Ramp`,
        category: 'Circulation elements',
        ifcClass: 'IfcRamp',
        family: 'Accessible Ramp',
        typeName: 'Step-Free 1.85m Concrete Ramp with Guards',
        level: 'Level 0 · Platform (+0.95m)',
        layer: 'fob',
        system: 'Universal Vertical Circulation',
        material: 'Non-Slip Grooved Concrete Deck & SS Double Handrails',
        materialGroup: 'concrete',
        quantityCount: 1,
        quantityUnit: 'ramp',
        quantityLabel: 'Ramp Span',
        quantityValue: `${rampRun.toFixed(1)} m`,
        properties: [{ label: 'Accessibility', value: 'Wheelchair & Luggage Trolley Compliant' }],
        notes: `Step-free accessible pedestrian ramp serving Platform ${i + 1}.`,
      });
      verticalGroup.add(rampGroup);

      // Support piers beneath FOB at each platform
      for (const sx of [-1, 1]) {
        const pier = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.28, 0.34, fobElevation - 0.95, 10)),
          mats.concreteDark,
        );
        pier.position.set(sx * (fobW * 0.45), 0.95 + (fobElevation - 0.95) * 0.5, pz);
        pier.castShadow = true;
        fobPiersGroup.add(pier);
      }
    }

    registerBim(fobPiersGroup, {
      id: 'SCL-COL-FOB-01',
      name: 'FOB Skybridge Support Piers',
      category: 'Columns',
      ifcClass: 'IfcColumn',
      family: 'FOB Circular Pier',
      typeName: 'Ø600mm Reinforced Concrete Pier',
      level: 'Level 0 · Platform (+0.95m)',
      layer: 'fob',
      system: 'Elevated Pedestrian Skybridge',
      material: 'M40 Cast-in-Situ Reinforced Concrete',
      materialGroup: 'concrete',
      quantityCount: params.platformCount * 2,
      quantityUnit: 'pcs',
      quantityLabel: 'Support Piers',
      quantityValue: `${params.platformCount * 2} Piers`,
      properties: [{ label: 'Column Height', value: `${(fobElevation - 0.95).toFixed(2)} m` }],
      notes: 'Twin circular concrete piers supporting FOB trusses at each platform island.',
    });
    fobGroup.add(fobPiersGroup);

    // Internal Grand Concourse Stair Spine from Ground Concourse to Mezzanine
    const concStairRise = mezzanineY - concourseY;
    const concStairRun = 10.5;
    const concStairAngle = Math.atan2(concStairRise, concStairRun);
    const concStairHyp = Math.hypot(concStairRun, concStairRise);
    const concStair = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(4.2, 0.38, concStairHyp)),
      mats.concretePrimary,
    );
    concStair.position.set(0, concourseY + concStairRise * 0.5, -W * 0.04 + 4.2);
    concStair.rotation.x = concStairAngle;
    registerBim(concStair, {
      id: 'SCL-CIR-STR-00',
      name: 'Grand Concourse-to-Mezzanine Stair Spine',
      category: 'Circulation elements',
      ifcClass: 'IfcStair',
      family: 'Grand Feature Stair',
      typeName: '4.2m Monumental Concourse Stair',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'fob',
      system: 'Internal Vertical Circulation',
      material: 'Architectural Concrete & Granite Treads',
      materialGroup: 'concrete',
      quantityCount: 1,
      quantityUnit: 'flight',
      quantityLabel: 'Stair Width',
      quantityValue: '4.2 m Clear',
      properties: [{ label: 'Rise', value: `${concStairRise.toFixed(2)} m` }],
      notes: 'Central feature stair ascending from Ground Concourse (+0.60m) to Mezzanine Departure Hall.',
    });
    verticalGroup.add(concStair);

    fobGroup.add(verticalGroup);
    layers.fob.add(fobGroup);
  }

  // =========================================================================
  // 9. ARRIVAL & DEPARTURE PLAZAS, WATER COURT & GATEWAY MONOLITH
  // =========================================================================
  {
    const plazaGroup = new THREE.Group();
    plazaGroup.name = 'Arrival_Departure_Plazas';

    const plazaW = L + 52;
    const plazaD = 24;
    const plazaZ = W * 0.5 + plazaD * 0.5;

    // Main Civic Stone Forecourt Apron & Stepped Entry Terrace
    const plazaPavingGroup = new THREE.Group();
    plazaPavingGroup.name = 'Civic_Plaza_Paving';
    const apron = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(plazaW, 0.36, plazaD)),
      mats.plazaStone,
    );
    apron.position.set(0, 0.18, plazaZ);
    apron.receiveShadow = true;
    plazaPavingGroup.add(apron);

    for (let s = 0; s < 3; s++) {
      const step = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(L * 0.62 + s * 2, 0.12, 1.4)),
        mats.concretePrimary,
      );
      step.position.set(0, 0.36 + (2 - s) * 0.08, W * 0.5 + 0.7 + s * 1.15);
      step.receiveShadow = true;
      plazaPavingGroup.add(step);
    }

    registerBim(plazaPavingGroup, {
      id: 'SCL-FLR-003',
      name: 'Arrival & Departure Civic Forecourt Paving',
      category: 'Floors',
      ifcClass: 'IfcSlab',
      family: 'Civic Plaza Paving',
      typeName: 'Permeable Kota Stone Apron & Entry Steps',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'plazas',
      system: 'Public Realm & Urban Forecourt',
      material: 'Permeable Kota Stone Pavers & Granite Terrace Steps',
      materialGroup: 'paving',
      dimensionsOverride: `${plazaW.toFixed(1)} m × ${plazaD.toFixed(1)} m`,
      quantityCount: 1,
      quantityUnit: 'plaza',
      quantityLabel: 'Civic Plaza Area',
      quantityValue: `${Math.round(plazaW * plazaD).toLocaleString()} m²`,
      properties: [{ label: 'Zoning', value: 'Separated Arrival (West) & Departure (East)' }],
      notes: 'Pedestrian-priority forecourt buffering the station concourse from multi-modal vehicular drop-off lanes.',
    });
    plazaGroup.add(plazaPavingGroup);

    // Reflecting Water Court / Monsoon Rain-Garden Basin
    const waterCourtsGroup = new THREE.Group();
    waterCourtsGroup.name = 'Water_Courts';
    for (const side of [-1, 1]) {
      const poolX = side * (L * 0.24);
      const poolZ = W * 0.5 + 11.5;
      const coping = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(16.6, 0.42, 6.6)),
        mats.concreteDark,
      );
      coping.position.set(poolX, 0.38, poolZ);
      coping.receiveShadow = true;
      waterCourtsGroup.add(coping);

      const water = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(15.6, 0.34, 5.6)),
        mats.waterSurface,
      );
      water.position.set(poolX, 0.46, poolZ);
      waterCourtsGroup.add(water);
    }
    registerBim(waterCourtsGroup, {
      id: 'SCL-LND-003',
      name: 'Forecourt Reflecting Water Courts',
      category: 'Landscape',
      ifcClass: 'IfcGeographicElement',
      family: 'Water Retention Court',
      typeName: 'Monsoon Bio-Retention Basin & Granite Coping',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'plazas',
      system: 'Ecological Microclimate',
      material: 'Granite Basin Coping & Stormwater Feature',
      materialGroup: 'landscape',
      quantityCount: 2,
      quantityUnit: 'basins',
      quantityLabel: 'Water Surface Area',
      quantityValue: `${Math.round(2 * 15.6 * 5.6)} m²`,
      properties: [{ label: 'Function', value: 'Evaporative Cooling & Rain Surge Detention' }],
      notes: 'Twin civic reflecting water courts flanking the central arrival axis.',
    });
    plazaGroup.add(waterCourtsGroup);

    // Architectural Shade Pergolas, Gateway Monolith Totem & Lighting Bollards
    const pergolaPostsGroup = new THREE.Group();
    pergolaPostsGroup.name = 'Plaza_Pergola_Posts';
    const plazaFurnitureGroup = new THREE.Group();
    plazaFurnitureGroup.name = 'Plaza_Pergolas_Totem_Bollards';

    for (const side of [-1, 1]) {
      const px = side * (L * 0.44);
      const pz = W * 0.5 + 14;
      const pergolaRoof = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(14, 0.18, 5.2)),
        mats.roofSoffit,
      );
      pergolaRoof.position.set(px, 3.85, pz);
      pergolaRoof.castShadow = true;
      plazaFurnitureGroup.add(pergolaRoof);

      for (const cx of [-6.2, 0, 6.2]) {
        for (const cz of [-2.1, 2.1]) {
          const post = new THREE.Mesh(
            trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 3.5, 8)),
            mats.structuralSteel,
          );
          post.position.set(px + cx, 2.05, pz + cz);
          post.castShadow = true;
          pergolaPostsGroup.add(post);
        }
      }
    }

    registerBim(pergolaPostsGroup, {
      id: 'SCL-COL-PLZ-01',
      name: 'Plaza Shade Pergola Steel Posts',
      category: 'Columns',
      ifcClass: 'IfcColumn',
      family: 'Pergola Stanchion',
      typeName: 'Circular Steel Shade Post',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'plazas',
      system: 'Public Realm & Urban Forecourt',
      material: 'Powder-Coated Circular Steel',
      materialGroup: 'steel',
      quantityCount: 12,
      quantityUnit: 'pcs',
      quantityLabel: 'Pergola Posts',
      quantityValue: '12 Posts',
      properties: [{ label: 'Clear Height', value: '3.50 m' }],
      notes: 'Tubular steel columns supporting arrival and departure walkway shade pergolas.',
    });
    plazaGroup.add(pergolaPostsGroup);

    const totem = new THREE.Group();
    const totemBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(4.4, 0.55, 1.8)),
      mats.concreteDark,
    );
    totemBase.position.set(0, 0.62, W * 0.5 + 18.5);
    totem.add(totemBase);

    const totemBlade = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.4, 5.6, 0.55)),
      mats.terracottaScreen,
    );
    totemBlade.position.set(0, 3.6, W * 0.5 + 18.5);
    totemBlade.castShadow = true;
    totem.add(totemBlade);

    const totemLight = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.6, 0.24, 0.62)),
      mats.lampEmissive,
    );
    totemLight.position.set(0, 5.8, W * 0.5 + 18.5);
    totem.add(totemLight);
    plazaFurnitureGroup.add(totem);

    const bollardGeo = trackGeo(new THREE.CylinderGeometry(0.1, 0.12, 1.1, 8));
    const bollardTopGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.18, 8));
    const bPos: THREE.Vector3[] = [];
    for (let x = -plazaW * 0.45; x <= plazaW * 0.45; x += 12) {
      bPos.push(new THREE.Vector3(x, 0.36, W * 0.5 + 22.8));
      bPos.push(new THREE.Vector3(x, 0.36, W * 0.5 + 4.8));
    }
    const bolInst = new THREE.InstancedMesh(bollardGeo, mats.mullionFrame, bPos.length);
    const bolTopInst = new THREE.InstancedMesh(bollardTopGeo, mats.lampEmissive, bPos.length);
    const bm = new THREE.Matrix4();
    bPos.forEach((p, i) => {
      bm.makeTranslation(p.x, p.y + 0.55, p.z);
      bolInst.setMatrixAt(i, bm);
      bm.makeTranslation(p.x, p.y + 1.12, p.z);
      bolTopInst.setMatrixAt(i, bm);
    });
    bolInst.instanceMatrix.needsUpdate = true;
    bolTopInst.instanceMatrix.needsUpdate = true;
    bolInst.computeBoundingSphere();
    bolTopInst.computeBoundingSphere();
    plazaFurnitureGroup.add(bolInst, bolTopInst);

    registerBim(plazaFurnitureGroup, {
      id: 'SCL-CIR-PLZ-01',
      name: 'Plaza Shade Pergolas, SCL Totem & Lighting Bollards',
      category: 'Circulation elements',
      ifcClass: 'IfcFurnishingElement',
      family: 'Wayfinding & Forecourt Streetscape',
      typeName: 'Shade Pergolas, Terracotta Gateway Totem & LED Bollards',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'plazas',
      system: 'Public Realm & Urban Forecourt',
      material: 'Timber-Tone Soffit, Terracotta Blade & Anodized Bollards',
      materialGroup: 'steel',
      quantityCount: bPos.length + 3,
      quantityUnit: 'units',
      quantityLabel: 'Forecourt Fixtures',
      quantityValue: `${bPos.length} Bollards + 2 Pergolas + Totem`,
      properties: [{ label: 'Wayfinding', value: 'Central Illuminated SCL Monolith' }],
      notes: 'Pedestrian streetscape wayfinding and shaded waiting zones across the civic forecourt.',
    });
    plazaGroup.add(plazaFurnitureGroup);

    layers.plazas.add(plazaGroup);
  }

  // =========================================================================
  // 10. TAXI, BUS, AUTO-RICKSHAW ZONES, PARKING & INTERNAL ROADS (COMPOSITE VEHICLES)
  // =========================================================================
  {
    const mobGroup = new THREE.Group();
    mobGroup.name = 'Mobility_Hub_And_Vehicles';

    const roadW = L + 96;
    const dropOffZ = W * 0.5 + 33;
    const parkingZ = W * 0.5 + 53;

    const mobSurfaceGroup = new THREE.Group();
    mobSurfaceGroup.name = 'Mobility_Lanes_And_Fleet';
    const mobCanopiesGroup = new THREE.Group();
    mobCanopiesGroup.name = 'Mobility_Transit_Canopies';
    const mobColsGroup = new THREE.Group();
    mobColsGroup.name = 'Mobility_Transit_Columns';

    // Multi-Lane Internal Circulation Road & Drop-Off Loop
    const roadMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(roadW, 0.14, 18)),
      mats.asphalt,
    );
    roadMesh.position.set(0, 0.07, dropOffZ);
    roadMesh.receiveShadow = true;
    mobSurfaceGroup.add(roadMesh);

    // Curbed Transit Divider Median
    const median = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(L + 24, 0.28, 3.2)),
      mats.plazaStone,
    );
    median.position.set(0, 0.14, dropOffZ);
    median.receiveShadow = true;
    mobSurfaceGroup.add(median);

    // Zebra Crossings & Dashed Lane Markings
    const stripeGeo = trackGeo(new THREE.BoxGeometry(0.65, 0.03, 4.2));
    for (const zx of [-L * 0.28, 0, L * 0.28]) {
      for (let s = -2; s <= 2; s++) {
        const zStrip = new THREE.Mesh(stripeGeo, mats.roadMarking);
        zStrip.position.set(zx + s * 1.25, 0.16, W * 0.5 + 26.8);
        mobSurfaceGroup.add(zStrip);
      }
    }

    // Transit Pick-Up Shelters (Bus Bay West, Taxi Center, Auto-Rickshaw East)
    const shelterZones = [
      { x: -L * 0.32, label: 'Bus Bay', len: 18 },
      { x: 0, label: 'Taxi Drop-Off', len: 16 },
      { x: L * 0.32, label: 'Auto-Rickshaw Stand', len: 16 },
    ];
    let mobColCount = 0;
    for (const z of shelterZones) {
      const sRoof = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(z.len, 0.22, 3.6)),
        mats.roofTop,
      );
      sRoof.position.set(z.x, 3.55, dropOffZ);
      sRoof.castShadow = true;
      mobCanopiesGroup.add(sRoof);

      for (const cx of [-z.len * 0.38, z.len * 0.38]) {
        const post = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.12, 0.15, 3.3, 8)),
          mats.structuralSteel,
        );
        post.position.set(z.x + cx, 1.8, dropOffZ);
        post.castShadow = true;
        mobColsGroup.add(post);
        mobColCount++;
      }
    }

    // Surface Parking Lot + Solar Carport Canopies
    const parkW = L + 34;
    const parkLot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(parkW, 0.12, 19)),
      mats.asphalt,
    );
    parkLot.position.set(0, 0.06, parkingZ);
    parkLot.receiveShadow = true;
    mobSurfaceGroup.add(parkLot);

    // Solar Carport Canopies
    const solarRows = [-L * 0.28, L * 0.28];
    for (const sx of solarRows) {
      const carport = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(36, 0.16, 6.2)),
        mats.mullionFrame,
      );
      carport.position.set(sx, 3.35, parkingZ);
      carport.rotation.x = 0.12;
      carport.castShadow = true;
      mobCanopiesGroup.add(carport);

      for (const px of [-15, 0, 15]) {
        const p = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.24, 3.3, 0.24)),
          mats.structuralSteel,
        );
        p.position.set(sx + px, 1.65, parkingZ);
        mobColsGroup.add(p);
        mobColCount++;
      }
    }

    registerBim(mobCanopiesGroup, {
      id: 'SCL-ROF-MOB-01',
      name: 'Transit Pick-Up Shelters & Solar PV Carports',
      category: 'Roofs',
      ifcClass: 'IfcRoof',
      family: 'Transit Shelter & Carport',
      typeName: 'Cantilevered Shelter & Tilted PV Carport Deck',
      level: 'Level 1 · Mezzanine (+5.90m)',
      layer: 'vehicles',
      system: 'Multi-Modal Transport Integration',
      material: 'Coated Steel Deck & Photovoltaic Carport Array',
      materialGroup: 'steel',
      quantityCount: 5,
      quantityUnit: 'canopies',
      quantityLabel: 'Sheltered Transit Roofs',
      quantityValue: '3 Transit Shelters + 2 Solar Carports',
      properties: [{ label: 'PV Carport Span', value: '2 × 36 m Shaded Parking Arrays' }],
      notes: 'Weather-protected passenger boarding shelters and solar parking canopies.',
    });
    registerBim(mobColsGroup, {
      id: 'SCL-COL-MOB-01',
      name: 'Transit Shelter & Carport Stanchions',
      category: 'Columns',
      ifcClass: 'IfcColumn',
      family: 'Shelter Support Column',
      typeName: 'Steel Tube Stanchion',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'vehicles',
      system: 'Multi-Modal Transport Integration',
      material: 'Galvanized Structural Steel',
      materialGroup: 'steel',
      quantityCount: mobColCount,
      quantityUnit: 'pcs',
      quantityLabel: 'Shelter Stanchions',
      quantityValue: `${mobColCount} Columns`,
      properties: [{ label: 'Mounting', value: 'Baseplate on Concrete Curb' }],
      notes: 'Structural columns supporting drop-off shelters and parking solar arrays.',
    });
    mobGroup.add(mobCanopiesGroup, mobColsGroup);

    // --- COMPOSITE MULTI-PART VEHICLES ---
    const wheelG = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 10));
    wheelG.rotateX(Math.PI * 0.5);

    const buildBus = (bx: number, bz: number) => {
      const g = new THREE.Group();
      g.position.set(bx, 0.14, bz);
      const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.5, 2.35, 2.5)), mats.trainBody);
      hull.position.y = 1.55;
      hull.castShadow = true;
      g.add(hull);
      const band = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.55, 0.55, 2.54)), mats.trainStripe);
      band.position.y = 0.85;
      g.add(band);
      const glass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.6, 0.92, 2.56)), mats.vehicleGlass);
      glass.position.y = 1.95;
      g.add(glass);
      const ac = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 0.28, 1.5)), mats.structuralSecondary);
      ac.position.y = 2.86;
      g.add(ac);
      for (const wx of [-3.3, 3.3]) {
        for (const wz of [-1.2, 1.2]) {
          const w = new THREE.Mesh(wheelG, mats.tireRubber);
          w.position.set(wx, 0.38, wz);
          g.add(w);
        }
      }
      return g;
    };
    mobSurfaceGroup.add(buildBus(-L * 0.35, dropOffZ - 4.4));
    mobSurfaceGroup.add(buildBus(-L * 0.22, dropOffZ - 4.4));

    const buildAutoRickshaw = (ax: number, az: number, rotY: number) => {
      const g = new THREE.Group();
      g.position.set(ax, 0.14, az);
      g.rotation.y = rotY;
      const lower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 0.72, 1.32)), mats.autoRickshawGreen);
      lower.position.y = 0.62;
      lower.castShadow = true;
      g.add(lower);
      const mid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.95, 0.56, 1.26)), mats.autoRickshawYellow);
      mid.position.set(-0.2, 1.18, 0);
      g.add(mid);
      const canopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.24, 1.36)), mats.tireRubber);
      canopy.position.set(-0.15, 1.56, 0);
      g.add(canopy);
      const wind = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.62, 1.14)), mats.vehicleGlass);
      wind.position.set(0.86, 1.18, 0);
      wind.rotation.z = -0.22;
      g.add(wind);
      const smallW = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 8));
      smallW.rotateX(Math.PI * 0.5);
      const wf = new THREE.Mesh(smallW, mats.tireRubber);
      wf.position.set(0.95, 0.24, 0);
      g.add(wf);
      for (const wz of [-0.62, 0.62]) {
        const wr = new THREE.Mesh(smallW, mats.tireRubber);
        wr.position.set(-0.82, 0.24, wz);
        g.add(wr);
      }
      const hl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.18, 0.22)), mats.trainHeadlight);
      hl.position.set(1.28, 0.68, 0);
      g.add(hl);
      return g;
    };
    for (let i = 0; i < 6; i++) {
      mobSurfaceGroup.add(buildAutoRickshaw(L * 0.22 + i * 3.8, dropOffZ - 4.2, 0.18));
    }

    const carPositions: Array<{ x: number; z: number; ry: number; color: number }> = [];
    for (let i = -2; i <= 2; i++) {
      carPositions.push({ x: i * 6.2, z: dropOffZ - 4.3, ry: 0, color: 0xe6e8ec });
    }
    const carPalette = [0xd8dde3, 0x5c6670, 0x9aa4ae, 0x3b4854, 0xc7bfb2, 0x7a483b];
    for (let i = 0; i < 16; i++) {
      const side = i < 8 ? -1 : 1;
      const idx = i % 8;
      carPositions.push({
        x: side * (L * 0.28 - 14 + idx * 4.0),
        z: parkingZ + (idx % 2 === 0 ? -1.4 : 1.4),
        ry: Math.PI * 0.5,
        color: carPalette[i % carPalette.length],
      });
    }
    const carBodyGeo = trackGeo(new THREE.BoxGeometry(4.3, 0.78, 1.85));
    const carCabGeo = trackGeo(new THREE.BoxGeometry(2.3, 0.62, 1.62));
    const carBodyInst = new THREE.InstancedMesh(carBodyGeo, mats.vehicleBody, carPositions.length);
    const carCabInst = new THREE.InstancedMesh(carCabGeo, mats.vehicleGlass, carPositions.length);
    carBodyInst.castShadow = true;
    const cm = new THREE.Matrix4();
    const cq = new THREE.Quaternion();
    const cc = new THREE.Color();
    carPositions.forEach((cp, idx) => {
      cq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), cp.ry);
      cm.compose(new THREE.Vector3(cp.x, 0.62, cp.z), cq, new THREE.Vector3(1, 1, 1));
      carBodyInst.setMatrixAt(idx, cm);
      carBodyInst.setColorAt(idx, cc.setHex(cp.color));

      cm.compose(new THREE.Vector3(cp.x, 1.24, cp.z), cq, new THREE.Vector3(1, 1, 1));
      carCabInst.setMatrixAt(idx, cm);
    });
    carBodyInst.instanceMatrix.needsUpdate = true;
    if (carBodyInst.instanceColor) carBodyInst.instanceColor.needsUpdate = true;
    carCabInst.instanceMatrix.needsUpdate = true;
    carBodyInst.computeBoundingSphere();
    carCabInst.computeBoundingSphere();
    mobSurfaceGroup.add(carBodyInst, carCabInst);

    registerBim(mobSurfaceGroup, {
      id: 'SCL-CIR-MOB-01',
      name: 'Multi-Modal Drop-Off Lanes, Parking & Transit Fleet',
      category: 'Circulation elements',
      ifcClass: 'IfcRoad',
      family: 'Multi-Modal Interchange',
      typeName: 'Segregated Bus/Taxi/Auto Lanes + Zebra Crossings',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'vehicles',
      system: 'Multi-Modal Transport Integration',
      material: 'Asphalt Concrete Carriageway, Raised Crossings & Fleet Context',
      materialGroup: 'paving',
      dimensionsOverride: `Drop-off ${roadW.toFixed(0)} m × 18 m · Parking ${parkW.toFixed(0)} m × 19 m`,
      quantityCount: 3,
      quantityUnit: 'zones',
      quantityLabel: 'Transit Bays',
      quantityValue: '3 Dedicated Zones (Bus · Taxi · Auto)',
      properties: [
        { label: 'Auto-Rickshaw Bays', value: '6 Staged 3-Wheeler Slots' },
        { label: 'Pedestrian Safety', value: '3 Raised Zebra Crossings' },
      ],
      notes: 'Segregated multi-modal drop-off and pick-up lanes designed to prevent station forecourt congestion.',
    });
    mobGroup.add(mobSurfaceGroup);

    layers.vehicles.add(mobGroup);
  }

  // =========================================================================
  // 11. MONSOON-RESPONSIVE DRAINAGE, GUTTERS, DOWNSPOUTS & RAINWATER CISTERN
  // =========================================================================
  {
    const drainGroup = new THREE.Group();
    drainGroup.name = 'Monsoon_Drainage_System';

    const roofDrainMetalGroup = new THREE.Group();
    roofDrainMetalGroup.name = 'Roof_Gutters_And_Downspouts';

    // Perimeter Roof Eave Rain Gutters (front + rear)
    const gutterGeo = trackGeo(new THREE.BoxGeometry(roofLen, 0.34, 0.42));
    for (const side of [1, -1]) {
      const gz = side * (roofWid * 0.5 - 0.1);
      const gy = roofHeightAt(0, gz) - 0.62;
      const gut = new THREE.Mesh(gutterGeo, mats.drainageMetal);
      gut.position.set(0, gy, gz);
      roofDrainMetalGroup.add(gut);
    }

    // Vertical Architectural Rain Downspouts along exterior column bays
    const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 1, 8));
    const pipeMatrices: THREE.Matrix4[] = [];
    const dm = new THREE.Matrix4();
    for (let ib = 0; ib <= numBays; ib += 2) {
      const x = -L * 0.5 + ib * actualBay;
      for (const side of [1, -1]) {
        const z = side * (W * 0.49);
        const topY = roofHeightAt(x, z) - 0.6;
        const h = topY - 0.2;
        dm.compose(
          new THREE.Vector3(x + 0.55, 0.2 + h * 0.5, z),
          new THREE.Quaternion(),
          new THREE.Vector3(1, h, 1),
        );
        pipeMatrices.push(dm.clone());
      }
    }
    const pipeInst = new THREE.InstancedMesh(pipeGeo, mats.drainageMetal, pipeMatrices.length);
    pipeMatrices.forEach((m, i) => pipeInst.setMatrixAt(i, m));
    pipeInst.instanceMatrix.needsUpdate = true;
    pipeInst.computeBoundingSphere();
    roofDrainMetalGroup.add(pipeInst);

    registerBim(roofDrainMetalGroup, {
      id: 'SCL-BEM-005',
      name: 'Monsoon Roof Gutters & Downspout Leaders',
      category: 'Beams',
      ifcClass: 'IfcPipeSegment',
      family: 'Monsoon Roof Drainage',
      typeName: 'Galvanized Eave Box Gutters & Ø220mm Downspouts',
      level: 'Roof Level (+13.50m+)',
      layer: 'drainage',
      system: 'Monsoon Stormwater & RWH',
      material: 'Galvanized Steel Gutters & HDPE Rain Leaders',
      materialGroup: 'steel',
      quantityCount: pipeMatrices.length + 2,
      quantityUnit: 'elements',
      quantityLabel: 'Rain Leaders',
      quantityValue: `2 Gutters + ${pipeMatrices.length} Downspouts`,
      properties: [{ label: 'Design Climate', value: 'Silchar Monsoon (~3,180 mm/yr avg.)' }],
      notes: 'High-capacity eave gutters and vertical downspouts routing roof runoff to bioswales and cistern.',
    });
    drainGroup.add(roofDrainMetalGroup);

    const stormwaterGroup = new THREE.Group();
    stormwaterGroup.name = 'Bioswales_And_RWH_Cistern';

    // Stone-lined Bioswale Drainage Channels flanking East & West edges
    for (const side of [-1, 1]) {
      const swale = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.6, 0.18, W + 46)),
        mats.waterSurface,
      );
      swale.position.set(side * (L * 0.5 + 19), 0.1, 16);
      stormwaterGroup.add(swale);
    }

    // Rainwater Harvesting Cistern & Filtration Chamber (East Site)
    const cisternGroup = new THREE.Group();
    const cisternX = L * 0.5 + 24;
    const cisternZ = W * 0.5 + 16;
    const cisternTank = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(5.5, 5.5, 3.2, 24)),
      mats.cisternTranslucent,
    );
    cisternTank.position.set(cisternX, 1.4, cisternZ);
    cisternGroup.add(cisternTank);

    const cisternCap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(5.8, 5.8, 0.35, 24)),
      mats.concreteDark,
    );
    cisternCap.position.set(cisternX, 3.1, cisternZ);
    cisternGroup.add(cisternCap);
    stormwaterGroup.add(cisternGroup);

    const annualHarvestML = (roofSurfaceAreaM2 * 3.18 * 0.8) / 1000;

    registerBim(stormwaterGroup, {
      id: 'SCL-LND-004',
      name: 'Perimeter Bioswales & 300kL RWH Retention Cistern',
      category: 'Landscape',
      ifcClass: 'IfcGeographicElement',
      family: 'Stormwater Retention',
      typeName: 'Bio-Retention Swales & Ø11.0m RCC Cistern',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'drainage',
      system: 'Monsoon Stormwater & RWH',
      material: 'RCC Retention Tank & Bio-Filtration Swale Channels',
      materialGroup: 'concrete',
      quantityCount: 3,
      quantityUnit: 'elements',
      quantityLabel: 'Illustrative Annual RWH',
      quantityValue: `${annualHarvestML.toFixed(1)} ML / yr (Conceptual)`,
      properties: [
        { label: 'Runoff Coefficient', value: '0.80 (Roof Assumption)' },
        { label: 'Cistern Capacity', value: '~300 kL Retention Chamber' },
      ],
      notes: 'Conceptual rainwater harvesting and monsoon surge detention loop feeding station landscaping and reuse.',
    });
    drainGroup.add(stormwaterGroup);

    layers.drainage.add(drainGroup);
  }

  // =========================================================================
  // 12. TROPICAL ASSAM LANDSCAPE (COMPOSITE PALMS & RAIN TREES VIA INSTANCEDMESH)
  // =========================================================================
  let treeCount = 0;
  {
    const landGroup = new THREE.Group();
    landGroup.name = 'Tropical_Landscape';
    const rng = seededRng(7741);

    const rainTreeSpots: Array<{ x: number; z: number; scale: number }> = [];
    const palmSpots: Array<{ x: number; z: number; scale: number }> = [];

    // Perimeter & Boulevard Tropical Trees driven by params.landscapeDensity
    const targetRain = Math.round(32 + params.landscapeDensity * 68);
    const targetPalms = Math.round(22 + params.landscapeDensity * 52);

    // Boulevard palms framing the arrival plaza & internal roads
    for (let i = 0; i < targetPalms; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      let px: number;
      let pz: number;
      if (i < targetPalms * 0.45) {
        // Flanking arrival/departure plaza & rain gardens
        px = -L * 0.58 + rng() * (L * 1.16);
        pz = W * 0.5 + 19.5 + rng() * 3.5;
        if (Math.abs(px) < 12) px += side * 14;
      } else {
        // Along east/west landscaped pedestrian promenades
        px = side * (L * 0.5 + 22 + rng() * 30);
        pz = -18 + rng() * 82;
      }
      palmSpots.push({ x: px, z: pz, scale: 0.85 + rng() * 0.35 });
    }

    // Spreading Barak Valley Rain Trees around outer park edge, parking border & northern rail buffer
    for (let i = 0; i < targetRain; i++) {
      let tx: number;
      let tz: number;
      const zone = i % 4;
      if (zone === 0) {
        // South urban park belt beyond parking
        tx = -110 + rng() * 220;
        tz = plazaMaxZ + 5 + rng() * 34;
      } else if (zone === 1) {
        // West tropical grove
        tx = -(L * 0.5 + 26 + rng() * 58);
        tz = -45 + rng() * 125;
      } else if (zone === 2) {
        // East tropical grove
        tx = L * 0.5 + 30 + rng() * 58;
        tz = -45 + rng() * 125;
      } else {
        // North green buffer behind farthest railway track
        tx = -125 + rng() * 250;
        tz = farthestPlatformEdgeZ - 12 - rng() * 32;
      }
      rainTreeSpots.push({ x: tx, z: tz, scale: 0.78 + rng() * 0.5 });
    }

    treeCount = rainTreeSpots.length + palmSpots.length;

    // Composite Rain Trees: Tapered Trunk + 2-Tier Sculpted Foliage Crown (InstancedMesh with per-instance color variation!)
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.34, 3.8, 7));
    trunkGeo.translate(0, 1.9, 0);
    const crownLowerGeo = trackGeo(new THREE.DodecahedronGeometry(3.1, 1));
    crownLowerGeo.scale(1.25, 0.56, 1.25);
    crownLowerGeo.translate(0, 4.6, 0);
    const crownUpperGeo = trackGeo(new THREE.DodecahedronGeometry(2.15, 1));
    crownUpperGeo.scale(1.18, 0.58, 1.18);
    crownUpperGeo.translate(0.4, 5.9, -0.3);

    const rTrunks = new THREE.InstancedMesh(trunkGeo, mats.treeTrunk, rainTreeSpots.length);
    const rLow = new THREE.InstancedMesh(crownLowerGeo, mats.foliageCanopy, rainTreeSpots.length);
    const rHigh = new THREE.InstancedMesh(crownUpperGeo, mats.foliageCanopy, rainTreeSpots.length);
    rTrunks.castShadow = true;
    rLow.castShadow = true;
    rLow.receiveShadow = true;

    const tm = new THREE.Matrix4();
    const tq = new THREE.Quaternion();
    const tc = new THREE.Color();
    rainTreeSpots.forEach((t, i) => {
      tq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
      tm.compose(new THREE.Vector3(t.x, 0, t.z), tq, new THREE.Vector3(t.scale, t.scale, t.scale));
      rTrunks.setMatrixAt(i, tm);
      rLow.setMatrixAt(i, tm);
      rHigh.setMatrixAt(i, tm);
      // Subtle organic tropical green tint variation
      tc.setHSL(0.28 + (rng() - 0.5) * 0.06, 0.32 + rng() * 0.14, 0.3 + rng() * 0.11);
      rLow.setColorAt(i, tc);
      tc.offsetHSL(0.01, 0.04, 0.05);
      rHigh.setColorAt(i, tc);
    });
    rTrunks.instanceMatrix.needsUpdate = true;
    rLow.instanceMatrix.needsUpdate = true;
    rHigh.instanceMatrix.needsUpdate = true;
    if (rLow.instanceColor) rLow.instanceColor.needsUpdate = true;
    if (rHigh.instanceColor) rHigh.instanceColor.needsUpdate = true;
    rTrunks.computeBoundingSphere();
    rLow.computeBoundingSphere();
    rHigh.computeBoundingSphere();
    const rainTreesGroup = new THREE.Group();
    rainTreesGroup.name = 'Rain_Tree_Groves';
    rainTreesGroup.add(rTrunks, rLow, rHigh);
    registerBim(rainTreesGroup, {
      id: 'SCL-LND-001',
      name: 'Barak Valley Broad-Canopy Rain Trees',
      category: 'Landscape',
      ifcClass: 'IfcGeographicElement',
      family: 'Indigenous Canopy Tree',
      typeName: 'Samanea saman Spreading Rain Tree',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'landscape',
      system: 'Ecological Microclimate',
      material: 'Native Assam Canopy Foliage & Hardwood Trunk',
      materialGroup: 'landscape',
      quantityCount: rainTreeSpots.length,
      quantityUnit: 'trees',
      quantityLabel: 'Rain Tree Count',
      quantityValue: `${rainTreeSpots.length} Native Trees`,
      properties: [{ label: 'Density Parameter', value: `${Math.round(params.landscapeDensity * 100)}%` }],
      notes: 'Perimeter rain-tree groves providing urban heat-island shade and acoustic buffering.',
    });
    landGroup.add(rainTreesGroup);

    // Composite Betel-Nut / Areca Palms (Assam vernacular signature!)
    const pTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.2, 8.2, 6));
    pTrunkGeo.translate(0, 4.1, 0);
    const pFrondGeo = trackGeo(new THREE.ConeGeometry(2.5, 1.5, 6, 1, true));
    pFrondGeo.scale(1, 0.75, 1);
    pFrondGeo.translate(0, 8.1, 0);
    const pFrondTopGeo = trackGeo(new THREE.ConeGeometry(1.7, 1.4, 5, 1, true));
    pFrondTopGeo.translate(0, 8.8, 0);

    const pTrunks = new THREE.InstancedMesh(pTrunkGeo, mats.treeTrunk, palmSpots.length);
    const pFronds = new THREE.InstancedMesh(pFrondGeo, mats.foliagePalm, palmSpots.length);
    const pFrondsTop = new THREE.InstancedMesh(pFrondTopGeo, mats.foliagePalm, palmSpots.length);
    pTrunks.castShadow = true;
    pFronds.castShadow = true;

    palmSpots.forEach((p, i) => {
      tq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
      tm.compose(new THREE.Vector3(p.x, 0, p.z), tq, new THREE.Vector3(p.scale, p.scale, p.scale));
      pTrunks.setMatrixAt(i, tm);
      pFronds.setMatrixAt(i, tm);
      pFrondsTop.setMatrixAt(i, tm);
      tc.setHSL(0.26 + (rng() - 0.5) * 0.05, 0.36 + rng() * 0.12, 0.34 + rng() * 0.09);
      pFronds.setColorAt(i, tc);
      pFrondsTop.setColorAt(i, tc.clone().offsetHSL(0, 0.04, 0.06));
    });
    pTrunks.instanceMatrix.needsUpdate = true;
    pFronds.instanceMatrix.needsUpdate = true;
    pFrondsTop.instanceMatrix.needsUpdate = true;
    if (pFronds.instanceColor) pFronds.instanceColor.needsUpdate = true;
    if (pFrondsTop.instanceColor) pFrondsTop.instanceColor.needsUpdate = true;
    pTrunks.computeBoundingSphere();
    pFronds.computeBoundingSphere();
    pFrondsTop.computeBoundingSphere();

    const palmsGroup = new THREE.Group();
    palmsGroup.name = 'Areca_Palm_Boulevards';
    palmsGroup.add(pTrunks, pFronds, pFrondsTop);
    registerBim(palmsGroup, {
      id: 'SCL-LND-002',
      name: 'Assam Areca / Betel-Nut Avenue Palms',
      category: 'Landscape',
      ifcClass: 'IfcGeographicElement',
      family: 'Indigenous Avenue Palm',
      typeName: 'Areca catechu Betel-Nut Palm',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'landscape',
      system: 'Ecological Microclimate',
      material: 'Slender Palm Trunk & Star Crown Fronds',
      materialGroup: 'landscape',
      quantityCount: palmSpots.length,
      quantityUnit: 'trees',
      quantityLabel: 'Areca Palm Count',
      quantityValue: `${palmSpots.length} Avenue Palms`,
      properties: [{ label: 'Placement', value: 'Arrival Forecourt & East/West Promenades' }],
      notes: 'Vernacular Barak Valley betel-nut palm rows framing civic pedestrian approaches.',
    });
    landGroup.add(palmsGroup);

    layers.landscape.add(landGroup);
  }

  // =========================================================================
  // 13. HUMAN-SCALE REFERENCE FIGURES (COMPOSITE INSTANCED SCALE PEOPLE)
  // =========================================================================
  {
    const peopleGroup = new THREE.Group();
    peopleGroup.name = 'Human_Scale_Figures';
    const rng = seededRng(9012);
    const spots: Array<{ x: number; y: number; z: number }> = [];

    // Arrival plaza pedestrians
    for (let i = 0; i < 36; i++) {
      spots.push({
        x: (rng() - 0.5) * (L * 0.9),
        y: 0.36,
        z: W * 0.5 + 3 + rng() * 19,
      });
    }
    // Concourse & Mezzanine travelers
    for (let i = 0; i < 28; i++) {
      spots.push({
        x: (rng() - 0.5) * (L * 0.78),
        y: concourseY,
        z: (rng() - 0.5) * (W * 0.78),
      });
    }
    // Platforms & FOB passengers
    for (let p = 0; p < params.platformCount; p++) {
      for (let j = 0; j < 10; j++) {
        spots.push({
          x: (rng() - 0.5) * (L * 0.95),
          y: 0.95,
          z: platformCentersZ[p] + (rng() - 0.5) * (params.platformWidth * 0.65),
        });
      }
    }
    for (let j = 0; j < 12; j++) {
      spots.push({
        x: (rng() - 0.5) * 4.2,
        y: fobElevation + 0.21,
        z: -W * 0.25 - rng() * (trackSpanZ * 0.85),
      });
    }

    const torsoGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 1.32, 7));
    torsoGeo.translate(0, 0.66, 0);
    const headGeo = trackGeo(new THREE.SphereGeometry(0.15, 8, 6));
    headGeo.translate(0, 1.52, 0);

    const torsoInst = new THREE.InstancedMesh(torsoGeo, mats.humanFigure, spots.length);
    const headInst = new THREE.InstancedMesh(headGeo, mats.humanFigure, spots.length);
    const pm = new THREE.Matrix4();
    const pc = new THREE.Color();
    spots.forEach((s, i) => {
      const hScale = 0.92 + rng() * 0.14;
      pm.compose(
        new THREE.Vector3(s.x, s.y, s.z),
        new THREE.Quaternion(),
        new THREE.Vector3(hScale, hScale, hScale),
      );
      torsoInst.setMatrixAt(i, pm);
      headInst.setMatrixAt(i, pm);
      const tone = 0.72 + rng() * 0.22;
      pc.setRGB(tone, tone, tone * 0.98);
      torsoInst.setColorAt(i, pc);
      headInst.setColorAt(i, pc);
    });
    torsoInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;
    if (headInst.instanceColor) headInst.instanceColor.needsUpdate = true;
    torsoInst.computeBoundingSphere();
    headInst.computeBoundingSphere();
    peopleGroup.add(torsoInst, headInst);

    registerBim(peopleGroup, {
      id: 'SCL-CIR-HUM-01',
      name: 'Anthropometric Pedestrian Scale Figures',
      category: 'Circulation elements',
      ifcClass: 'IfcFurnishingElement',
      family: 'Scale Reference Crowd',
      typeName: '1.70m Pedestrian Occupancy Reference',
      level: 'Level 0 · Concourse (+0.60m)',
      layer: 'people',
      system: 'Human Scale Validation',
      material: 'Matte Architectural Scale Figure',
      materialGroup: 'other',
      quantityCount: spots.length,
      quantityUnit: 'persons',
      quantityLabel: 'Scale Figures',
      quantityValue: `${spots.length} Figures`,
      properties: [{ label: 'Distribution', value: 'Plazas, Concourse, FOB & Platforms' }],
      notes: 'Stationary human-scale reference figures distributed across key circulation zones.',
    });

    layers.people.add(peopleGroup);
  }

  // =========================================================================
  // 14. EXTENDED BARAK VALLEY TERRAIN, HORIZON HILLS & ACCESS APPROACH ROADS
  // =========================================================================
  {
    const ctxGroup = new THREE.Group();
    ctxGroup.name = 'Site_Context_Terrain';

    // Expansive ground meadow blending seamlessly into atmospheric horizon fog
    const ground = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(760, 760)),
      mats.grassGround,
    );
    ground.rotation.x = -Math.PI * 0.5;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    ctxGroup.add(ground);

    // Soft radial contact grounding shadow under main station footprint
    const shadowPlane = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(L * 1.35, W * 1.55)),
      mats.contactShadow,
    );
    shadowPlane.rotation.x = -Math.PI * 0.5;
    shadowPlane.position.set(0, 0.03, 0);
    ctxGroup.add(shadowPlane);

    // Distant Barak Valley / Cachar perimeter hill silhouettes (prevents floating-plate void look!)
    const hillRingRadius = 290;
    const hillSegs = 28;
    const rng = seededRng(3311);
    for (let i = 0; i < hillSegs; i++) {
      const ang = (i / hillSegs) * Math.PI * 2;
      const hx = Math.cos(ang) * (hillRingRadius + rng() * 40);
      const hz = Math.sin(ang) * (hillRingRadius + rng() * 40);
      const hRad = 45 + rng() * 45;
      const hHeight = 14 + rng() * 22;
      const hill = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(hRad, hHeight, 7)),
        mats.distantHills,
      );
      hill.scale.set(1.5, 1, 0.9);
      hill.position.set(hx, hHeight * 0.42, hz);
      hill.rotation.y = rng() * Math.PI;
      ctxGroup.add(hill);
    }

    registerBim(ctxGroup, {
      id: 'SCL-LND-005',
      name: 'Barak Valley Site Ground & Horizon Topography',
      category: 'Landscape',
      ifcClass: 'IfcSite',
      family: 'Site Topography',
      typeName: '760m × 760m Valley Ground Plane & Horizon Ridges',
      level: 'Level 0 · Site (+0.00m)',
      layer: 'context',
      system: 'Regional Context',
      material: 'Compacted Turf Terrain & Horizon Silhouette Massing',
      materialGroup: 'landscape',
      quantityCount: hillSegs + 2,
      quantityUnit: 'elements',
      quantityLabel: 'Site Extent',
      quantityValue: '760 m × 760 m Context',
      properties: [{ label: 'Topography', value: 'Illustrative Barak Valley Horizon' }],
      notes: 'Surrounding ground plane and distant Cachar hill silhouettes anchoring the station model.',
    });

    layers.context.add(ctxGroup);
  }

  // =========================================================================
  // LIVE CALCULATED BIM / PARAMETRIC QUANTITY TAKEOFF METRICS
  // =========================================================================
  const buildingFootprintM2 = Math.round(L * W + 2 * 14 * Math.min(18, W * 0.62));
  const grossFloorAreaM2 = Math.round(buildingFootprintM2 + L * 0.72 * W * 0.44);
  const structuralSpanM = Number((W * 0.88).toFixed(1));
  const coveredPlatformAreaM2 = Math.round(params.platformCount * shelterLen * shelterW);
  const overhangAreaM2 = Math.round(Math.max(0, roofLen * roofWid - L * W));
  const targetRainMetric = Math.round(32 + params.landscapeDensity * 68);
  const targetPalmsMetric = Math.round(22 + params.landscapeDensity * 52);
  const rainGardenArea = 2 * Math.max(10, L * 0.28 - 10) * 5.2 + 2 * 2.6 * (W + 46);
  const landscapeAreaM2 = Math.round(
    targetRainMetric * 42 + targetPalmsMetric * 12.5 + rainGardenArea,
  );
  const landscapeCoveragePercent = Number(
    Math.min(100, (landscapeAreaM2 / 40320) * 100).toFixed(1),
  );

  const estimatedSteelTonnes = Math.round(
    totalSteelMemberLength * (concept === 'B' ? 0.065 : 0.145) +
      params.platformCount * (18 + canopyCovRatio * 14),
  );
  const estimatedConcreteM3 = Math.round(
    L * W * 0.55 +
      params.platformCount * platformLen * params.platformWidth * 0.38 +
      (concept === 'B' ? roofSurfaceAreaM2 * 0.52 : 340),
  );
  // Silchar monsoon baseline: ~3,180 mm/yr, peak day ~95 mm/day (illustrative conceptual hydrology)
  const annualHarvestML = Number(((roofSurfaceAreaM2 * 3.18 * 0.8) / 1000).toFixed(2));
  const monsoonCatchmentKLD = Math.round(roofSurfaceAreaM2 * 0.095 * 0.8);

  const metrics: StationMetrics = {
    grossFloorAreaM2,
    buildingFootprintM2,
    roofSurfaceAreaM2: Math.round(roofSurfaceAreaM2),
    facadeSurfaceAreaM2: Math.round(facadeSurfaceAreaM2),
    structuralBays: numBays,
    columnCount,
    structuralSpanM,
    coveredPlatformAreaM2,
    landscapeCoveragePercent,
    landscapeAreaM2,
    overhangAreaM2,
    estimatedSteelTonnes,
    estimatedConcreteM3,
    glazingAreaM2: Math.round(glazingAreaM2),
    platformTotalLengthM: Math.round(params.platformCount * platformLen),
    monsoonCatchmentKLD,
    annualHarvestML,
    treeCount,
  };

  return {
    root,
    layers,
    explodeGroups: {
      roof: layers.roof,
      structure: layers.structure,
      fob: layers.fob,
      facade: layers.facade,
      interior: layers.interior,
      retail: layers.retail,
    },
    bimRegistry,
    metrics,
    bounds: {
      stationLength: L,
      stationWidth: W,
      buildingHeight: H,
      trackSpanZ,
      plazaMaxZ,
      platformCentersZ,
      fobElevation,
    },
    roofHeightAt,
    dispose: () => {
      disposables.forEach((g) => g.dispose());
    },
  };
}
