import * as THREE from 'three';
import type { SustainabilityConfig } from '../types/station';
import type { BuiltStationModel } from './stationBuilder';

export interface FlowPathTrack {
  curve: THREE.CatmullRomCurve3;
  color: THREE.Color;
  speed: number;
  count: number;
}

export interface BuiltOverlays {
  circulationGroup: THREE.Group;
  sustainabilityGroup: THREE.Group;
  sectionFrameGroup: THREE.Group;
  sunPosition: THREE.Vector3;
  updateAnimation: (elapsedSec: number) => void;
  updateSun: (config: SustainabilityConfig) => THREE.Vector3;
  updateSectionFrame: (
    enabled: boolean,
    axis: 'x' | 'y' | 'z',
    coord: number,
  ) => void;
  dispose: () => void;
}

/**
 * Compute conceptual solar vector for Silchar, Assam (24.83°N, 92.78°E)
 */
export function computeSilcharSunPosition(
  config: SustainabilityConfig,
  radius = 120,
): THREE.Vector3 {
  const latRad = THREE.MathUtils.degToRad(24.83);
  const declDeg =
    config.season === 'monsoon' ? 21.5 : config.season === 'winter' ? -21.0 : 0.0;
  const declRad = THREE.MathUtils.degToRad(declDeg);
  const hourAngleRad = THREE.MathUtils.degToRad((config.solarHour - 12) * 15);

  const sinAlt =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  const alt = Math.asin(THREE.MathUtils.clamp(sinAlt, 0.06, 0.99));

  const cosAz =
    (Math.sin(declRad) - Math.sin(alt) * Math.sin(latRad)) /
    (Math.cos(alt) * Math.cos(latRad) + 1e-5);
  let az = Math.acos(THREE.MathUtils.clamp(cosAz, -1, 1));
  if (hourAngleRad > 0) {
    az = Math.PI * 2 - az;
  }

  // Coordinate mapping: +Z is South (City Plaza), -Z is North (Tracks), +X is East, -X is West
  const y = Math.sin(alt) * radius;
  const horiz = Math.cos(alt) * radius;
  const x = Math.sin(az) * horiz;
  const z = -Math.cos(az) * horiz;
  return new THREE.Vector3(x, Math.max(10, y), z);
}

export function buildStationOverlays(model: BuiltStationModel): BuiltOverlays {
  const disposablesGeo: THREE.BufferGeometry[] = [];
  const disposablesMat: THREE.Material[] = [];
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    disposablesGeo.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    disposablesMat.push(m);
    return m;
  };

  const { stationLength: L, stationWidth: W, platformCentersZ, fobElevation } = model.bounds;

  // =========================================================================
  // 1. CIRCULATION DIAGRAM OVERLAY (Animated 3D Flow Ribbons + Pulse Beads)
  // =========================================================================
  const circulationGroup = new THREE.Group();
  circulationGroup.name = 'Overlay_Circulation';
  circulationGroup.visible = false;

  const flowTracks: FlowPathTrack[] = [];

  // A. City Arrival Plaza -> Grand Entrance -> Central Concourse (Cyan)
  const arrivalCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-L * 0.22, 1.35, W * 0.5 + 30),
    new THREE.Vector3(-L * 0.12, 1.45, W * 0.5 + 16),
    new THREE.Vector3(-3.0, 1.55, W * 0.5 + 3),
    new THREE.Vector3(-2.5, 1.65, 1.5),
    new THREE.Vector3(-L * 0.2, 1.65, W * 0.12),
    new THREE.Vector3(-2.0, 1.65, -W * 0.18),
  ]);
  flowTracks.push({ curve: arrivalCurve, color: new THREE.Color(0x38bdf8), speed: 0.16, count: 14 });

  // B. Departure Plaza -> Concourse -> Mezzanine -> FOB -> Platforms (Emerald)
  const lastPz = platformCentersZ[platformCentersZ.length - 1];
  const fobCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(L * 0.22, 1.35, W * 0.5 + 28),
    new THREE.Vector3(4.5, 1.55, W * 0.5 + 5),
    new THREE.Vector3(1.5, 1.65, W * 0.08),
    new THREE.Vector3(0.5, fobElevation + 0.85, -W * 0.18),
    new THREE.Vector3(0.5, fobElevation + 0.85, (platformCentersZ[0] + lastPz) * 0.5),
    new THREE.Vector3(0.5, fobElevation + 0.85, lastPz),
    new THREE.Vector3(14, 1.85, lastPz),
    new THREE.Vector3(L * 0.34, 1.85, lastPz),
  ]);
  flowTracks.push({ curve: fobCurve, color: new THREE.Color(0x34d399), speed: 0.14, count: 18 });

  // C. Accessible Ramp & Platform 1/2 Transfer (Amber)
  const midPz = platformCentersZ[Math.min(1, platformCentersZ.length - 1)];
  const rampCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.2, fobElevation + 0.85, -W * 0.24),
    new THREE.Vector3(-1.2, fobElevation + 0.85, midPz),
    new THREE.Vector3(-12, (fobElevation + 1.8) * 0.5, midPz),
    new THREE.Vector3(-25, 1.85, midPz),
    new THREE.Vector3(-L * 0.38, 1.85, midPz),
  ]);
  flowTracks.push({ curve: rampCurve, color: new THREE.Color(0xf59e0b), speed: 0.17, count: 12 });

  // D. Multi-Modal Bus / Taxi / Auto-Rickshaw Circulation Loop (Coral)
  const vehCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-L * 0.52, 1.1, W * 0.5 + 38),
    new THREE.Vector3(-L * 0.25, 1.1, W * 0.5 + 29),
    new THREE.Vector3(0, 1.1, W * 0.5 + 28.5),
    new THREE.Vector3(L * 0.28, 1.1, W * 0.5 + 29),
    new THREE.Vector3(L * 0.52, 1.1, W * 0.5 + 38),
  ]);
  flowTracks.push({ curve: vehCurve, color: new THREE.Color(0xfb7185), speed: 0.19, count: 14 });

  // Render glowing translucent spline tubes
  for (const track of flowTracks) {
    const tubeGeo = trackG(new THREE.TubeGeometry(track.curve, 64, 0.32, 8, false));
    const tubeMat = trackM(
      new THREE.MeshBasicMaterial({
        color: track.color,
        transparent: true,
        opacity: 0.55,
      }),
    );
    circulationGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
  }

  // Animated moving directional flow beads (single InstancedMesh across all paths)
  const totalFlowBeads = flowTracks.reduce((acc, t) => acc + t.count, 0);
  const beadGeo = trackG(new THREE.SphereGeometry(0.62, 10, 8));
  const beadMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
    }),
  );
  const flowBeadInst = new THREE.InstancedMesh(beadGeo, beadMat, totalFlowBeads);
  flowBeadInst.frustumCulled = false;
  let bOffset = 0;
  for (const tr of flowTracks) {
    for (let i = 0; i < tr.count; i++) {
      flowBeadInst.setColorAt(bOffset++, tr.color);
    }
  }
  if (flowBeadInst.instanceColor) flowBeadInst.instanceColor.needsUpdate = true;
  circulationGroup.add(flowBeadInst);

  // =========================================================================
  // 2. SUSTAINABILITY DIAGRAM OVERLAY (Sun Path Arc + Shading + Monsoon Runoff)
  // =========================================================================
  const sustainabilityGroup = new THREE.Group();
  sustainabilityGroup.name = 'Overlay_Sustainability';
  sustainabilityGroup.visible = false;

  // Solar path arc line
  const sunArcGeo = trackG(new THREE.BufferGeometry());
  const sunArcMat = trackM(
    new THREE.LineBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.85,
    }),
  );
  const sunArcLine = new THREE.Line(sunArcGeo, sunArcMat);
  sustainabilityGroup.add(sunArcLine);

  // Sun orb + compass ground ring
  const sunOrb = new THREE.Mesh(
    trackG(new THREE.SphereGeometry(4.2, 18, 14)),
    trackM(new THREE.MeshBasicMaterial({ color: 0xfde047 })),
  );
  sustainabilityGroup.add(sunOrb);

  const sunRayLineGeo = trackG(new THREE.BufferGeometry());
  const sunRayMat = trackM(
    new THREE.LineBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.65,
    }),
  );
  const sunRaySegments = new THREE.LineSegments(sunRayLineGeo, sunRayMat);
  sustainabilityGroup.add(sunRaySegments);

  // Solar compass ground azimuth circle
  const compassPts: THREE.Vector3[] = [];
  const compassR = Math.max(L * 0.68, 86);
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    compassPts.push(new THREE.Vector3(Math.cos(a) * compassR, 0.55, Math.sin(a) * compassR));
  }
  const compassRing = new THREE.Line(
    trackG(new THREE.BufferGeometry().setFromPoints(compassPts)),
    trackM(new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.45 })),
  );
  sustainabilityGroup.add(compassRing);

  // Roof Overhang & Solar Cast Shading Zone Volumes (dynamic sun-reactive shaded pedestrian apron)
  const shadingGroup = new THREE.Group();
  const shadeMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const groundShadeMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const shadeVols: THREE.Mesh[] = [];
  for (const side of [1, -1]) {
    const shVol = new THREE.Mesh(
      trackG(new THREE.BoxGeometry(L + 8, model.bounds.buildingHeight * 0.72, 6.5)),
      shadeMat,
    );
    shVol.position.set(0, model.bounds.buildingHeight * 0.36, side * (W * 0.5 + 3.2));
    shadeVols.push(shVol);
    shadingGroup.add(shVol);
  }
  const groundShadeApron = new THREE.Mesh(
    trackG(new THREE.PlaneGeometry(L + 14, W + 16)),
    groundShadeMat,
  );
  groundShadeApron.rotation.x = -Math.PI * 0.5;
  groundShadeApron.position.set(0, 0.42, 0);
  shadingGroup.add(groundShadeApron);
  sustainabilityGroup.add(shadingGroup);

  // Monsoon Rainwater Harvesting Flow Streams (Roof -> Gutters -> Downspouts -> Bioswale -> Cistern)
  const rainGroup = new THREE.Group();
  const rainCurves: THREE.CatmullRomCurve3[] = [];
  const cisternTarget = new THREE.Vector3(L * 0.5 + 24, 2.2, W * 0.5 + 16);

  const sampleXs = [-L * 0.36, -L * 0.12, L * 0.12, L * 0.36];
  for (const rx of sampleXs) {
    const yPeak = model.roofHeightAt(rx, 0) + 0.35;
    const yEave = model.roofHeightAt(rx, W * 0.5 + 3.5) + 0.2;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(rx, yPeak, 0),
      new THREE.Vector3(rx, yEave, W * 0.5 + 4.2),
      new THREE.Vector3(rx, 1.1, W * 0.5 + 4.8),
      new THREE.Vector3(L * 0.5 + 19, 0.75, W * 0.5 + 6.5),
      cisternTarget,
    ]);
    rainCurves.push(curve);

    const rTube = new THREE.Mesh(
      trackG(new THREE.TubeGeometry(curve, 44, 0.24, 6, false)),
      trackM(
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.58,
        }),
      ),
    );
    rainGroup.add(rTube);
  }

  // Animated water droplets along roof runoff paths
  const dropsPerCurve = 10;
  const totalDrops = rainCurves.length * dropsPerCurve;
  const dropGeo = trackG(new THREE.SphereGeometry(0.5, 8, 6));
  const dropMat = trackM(new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
  const rainDropInst = new THREE.InstancedMesh(dropGeo, dropMat, totalDrops);
  rainDropInst.frustumCulled = false;
  rainGroup.add(rainDropInst);
  sustainabilityGroup.add(rainGroup);

  // =========================================================================
  // 3. SECTION CLIPPING VISUAL FRAME
  // =========================================================================
  const sectionFrameGroup = new THREE.Group();
  sectionFrameGroup.name = 'Overlay_SectionFrame';
  sectionFrameGroup.visible = false;

  const frameGeo = trackG(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 0.05)));
  const frameLine = new THREE.LineSegments(
    frameGeo,
    trackM(new THREE.LineBasicMaterial({ color: 0xf97316 })),
  );
  sectionFrameGroup.add(frameLine);

  // Scratch math objects (ZERO GC in animation loop!)
  const _pos = new THREE.Vector3();
  const _mat = new THREE.Matrix4();
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3(1, 1, 1);

  const sunPosition = new THREE.Vector3(60, 75, 55);

  let currentRainSpeed = 0.28;

  const updateSun = (config: SustainabilityConfig): THREE.Vector3 => {
    const pos = computeSilcharSunPosition(config, 118);
    sunPosition.copy(pos);
    sunOrb.position.copy(pos);
    shadingGroup.visible = config.showShading;
    rainGroup.visible = config.showRainwater;
    currentRainSpeed = THREE.MathUtils.clamp(0.18 + (config.annualRainfallMm / 3180) * 0.14, 0.14, 0.52);

    // Dynamically project solar shade apron opposite sun direction on pedestrian ground plane
    const horizDist = Math.hypot(pos.x, pos.z) || 1;
    const tanAlt = Math.max(0.24, pos.y / horizDist);
    const castReach = THREE.MathUtils.clamp(model.bounds.buildingHeight / tanAlt, 2.5, 22);
    const dirX = -pos.x / horizDist;
    const dirZ = -pos.z / horizDist;
    groundShadeApron.position.set(dirX * castReach * 0.48, 0.42, dirZ * castReach * 0.48);
    groundShadeApron.scale.set(1 + Math.abs(dirX) * (castReach / L), 1 + Math.abs(dirZ) * (castReach / W), 1);

    // Rebuild solar path arc for the active season
    const arcPts: THREE.Vector3[] = [];
    for (let h = 6.2; h <= 17.8; h += 0.4) {
      arcPts.push(computeSilcharSunPosition({ ...config, solarHour: h }, 118));
    }
    sunArcGeo.setFromPoints(arcPts);

    // Update 5 parallel conceptual solar ray vectors toward station roof
    const rayPts: number[] = [];
    const targets = [
      new THREE.Vector3(-L * 0.32, 6, 0),
      new THREE.Vector3(0, 8, 0),
      new THREE.Vector3(L * 0.32, 6, 0),
      new THREE.Vector3(0, 2, W * 0.5 + 12),
      new THREE.Vector3(0, 4, platformCentersZ[Math.min(1, platformCentersZ.length - 1)]),
    ];
    for (const t of targets) {
      rayPts.push(pos.x, pos.y, pos.z, t.x, t.y, t.z);
    }
    sunRayLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(rayPts, 3));
    return sunPosition;
  };

  const updateAnimation = (elapsedSec: number) => {
    if (circulationGroup.visible) {
      let idx = 0;
      for (const tr of flowTracks) {
        for (let i = 0; i < tr.count; i++) {
          const u = (elapsedSec * tr.speed + i / tr.count) % 1;
          tr.curve.getPointAt(u, _pos);
          _mat.compose(_pos, _quat, _scale);
          flowBeadInst.setMatrixAt(idx++, _mat);
        }
      }
      flowBeadInst.instanceMatrix.needsUpdate = true;
    }

    if (sustainabilityGroup.visible && rainGroup.visible) {
      let idx = 0;
      for (let c = 0; c < rainCurves.length; c++) {
        const curve = rainCurves[c];
        for (let i = 0; i < dropsPerCurve; i++) {
          const u = (elapsedSec * currentRainSpeed + i / dropsPerCurve + c * 0.13) % 1;
          curve.getPointAt(u, _pos);
          _mat.compose(_pos, _quat, _scale);
          rainDropInst.setMatrixAt(idx++, _mat);
        }
      }
      rainDropInst.instanceMatrix.needsUpdate = true;
    }
  };

  const updateSectionFrame = (enabled: boolean, axis: 'x' | 'y' | 'z', coord: number) => {
    sectionFrameGroup.visible = enabled;
    if (!enabled) return;

    const spanX = L + 50;
    const spanZ = W + model.bounds.trackSpanZ + 70;
    const spanY = model.bounds.buildingHeight + 16;

    frameLine.rotation.set(0, 0, 0);
    if (axis === 'x') {
      frameLine.scale.set(spanZ, spanY, 1);
      frameLine.rotation.y = Math.PI * 0.5;
      frameLine.position.set(coord, spanY * 0.45, 0);
    } else if (axis === 'z') {
      frameLine.scale.set(spanX, spanY, 1);
      frameLine.position.set(0, spanY * 0.45, coord);
    } else {
      frameLine.scale.set(spanX, spanZ, 1);
      frameLine.rotation.x = Math.PI * 0.5;
      frameLine.position.set(0, coord, 0);
    }
  };

  return {
    circulationGroup,
    sustainabilityGroup,
    sectionFrameGroup,
    sunPosition,
    updateAnimation,
    updateSun,
    updateSectionFrame,
    dispose: () => {
      disposablesGeo.forEach((g) => g.dispose());
      disposablesMat.forEach((m) => m.dispose());
    },
  };
}
