import * as THREE from 'three';
import type {
  MasterPlanConfig,
  SitePoint2D,
} from '../types/masterPlan';
import {
  computeSetbackPolygon,
  computeSiteMetrics,
} from '../types/masterPlan';
import type { BuiltStationModel } from './stationBuilder';

export interface BuiltSiteMasterPlan {
  existingGroup: THREE.Group;
  boundariesGroup: THREE.Group;
  proposedContextGroup: THREE.Group;
  underlayGroup: THREE.Group;
  updateConfig: (config: MasterPlanConfig, model: BuiltStationModel) => void;
  dispose: () => void;
}

function disposeGroupChildren(group: THREE.Group): void {
  const toDisposeGeo = new Set<THREE.BufferGeometry>();
  const toDisposeMat = new Set<THREE.Material>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) toDisposeGeo.add(mesh.geometry);
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => toDisposeMat.add(m));
      } else {
        toDisposeMat.add(mesh.material);
      }
    }
  });
  toDisposeGeo.forEach((g) => g.dispose());
  toDisposeMat.forEach((m) => m.dispose());
  group.clear();
}

export function buildSiteMasterPlan(
  onUnderlayReady: () => void,
): BuiltSiteMasterPlan {
  const existingGroup = new THREE.Group();
  existingGroup.name = 'MasterPlan_Existing_Context';

  const boundariesGroup = new THREE.Group();
  boundariesGroup.name = 'MasterPlan_Boundaries_Setbacks';

  const proposedContextGroup = new THREE.Group();
  proposedContextGroup.name = 'MasterPlan_Proposed_Context';

  const underlayGroup = new THREE.Group();
  underlayGroup.name = 'MasterPlan_Reference_Underlay';

  // Cached underlay texture so sliders (opacity, scale, offset, rotation) don't reload the image
  let loadedDataUrl: string | null = null;
  let underlayTexture: THREE.Texture | null = null;
  let underlayMesh: THREE.Mesh | null = null;
  let underlayMat: THREE.MeshBasicMaterial | null = null;

  const ensureUnderlay = (config: MasterPlanConfig) => {
    const u = config.underlay;
    if (!u.imageDataUrl || !u.visible) {
      underlayGroup.visible = false;
      return;
    }

    underlayGroup.visible = true;

    const applyTransform = () => {
      if (!underlayMesh || !underlayMat) return;
      const aspect =
        u.naturalWidth > 0 && u.naturalHeight > 0
          ? u.naturalHeight / u.naturalWidth
          : 0.75;
      const wM = Math.max(20, u.widthMeters);
      const hM = wM * aspect;
      underlayMesh.scale.set(wM, hM, 1);
      underlayMesh.position.set(u.offsetX, 0.025, u.offsetZ);
      underlayMesh.rotation.set(-Math.PI * 0.5, 0, -THREE.MathUtils.degToRad(u.rotationDeg));
      underlayMat.opacity = u.opacity;
      underlayMat.needsUpdate = true;
    };

    if (loadedDataUrl !== u.imageDataUrl) {
      loadedDataUrl = u.imageDataUrl;
      if (underlayTexture) {
        underlayTexture.dispose();
        underlayTexture = null;
      }
      if (!underlayMesh) {
        const geo = new THREE.PlaneGeometry(1, 1);
        underlayMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: u.opacity,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        });
        underlayMesh = new THREE.Mesh(geo, underlayMat);
        underlayMesh.renderOrder = 1;
        underlayGroup.add(underlayMesh);
      }

      const img = new Image();
      img.onload = () => {
        if (loadedDataUrl !== u.imageDataUrl || !underlayMat) return;
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        underlayTexture = tex;
        underlayMat.map = tex;
        underlayMat.needsUpdate = true;
        applyTransform();
        onUnderlayReady();
      };
      img.src = u.imageDataUrl;
    } else {
      applyTransform();
    }
  };

  const buildClosedLoopLine = (
    pts: SitePoint2D[],
    y: number,
    color: number,
    dashed: boolean,
  ): THREE.Line => {
    const vectors = pts.map((p) => new THREE.Vector3(p.x, y, p.z));
    if (pts.length > 0) {
      vectors.push(new THREE.Vector3(pts[0].x, y, pts[0].z));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(vectors);
    const mat = dashed
      ? new THREE.LineDashedMaterial({
          color,
          dashSize: 3.5,
          gapSize: 2.0,
        })
      : new THREE.LineBasicMaterial({ color });
    const line = new THREE.Line(geo, mat);
    if (dashed) {
      line.computeLineDistances();
    }
    return line;
  };

  const updateConfig = (config: MasterPlanConfig, model: BuiltStationModel) => {
    const L = model.bounds.stationLength;
    const W = model.bounds.stationWidth;
    const trackSpanZ = model.bounds.trackSpanZ;
    const plazaMaxZ = model.bounds.plazaMaxZ;

    // -----------------------------------------------------------------------
    // 1. EXISTING CONTEXT LAYER (Illustrative Rail Alignment, Legacy Station, Approach Road & Urban Context)
    // -----------------------------------------------------------------------
    disposeGroupChildren(existingGroup);
    existingGroup.visible = config.layers.showExisting;

    if (config.layers.showExisting) {
      const railCenterZ = -W * 0.5 - trackSpanZ * 0.48 + config.alignment.railOffsetZ;
      const railYaw = -THREE.MathUtils.degToRad(config.alignment.railBearingDeg);

      const railCorrGroup = new THREE.Group();
      railCorrGroup.position.set(0, 0, railCenterZ);
      railCorrGroup.rotation.y = railYaw;

      // Illustrative Existing Railway Alignment Centerline (480m)
      const clPts = [new THREE.Vector3(-250, 0.38, 0), new THREE.Vector3(250, 0.38, 0)];
      const clGeo = new THREE.BufferGeometry().setFromPoints(clPts);
      const clMat = new THREE.LineDashedMaterial({
        color: 0x38bdf8,
        dashSize: 5,
        gapSize: 3,
      });
      const clLine = new THREE.Line(clGeo, clMat);
      clLine.computeLineDistances();
      railCorrGroup.add(clLine);

      // Existing Railway ROW Corridor Envelope (32m width)
      const rowHalfZ = Math.max(16, trackSpanZ * 0.52);
      for (const side of [-1, 1]) {
        const edgePts = [
          new THREE.Vector3(-250, 0.24, side * rowHalfZ),
          new THREE.Vector3(250, 0.24, side * rowHalfZ),
        ];
        const edgeLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(edgePts),
          new THREE.LineDashedMaterial({
            color: 0x64748b,
            dashSize: 3,
            gapSize: 2.5,
          }),
        );
        edgeLine.computeLineDistances();
        railCorrGroup.add(edgeLine);
      }

      // Illustrative Legacy Station Footprint Outline (pre-redevelopment reference)
      const legacyPts: SitePoint2D[] = [
        { x: -36, z: -W * 0.5 + 2 },
        { x: 36, z: -W * 0.5 + 2 },
        { x: 36, z: -W * 0.5 + 18 },
        { x: -36, z: -W * 0.5 + 18 },
      ];
      existingGroup.add(buildClosedLoopLine(legacyPts, 0.66, 0x94a3b8, true));

      const legacyFootprint = new THREE.Mesh(
        new THREE.PlaneGeometry(72, 16),
        new THREE.MeshBasicMaterial({
          color: 0x64748b,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      legacyFootprint.rotation.x = -Math.PI * 0.5;
      legacyFootprint.position.set(0, 0.64, -W * 0.5 + 10);
      existingGroup.add(legacyFootprint);
      existingGroup.add(railCorrGroup);

      // Illustrative Surrounding Urban Context Massing (South/East/West outside site parcel)
      const ctxBlockMat = new THREE.MeshStandardMaterial({
        color: 0x6c727c,
        roughness: 0.88,
        metalness: 0.05,
        transparent: true,
        opacity: 0.55,
      });
      const urbanBlocks: Array<{ x: number; z: number; w: number; d: number; h: number }> = [
        { x: -165, z: 32, w: 32, d: 22, h: 8.5 },
        { x: -168, z: 75, w: 28, d: 24, h: 10.5 },
        { x: -110, z: 132, w: 34, d: 20, h: 9.0 },
        { x: -55, z: 136, w: 28, d: 18, h: 7.5 },
        { x: 58, z: 135, w: 30, d: 20, h: 11.0 },
        { x: 115, z: 130, w: 34, d: 22, h: 8.0 },
        { x: 168, z: 72, w: 28, d: 24, h: 9.5 },
        { x: 165, z: 26, w: 30, d: 20, h: 7.2 },
      ];
      for (const b of urbanBlocks) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), ctxBlockMat);
        mesh.position.set(b.x, b.h * 0.5, b.z);
        mesh.receiveShadow = true;
        existingGroup.add(mesh);
      }
    }

    // -----------------------------------------------------------------------
    // 2. EDITABLE SITE BOUNDARY & BUILDING SETBACK ENVELOPE
    // -----------------------------------------------------------------------
    disposeGroupChildren(boundariesGroup);
    boundariesGroup.visible = config.layers.showBoundariesAndSetbacks;

    if (config.layers.showBoundariesAndSetbacks && config.siteBoundary.length >= 3) {
      const pts = config.siteBoundary;
      // Outer Site Boundary Line
      boundariesGroup.add(buildClosedLoopLine(pts, 0.35, 0xf59e0b, false));

      // Translucent Site Boundary Perimeter Curtain + Corner Survey Markers
      const markerGeo = new THREE.CylinderGeometry(0.65, 0.85, 2.2, 8);
      const markerMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: new THREE.Color(0xd97706),
        emissiveIntensity: 0.45,
        roughness: 0.35,
      });
      const curtainMat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.11,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];

        const marker = new THREE.Mesh(markerGeo, markerMat);
        marker.position.set(a.x, 1.1, a.z);
        boundariesGroup.add(marker);

        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        if (segLen > 0.2) {
          const wall = new THREE.Mesh(new THREE.PlaneGeometry(segLen, 1.35), curtainMat);
          wall.position.set((a.x + b.x) * 0.5, 0.68, (a.z + b.z) * 0.5);
          wall.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
          boundariesGroup.add(wall);
        }
      }

      // Computed Building Setback Envelope
      const setbackPoly = computeSetbackPolygon(pts, config.setbacks);
      if (setbackPoly.length >= 3) {
        const metrics = computeSiteMetrics(config, L, W);
        const sbColor = metrics.setbackCompliant ? 0x34d399 : 0xf43f5e;
        boundariesGroup.add(buildClosedLoopLine(setbackPoly, 0.32, sbColor, true));
      }
    }

    // -----------------------------------------------------------------------
    // 3. PROPOSED MASTER PLAN CONTEXT (Corrected Approach Road, Landscape Buffers, Entry/Exit Markers)
    // -----------------------------------------------------------------------
    disposeGroupChildren(proposedContextGroup);
    proposedContextGroup.visible = config.layers.showProposed;

    if (config.layers.showProposed) {
      // Dynamic Approach Road Corridor connecting city arterial network to station loop
      if (config.layers.showApproachRoads) {
        const roadLen = 130;
        const roadW = config.alignment.approachWidthM;
        const roadGroup = new THREE.Group();
        const startZ = plazaMaxZ - 2;
        roadGroup.position.set(config.alignment.approachOffsetX, 0.055, startZ);
        roadGroup.rotation.y = -THREE.MathUtils.degToRad(config.alignment.approachAngleDeg);

        const roadSurf = new THREE.Mesh(
          new THREE.BoxGeometry(roadW, 0.08, roadLen),
          new THREE.MeshStandardMaterial({
            color: 0x3a3d42,
            roughness: 0.88,
            metalness: 0.04,
          }),
        );
        roadSurf.position.set(0, 0, roadLen * 0.5);
        roadSurf.receiveShadow = true;
        roadGroup.add(roadSurf);

        // Road center dashed marking
        const centerLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, 0.06, 2),
            new THREE.Vector3(0, 0.06, roadLen - 2),
          ]),
          new THREE.LineDashedMaterial({ color: 0xe2e8f0, dashSize: 3.5, gapSize: 3.5 }),
        );
        centerLine.computeLineDistances();
        roadGroup.add(centerLine);

        // Pedestrian sidewalks flanking approach road
        const walkMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.8 });
        for (const sx of [-1, 1]) {
          const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, roadLen), walkMat);
          sidewalk.position.set(sx * (roadW * 0.5 + 1.3), 0.03, roadLen * 0.5);
          sidewalk.receiveShadow = true;
          roadGroup.add(sidewalk);
        }

        proposedContextGroup.add(roadGroup);
      }

      // Landscape Buffers (Vegetated green buffer strips along East, West, and North Rail Buffer)
      if (config.layers.showLandscapeBuffers) {
        const bufferMat = new THREE.MeshStandardMaterial({
          color: 0x3c633b,
          roughness: 0.92,
          metalness: 0.0,
        });

        // West & East perimeter landscape buffer strips
        for (const side of [-1, 1]) {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(10, 0.12, 130), bufferMat);
          strip.position.set(side * (L * 0.5 + 32), 0.06, 20);
          strip.receiveShadow = true;
          proposedContextGroup.add(strip);
        }

        // North Railway Acoustic / Green Buffer Strip
        const northStrip = new THREE.Mesh(new THREE.BoxGeometry(L + 84, 0.12, 11), bufferMat);
        northStrip.position.set(0, 0.06, -W * 0.5 - trackSpanZ - 9);
        northStrip.receiveShadow = true;
        proposedContextGroup.add(northStrip);
      }
    }

    // -----------------------------------------------------------------------
    // 4. SCALED REFERENCE UNDERLAY (Satellite / Site Plan)
    // -----------------------------------------------------------------------
    ensureUnderlay(config);
  };

  const dispose = () => {
    disposeGroupChildren(existingGroup);
    disposeGroupChildren(boundariesGroup);
    disposeGroupChildren(proposedContextGroup);
    disposeGroupChildren(underlayGroup);
    if (underlayTexture) {
      underlayTexture.dispose();
      underlayTexture = null;
    }
    if (underlayMat) {
      underlayMat.dispose();
      underlayMat = null;
    }
  };

  return {
    existingGroup,
    boundariesGroup,
    proposedContextGroup,
    underlayGroup,
    updateConfig,
    dispose,
  };
}
