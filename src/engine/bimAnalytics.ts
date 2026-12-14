import * as THREE from 'three';
import {
  BIM_CATEGORIES,
  BIM_QTO_DISCLAIMER,
  type BimCategory,
  type BimQaIssue,
  type BimQaReport,
  type QtoRatesInr,
  type QtoReport,
  type QtoScheduleItem,
} from '../types/bim';
import type { BimMetadata, ParametricConfig, StationMetrics } from '../types/station';
import type { BuiltStationModel } from './stationBuilder';

export function computeQuantityTakeoff(
  bimList: BimMetadata[],
  params: ParametricConfig,
  metrics: StationMetrics | null,
  rates: QtoRatesInr,
): QtoReport {
  const categoryCounts = BIM_CATEGORIES.reduce(
    (acc, cat) => {
      acc[cat] = 0;
      return acc;
    },
    {} as Record<BimCategory, number>,
  );

  let concreteVolumeM3 = 0;
  let steelVolumeM3 = 0;
  let floorAreaM2 = 0;
  let roofAreaM2 = 0;
  let glazingAreaM2 = 0;
  let platformAreaM2 = 0;
  let trackLengthM = 0;
  let landscapeObjAreaM2 = 0;
  let elementCountTotal = 0;

  for (const item of bimList) {
    categoryCounts[item.category] = (categoryCounts[item.category] ?? 0) + item.quantityCount;
    elementCountTotal += item.quantityCount;

    if (item.materialGroup === 'concrete') {
      concreteVolumeM3 += item.volumeM3;
    } else if (item.materialGroup === 'steel') {
      steelVolumeM3 += item.volumeM3;
    }

    if (item.category === 'Floors') {
      // Single-side plan area derived from length * width bounding or top face proxy
      floorAreaM2 += item.dimensionsMeters.length * item.dimensionsMeters.width;
    } else if (item.category === 'Roofs') {
      roofAreaM2 += item.surfaceAreaM2;
    } else if (item.category === 'Windows' || item.category === 'Doors') {
      glazingAreaM2 += item.surfaceAreaM2;
    } else if (item.category === 'Platforms') {
      platformAreaM2 += item.dimensionsMeters.length * item.dimensionsMeters.width;
    } else if (item.category === 'Railway tracks' && item.id.startsWith('SCL-TRK-0')) {
      trackLengthM += item.dimensionsMeters.length;
    } else if (item.category === 'Landscape' && item.id !== 'SCL-LND-005') {
      landscapeObjAreaM2 += item.surfaceAreaM2;
    }
  }

  // Hollow-section / flanged steel proxy (~14% solid fill factor of modeled cylinder/box envelopes * 7.85 t/m³)
  const structuralSteelTonnes = Number((steelVolumeM3 * 0.145 * 7.85).toFixed(1));
  const concreteM3Final = Math.round(concreteVolumeM3);
  const floorAreaFinal = Math.round(floorAreaM2);
  // Roof geometries have top+soffit where modeled as shells; divide double-sided shell area cleanly if needed
  const roofAreaFinal = Math.round(roofAreaM2 > 0 ? roofAreaM2 : metrics?.roofSurfaceAreaM2 ?? 0);
  const glazingAreaFinal = Math.round(
    glazingAreaM2 > 0 ? glazingAreaM2 : metrics?.glazingAreaM2 ?? 0,
  );
  const platformAreaFinal = Math.round(
    platformAreaM2 > 0
      ? platformAreaM2
      : params.platformCount * params.platformLength * params.platformWidth,
  );
  const trackLenFinal = Math.round(trackLengthM);
  const landscapeAreaFinal = Math.round(
    Math.max(metrics?.landscapeAreaM2 ?? 0, landscapeObjAreaM2),
  );

  const items: QtoScheduleItem[] = [
    {
      id: 'QTO-CONC',
      label: 'Structural Concrete (Slabs, Plinths, Piers, Platforms)',
      categoryScope: 'Floors · Platforms · Columns · Circulation',
      quantity: concreteM3Final,
      unit: 'm³',
      rateKey: 'concretePerM3',
      unitRateInr: rates.concretePerM3,
      estimatedCostInr: Math.round(concreteM3Final * rates.concretePerM3),
      derivationNote: 'Summed from closed RCC solid mesh volumes across concrete BIM objects.',
    },
    {
      id: 'QTO-STL',
      label: 'Structural Steelwork (Trusses, Y-Cols, Purlins, FOB)',
      categoryScope: 'Trusses · Columns · Beams',
      quantity: structuralSteelTonnes,
      unit: 't',
      rateKey: 'steelPerTonne',
      unitRateInr: rates.steelPerTonne,
      estimatedCostInr: Math.round(structuralSteelTonnes * rates.steelPerTonne),
      derivationNote: `${steelVolumeM3.toFixed(1)} m³ modeled steel envelope × 0.145 hollow factor × 7.85 t/m³.`,
    },
    {
      id: 'QTO-FLR',
      label: 'Floor Slabs, Mezzanine & Civic Plaza Paving',
      categoryScope: 'Floors',
      quantity: floorAreaFinal,
      unit: 'm²',
      rateKey: 'floorPerM2',
      unitRateInr: rates.floorPerM2,
      estimatedCostInr: Math.round(floorAreaFinal * rates.floorPerM2),
      derivationNote: 'Plan footprint sum of Concourse, Mezzanine, Retail & Forecourt floor slabs.',
    },
    {
      id: 'QTO-ROF',
      label: 'Roof Shells, Platform Canopies & FOB Roofing',
      categoryScope: 'Roofs',
      quantity: roofAreaFinal,
      unit: 'm²',
      rateKey: 'roofPerM2',
      unitRateInr: rates.roofPerM2,
      estimatedCostInr: Math.round(roofAreaFinal * rates.roofPerM2),
      derivationNote: 'Triangulated surface area from parametric shell, platform canopies, and retail roofs.',
    },
    {
      id: 'QTO-GLZ',
      label: 'Curtain Wall Glazing, Skylights & Portal Doors',
      categoryScope: 'Windows · Doors',
      quantity: glazingAreaFinal,
      unit: 'm²',
      rateKey: 'glazingPerM2',
      unitRateInr: rates.glazingPerM2,
      estimatedCostInr: Math.round(glazingAreaFinal * rates.glazingPerM2),
      derivationNote: 'Measured directly from glazed panel, clerestory skylight, FOB & door surface meshes.',
    },
    {
      id: 'QTO-PLT',
      label: 'High-Level Passenger Platform Decks & Tactile Coping',
      categoryScope: 'Platforms',
      quantity: platformAreaFinal,
      unit: 'm²',
      rateKey: 'platformPerM2',
      unitRateInr: rates.platformPerM2,
      estimatedCostInr: Math.round(platformAreaFinal * rates.platformPerM2),
      derivationNote: `${params.platformCount} platforms × ${params.platformLength} m × ${params.platformWidth} m.`,
    },
    {
      id: 'QTO-TRK',
      label: 'Broad-Gauge Track Ballast & Twin Rail Corridors',
      categoryScope: 'Railway tracks',
      quantity: trackLenFinal,
      unit: 'm',
      rateKey: 'trackPerMeter',
      unitRateInr: rates.trackPerMeter,
      estimatedCostInr: Math.round(trackLenFinal * rates.trackPerMeter),
      derivationNote: 'Linear corridor length across inter-platform double lines and bypass loop.',
    },
    {
      id: 'QTO-LND',
      label: 'Tropical Landscape, Bio-Retention Courts & Bioswales',
      categoryScope: 'Landscape',
      quantity: landscapeAreaFinal,
      unit: 'm²',
      rateKey: 'landscapePerM2',
      unitRateInr: rates.landscapePerM2,
      estimatedCostInr: Math.round(landscapeAreaFinal * rates.landscapePerM2),
      derivationNote: 'Composite canopy influence zones, water courts, and monsoon bioswale channels.',
    },
    {
      id: 'QTO-CNT',
      label: 'Classified Architectural & Circulation Units',
      categoryScope: 'All 12 BIM Categories',
      quantity: elementCountTotal,
      unit: 'units',
      rateKey: null,
      unitRateInr: null,
      estimatedCostInr: 0,
      derivationNote: `${bimList.length} parent BIM assemblies totaling ${elementCountTotal} modeled components.`,
    },
  ];

  const totalEstimatedCostInr = items.reduce((s, it) => s + it.estimatedCostInr, 0);

  return {
    items,
    concreteVolumeM3: concreteM3Final,
    structuralSteelTonnes,
    structuralSteelVolumeM3: Number(steelVolumeM3.toFixed(1)),
    floorAreaM2: floorAreaFinal,
    roofAreaM2: roofAreaFinal,
    glazingAreaM2: glazingAreaFinal,
    landscapeAreaM2: landscapeAreaFinal,
    elementCountTotal,
    categoryCounts,
    totalEstimatedCostInr,
    disclaimer: BIM_QTO_DISCLAIMER,
  };
}

/**
 * Collects tight world leaf Box3s for a BIM entry (one per Mesh or per matching InstancedMesh instance),
 * plus an overall summary Box3 for fast broadphase rejection.
 */
function collectBimLeafBoxes(entry: { meta: BimMetadata; object: THREE.Object3D }): {
  summaryBox: THREE.Box3;
  leafBoxes: THREE.Box3[];
} {
  const summaryBox = new THREE.Box3();
  const leafBoxes: THREE.Box3[] = [];
  const lBox = new THREE.Box3();
  const instMat = new THREE.Matrix4();
  const worldMat = new THREE.Matrix4();
  const targetId = entry.meta.id;

  entry.object.updateWorldMatrix(true, true);
  entry.object.traverse((child) => {
    const inst = child as THREE.InstancedMesh;
    const mesh = child as THREE.Mesh;
    if (inst.isInstancedMesh && inst.geometry) {
      if (!inst.geometry.boundingBox) inst.geometry.computeBoundingBox();
      if (!inst.geometry.boundingBox) return;
      lBox.copy(inst.geometry.boundingBox);
      const ids = inst.userData.instanceBimIds as string[] | undefined;

      // For very large uniform arrays (e.g. >120 sleepers/trees), keep broad bounding clusters capped
      let collectedForThisInst = 0;
      for (let i = 0; i < inst.count; i++) {
        if (ids && ids[i] !== targetId) continue;
        inst.getMatrixAt(i, instMat);
        const sx = Math.hypot(instMat.elements[0], instMat.elements[1], instMat.elements[2]);
        if (sx < 1e-5) continue;
        worldMat.multiplyMatrices(inst.matrixWorld, _instMatSafe(instMat));
        const b = lBox.clone().applyMatrix4(worldMat);
        summaryBox.union(b);
        if (collectedForThisInst < 120) {
          leafBoxes.push(b);
          collectedForThisInst++;
        }
      }
    } else if (mesh.isMesh && mesh.geometry) {
      if (mesh.userData.bimId && mesh.userData.bimId !== targetId) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (!mesh.geometry.boundingBox) return;
      const b = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      summaryBox.union(b);
      leafBoxes.push(b);
    }
  });

  return { summaryBox, leafBoxes };
}

function _instMatSafe(m: THREE.Matrix4): THREE.Matrix4 {
  return m;
}

// Pairs of categories where physical bounding-box contact is expected/intentional (hosting or contiguous architectural joints)
function isAllowedTouchPair(a: BimMetadata, b: BimMetadata): boolean {
  const pair = [a.category, b.category].sort().join('|');
  if (a.category === b.category) return true;
  if (
    pair === 'Beams|Roofs' ||
    pair === 'Roofs|Structural trusses' ||
    pair === 'Roofs|Walls' ||
    pair === 'Roofs|Windows' ||
    pair === 'Beams|Structural trusses' ||
    pair === 'Columns|Floors' ||
    pair === 'Columns|Roofs' ||
    pair === 'Columns|Structural trusses' ||
    pair === 'Columns|Walls' ||
    pair === 'Columns|Windows' ||
    pair === 'Floors|Walls' ||
    pair === 'Doors|Walls' ||
    pair === 'Walls|Windows' ||
    pair === 'Doors|Floors' ||
    pair === 'Floors|Windows' ||
    pair === 'Columns|Platforms' ||
    pair === 'Beams|Platforms' ||
    pair === 'Platforms|Roofs' ||
    pair === 'Circulation elements|Platforms' ||
    pair === 'Circulation elements|Floors' ||
    pair === 'Circulation elements|Roofs' ||
    pair === 'Circulation elements|Structural trusses' ||
    pair === 'Circulation elements|Windows' ||
    pair === 'Floors|Roofs' ||
    pair === 'Beams|Columns' ||
    pair === 'Beams|Walls' ||
    pair === 'Beams|Windows' ||
    pair === 'Floors|Landscape' ||
    pair === 'Landscape|Railway tracks' ||
    pair === 'Circulation elements|Landscape' ||
    pair === 'Beams|Railway tracks' ||
    pair === 'Columns|Railway tracks'
  ) {
    return true;
  }
  return false;
}

export function runBimQaQc(model: BuiltStationModel | null, bimList: BimMetadata[]): BimQaReport {
  const issues: BimQaIssue[] = [];
  const validCategories = new Set<string>(BIM_CATEGORIES);

  // 1. Duplicate IDs check
  const seenIds = new Set<string>();
  const dupIds: string[] = [];
  for (const item of bimList) {
    if (seenIds.has(item.id)) {
      dupIds.push(item.id);
    }
    seenIds.add(item.id);
  }
  issues.push({
    id: 'qa-dup-id',
    checkType: 'duplicate_id',
    title: 'Unique Persistent Element IDs',
    severity: dupIds.length > 0 ? 'error' : 'pass',
    detail:
      dupIds.length > 0
        ? `Duplicate IDs detected: ${dupIds.join(', ')}`
        : `All ${bimList.length} BIM assemblies carry unique persistent identifiers.`,
    affectedIds: dupIds,
    focusId: dupIds[0],
  });

  // 2. Missing Metadata check
  const missingMetaIds: string[] = [];
  for (const item of bimList) {
    if (
      !item.id ||
      !item.name ||
      !item.category ||
      !validCategories.has(item.category) ||
      !item.ifcClass ||
      !item.family ||
      !item.typeName ||
      !item.level ||
      !item.material ||
      !Number.isFinite(item.coordinates.x) ||
      !Number.isFinite(item.coordinates.y) ||
      !Number.isFinite(item.coordinates.z)
    ) {
      missingMetaIds.push(item.id || '(unnamed)');
    }
  }
  issues.push({
    id: 'qa-missing-meta',
    checkType: 'missing_metadata',
    title: 'Structured Metadata Completeness',
    severity: missingMetaIds.length > 0 ? 'error' : 'pass',
    detail:
      missingMetaIds.length > 0
        ? `${missingMetaIds.length} elements missing category, family, level, or spatial coords.`
        : '100% of elements populate ID, Category, Family/Type, Level, Material, and Coordinates.',
    affectedIds: missingMetaIds,
    focusId: missingMetaIds[0],
  });

  // 3. Invalid Dimensions check
  const invalidDimIds: string[] = [];
  for (const item of bimList) {
    const d = item.dimensionsMeters;
    if (
      !Number.isFinite(d.length) ||
      !Number.isFinite(d.width) ||
      !Number.isFinite(d.height) ||
      d.length <= 0.01 ||
      d.width <= 0.01 ||
      d.height <= 0.01 ||
      !Number.isFinite(item.surfaceAreaM2) ||
      item.surfaceAreaM2 <= 0
    ) {
      invalidDimIds.push(item.id);
    }
  }
  issues.push({
    id: 'qa-invalid-dims',
    checkType: 'invalid_dimensions',
    title: 'Positive Geometric Dimensions & Area',
    severity: invalidDimIds.length > 0 ? 'warning' : 'pass',
    detail:
      invalidDimIds.length > 0
        ? `${invalidDimIds.length} element(s) report zero or degenerate bounding dimensions: ${invalidDimIds.slice(0, 4).join(', ')}`
        : 'All registered elements have valid positive 3D bounding dimensions and surface area.',
    affectedIds: invalidDimIds,
    focusId: invalidDimIds[0],
  });

  // 4. Missing Material Assignments & 5. Unclassified Meshes
  let totalSceneMeshes = 0;
  const missingMatIds = new Set<string>();
  const unclassifiedMeshNames: string[] = [];

  if (model) {
    model.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      const inst = obj as THREE.InstancedMesh;
      if (!mesh.isMesh && !inst.isInstancedMesh) return;
      totalSceneMeshes++;

      const hasMat = Array.isArray(mesh.material)
        ? mesh.material.length > 0 && mesh.material.every(Boolean)
        : Boolean(mesh.material);

      const bid = (obj.userData.bimId as string | undefined) ?? undefined;
      const instIds = obj.userData.instanceBimIds as string[] | undefined;

      if (!hasMat && bid) {
        missingMatIds.add(bid);
      }

      if (inst.isInstancedMesh && instIds && instIds.length > 0) {
        const allValid = instIds.every((id) => model.bimRegistry.has(id));
        if (!allValid) {
          unclassifiedMeshNames.push(obj.name || 'InstancedMesh');
        }
      } else if (!bid || !model.bimRegistry.has(bid)) {
        unclassifiedMeshNames.push(obj.name || 'UnnamedMesh');
      }
    });
  }

  for (const item of bimList) {
    if (!item.material || item.material.trim().length < 3) {
      missingMatIds.add(item.id);
    }
  }

  issues.push({
    id: 'qa-missing-mat',
    checkType: 'missing_material',
    title: 'PBR & BIM Material Assignment',
    severity: missingMatIds.size > 0 ? 'error' : 'pass',
    detail:
      missingMatIds.size > 0
        ? `${missingMatIds.size} element(s) lack a valid material specification.`
        : `All ${totalSceneMeshes} scene meshes and ${bimList.length} BIM objects have assigned materials.`,
    affectedIds: Array.from(missingMatIds),
  });

  issues.push({
    id: 'qa-unclassified',
    checkType: 'unclassified_elements',
    title: 'Zero Unclassified Scene Meshes',
    severity: unclassifiedMeshNames.length > 0 ? 'error' : 'pass',
    detail:
      unclassifiedMeshNames.length > 0
        ? `${unclassifiedMeshNames.length} unclassified mesh(es) found: ${unclassifiedMeshNames.slice(0, 4).join(', ')}`
        : `All ${totalSceneMeshes} WebGL meshes resolve cleanly to one of the 12 BIM categories.`,
    affectedIds: unclassifiedMeshNames,
  });

  // 6. Potential Geometric Clashes (Leaf-mesh AABB overlap with 0.22m clearance tolerance)
  const clashPairs: Array<{ a: BimMetadata; b: BimMetadata; overlapVolM3: number }> = [];
  if (model) {
    const candidates: Array<{
      meta: BimMetadata;
      summaryBox: THREE.Box3;
      leafBoxes: THREE.Box3[];
    }> = [];

    for (const entry of model.bimRegistry.values()) {
      if (entry.meta.id === 'SCL-LND-005') continue; // Outer ground terrain plane
      const { summaryBox, leafBoxes } = collectBimLeafBoxes(entry);
      if (summaryBox.isEmpty() || leafBoxes.length === 0) continue;
      const shrunkLeaves = leafBoxes
        .map((b) => b.clone().expandByScalar(-0.22))
        .filter((b) => !b.isEmpty());
      if (shrunkLeaves.length === 0) continue;
      candidates.push({
        meta: entry.meta,
        summaryBox: summaryBox.clone().expandByScalar(-0.22),
        leafBoxes: shrunkLeaves,
      });
    }

    const inter = new THREE.Box3();
    const size = new THREE.Vector3();
    for (let i = 0; i < candidates.length; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        const cA = candidates[i];
        const cB = candidates[j];
        if (isAllowedTouchPair(cA.meta, cB.meta)) continue;
        if (!cA.summaryBox.intersectsBox(cB.summaryBox)) continue;

        let maxPairOverlap = 0;
        for (const lA of cA.leafBoxes) {
          for (const lB of cB.leafBoxes) {
            if (!lA.intersectsBox(lB)) continue;
            inter.copy(lA).intersect(lB);
            inter.getSize(size);
            const vol = size.x * size.y * size.z;
            if (vol > 0.35 && Math.min(size.x, size.y, size.z) > 0.25) {
              maxPairOverlap = Math.max(maxPairOverlap, vol);
            }
          }
        }
        if (maxPairOverlap > 0) {
          clashPairs.push({ a: cA.meta, b: cB.meta, overlapVolM3: maxPairOverlap });
        }
      }
    }
  }

  if (clashPairs.length === 0) {
    issues.push({
      id: 'qa-clashes-none',
      checkType: 'geometric_clash',
      title: '3D Geometric Clash Check (AABB)',
      severity: 'pass',
      detail:
        '0 hard cross-discipline spatial overlaps detected beyond 0.22 m joint clearance tolerance.',
      affectedIds: [],
    });
  } else {
    clashPairs.slice(0, 8).forEach((cp, idx) => {
      issues.push({
        id: `qa-clash-${idx}`,
        checkType: 'geometric_clash',
        title: `Potential Clash: ${cp.a.id} × ${cp.b.id}`,
        severity: 'warning',
        detail: `${cp.a.category} overlaps ${cp.b.category} (~${cp.overlapVolM3.toFixed(1)} m³ bounding intersection). Click to inspect in 3D.`,
        affectedIds: [cp.a.id, cp.b.id],
        focusId: cp.a.id,
      });
    });
  }

  const passCount = issues.filter((i) => i.severity === 'pass').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const errorCount = issues.filter((i) => i.severity === 'error').length;

  return {
    timestampIso: new Date().toISOString(),
    totalElementsChecked: bimList.length,
    totalSceneMeshesChecked: totalSceneMeshes,
    passCount,
    warningCount,
    errorCount,
    clashPairsCount: clashPairs.length,
    unclassifiedMeshesCount: unclassifiedMeshNames.length,
    issues,
  };
}
