import * as THREE from 'three';
import type {
  DesignConstraints,
  EnvironmentalMetrics,
  GenerativeAlternative,
  ValidationIssue,
  ValidationReport,
} from '../types/optimization';
import { computeSiteMetrics, type MasterPlanConfig } from '../types/masterPlan';
import type {
  ArchitecturalConceptId,
  ParametricConfig,
  StationMetrics,
  SustainabilityConfig,
} from '../types/station';

/**
 * Shared parametric roof elevation function used by both the 3D Three.js builder
 * and the V4.0 computational optimization / area triangulation engine.
 */
export function computeRoofHeightAt(
  x: number,
  z: number,
  params: ParametricConfig,
  concept: ArchitecturalConceptId,
): number {
  const L = params.stationLength;
  const H = params.buildingHeight;
  const curv = params.roofCurvature;
  const slope = params.roofSlope;
  const ovh = params.roofOverhang;
  const baySpacing = params.baySpacing;
  const numBays = Math.max(4, Math.round(L / baySpacing));
  const actualBay = L / numBays;
  const roofLen = L + ovh * 2.1;
  const roofWid = params.stationWidth + ovh * 2.0;

  const u = THREE.MathUtils.clamp(x / (roofLen * 0.5), -1.1, 1.1);
  const v = THREE.MathUtils.clamp(z / (roofWid * 0.5), -1.1, 1.1);

  // Transverse pitched slope from central ridge (z=0) down to eaves (|z|=roofWid/2)
  const ridgeLift = Math.max(0, roofWid * 0.5 - Math.abs(z)) * slope;

  if (concept === 'B') {
    const bayPhase = ((x + L * 0.5) / actualBay) % 1;
    const normPhase = bayPhase < 0 ? bayPhase + 1 : bayPhase;
    const fold = 1 - Math.abs(normPhase * 2 - 1);
    const archLift = Math.cos(v * Math.PI * 0.42) * (0.9 + curv * 1.8);
    const frontCantileverLift = v > 0.35 ? (v - 0.35) * (0.9 + curv * 1.1) : 0;
    return H + ridgeLift * 0.72 + archLift + fold * (0.85 + curv * 1.4) + frontCantileverLift;
  }

  if (concept === 'C') {
    const longWave = Math.cos(u * Math.PI * 2.5) * (1.1 + curv * 2.1);
    const transArch = Math.cos(v * Math.PI * 0.48) * (1.2 + curv * 2.8);
    const portalLift = Math.exp(-u * u * 6.5) * Math.max(0, v) * (1.4 + curv * 2.0);
    const saddle = (u * u - v * v * 0.45) * curv * 0.9;
    return H + ridgeLift * 0.8 + transArch + longWave * (1 - 0.28 * v * v) + portalLift + saddle;
  }

  // Concept A: Assam Contemporary Regionalism
  const centralVault = Math.cos(v * Math.PI * 0.48) * (1.05 + curv * 2.55);
  const bayUndulation = Math.cos(u * Math.PI * 1.5) * (0.55 + curv * 1.35) * (1 - 0.25 * v * v);
  const eaveSweep = Math.pow(Math.abs(v), 3.1) * (0.45 + curv * 1.35);
  const portalCrown = Math.exp(-u * u * 9.0) * (v > 0 ? v * (1.2 + curv * 1.6) : 0);
  return H + ridgeLift + centralVault + bayUndulation + eaveSweep + portalCrown - Math.abs(v) * 0.65;
}

export function computeSolarAngles(config: SustainabilityConfig): {
  altitudeDeg: number;
  azimuthDeg: number;
  directionLabel: string;
  sunVector: THREE.Vector3;
} {
  const latRad = THREE.MathUtils.degToRad(24.83); // Silchar, Assam
  const declDeg = config.season === 'monsoon' ? 21.5 : config.season === 'winter' ? -21.0 : 0.0;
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

  const altitudeDeg = Number(THREE.MathUtils.radToDeg(alt).toFixed(1));
  const azimuthDeg = Number(((THREE.MathUtils.radToDeg(az) + 360) % 360).toFixed(1));
  const compass = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round(azimuthDeg / 22.5) % 16;

  const radius = 120;
  const y = Math.max(10, Math.sin(alt) * radius);
  const horiz = Math.cos(alt) * radius;
  const sunVector = new THREE.Vector3(Math.sin(az) * horiz, y, -Math.cos(az) * horiz);

  return {
    altitudeDeg,
    azimuthDeg,
    directionLabel: `${compass[idx]} · ${azimuthDeg.toFixed(0)}°`,
    sunVector,
  };
}

/**
 * Exact geometric quantity calculation mirroring stationBuilder.ts geometry meshes.
 */
export function computeExactStationMetrics(
  params: ParametricConfig,
  concept: ArchitecturalConceptId,
  sustainability: SustainabilityConfig,
  masterPlan?: MasterPlanConfig,
): StationMetrics {
  const L = Math.max(1, params.stationLength);
  const W = Math.max(1, params.stationWidth);
  const ovh = Math.max(0, params.roofOverhang);
  const baySpacing = Math.max(4, params.baySpacing);
  const numBays = Math.max(4, Math.round(L / baySpacing));
  const actualBay = L / numBays;
  const roofLen = L + ovh * 2.1;
  const roofWid = W + ovh * 2.0;
  const concourseY = 0.6;

  // 1. Exact triangulated roof surface area matching stationBuilder.ts grid
  const segX = Math.max(36, numBays * 4);
  const segZ = 22;
  const heights: number[] = new Array((segZ + 1) * (segX + 1));
  for (let iz = 0; iz <= segZ; iz++) {
    const z = (iz / segZ - 0.5) * roofWid;
    for (let ix = 0; ix <= segX; ix++) {
      const x = (ix / segX - 0.5) * roofLen;
      heights[iz * (segX + 1) + ix] = computeRoofHeightAt(x, z, params, concept);
    }
  }
  const dxGrid = roofLen / segX;
  const dzGrid = roofWid / segZ;
  const row = segX + 1;
  let roofSurfaceAreaM2 = 0;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      const ya = heights[a];
      const yb = heights[b];
      const yc = heights[c];
      const yd = heights[d];
      // Triangle 1: (0, ya, 0), (dx, yb, 0), (0, yc, dz)
      const c1x = (yb - ya) * dzGrid;
      const c1y = -dxGrid * dzGrid;
      const c1z = dxGrid * (yc - ya);
      // Triangle 2: (dx, yb, 0), (dx, yd, dz), (0, yc, dz)
      const ux2 = 0, uy2 = yd - yb, uz2 = dzGrid;
      const vx2 = -dxGrid, vy2 = yc - yb, vz2 = dzGrid;
      const c2x = uy2 * vz2 - uz2 * vy2;
      const c2y = uz2 * vx2 - ux2 * vz2;
      const c2z = ux2 * vy2 - uy2 * vx2;
      roofSurfaceAreaM2 +=
        0.5 * Math.hypot(c1x, c1y, c1z) + 0.5 * Math.hypot(c2x, c2y, c2z);
    }
  }

  // 2. Facade surface area & Glazing area
  const glassInsetZ = W * 0.47;
  const glassInsetX = L * 0.485;
  const panelStep = 3.0;
  const countX = Math.max(12, Math.round((L * 0.96) / panelStep));
  const dxPanel = (L * 0.96) / countX;
  let facadeSurfaceAreaM2 = 0;
  let glazingAreaM2 = 0;

  for (const side of [1, -1]) {
    const zFace = side * glassInsetZ;
    for (let i = 0; i < countX; i++) {
      const x = -L * 0.48 + (i + 0.5) * dxPanel;
      const topY = computeRoofHeightAt(x, zFace, params, concept) - 0.72;
      const wallH = Math.max(4.5, topY - concourseY);
      const isMainPortal = Math.abs(x) < Math.min(11, L * 0.11);
      const lowerCut = isMainPortal ? 4.0 : 0;
      const paneH = Math.max(2.2, wallH - lowerCut);
      facadeSurfaceAreaM2 += dxPanel * wallH;
      glazingAreaM2 += dxPanel * paneH * (0.45 + params.facadeTransparency * 0.55);
    }
  }
  const countZ = Math.max(6, Math.round((W * 0.94) / panelStep));
  const dzPanel = (W * 0.94) / countZ;
  for (const endSide of [1, -1]) {
    const xFace = endSide * glassInsetX;
    for (let i = 0; i < countZ; i++) {
      const z = -W * 0.47 + (i + 0.5) * dzPanel;
      const topY = computeRoofHeightAt(xFace, z, params, concept) - 0.72;
      const wallH = Math.max(4.5, topY - concourseY);
      facadeSurfaceAreaM2 += dzPanel * wallH;
      glazingAreaM2 += dzPanel * wallH * (0.45 + params.facadeTransparency * 0.55);
    }
  }

  // 3. Structural bays, columns, steel & concrete member totals
  const columnCount = (numBays + 1) * 2;
  const structuralSpanM = Number((W * 0.88).toFixed(1));
  const trussDepth = concept === 'B' ? 1.55 : 1.25;
  const zSteps = 10;
  let totalSteelMemberLength = 0;
  for (let ib = 0; ib <= numBays; ib++) {
    const x = -L * 0.5 + ib * actualBay;
    for (let iz = 0; iz < zSteps; iz++) {
      const z0 = -roofWid * 0.48 + (iz / zSteps) * (roofWid * 0.96);
      const z1 = -roofWid * 0.48 + ((iz + 1) / zSteps) * (roofWid * 0.96);
      const y0 = computeRoofHeightAt(x, z0, params, concept) - 0.48;
      const y1 = computeRoofHeightAt(x, z1, params, concept) - 0.48;
      const chordLen = Math.hypot(z1 - z0, y1 - y0);
      const edgeF = Math.abs(iz / zSteps - 0.5) * 2;
      const localD = trussDepth * (1 - 0.58 * edgeF * edgeF);
      totalSteelMemberLength += chordLen * 2 + localD + Math.hypot(z1 - z0, localD);
    }
    for (const cz of [W * 0.44, -W * 0.44]) {
      const roofY = computeRoofHeightAt(x, cz, params, concept) - 0.55 - trussDepth * 0.72;
      const forkY = concourseY + (roofY - concourseY) * 0.56;
      totalSteelMemberLength += (forkY - concourseY) * 2.2 + 4 * Math.hypot(actualBay * 0.24, 2.6, roofY - forkY);
    }
  }
  totalSteelMemberLength += 7 * L;

  // 4. Floor Areas, Platforms, Canopies & Landscape
  const wingW = 14;
  const wingD = Math.min(18, W * 0.62);
  const buildingFootprintM2 = Math.round(L * W + 2 * wingW * wingD);
  const mezzW = W * 0.44;
  const mezzL = L * 0.72;
  const grossFloorAreaM2 = Math.round(buildingFootprintM2 + mezzL * mezzW);

  const platformLen = Math.max(120, params.platformLength);
  const shelterLen = platformLen * THREE.MathUtils.clamp(params.canopyCoverage, 0.35, 1.0);
  const shelterW = params.platformWidth * 0.86;
  const coveredPlatformAreaM2 = Math.round(params.platformCount * shelterLen * shelterW);
  const overhangAreaM2 = Math.round(Math.max(0, roofLen * roofWid - L * W));

  const targetRain = Math.round(32 + params.landscapeDensity * 68);
  const targetPalms = Math.round(22 + params.landscapeDensity * 52);
  const treeCount = targetRain + targetPalms;
  // Rain tree average canopy r=3.7m (43m²), palm r=2.0m (12.6m²), plus rain gardens & bioswales
  const rainGardenArea = 2 * Math.max(10, L * 0.28 - 10) * 5.2 + 2 * 2.6 * (W + 46);
  const landscapeAreaM2 = Math.round(targetRain * 42 + targetPalms * 12.5 + rainGardenArea);
  const siteAreaM2 = masterPlan
    ? Math.max(1000, computeSiteMetrics(masterPlan, L, W).siteAreaM2)
    : 40320;
  const landscapeCoveragePercent = Number(
    Math.min(100, (landscapeAreaM2 / siteAreaM2) * 100).toFixed(1),
  );

  const estimatedSteelTonnes = Math.round(
    totalSteelMemberLength * (concept === 'B' ? 0.065 : 0.145) +
      params.platformCount * (18 + params.canopyCoverage * 14),
  );
  const estimatedConcreteM3 = Math.round(
    L * W * 0.55 +
      params.platformCount * platformLen * params.platformWidth * 0.38 +
      (concept === 'B' ? roofSurfaceAreaM2 * 0.52 : 340),
  );

  const rainfallMeters = Math.max(0.1, sustainability.annualRainfallMm / 1000);
  const runoffCoeff = THREE.MathUtils.clamp(sustainability.runoffCoefficient, 0.3, 0.98);
  const annualHarvestML = Number(((roofSurfaceAreaM2 * rainfallMeters * runoffCoeff) / 1000).toFixed(2));
  const peakDailyMm = (sustainability.annualRainfallMm / 3180) * 95;
  const monsoonCatchmentKLD = Math.round(roofSurfaceAreaM2 * (peakDailyMm / 1000) * runoffCoeff);

  return {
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
}

export function computeEnvironmentalAnalysis(
  params: ParametricConfig,
  metrics: StationMetrics,
  sustainability: SustainabilityConfig,
): EnvironmentalMetrics {
  const { altitudeDeg, azimuthDeg, directionLabel, sunVector } = computeSolarAngles(sustainability);
  const altRad = THREE.MathUtils.degToRad(altitudeDeg);

  // Shaded pedestrian area calculation (m2):
  // 1) Station overhang + low-angle shadow apron over south arrival plaza & north Platform 1 deck
  const eaveH = params.buildingHeight * 0.85;
  const shadowReachM = Math.min(18, (eaveH / Math.max(0.22, Math.tan(altRad))) * (Math.abs(sunVector.z) / (Math.hypot(sunVector.x, sunVector.z) + 1e-5)));
  const southApronDepth = Math.min(26, params.roofOverhang + shadowReachM * 0.45);
  const northApronDepth = Math.min(params.platformWidth, params.roofOverhang * 0.85);
  const roofOverhangShadeM2 = Math.round(
    (params.stationLength + params.roofOverhang * 2) * (southApronDepth + northApronDepth),
  );

  // 2) Covered platform canopies (direct overhead + slanted sun canopy shade)
  const platformCanopyShadeM2 = Math.round(
    metrics.coveredPlatformAreaM2 * THREE.MathUtils.clamp(0.76 + 0.24 * Math.sin(altRad), 0.76, 1.0),
  );

  // 3) Plaza shade pergolas (2 x 14m x 5.2m) + tree canopy shade area stretched gently by solar elevation
  const treeShadeFactor = THREE.MathUtils.clamp(1.0 / Math.max(0.55, Math.sin(altRad)), 1.0, 1.75);
  const targetRain = Math.round(32 + params.landscapeDensity * 68);
  const targetPalms = Math.round(22 + params.landscapeDensity * 52);
  const pergolaArea = 2 * 14 * 5.2;
  const pergolaAndTreeShadeM2 = Math.round(
    pergolaArea + (targetRain * 38 + targetPalms * 10) * Math.min(1.4, 0.85 + treeShadeFactor * 0.22),
  );

  const shadedPedestrianAreaM2 =
    roofOverhangShadeM2 + platformCanopyShadeM2 + pergolaAndTreeShadeM2;

  // Conceptual solar exposure proxy (kWh/m2/day clear-sky geometric insolation modulated by overhang & facade opening)
  const seasonalClearness =
    sustainability.season === 'monsoon' ? 0.62 : sustainability.season === 'equinox' ? 0.84 : 0.78;
  const overhangRatio = THREE.MathUtils.clamp((params.roofOverhang - 2.5) / 6.5, 0, 1);
  const louverShield = 1 - params.facadeTransparency * 0.55;
  const shadingEffectivenessPct = Math.round(
    THREE.MathUtils.clamp(38 + overhangRatio * 34 + louverShield * 28, 30, 92),
  );
  const conceptualSolarExposureKWhM2Day = Number(
    Math.max(
      0.9,
      6.6 * Math.sin(altRad) * seasonalClearness * (1 - shadingEffectivenessPct * 0.0042),
    ).toFixed(2),
  );

  const annualRainwaterLiters = Math.round(
    metrics.roofSurfaceAreaM2 *
      sustainability.annualRainfallMm *
      THREE.MathUtils.clamp(sustainability.runoffCoefficient, 0.3, 0.98),
  );
  const annualRainwaterML = Number((annualRainwaterLiters / 1_000_000).toFixed(2));

  return {
    solarAltitudeDeg: altitudeDeg,
    solarAzimuthDeg: azimuthDeg,
    solarDirectionLabel: directionLabel,
    conceptualSolarExposureKWhM2Day,
    shadingEffectivenessPct,
    shadedPedestrianAreaM2,
    roofOverhangShadeM2,
    platformCanopyShadeM2,
    pergolaAndTreeShadeM2,
    annualRainwaterLiters,
    annualRainwaterML,
    peakMonsoonRunoffKL: metrics.monsoonCatchmentKLD,
  };
}

/**
 * Live computational geometry, overlap & user-defined constraint validation report.
 */
export function validateStationDesign(
  params: ParametricConfig,
  metrics: StationMetrics,
  masterPlan: MasterPlanConfig,
  constraints: DesignConstraints,
): ValidationReport {
  const issues: ValidationIssue[] = [];
  const siteMetrics = computeSiteMetrics(masterPlan, params.stationLength, params.stationWidth);

  // 1. Invalid Geometry & Negative/Zero Dimension Checks
  const positiveDims: Array<[string, number, number]> = [
    ['Station Length', params.stationLength, 60],
    ['Station Width', params.stationWidth, 18],
    ['Building Height', params.buildingHeight, 8],
    ['Bay Spacing', params.baySpacing, 6],
    ['Platform Length', params.platformLength, 100],
    ['Platform Width', params.platformWidth, 5],
  ];
  const badDims = positiveDims.filter(([, val, minOk]) => !Number.isFinite(val) || val <= 0 || val < minOk);
  issues.push({
    id: 'VAL-GEO-01',
    category: 'geometry',
    severity: badDims.length > 0 ? 'error' : 'pass',
    title: 'Positive Parametric Dimensions',
    detail:
      badDims.length > 0
        ? `Invalid or undersized dimensions: ${badDims.map(([n, v]) => `${n} (${v})`).join(', ')}.`
        : 'All building, bay, and platform dimensions are positive and within valid geometric bounds.',
    actualValue: badDims.length > 0 ? `${badDims.length} invalid` : 'All > min',
    limitValue: '> 0 m',
  });

  const rawBayCount = params.stationLength / Math.max(1, params.baySpacing);
  issues.push({
    id: 'VAL-GEO-02',
    category: 'geometry',
    severity: rawBayCount < 4 ? 'error' : rawBayCount < 5 ? 'warning' : 'pass',
    title: 'Structural Grid Subdivision',
    detail:
      rawBayCount < 4
        ? 'Bay spacing is too wide relative to station length (fewer than 4 structural bays).'
        : `Station length divides cleanly into ${metrics.structuralBays} structural bays @ ${(params.stationLength / metrics.structuralBays).toFixed(1)} m c/c.`,
    actualValue: `${metrics.structuralBays} bays`,
    limitValue: '>= 4 bays',
  });

  issues.push({
    id: 'VAL-GEO-03',
    category: 'geometry',
    severity: siteMetrics.siteAreaM2 <= 0 || siteMetrics.buildableAreaM2 <= 0 ? 'error' : 'pass',
    title: 'Site Parcel Polygon Validity',
    detail:
      siteMetrics.buildableAreaM2 <= 0
        ? 'Setbacks consume the entire site polygon leaving zero buildable area.'
        : `Valid parcel (${siteMetrics.siteAreaM2.toLocaleString()} m²) with ${siteMetrics.buildableAreaM2.toLocaleString()} m² buildable envelope.`,
    actualValue: `${siteMetrics.buildableAreaM2.toLocaleString()} m²`,
    limitValue: '> 0 m²',
  });

  // 2. Overlapping Architectural Elements Checks
  // 2a) Concourse Mezzanine Slab vs FOB Elevation Collision (actual model coordinates!)
  const mezzanineY = Math.max(5.6, Math.min(7.2, params.buildingHeight * 0.44));
  const fobElevation = 6.35;
  const mezzOverlap = mezzanineY > fobElevation - 0.15;
  issues.push({
    id: 'VAL-OVL-01',
    category: 'overlap',
    severity: mezzOverlap ? 'warning' : 'pass',
    title: 'Mezzanine vs FOB Bridge Deck Clearance',
    detail: mezzOverlap
      ? `At building height ${params.buildingHeight.toFixed(1)} m, mezzanine deck (+${mezzanineY.toFixed(2)} m) sits within or above FOB elevation (+${fobElevation.toFixed(2)} m).`
      : `Mezzanine (+${mezzanineY.toFixed(2)} m) steps smoothly into Foot Overbridge (+${fobElevation.toFixed(2)} m).`,
    actualValue: `+${mezzanineY.toFixed(2)} m`,
    limitValue: `<= +${(fobElevation - 0.15).toFixed(2)} m`,
  });

  // 2b) North Roof Overhang vs Platform 1 Canopy / OHE Clearance
  const northEaveY =
    computeRoofHeightAt(0, -(params.stationWidth * 0.5 + params.roofOverhang), params, 'A') - 0.45;
  const ohePortalH = 7.6;
  const overhangIntrusion = params.roofOverhang > 6.8 && northEaveY < ohePortalH + 1.2;
  issues.push({
    id: 'VAL-OVL-02',
    category: 'overlap',
    severity: overhangIntrusion ? 'warning' : 'pass',
    title: 'North Roof Overhang vs Platform 1 Clearance',
    detail: overhangIntrusion
      ? `Deep ${params.roofOverhang.toFixed(1)} m north overhang lowers eave (${northEaveY.toFixed(1)} m) near Platform 1 canopy/OHE envelope.`
      : `North roof eave (${northEaveY.toFixed(1)} m) maintains clear separation above Platform 1 canopy (5.0 m).`,
    actualValue: `${params.roofOverhang.toFixed(1)} m / ${northEaveY.toFixed(1)} m`,
    limitValue: '<= 6.8 m or > 8.8 m H',
  });

  // 2c) Retail Wings & Bioswale Lateral Fit vs Platform Span
  const totalFrontageWidth = params.stationLength + 2 * 14 + 3; // Concourse + 2 side retail pavilions
  const platformShortfall = params.platformLength < totalFrontageWidth;
  issues.push({
    id: 'VAL-OVL-03',
    category: 'overlap',
    severity: platformShortfall ? 'warning' : 'pass',
    title: 'Platform Deck vs Station + Retail Frontage',
    detail: platformShortfall
      ? `Platform length (${params.platformLength} m) is shorter than combined concourse + retail wings (${totalFrontageWidth.toFixed(0)} m).`
      : `Platform deck (${params.platformLength} m) extends cleanly past station & retail frontage (${totalFrontageWidth.toFixed(0)} m).`,
    actualValue: `${params.platformLength} m`,
    limitValue: `>= ${totalFrontageWidth.toFixed(0)} m`,
  });

  // 3. User-Defined Dimensional Constraint Checks
  issues.push({
    id: 'VAL-CON-01',
    category: 'constraint',
    severity: metrics.buildingFootprintM2 > constraints.maxBuildingFootprintM2 ? 'error' : 'pass',
    title: 'Max Building Footprint Limit',
    detail:
      metrics.buildingFootprintM2 > constraints.maxBuildingFootprintM2
        ? 'Combined concourse and retail wing footprint exceeds user-defined maximum.'
        : 'Building footprint complies with user limit.',
    actualValue: `${metrics.buildingFootprintM2.toLocaleString()} m²`,
    limitValue: `<= ${constraints.maxBuildingFootprintM2.toLocaleString()} m²`,
  });

  issues.push({
    id: 'VAL-CON-02',
    category: 'constraint',
    severity: params.buildingHeight > constraints.maxBuildingHeightM ? 'error' : 'pass',
    title: 'Max Building Height Limit',
    detail:
      params.buildingHeight > constraints.maxBuildingHeightM
        ? 'Eave/crown base height exceeds configured height ceiling.'
        : 'Building height complies with configured ceiling.',
    actualValue: `${params.buildingHeight.toFixed(1)} m`,
    limitValue: `<= ${constraints.maxBuildingHeightM.toFixed(1)} m`,
  });

  issues.push({
    id: 'VAL-CON-03',
    category: 'constraint',
    severity: metrics.structuralSpanM > constraints.maxStructuralSpanM ? 'error' : 'pass',
    title: 'Max Clear Structural Span',
    detail:
      metrics.structuralSpanM > constraints.maxStructuralSpanM
        ? 'Transverse clear span between Y-column lines exceeds user structural span constraint.'
        : 'Transverse clear span is within user limit.',
    actualValue: `${metrics.structuralSpanM.toFixed(1)} m`,
    limitValue: `<= ${constraints.maxStructuralSpanM.toFixed(1)} m`,
  });

  const canopyPct = Math.round(params.canopyCoverage * 100);
  issues.push({
    id: 'VAL-CON-04',
    category: 'constraint',
    severity: canopyPct < constraints.minCoveredPlatformPct ? 'warning' : 'pass',
    title: 'Min Platform Canopy Coverage',
    detail:
      canopyPct < constraints.minCoveredPlatformPct
        ? 'Platform weather canopy coverage falls below user minimum passenger protection threshold.'
        : 'Platform weather canopy coverage meets passenger shelter target.',
    actualValue: `${canopyPct}%`,
    limitValue: `>= ${constraints.minCoveredPlatformPct}%`,
  });

  const setbackViolation =
    !siteMetrics.setbackCompliant || siteMetrics.minClearanceM < constraints.minSetbackClearanceM;
  issues.push({
    id: 'VAL-CON-05',
    category: 'constraint',
    severity: setbackViolation ? 'error' : 'pass',
    title: 'Site Setback & Minimum Clearance',
    detail: setbackViolation
      ? 'Station or retail pavilion encroaches inside site boundary setback or minimum clearance distance.'
      : 'Station footprint sits cleanly inside site boundary setbacks.',
    actualValue: `${siteMetrics.minClearanceM.toFixed(1)} m`,
    limitValue: `>= ${constraints.minSetbackClearanceM.toFixed(1)} m`,
  });

  issues.push({
    id: 'VAL-CON-06',
    category: 'constraint',
    severity: siteMetrics.groundCoveragePercent > constraints.maxGroundCoveragePct ? 'warning' : 'pass',
    title: 'Max Ground Coverage Ratio',
    detail:
      siteMetrics.groundCoveragePercent > constraints.maxGroundCoveragePct
        ? 'Ground coverage exceeds configured site parcel ratio.'
        : 'Ground coverage complies with open-space ratio.',
    actualValue: `${siteMetrics.groundCoveragePercent}%`,
    limitValue: `<= ${constraints.maxGroundCoveragePct}%`,
  });

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const passCount = issues.filter((i) => i.severity === 'pass').length;
  const status = errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'pass';

  return {
    status,
    passCount,
    warningCount,
    errorCount,
    issues,
  };
}

/**
 * Generates three deterministic, comparable generative design alternatives
 * derived from actual geometry & constraints.
 */
export function generateDesignAlternatives(
  baseParams: ParametricConfig,
  sustainability: SustainabilityConfig,
  masterPlan: MasterPlanConfig,
  constraints: DesignConstraints,
): GenerativeAlternative[] {
  const clamp = THREE.MathUtils.clamp;
  const stepRound = (v: number, step: number) => Math.round(v / step) * step;

  // Alternative A: Minimum Material Geometry
  const paramsA: ParametricConfig = {
    stationLength: clamp(stepRound(baseParams.stationLength * 0.82, 4), 84, 108),
    stationWidth: clamp(stepRound(baseParams.stationWidth * 0.84, 2), 24, 30),
    buildingHeight: clamp(stepRound(Math.min(12.0, constraints.maxBuildingHeightM), 0.5), 10, 14),
    roofCurvature: 0.15,
    roofSlope: 0.08,
    roofOverhang: 3.0,
    baySpacing: 14,
    platformCount: Math.max(2, Math.min(4, baseParams.platformCount - 1)),
    platformLength: clamp(stepRound(baseParams.platformLength * 0.85, 5), 145, 175),
    platformWidth: 6.5,
    facadeTransparency: 0.45,
    canopyCoverage: clamp(constraints.minCoveredPlatformPct / 100, 0.55, 0.75),
    landscapeDensity: 0.55,
  };

  // Alternative B: Maximum Covered Passenger Area
  const paramsB: ParametricConfig = {
    stationLength: clamp(stepRound(Math.max(144, baseParams.stationLength * 1.15), 4), 132, 160),
    stationWidth: clamp(
      stepRound(Math.min(42, constraints.maxStructuralSpanM / 0.88), 2),
      32,
      42,
    ),
    buildingHeight: clamp(stepRound(Math.min(15.5, constraints.maxBuildingHeightM - 0.5), 0.5), 13, 17),
    roofCurvature: 0.86,
    roofSlope: 0.18,
    roofOverhang: 8.5,
    baySpacing: 11,
    platformCount: Math.min(6, Math.max(4, baseParams.platformCount + 1)),
    platformLength: clamp(stepRound(Math.max(210, baseParams.platformLength * 1.12), 5), 195, 240),
    platformWidth: 10.0,
    facadeTransparency: 0.72,
    canopyCoverage: 0.96,
    landscapeDensity: 0.85,
  };

  // Alternative C: Balanced Architectural Configuration
  const paramsC: ParametricConfig = {
    stationLength: 120,
    stationWidth: clamp(stepRound(Math.min(32, constraints.maxStructuralSpanM / 0.88), 2), 26, 34),
    buildingHeight: clamp(stepRound(Math.min(13.5, constraints.maxBuildingHeightM - 1.0), 0.5), 11, 14.5),
    roofCurvature: 0.58,
    roofSlope: 0.14,
    roofOverhang: 6.0,
    baySpacing: 12,
    platformCount: clamp(baseParams.platformCount, 3, 5),
    platformLength: 180,
    platformWidth: 8.5,
    facadeTransparency: 0.62,
    canopyCoverage: clamp(Math.max(0.84, constraints.minCoveredPlatformPct / 100), 0.7, 0.9),
    landscapeDensity: 0.78,
  };

  const specs: Array<{
    id: 'A' | 'B' | 'C';
    title: string;
    subtitle: string;
    objective: string;
    conceptId: ArchitecturalConceptId;
    params: ParametricConfig;
  }> = [
    {
      id: 'A',
      title: 'Alt A · Minimum Material',
      subtitle: 'Compact structural span & low shell tonnage',
      objective: 'Minimizes structural steel, concrete volume & building footprint',
      conceptId: 'B',
      params: paramsA,
    },
    {
      id: 'B',
      title: 'Alt B · Max Covered Area',
      subtitle: 'Deep monsoon eaves & full platform canopies',
      objective: 'Maximizes covered concourse, platform shelter & shaded pedestrian realm',
      conceptId: 'C',
      params: paramsB,
    },
    {
      id: 'C',
      title: 'Alt C · Balanced Config',
      subtitle: 'Regional vernacular proportion & shading efficiency',
      objective: 'Balances material economy, daylighting, setback compliance & shelter',
      conceptId: 'A',
      params: paramsC,
    },
  ];

  return specs.map((sp) => {
    const metrics = computeExactStationMetrics(sp.params, sp.conceptId, sustainability, masterPlan);
    const envMetrics = computeEnvironmentalAnalysis(sp.params, metrics, sustainability);
    const siteMetrics = computeSiteMetrics(masterPlan, sp.params.stationLength, sp.params.stationWidth);
    const val = validateStationDesign(sp.params, metrics, masterPlan, constraints);
    return {
      ...sp,
      metrics,
      envMetrics,
      groundCoveragePercent: siteMetrics.groundCoveragePercent,
      validationSummary: {
        errors: val.errorCount,
        warnings: val.warningCount,
      },
    };
  });
}
