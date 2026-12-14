import * as THREE from 'three';

export interface ComputedGeometryMetrics {
  dimensionsMeters: { length: number; width: number; height: number };
  dimensionsText: string;
  surfaceAreaM2: number;
  volumeM3: number;
  coordinates: { x: number; y: number; z: number };
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
const _cross = new THREE.Vector3();
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _instMat = new THREE.Matrix4();
const _worldMat = new THREE.Matrix4();

function measureSingleGeometry(
  geometry: THREE.BufferGeometry,
  worldMat: THREE.Matrix4,
): { area: number; signedVolume: number } {
  const pos = geometry.getAttribute('position');
  if (!pos || pos.count < 3) return { area: 0, signedVolume: 0 };

  const idx = geometry.getIndex();
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  let area = 0;
  let signedVol = 0;

  for (let i = 0; i < triCount; i++) {
    const i0 = idx ? idx.getX(i * 3) : i * 3;
    const i1 = idx ? idx.getX(i * 3 + 1) : i * 3 + 1;
    const i2 = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;

    _a.fromBufferAttribute(pos, i0).applyMatrix4(worldMat);
    _b.fromBufferAttribute(pos, i1).applyMatrix4(worldMat);
    _c.fromBufferAttribute(pos, i2).applyMatrix4(worldMat);

    _ab.subVectors(_b, _a);
    _ac.subVectors(_c, _a);
    _cross.crossVectors(_ab, _ac);
    area += 0.5 * _cross.length();

    // Signed tetrahedron volume (invariant to translation when summed over closed mesh)
    _v0.copy(_a);
    _v1.copy(_b);
    _v2.copy(_c);
    signedVol += _v0.dot(_cross.crossVectors(_v1, _v2)) / 6;
  }

  return { area, signedVolume: Math.abs(signedVol) };
}

/**
 * Computes real metric dimensions, surface area (m²), solid volume (m³),
 * and world centroid directly from Three.js Mesh / InstancedMesh geometry.
 * If `targetBimId` is provided, InstancedMeshes filter to only instances mapped to that ID.
 */
export function computeObjectGeometryMetrics(
  rootObj: THREE.Object3D,
  options?: {
    targetBimId?: string;
    thicknessHintM?: number;
    singleSideAreaFactor?: number;
  },
): ComputedGeometryMetrics {
  rootObj.updateWorldMatrix(true, true);

  const bbox = new THREE.Box3();
  const tempBox = new THREE.Box3();
  const geomLocalBox = new THREE.Box3();
  let totalArea = 0;
  let totalVolume = 0;
  const thicknessHint = options?.thicknessHintM ?? 0.25;
  const targetBimId = options?.targetBimId;

  rootObj.traverse((child) => {
    const inst = child as THREE.InstancedMesh;
    const mesh = child as THREE.Mesh;

    if (inst.isInstancedMesh && inst.geometry) {
      const instanceBimIds = inst.userData.instanceBimIds as string[] | undefined;
      if (!inst.geometry.boundingBox) inst.geometry.computeBoundingBox();
      if (inst.geometry.boundingBox) {
        geomLocalBox.copy(inst.geometry.boundingBox);
      } else {
        geomLocalBox.makeEmpty();
      }

      const identityMetrics = measureSingleGeometry(inst.geometry, inst.matrixWorld);
      const count = inst.count;
      let matchingCount = 0;

      for (let i = 0; i < count; i++) {
        if (targetBimId && instanceBimIds && instanceBimIds[i] !== targetBimId) {
          continue;
        }
        inst.getMatrixAt(i, _instMat);
        // Check zero-scale hidden instances
        const sx = Math.hypot(_instMat.elements[0], _instMat.elements[1], _instMat.elements[2]);
        const sy = Math.hypot(_instMat.elements[4], _instMat.elements[5], _instMat.elements[6]);
        const sz = Math.hypot(_instMat.elements[8], _instMat.elements[9], _instMat.elements[10]);
        if (sx < 1e-5 || sy < 1e-5 || sz < 1e-5) continue;

        _worldMat.multiplyMatrices(inst.matrixWorld, _instMat);
        if (!geomLocalBox.isEmpty()) {
          tempBox.copy(geomLocalBox).applyMatrix4(_worldMat);
          bbox.union(tempBox);
        }

        // Exact scaled surface & volume from instance matrix when count <= 80, else fast scale product
        if (count <= 80) {
          const m = measureSingleGeometry(inst.geometry, _worldMat);
          totalArea += m.area;
          totalVolume += m.signedVolume > 1e-4 ? m.signedVolume : m.area * thicknessHint;
        } else {
          matchingCount++;
          const avgAreaScale = (sx * sy + sy * sz + sx * sz) / 3;
          const volScale = sx * sy * sz;
          totalArea += identityMetrics.area * avgAreaScale;
          totalVolume +=
            identityMetrics.signedVolume > 1e-4
              ? identityMetrics.signedVolume * volScale
              : identityMetrics.area * avgAreaScale * thicknessHint;
        }
      }
      void matchingCount;
    } else if (mesh.isMesh && mesh.geometry) {
      if (targetBimId && mesh.userData.bimId && mesh.userData.bimId !== targetBimId) {
        return;
      }
      const m = measureSingleGeometry(mesh.geometry, mesh.matrixWorld);
      totalArea += m.area;
      totalVolume += m.signedVolume > 1e-4 ? m.signedVolume : m.area * thicknessHint;

      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        tempBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        bbox.union(tempBox);
      }
    }
  });

  if (bbox.isEmpty()) {
    return {
      dimensionsMeters: { length: 0, width: 0, height: 0 },
      dimensionsText: '0.0 m × 0.0 m × 0.0 m',
      surfaceAreaM2: 0,
      volumeM3: 0,
      coordinates: { x: 0, y: 0, z: 0 },
      bboxMin: [0, 0, 0],
      bboxMax: [0, 0, 0],
    };
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bbox.getSize(size);
  bbox.getCenter(center);

  const length = Number(size.x.toFixed(2));
  const width = Number(size.z.toFixed(2));
  const height = Number(size.y.toFixed(2));

  const areaScale = options?.singleSideAreaFactor ?? 1;

  return {
    dimensionsMeters: { length, width, height },
    dimensionsText: `${length.toFixed(1)} m × ${width.toFixed(1)} m × ${height.toFixed(1)} m`,
    surfaceAreaM2: Number((totalArea * areaScale).toFixed(2)),
    volumeM3: Number(totalVolume.toFixed(2)),
    coordinates: {
      x: Number(center.x.toFixed(2)),
      y: Number(center.y.toFixed(2)),
      z: Number(center.z.toFixed(2)),
    },
    bboxMin: [Number(bbox.min.x.toFixed(2)), Number(bbox.min.y.toFixed(2)), Number(bbox.min.z.toFixed(2))],
    bboxMax: [Number(bbox.max.x.toFixed(2)), Number(bbox.max.y.toFixed(2)), Number(bbox.max.z.toFixed(2))],
  };
}
