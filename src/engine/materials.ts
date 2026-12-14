import * as THREE from 'three';
import type { ArchitecturalConceptId, TimeOfDayMode } from '../types/station';
import type { ProceduralTextureSet } from './textures';

export interface StationMaterialLibrary {
  roofTop: THREE.MeshStandardMaterial;
  roofSoffit: THREE.MeshStandardMaterial;
  roofEdgeFascia: THREE.MeshStandardMaterial;
  structuralSteel: THREE.MeshStandardMaterial;
  structuralSecondary: THREE.MeshStandardMaterial;
  concretePrimary: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  terracottaScreen: THREE.MeshStandardMaterial;
  curtainGlass: THREE.MeshPhysicalMaterial;
  mullionFrame: THREE.MeshStandardMaterial;
  concourseFloor: THREE.MeshStandardMaterial;
  plazaStone: THREE.MeshStandardMaterial;
  platformDeck: THREE.MeshStandardMaterial;
  tactileYellow: THREE.MeshStandardMaterial;
  ballast: THREE.MeshStandardMaterial;
  railSteel: THREE.MeshStandardMaterial;
  sleeperConcrete: THREE.MeshStandardMaterial;
  asphalt: THREE.MeshStandardMaterial;
  roadMarking: THREE.MeshStandardMaterial;
  waterSurface: THREE.MeshPhysicalMaterial;
  drainageMetal: THREE.MeshStandardMaterial;
  cisternTranslucent: THREE.MeshStandardMaterial;
  signage: THREE.MeshStandardMaterial;
  departureBoard: THREE.MeshStandardMaterial;
  retailGlow: THREE.MeshStandardMaterial;
  interiorGlow: THREE.MeshStandardMaterial;
  lampEmissive: THREE.MeshStandardMaterial;
  trainBody: THREE.MeshPhysicalMaterial;
  trainStripe: THREE.MeshStandardMaterial;
  trainRoof: THREE.MeshStandardMaterial;
  trainWindow: THREE.MeshStandardMaterial;
  trainHeadlight: THREE.MeshStandardMaterial;
  treeTrunk: THREE.MeshStandardMaterial;
  foliageCanopy: THREE.MeshStandardMaterial;
  foliagePalm: THREE.MeshStandardMaterial;
  grassGround: THREE.MeshStandardMaterial;
  distantHills: THREE.MeshStandardMaterial;
  humanFigure: THREE.MeshStandardMaterial;
  vehicleBody: THREE.MeshStandardMaterial;
  autoRickshawGreen: THREE.MeshStandardMaterial;
  autoRickshawYellow: THREE.MeshStandardMaterial;
  vehicleGlass: THREE.MeshStandardMaterial;
  tireRubber: THREE.MeshStandardMaterial;
  fobDeck: THREE.MeshStandardMaterial;
  handrailSteel: THREE.MeshStandardMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  allMaterials: THREE.Material[];
  applyConcept: (concept: ArchitecturalConceptId, facadeTransparency: number) => void;
  applyTimeOfDay: (mode: TimeOfDayMode) => void;
  applyWireframe: (enabled: boolean) => void;
  applyClippingPlanes: (planes: THREE.Plane[]) => void;
  dispose: () => void;
}

export function createStationMaterials(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): StationMaterialLibrary {
  const allMaterials: THREE.Material[] = [];
  const reg = <T extends THREE.Material>(m: T): T => {
    allMaterials.push(m);
    return m;
  };

  const roofTop = reg(
    new THREE.MeshStandardMaterial({
      color: 0xd4cfc7,
      map: textures.metalRoofAlbedo,
      bumpMap: textures.metalRoofBump,
      bumpScale: 0.08,
      roughness: 0.42,
      metalness: 0.55,
      side: THREE.DoubleSide,
    }),
  );

  const roofSoffit = reg(
    new THREE.MeshStandardMaterial({
      color: 0xd6b08a,
      map: textures.timberSoffitAlbedo,
      roughness: 0.68,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
  );

  const roofEdgeFascia = reg(
    new THREE.MeshStandardMaterial({
      color: 0x3b3f45,
      roughness: 0.35,
      metalness: 0.72,
    }),
  );

  const structuralSteel = reg(
    new THREE.MeshStandardMaterial({
      color: 0x3d434b,
      roughness: 0.36,
      metalness: 0.78,
    }),
  );

  const structuralSecondary = reg(
    new THREE.MeshStandardMaterial({
      color: 0x5d656f,
      roughness: 0.38,
      metalness: 0.7,
    }),
  );

  const concretePrimary = reg(
    new THREE.MeshStandardMaterial({
      color: 0xc2beb6,
      map: textures.concreteAlbedo,
      bumpMap: textures.concreteBump,
      bumpScale: 0.06,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );

  const concreteDark = reg(
    new THREE.MeshStandardMaterial({
      color: 0x67696d,
      map: textures.concreteAlbedo,
      roughness: 0.88,
      metalness: 0.06,
    }),
  );

  const terracottaScreen = reg(
    new THREE.MeshStandardMaterial({
      color: 0xb95c3c,
      map: textures.terracottaAlbedo,
      bumpMap: textures.terracottaBump,
      bumpScale: 0.09,
      roughness: 0.76,
      metalness: 0.05,
    }),
  );

  const curtainGlass = reg(
    new THREE.MeshPhysicalMaterial({
      color: 0x8fb8cc,
      roughness: 0.08,
      metalness: 0.12,
      transparent: true,
      opacity: 0.42,
      transmission: isSoftwareGl ? 0 : 0.45,
      ior: 1.52,
      thickness: 0.3,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const mullionFrame = reg(
    new THREE.MeshStandardMaterial({
      color: 0x26292e,
      roughness: 0.32,
      metalness: 0.82,
    }),
  );

  const concourseFloor = reg(
    new THREE.MeshStandardMaterial({
      color: 0xd7d2c8,
      map: textures.plazaPavingAlbedo,
      roughness: 0.36,
      metalness: 0.08,
    }),
  );

  const plazaStone = reg(
    new THREE.MeshStandardMaterial({
      color: 0xb8b2a6,
      map: textures.plazaPavingAlbedo,
      bumpMap: textures.plazaPavingBump,
      bumpScale: 0.04,
      roughness: 0.78,
      metalness: 0.04,
    }),
  );

  const platformDeck = reg(
    new THREE.MeshStandardMaterial({
      color: 0x9b9a96,
      map: textures.concreteAlbedo,
      roughness: 0.82,
      metalness: 0.05,
    }),
  );

  const tactileYellow = reg(
    new THREE.MeshStandardMaterial({
      color: 0xe3b42b,
      roughness: 0.65,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const ballast = reg(
    new THREE.MeshStandardMaterial({
      color: 0x726d68,
      map: textures.ballastAlbedo,
      roughness: 0.95,
      metalness: 0.02,
    }),
  );

  const railSteel = reg(
    new THREE.MeshStandardMaterial({
      color: 0x7b8086,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );

  const sleeperConcrete = reg(
    new THREE.MeshStandardMaterial({
      color: 0x86847e,
      roughness: 0.9,
      metalness: 0.02,
    }),
  );

  const asphalt = reg(
    new THREE.MeshStandardMaterial({
      color: 0x3b3e43,
      map: textures.asphaltAlbedo,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );

  const roadMarking = reg(
    new THREE.MeshStandardMaterial({
      color: 0xdfe2e6,
      roughness: 0.7,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const waterSurface = reg(
    new THREE.MeshPhysicalMaterial({
      color: 0x2c687a,
      roughness: 0.09,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.88,
    }),
  );

  const drainageMetal = reg(
    new THREE.MeshStandardMaterial({
      color: 0x4c5a67,
      roughness: 0.4,
      metalness: 0.72,
    }),
  );

  const cisternTranslucent = reg(
    new THREE.MeshStandardMaterial({
      color: 0x2b7ea1,
      roughness: 0.25,
      metalness: 0.15,
      transparent: true,
      opacity: 0.65,
    }),
  );

  const signage = reg(
    new THREE.MeshStandardMaterial({
      map: textures.stationSignTexture,
      roughness: 0.4,
      metalness: 0.2,
      emissive: new THREE.Color(0xffe0b8),
      emissiveMap: textures.stationSignTexture,
      emissiveIntensity: 0.18,
    }),
  );

  const departureBoard = reg(
    new THREE.MeshStandardMaterial({
      map: textures.departureBoardTexture,
      roughness: 0.25,
      metalness: 0.1,
      emissive: new THREE.Color(0xffd28a),
      emissiveMap: textures.departureBoardTexture,
      emissiveIntensity: 0.7,
    }),
  );

  const retailGlow = reg(
    new THREE.MeshStandardMaterial({
      color: 0xf4dfb8,
      roughness: 0.45,
      metalness: 0.05,
      emissive: new THREE.Color(0xffca7a),
      emissiveIntensity: 0.16,
    }),
  );

  const interiorGlow = reg(
    new THREE.MeshStandardMaterial({
      color: 0xf5ebd8,
      roughness: 0.5,
      metalness: 0.05,
      emissive: new THREE.Color(0xffd394),
      emissiveIntensity: 0.12,
    }),
  );

  const lampEmissive = reg(
    new THREE.MeshStandardMaterial({
      color: 0xfff5e0,
      roughness: 0.2,
      metalness: 0.1,
      emissive: new THREE.Color(0xffd89c),
      emissiveIntensity: 0.25,
    }),
  );

  // Rolling stock (modern Indian Railways Vande-LHB inspired composite palette)
  const trainBody = reg(
    new THREE.MeshPhysicalMaterial({
      color: 0xe6e8eb,
      roughness: 0.28,
      metalness: 0.38,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2,
    }),
  );

  const trainStripe = reg(
    new THREE.MeshStandardMaterial({
      color: 0x1e5c8f,
      roughness: 0.32,
      metalness: 0.35,
    }),
  );

  const trainRoof = reg(
    new THREE.MeshStandardMaterial({
      color: 0x62676e,
      roughness: 0.52,
      metalness: 0.45,
    }),
  );

  const trainWindow = reg(
    new THREE.MeshStandardMaterial({
      color: 0x1a2630,
      roughness: 0.12,
      metalness: 0.72,
      emissive: new THREE.Color(0xffd79b),
      emissiveIntensity: 0.05,
    }),
  );

  const trainHeadlight = reg(
    new THREE.MeshStandardMaterial({
      color: 0xfff8e6,
      emissive: new THREE.Color(0xfff0c2),
      emissiveIntensity: 0.6,
      roughness: 0.15,
    }),
  );

  // Tropical Assam Vegetation
  const treeTrunk = reg(
    new THREE.MeshStandardMaterial({
      color: 0x5c4a3c,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );

  const foliageCanopy = reg(
    new THREE.MeshStandardMaterial({
      color: 0x456b40,
      roughness: 0.85,
      metalness: 0.02,
    }),
  );

  const foliagePalm = reg(
    new THREE.MeshStandardMaterial({
      color: 0x4d7841,
      roughness: 0.8,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );

  const grassGround = reg(
    new THREE.MeshStandardMaterial({
      color: 0x5a704c,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );

  const distantHills = reg(
    new THREE.MeshStandardMaterial({
      color: 0x4d6052,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );

  const humanFigure = reg(
    new THREE.MeshStandardMaterial({
      color: 0xd9dce0,
      roughness: 0.65,
      metalness: 0.05,
    }),
  );

  const vehicleBody = reg(
    new THREE.MeshStandardMaterial({
      color: 0xd4d8de,
      roughness: 0.34,
      metalness: 0.42,
    }),
  );

  const autoRickshawGreen = reg(
    new THREE.MeshStandardMaterial({
      color: 0x266d4a,
      roughness: 0.38,
      metalness: 0.25,
    }),
  );

  const autoRickshawYellow = reg(
    new THREE.MeshStandardMaterial({
      color: 0xe3b52c,
      roughness: 0.35,
      metalness: 0.2,
    }),
  );

  const vehicleGlass = reg(
    new THREE.MeshStandardMaterial({
      color: 0x1e2b36,
      roughness: 0.12,
      metalness: 0.75,
    }),
  );

  const tireRubber = reg(
    new THREE.MeshStandardMaterial({
      color: 0x1e2024,
      roughness: 0.9,
      metalness: 0.05,
    }),
  );

  const fobDeck = reg(
    new THREE.MeshStandardMaterial({
      color: 0xb2b0aa,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );

  const handrailSteel = reg(
    new THREE.MeshStandardMaterial({
      color: 0xc2c7ce,
      roughness: 0.25,
      metalness: 0.88,
    }),
  );

  const contactShadow = reg(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowTexture,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );

  const applyConcept = (concept: ArchitecturalConceptId, facadeTransparency: number) => {
    const glassOpacity = THREE.MathUtils.clamp(1.0 - facadeTransparency * 0.68, 0.2, 0.78);
    curtainGlass.opacity = glassOpacity;
    if (!isSoftwareGl) {
      curtainGlass.transmission = THREE.MathUtils.clamp(facadeTransparency * 0.62, 0.1, 0.62);
    }

    if (concept === 'A') {
      // Assam Contemporary Regionalism
      roofTop.color.setHex(0xd6cfc5);
      roofTop.roughness = 0.44;
      roofTop.metalness = 0.48;

      roofSoffit.color.setHex(0xdcb388);
      roofSoffit.map = textures.timberSoffitAlbedo;
      roofSoffit.roughness = 0.66;

      roofEdgeFascia.color.setHex(0x473a32);
      structuralSteel.color.setHex(0x3f4347);
      structuralSteel.metalness = 0.76;
      structuralSecondary.color.setHex(0x635b55);

      terracottaScreen.color.setHex(0xc25e3c);
      terracottaScreen.map = textures.terracottaAlbedo;
      terracottaScreen.bumpMap = textures.terracottaBump;
      terracottaScreen.roughness = 0.74;
      terracottaScreen.metalness = 0.05;

      concretePrimary.color.setHex(0xccc5b8);
      plazaStone.color.setHex(0xc2b9a8);
      mullionFrame.color.setHex(0x352c26);
      curtainGlass.color.setHex(0x9ec0ce);
    } else if (concept === 'B') {
      // Contemporary Brutalism
      roofTop.color.setHex(0x8c8a85);
      roofTop.roughness = 0.84;
      roofTop.metalness = 0.08;

      roofSoffit.color.setHex(0x7c7b77);
      roofSoffit.map = textures.concreteAlbedo;
      roofSoffit.roughness = 0.88;

      roofEdgeFascia.color.setHex(0x4a4b4d);
      structuralSteel.color.setHex(0x7d7c77);
      structuralSteel.metalness = 0.12;
      structuralSecondary.color.setHex(0x525356);

      terracottaScreen.color.setHex(0x888680);
      terracottaScreen.map = textures.concreteAlbedo;
      terracottaScreen.bumpMap = textures.concreteBump;
      terracottaScreen.roughness = 0.86;
      terracottaScreen.metalness = 0.04;

      concretePrimary.color.setHex(0x9a9892);
      plazaStone.color.setHex(0x8f8e8a);
      mullionFrame.color.setHex(0x1f2124);
      curtainGlass.color.setHex(0x7b8d98);
    } else {
      // Concept C: Performance-Driven Parametric
      roofTop.color.setHex(0xdde3e8);
      roofTop.roughness = 0.28;
      roofTop.metalness = 0.74;

      roofSoffit.color.setHex(0xc9d0d6);
      roofSoffit.map = textures.metalRoofAlbedo;
      roofSoffit.roughness = 0.36;

      roofEdgeFascia.color.setHex(0x28323b);
      structuralSteel.color.setHex(0xb8c2ca);
      structuralSteel.metalness = 0.85;
      structuralSecondary.color.setHex(0x748594);

      terracottaScreen.color.setHex(0xbcc6ce);
      terracottaScreen.map = textures.metalRoofAlbedo;
      terracottaScreen.bumpMap = textures.metalRoofBump;
      terracottaScreen.roughness = 0.3;
      terracottaScreen.metalness = 0.8;

      concretePrimary.color.setHex(0xd4d7db);
      plazaStone.color.setHex(0xbec4c9);
      mullionFrame.color.setHex(0x3a4752);
      curtainGlass.color.setHex(0x8cc7de);
    }

    roofSoffit.needsUpdate = true;
    terracottaScreen.needsUpdate = true;
  };

  const applyTimeOfDay = (mode: TimeOfDayMode) => {
    const isNight = mode === 'night';
    signage.emissiveIntensity = isNight ? 1.45 : 0.22;
    departureBoard.emissiveIntensity = isNight ? 1.55 : 0.75;
    retailGlow.emissiveIntensity = isNight ? 1.35 : 0.16;
    interiorGlow.emissiveIntensity = isNight ? 1.25 : 0.1;
    lampEmissive.emissiveIntensity = isNight ? 2.4 : 0.2;
    trainWindow.emissiveIntensity = isNight ? 0.95 : 0.06;
    trainHeadlight.emissiveIntensity = isNight ? 2.6 : 0.55;
  };

  const applyWireframe = (enabled: boolean) => {
    for (const mat of allMaterials) {
      if (mat === contactShadow) continue;
      if ('wireframe' in mat) {
        (mat as THREE.MeshStandardMaterial).wireframe = enabled;
      }
    }
  };

  const applyClippingPlanes = (planes: THREE.Plane[]) => {
    for (const mat of allMaterials) {
      if (mat === contactShadow) continue;
      mat.clippingPlanes = planes;
      mat.clipShadows = true;
      mat.needsUpdate = true;
    }
  };

  return {
    roofTop,
    roofSoffit,
    roofEdgeFascia,
    structuralSteel,
    structuralSecondary,
    concretePrimary,
    concreteDark,
    terracottaScreen,
    curtainGlass,
    mullionFrame,
    concourseFloor,
    plazaStone,
    platformDeck,
    tactileYellow,
    ballast,
    railSteel,
    sleeperConcrete,
    asphalt,
    roadMarking,
    waterSurface,
    drainageMetal,
    cisternTranslucent,
    signage,
    departureBoard,
    retailGlow,
    interiorGlow,
    lampEmissive,
    trainBody,
    trainStripe,
    trainRoof,
    trainWindow,
    trainHeadlight,
    treeTrunk,
    foliageCanopy,
    foliagePalm,
    grassGround,
    distantHills,
    humanFigure,
    vehicleBody,
    autoRickshawGreen,
    autoRickshawYellow,
    vehicleGlass,
    tireRubber,
    fobDeck,
    handrailSteel,
    contactShadow,
    allMaterials,
    applyConcept,
    applyTimeOfDay,
    applyWireframe,
    applyClippingPlanes,
    dispose: () => {
      allMaterials.forEach((m) => m.dispose());
    },
  };
}
