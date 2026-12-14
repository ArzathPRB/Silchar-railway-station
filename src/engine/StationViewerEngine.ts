import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import {
  BIM_CATEGORY_COLORS,
  type BimCategory,
  type BimLevel,
} from '../types/bim';
import type {
  ArchitecturalConceptId,
  BimMetadata,
  CameraPreset,
  LayerKey,
  LayerVisibility,
  ParametricConfig,
  ProjectionMode,
  SectionClipConfig,
  StationMetrics,
  SustainabilityConfig,
  TimeOfDayMode,
  VisualizationMode,
} from '../types/station';
import {
  DEFAULT_CIRCULATION_CONFIG,
  type CirculationMetrics,
  type CirculationSimConfig,
  type HeatmapHoverSample,
} from '../types/circulation';
import {
  DEFAULT_MASTER_PLAN_CONFIG,
  type MasterPlanConfig,
} from '../types/masterPlan';
import { createCirculationSimulation, type BuiltCirculationSim } from './circulationSimBuilder';
import { createStationMaterials, type StationMaterialLibrary } from './materials';
import { buildStationOverlays, type BuiltOverlays } from './overlaysBuilder';
import { buildSiteMasterPlan, type BuiltSiteMasterPlan } from './siteMasterPlanBuilder';
import { buildStationModel, type BuiltStationModel } from './stationBuilder';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';

export interface EngineCallbacks {
  onReady: (metrics: StationMetrics, bimList: BimMetadata[]) => void;
  onSelectBim: (meta: BimMetadata | null) => void;
  onWalkthroughChange: (active: boolean) => void;
  onError: (message: string) => void;
  onCirculationMetrics?: (metrics: CirculationMetrics) => void;
  onHeatmapHover?: (sample: HeatmapHoverSample | null) => void;
}

const EXPLODE_OFFSETS: Record<string, number> = {
  roof: 22,
  structure: 12,
  fob: 8.5,
  facade: 5.5,
  retail: 2.5,
  interior: 0,
};

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class StationViewerEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private perspCamera: THREE.PerspectiveCamera;
  private orthoCamera: THREE.OrthographicCamera;
  private activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  private controls: OrbitControls;

  private textures: ProceduralTextureSet;
  private materials: StationMaterialLibrary;
  private model: BuiltStationModel | null = null;
  private overlays: BuiltOverlays | null = null;
  private siteMasterPlan: BuiltSiteMasterPlan | null = null;
  private masterPlanConfig: MasterPlanConfig = DEFAULT_MASTER_PLAN_CONFIG;
  private circulationSim: BuiltCirculationSim;
  private circulationConfig: CirculationSimConfig = DEFAULT_CIRCULATION_CONFIG;
  private lastParams: ParametricConfig;

  // Lighting rig
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private concourseNightLight: THREE.PointLight;
  private plazaNightLight: THREE.PointLight;

  // Clipping
  private clipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
  private sectionConfig: SectionClipConfig = {
    enabled: false,
    axis: 'z',
    position: 0,
    invert: false,
  };

  // Visual state
  private visMode: VisualizationMode = 'architecture';
  private timeOfDay: TimeOfDayMode = 'day';
  private projection: ProjectionMode = 'perspective';
  private layerVisibility: LayerVisibility;
  private wireframe = false;
  private selectedBimId: string | null = null;
  private selectionOutline: THREE.Box3Helper | null = null;
  private hiddenBimIds = new Set<string>();
  private isolatedBimIds: Set<string> | null = null;
  private hiddenLevels = new Set<BimLevel>();
  private categoryColorMode = false;
  private categoryMaterials = new Map<BimCategory, THREE.MeshStandardMaterial>();
  private savedOriginalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private sustainabilityConfig: SustainabilityConfig = {
    solarHour: 10.5,
    season: 'monsoon',
    showRainwater: true,
    showShading: true,
    annualRainfallMm: 3180,
    runoffCoefficient: 0.8,
  };

  // Smooth kinematics state (camera presets & explode view)
  private camTransitioning = false;
  private camTargetPos = new THREE.Vector3();
  private camTargetLook = new THREE.Vector3();
  private explodeCurrent = 0;
  private explodeTarget = 0;

  // Walkthrough (First-Person) state
  private walkthroughActive = false;
  private walkYaw = Math.PI;
  private walkPitch = 0.04;
  private walkDragging = false;
  private walkLastX = 0;
  private walkLastY = 0;
  private pressedKeys = new Set<string>();

  // Raycasting
  private raycaster = new THREE.Raycaster();
  private hoverRaycaster = new THREE.Raycaster();
  private lastHoverCheckMs = 0;
  private pointerDownPos = new THREE.Vector2();
  private pointerNdc = new THREE.Vector2();

  // Loop & software-WebGL pacing
  private disposed = false;
  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private clock = new THREE.Clock();
  private elapsedTime = 0;
  private resizeObserver: ResizeObserver;

  // Scratch vectors (zero GC in loop)
  private _forward = new THREE.Vector3();
  private _right = new THREE.Vector3();
  private _up = new THREE.Vector3(0, 1, 0);
  private _box = new THREE.Box3();
  private _center = new THREE.Vector3();
  private _size = new THREE.Vector3();

  // Bound event listeners for clean disposal
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    initialParams: ParametricConfig,
    initialConcept: ArchitecturalConceptId,
    initialLayers: LayerVisibility,
    initialTimeOfDay: TimeOfDayMode,
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.lastParams = { ...initialParams };
    this.layerVisibility = { ...initialLayers };
    this.timeOfDay = initialTimeOfDay;
    this.isSoftwareGl = detectSoftwareGl();

    // Initialize WebGLRenderer with ACESFilmic + SRGB + Software WebGL Guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.localClippingEnabled = true;

    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 240);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    // Scene & Mandatory Studio RoomEnvironment PMREM
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Cameras
    const aspect = w / h;
    this.perspCamera = new THREE.PerspectiveCamera(42, aspect, 0.35, 1100);
    this.perspCamera.position.set(82, 46, 98);
    this.perspCamera.layers.enableAll();

    const frustum = 95;
    this.orthoCamera = new THREE.OrthographicCamera(
      (-frustum * aspect) / 2,
      (frustum * aspect) / 2,
      frustum / 2,
      -frustum / 2,
      -400,
      1100,
    );
    this.orthoCamera.position.copy(this.perspCamera.position);
    this.orthoCamera.layers.enableAll();
    this.activeCamera = this.perspCamera;

    // OrbitControls
    this.controls = new OrbitControls(this.activeCamera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.065;
    this.controls.maxPolarAngle = Math.PI * 0.492;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 360;
    this.controls.target.set(0, 6, 4);
    this.controls.update();

    this.controls.addEventListener('start', () => {
      // Immediately cancel any scripted camera glide so controls never fight the user
      this.camTransitioning = false;
    });
    this.controls.addEventListener('change', () => {
      this.requestRender();
    });

    // Warm/Cool 3-Point + Architectural Night Lighting Rig
    this.hemiLight = new THREE.HemisphereLight(0xcbe2f7, 0x5c5b52, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.15);
    this.sunLight.position.set(85, 105, 72);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 360;
    const d = 135;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x9fc2e6, 0.55);
    this.rimLight.position.set(-90, 52, -85);
    this.scene.add(this.rimLight);

    this.concourseNightLight = new THREE.PointLight(0xffcb88, 0, 95, 1.3);
    this.concourseNightLight.position.set(0, 10, 0);
    this.scene.add(this.concourseNightLight);

    this.plazaNightLight = new THREE.PointLight(0xffd29e, 0, 95, 1.3);
    this.plazaNightLight.position.set(0, 8, 36);
    this.scene.add(this.plazaNightLight);

    // Procedural Textures & PBR Materials
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.materials = createStationMaterials(this.textures, this.isSoftwareGl);

    // Raycaster strictly queries BIM layer 1
    this.raycaster.layers.set(1);

    // Site-context & master-planning 3D module
    this.siteMasterPlan = buildSiteMasterPlan(() => this.requestRender());
    this.scene.add(
      this.siteMasterPlan.underlayGroup,
      this.siteMasterPlan.existingGroup,
      this.siteMasterPlan.boundariesGroup,
      this.siteMasterPlan.proposedContextGroup,
    );

    // V3.0 Passenger Circulation Intelligence 3D engine
    this.circulationSim = createCirculationSimulation();
    this.scene.add(this.circulationSim.rootGroup);

    // Build initial parametric station geometry
    this.rebuildModel(initialParams, initialConcept);
    this.setTimeOfDay(initialTimeOfDay);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.activeCamera);
    }

    // Bind events
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.callbacks.onError('WebGL rendering context was interrupted. Waiting for GPU recovery.');
    };
    this.onContextRestoredBound = () => {
      this.requestRender();
    };

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    dom.addEventListener('webglcontextlost', this.onContextLostBound);
    dom.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.requestRender();
  }

  // =========================================================================
  // PUBLIC API — PARAMETRIC REBUILD & VIEW CONTROLS
  // =========================================================================

  public rebuildModel(params: ParametricConfig, concept: ArchitecturalConceptId): void {
    this.lastParams = { ...params };
    this.materials.applyConcept(concept, params.facadeTransparency);

    if (this.model) {
      this.scene.remove(this.model.root);
      this.model.dispose();
      this.model = null;
    }
    if (this.overlays) {
      this.scene.remove(this.overlays.circulationGroup);
      this.scene.remove(this.overlays.sustainabilityGroup);
      this.scene.remove(this.overlays.sectionFrameGroup);
      this.overlays.dispose();
      this.overlays = null;
    }
    this.clearSelectionHighlight();
    this.savedOriginalMaterials.clear();

    this.model = buildStationModel(params, concept, this.materials);
    this.scene.add(this.model.root);

    this.overlays = buildStationOverlays(this.model);
    this.scene.add(this.overlays.circulationGroup);
    this.scene.add(this.overlays.sustainabilityGroup);
    this.scene.add(this.overlays.sectionFrameGroup);
    this.overlays.updateSun(this.sustainabilityConfig);

    // Update 3D site-context & master-planning geometry
    this.siteMasterPlan?.updateConfig(this.masterPlanConfig, this.model);

    // Rebuild V3.0 circulation navigation graph & simulation
    const circMetrics = this.circulationSim.rebuild(
      this.model,
      params,
      this.masterPlanConfig,
      this.circulationConfig,
    );
    this.callbacks.onCirculationMetrics?.(circMetrics);

    // Re-apply all active visual states cleanly
    this.applyLayerVisibilityInternal();
    this.applyBimVisibilityFilters();
    if (this.categoryColorMode) {
      this.applyCategoryColorMode();
    }
    this.applyExplodePositions(this.explodeCurrent);
    this.setSectionClip(this.sectionConfig);
    this.setVisualizationMode(this.visMode);

    if (this.selectedBimId && this.model.bimRegistry.has(this.selectedBimId)) {
      this.selectBimById(this.selectedBimId, false);
    } else {
      this.selectedBimId = null;
      this.callbacks.onSelectBim(null);
    }

    const bimList = Array.from(this.model.bimRegistry.values()).map((v) => v.meta);
    this.callbacks.onReady(this.model.metrics, bimList);
    this.requestRender();
  }

  public setVisualizationMode(mode: VisualizationMode): void {
    this.visMode = mode;
    if (!this.model || !this.overlays) return;

    // Reset mode-specific overrides
    const isCircMode = mode === 'circulation';
    this.circulationSim.rootGroup.visible = isCircMode;
    this.overlays.circulationGroup.visible =
      mode === 'masterplan' && this.masterPlanConfig.layers.showCirculation;
    this.overlays.sustainabilityGroup.visible = mode === 'sustainability';
    if (!isCircMode) {
      this.callbacks.onHeatmapHover?.(null);
    }

    if (mode === 'structure') {
      // Isolate structural elements clearly
      const structVisible: LayerKey[] = ['structure', 'fob', 'platforms', 'context'];
      (Object.keys(this.model.layers) as LayerKey[]).forEach((k) => {
        this.model!.layers[k].visible = this.layerVisibility[k] && structVisible.includes(k);
      });
      if (this.siteMasterPlan) {
        this.siteMasterPlan.existingGroup.visible = false;
        this.siteMasterPlan.boundariesGroup.visible = false;
        this.siteMasterPlan.proposedContextGroup.visible = false;
      }
    } else {
      this.applyLayerVisibilityInternal();
    }

    if (mode === 'sustainability') {
      const sunPos = this.overlays.updateSun(this.sustainabilityConfig);
      this.sunLight.position.copy(sunPos);
    } else {
      this.applyLightingForTimeOfDay();
    }

    this.requestRender();
  }

  public setMasterPlanConfig(config: MasterPlanConfig): void {
    this.masterPlanConfig = config;
    if (this.model && this.siteMasterPlan) {
      this.siteMasterPlan.updateConfig(config, this.model);
      const circMetrics = this.circulationSim.rebuild(
        this.model,
        this.lastParams,
        config,
        this.circulationConfig,
      );
      this.callbacks.onCirculationMetrics?.(circMetrics);
      this.setVisualizationMode(this.visMode);
    }
    this.requestRender();
  }

  public setCirculationConfig(config: CirculationSimConfig): void {
    this.circulationConfig = config;
    const metrics = this.circulationSim.applyConfig(config);
    this.callbacks.onCirculationMetrics?.(metrics);
    this.requestRender();
  }

  public resetCirculationSimulation(): void {
    this.circulationSim.resetSimulation();
    this.callbacks.onCirculationMetrics?.(this.circulationSim.getMetrics());
    this.requestRender();
  }

  public getCirculationMetrics(): CirculationMetrics {
    return this.circulationSim.getMetrics();
  }

  public focusWorldPoint(x: number, y: number, z: number, dist = 36): void {
    if (this.walkthroughActive) this.exitWalkthrough();
    const target = new THREE.Vector3(x, y, z);
    const pos = new THREE.Vector3(x + dist * 0.55, y + dist * 0.48, z + dist * 0.72);
    if (this.isSoftwareGl) {
      this.activeCamera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
    } else {
      this.camTargetLook.copy(target);
      this.camTargetPos.copy(pos);
      this.camTransitioning = true;
    }
    this.requestRender();
  }

  public setSustainabilityConfig(config: SustainabilityConfig): void {
    this.sustainabilityConfig = { ...config };
    if (this.overlays) {
      const sunPos = this.overlays.updateSun(config);
      if (this.visMode === 'sustainability') {
        this.sunLight.position.copy(sunPos);
      }
    }
    this.requestRender();
  }

  public setLayerVisibility(layers: LayerVisibility): void {
    this.layerVisibility = { ...layers };
    this.setVisualizationMode(this.visMode);
  }

  public setTimeOfDay(mode: TimeOfDayMode): void {
    this.timeOfDay = mode;
    this.materials.applyTimeOfDay(mode);
    this.applyLightingForTimeOfDay();
    this.requestRender();
  }

  private applyLightingForTimeOfDay(): void {
    const isNight = this.timeOfDay === 'night';
    if (isNight) {
      const skyHex = 0x101622;
      this.scene.background = new THREE.Color(skyHex);
      this.scene.fog = new THREE.FogExp2(skyHex, 0.0024);
      this.hemiLight.color.setHex(0x283a56);
      this.hemiLight.groundColor.setHex(0x16181e);
      this.hemiLight.intensity = 0.62;
      this.sunLight.color.setHex(0x88aad8);
      this.sunLight.intensity = 0.68;
      if (this.visMode !== 'sustainability') {
        this.sunLight.position.set(-70, 90, -60);
      }
      this.rimLight.intensity = 0.35;
      this.concourseNightLight.intensity = 68;
      this.plazaNightLight.intensity = 52;
      this.renderer.toneMappingExposure = 1.05;
    } else {
      const skyHex = 0xcfdce6;
      this.scene.background = new THREE.Color(skyHex);
      this.scene.fog = new THREE.FogExp2(skyHex, 0.0018);
      this.hemiLight.color.setHex(0xd4e8fa);
      this.hemiLight.groundColor.setHex(0x636154);
      this.hemiLight.intensity = 0.92;
      this.sunLight.color.setHex(0xfff1d6);
      this.sunLight.intensity = 2.15;
      if (this.visMode !== 'sustainability') {
        this.sunLight.position.set(85, 105, 72);
      }
      this.rimLight.intensity = 0.52;
      this.concourseNightLight.intensity = 0;
      this.plazaNightLight.intensity = 0;
      this.renderer.toneMappingExposure = 1.08;
    }
  }

  public setWireframe(enabled: boolean): void {
    this.wireframe = enabled;
    this.materials.applyWireframe(enabled);
    this.categoryMaterials.forEach((m) => {
      m.wireframe = enabled;
      m.needsUpdate = true;
    });
    this.requestRender();
  }

  public getBuiltModel(): BuiltStationModel | null {
    return this.model;
  }

  public setHiddenBimIds(ids: Set<string>): void {
    this.hiddenBimIds = new Set(ids);
    this.applyBimVisibilityFilters();
    this.requestRender();
  }

  public setIsolatedBimIds(ids: Set<string> | null): void {
    this.isolatedBimIds = ids ? new Set(ids) : null;
    this.applyBimVisibilityFilters();
    this.requestRender();
  }

  public setHiddenLevels(levels: Set<BimLevel>): void {
    this.hiddenLevels = new Set(levels);
    this.applyBimVisibilityFilters();
    this.requestRender();
  }

  public setCategoryColorMode(enabled: boolean): void {
    if (this.categoryColorMode === enabled) return;
    this.categoryColorMode = enabled;
    this.applyCategoryColorMode();
    this.requestRender();
  }

  public setProjection(mode: ProjectionMode): void {
    if (this.projection === mode) return;
    if (this.walkthroughActive && mode === 'orthographic') {
      this.exitWalkthrough();
    }
    this.projection = mode;

    const prevPos = this.activeCamera.position.clone();
    const target = this.controls.target.clone();
    const dist = prevPos.distanceTo(target);

    if (mode === 'orthographic') {
      const aspect = Math.max(this.container.clientWidth, 1) / Math.max(this.container.clientHeight, 1);
      const frustum = Math.max(36, dist * 0.85);
      this.orthoCamera.left = (-frustum * aspect) / 2;
      this.orthoCamera.right = (frustum * aspect) / 2;
      this.orthoCamera.top = frustum / 2;
      this.orthoCamera.bottom = -frustum / 2;
      this.orthoCamera.zoom = 1;
      this.orthoCamera.position.copy(prevPos);
      this.orthoCamera.updateProjectionMatrix();
      this.activeCamera = this.orthoCamera;
    } else {
      this.perspCamera.position.copy(prevPos);
      this.perspCamera.updateProjectionMatrix();
      this.activeCamera = this.perspCamera;
    }

    this.controls.object = this.activeCamera;
    this.controls.target.copy(target);
    this.controls.update();
    this.requestRender();
  }

  public setCameraPreset(preset: CameraPreset): void {
    const b = this.model?.bounds;
    const L = b?.stationLength ?? 120;
    const W = b?.stationWidth ?? 32;
    const trackMidZ = b ? -W * 0.5 - b.trackSpanZ * 0.35 : -26;

    if (preset === 'walkthrough') {
      this.enterWalkthrough();
      return;
    }

    if (this.walkthroughActive) {
      this.exitWalkthrough();
    }

    const look = new THREE.Vector3(0, 6.5, 0);
    const pos = new THREE.Vector3();

    switch (preset) {
      case 'aerial':
        pos.set(L * 0.72, 48, W * 1.45 + 52);
        look.set(0, 6, 4);
        break;
      case 'front':
        pos.set(0, 14, W * 0.5 + 98);
        look.set(0, 7.5, 0);
        break;
      case 'rear':
        pos.set(0, 18, trackMidZ - 95);
        look.set(0, 7, trackMidZ * 0.4);
        break;
      case 'side':
        pos.set(L * 0.5 + 95, 16, -6);
        look.set(0, 6.5, -6);
        break;
      case 'top':
        pos.set(0, 185, 8);
        look.set(0, 0, 2);
        break;
    }

    if (this.isSoftwareGl) {
      this.activeCamera.position.copy(pos);
      this.controls.target.copy(look);
      this.controls.update();
      this.camTransitioning = false;
    } else {
      this.camTargetPos.copy(pos);
      this.camTargetLook.copy(look);
      this.camTransitioning = true;
    }
    this.requestRender();
  }

  public setExplodeFactor(factor: number): void {
    this.explodeTarget = THREE.MathUtils.clamp(factor, 0, 1);
    if (this.isSoftwareGl) {
      this.explodeCurrent = this.explodeTarget;
      this.applyExplodePositions(this.explodeCurrent);
    }
    this.requestRender();
  }

  public setSectionClip(config: SectionClipConfig): void {
    this.sectionConfig = { ...config };
    const b = this.model?.bounds;
    const maxRange =
      config.axis === 'x'
        ? (b?.stationLength ?? 120) * 0.65
        : config.axis === 'z'
          ? ((b?.stationWidth ?? 32) + (b?.trackSpanZ ?? 45) + 40) * 0.55
          : (b?.buildingHeight ?? 14) + 8;

    const coord =
      config.axis === 'y'
        ? THREE.MathUtils.mapLinear(config.position, -1, 1, 1.2, maxRange)
        : config.position * maxRange;

    const sign = config.invert ? 1 : -1;
    if (config.axis === 'x') this.clipPlane.set(new THREE.Vector3(sign, 0, 0), -sign * coord);
    else if (config.axis === 'y') this.clipPlane.set(new THREE.Vector3(0, sign, 0), -sign * coord);
    else this.clipPlane.set(new THREE.Vector3(0, 0, sign), -sign * coord);

    const planes = config.enabled ? [this.clipPlane] : [];
    this.materials.applyClippingPlanes(planes);
    this.categoryMaterials.forEach((m) => {
      m.clippingPlanes = planes;
      m.needsUpdate = true;
    });
    this.overlays?.updateSectionFrame(config.enabled, config.axis, coord);
    this.requestRender();
  }

  private computeBimEntryWorldBox(obj: THREE.Object3D, bimId: string, outBox: THREE.Box3): void {
    outBox.makeEmpty();
    const geomBox = new THREE.Box3();
    const instMat = new THREE.Matrix4();
    const worldMat = new THREE.Matrix4();
    const tempBox = new THREE.Box3();

    obj.traverse((child) => {
      const inst = child as THREE.InstancedMesh;
      const mesh = child as THREE.Mesh;
      if (inst.isInstancedMesh && inst.geometry) {
        inst.updateWorldMatrix(true, false);
        if (!inst.geometry.boundingBox) inst.geometry.computeBoundingBox();
        if (!inst.geometry.boundingBox) return;
        geomBox.copy(inst.geometry.boundingBox);
        const instIds = inst.userData.instanceBimIds as string[] | undefined;
        for (let i = 0; i < inst.count; i++) {
          if (instIds && instIds[i] !== bimId) continue;
          inst.getMatrixAt(i, instMat);
          const sx = Math.hypot(instMat.elements[0], instMat.elements[1], instMat.elements[2]);
          if (sx < 1e-5) continue;
          worldMat.multiplyMatrices(inst.matrixWorld, instMat);
          tempBox.copy(geomBox).applyMatrix4(worldMat);
          outBox.union(tempBox);
        }
      } else if (mesh.isMesh && mesh.geometry) {
        mesh.updateWorldMatrix(true, false);
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        if (!mesh.geometry.boundingBox) return;
        tempBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        outBox.union(tempBox);
      }
    });
  }

  public selectBimById(id: string | null, focusCamera = false): void {
    this.clearSelectionHighlight();
    this.selectedBimId = id;

    if (!id || !this.model) {
      this.callbacks.onSelectBim(null);
      this.requestRender();
      return;
    }

    const entry = this.model.bimRegistry.get(id);
    if (!entry) {
      this.callbacks.onSelectBim(null);
      this.requestRender();
      return;
    }

    this.computeBimEntryWorldBox(entry.object, id, this._box);
    if (!this._box.isEmpty()) {
      this.selectionOutline = new THREE.Box3Helper(this._box.clone(), 0xf59e0b);
      this.scene.add(this.selectionOutline);

      if (focusCamera) {
        this._box.getCenter(this._center);
        this._box.getSize(this._size);
        const radius = Math.max(16, this._size.length() * 0.62);
        const offset = new THREE.Vector3(radius * 0.68, radius * 0.45, radius * 0.85);
        if (this.walkthroughActive) this.exitWalkthrough();
        if (this.isSoftwareGl) {
          this.activeCamera.position.copy(this._center).add(offset);
          this.controls.target.copy(this._center);
          this.controls.update();
        } else {
          this.camTargetLook.copy(this._center);
          this.camTargetPos.copy(this._center).add(offset);
          this.camTransitioning = true;
        }
      }
    }

    this.callbacks.onSelectBim(entry.meta);
    this.requestRender();
  }

  public exitWalkthrough(): void {
    if (!this.walkthroughActive) return;
    this.walkthroughActive = false;
    this.walkDragging = false;
    this.pressedKeys.clear();
    this.controls.enabled = true;
    const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.perspCamera.quaternion);
    this.controls.target.copy(this.perspCamera.position).addScaledVector(lookDir, 18);
    this.controls.update();
    this.callbacks.onWalkthroughChange(false);
    this.requestRender();
  }

  public moveWalkthroughStep(dx: number, dz: number): void {
    if (!this.walkthroughActive) return;
    const step = 3.2;
    this._forward.set(-Math.sin(this.walkYaw), 0, -Math.cos(this.walkYaw)).normalize();
    this._right.crossVectors(this._forward, this._up).normalize();
    this.perspCamera.position.addScaledVector(this._forward, dz * step);
    this.perspCamera.position.addScaledVector(this._right, dx * step);
    this.perspCamera.position.y = 2.15;
    this.requestRender();
  }

  public exportPngScreenshot(): string {
    this.renderer.render(this.scene, this.activeCamera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  public async exportGlbModel(): Promise<Blob> {
    if (!this.model) {
      throw new Error('Station model is not initialized.');
    }
    const exporter = new GLTFExporter();
    return new Promise((resolve, reject) => {
      exporter.parse(
        this.model!.root,
        (result) => {
          if (result instanceof ArrayBuffer) {
            resolve(new Blob([result], { type: 'model/gltf-binary' }));
          } else {
            const json = JSON.stringify(result);
            resolve(new Blob([json], { type: 'application/json' }));
          }
        },
        (err) => {
          reject(err instanceof Error ? err : new Error('GLB export failed'));
        },
        { binary: true, onlyVisible: true },
      );
    });
  }

  public async exportGltfModel(): Promise<Blob> {
    if (!this.model) {
      throw new Error('Station model is not initialized.');
    }
    const exporter = new GLTFExporter();
    return new Promise((resolve, reject) => {
      exporter.parse(
        this.model!.root,
        (result) => {
          const json = JSON.stringify(result, null, 2);
          resolve(new Blob([json], { type: 'model/gltf+json' }));
        },
        (err) => {
          reject(err instanceof Error ? err : new Error('GLTF export failed'));
        },
        { binary: false, onlyVisible: true },
      );
    });
  }

  public exportObjModel(): Blob {
    if (!this.model) {
      throw new Error('Station model is not initialized.');
    }
    this.model.root.updateWorldMatrix(true, true);
    const exportRoot = new THREE.Group();
    exportRoot.name = 'SCL_Station_Conceptual_BIM';
    const instMat = new THREE.Matrix4();

    const isObjVisible = (o: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = o;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    };

    this.model.root.traverse((child) => {
      if (!isObjVisible(child)) return;
      const inst = child as THREE.InstancedMesh;
      const mesh = child as THREE.Mesh;

      if (inst.isInstancedMesh && inst.geometry) {
        const instIds = inst.userData.instanceBimIds as string[] | undefined;
        const fallbackId = (inst.userData.bimId as string | undefined) || inst.name || 'BIM_Instance';
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, instMat);
          const sx = Math.hypot(instMat.elements[0], instMat.elements[1], instMat.elements[2]);
          if (sx < 1e-5) continue;
          const clone = new THREE.Mesh(inst.geometry, inst.material);
          clone.name = (instIds && instIds[i]) || `${fallbackId}_${i + 1}`;
          clone.matrixAutoUpdate = false;
          clone.matrix.multiplyMatrices(inst.matrixWorld, instMat);
          clone.matrixWorld.copy(clone.matrix);
          exportRoot.add(clone);
        }
      } else if (mesh.isMesh && mesh.geometry) {
        const clone = new THREE.Mesh(mesh.geometry, mesh.material);
        clone.name =
          (mesh.userData.bimId as string | undefined) ||
          (mesh.parent?.userData?.bimId as string | undefined) ||
          mesh.name ||
          'BIM_Mesh';
        clone.matrixAutoUpdate = false;
        clone.matrix.copy(mesh.matrixWorld);
        clone.matrixWorld.copy(mesh.matrixWorld);
        exportRoot.add(clone);
      }
    });

    const exporter = new OBJExporter();
    const body = exporter.parse(exportRoot);
    exportRoot.clear();
    const header =
      '# SCL Silchar Railway Station Conceptual BIM (OBJ Geometry Export)\n' +
      '# Units: Metres (1 unit = 1 m), Right-Handed Y-Up\n';
    return new Blob([header + body], { type: 'text/plain;charset=utf-8' });
  }

  // =========================================================================
  // INTERNAL HELPERS — WALKTHROUGH, RAYCASTING, RENDER SCHEDULER
  // =========================================================================

  private enterWalkthrough(): void {
    if (this.projection === 'orthographic') {
      this.setProjection('perspective');
    }
    this.camTransitioning = false;
    this.walkthroughActive = true;
    this.controls.enabled = false;
    const W = this.model?.bounds.stationWidth ?? 32;
    // Start at eye-level in the Arrival Plaza looking straight into the grand double-height portal
    this.perspCamera.position.set(0, 2.15, W * 0.5 + 22);
    this.walkYaw = 0;
    this.walkPitch = 0.08;
    this.applyWalkOrientation();
    this.callbacks.onWalkthroughChange(true);
    this.requestRender();
  }

  private applyWalkOrientation(): void {
    const euler = new THREE.Euler(this.walkPitch, this.walkYaw, 0, 'YXZ');
    this.perspCamera.quaternion.setFromEuler(euler);
  }

  private applyLayerVisibilityInternal(): void {
    if (!this.model) return;
    const mp = this.masterPlanConfig.layers;
    (Object.keys(this.model.layers) as LayerKey[]).forEach((k) => {
      let visible = this.layerVisibility[k];
      if (!mp.showProposed && ['roof', 'structure', 'facade', 'interior', 'retail', 'plazas', 'vehicles', 'fob', 'platforms'].includes(k)) {
        visible = false;
      }
      if (k === 'plazas' && !mp.showPlazas) visible = false;
      if (k === 'vehicles' && !mp.showMultimodal && !mp.showParking) visible = false;
      if (k === 'fob' && !mp.showPlatformConnectivity) visible = false;
      this.model!.layers[k].visible = visible;
    });
    if (this.siteMasterPlan) {
      this.siteMasterPlan.existingGroup.visible =
        this.layerVisibility.existingContext && mp.showExisting;
      this.siteMasterPlan.boundariesGroup.visible =
        this.layerVisibility.siteBoundaries && mp.showBoundariesAndSetbacks;
      this.siteMasterPlan.proposedContextGroup.visible =
        this.layerVisibility.context && mp.showProposed;
    }
  }

  private applyExplodePositions(factor: number): void {
    if (!this.model) return;
    const eg = this.model.explodeGroups;
    eg.roof.position.y = factor * EXPLODE_OFFSETS.roof;
    eg.structure.position.y = factor * EXPLODE_OFFSETS.structure;
    eg.fob.position.y = factor * EXPLODE_OFFSETS.fob;
    eg.facade.position.y = factor * EXPLODE_OFFSETS.facade;
    eg.retail.position.y = factor * EXPLODE_OFFSETS.retail;
    eg.interior.position.y = factor * EXPLODE_OFFSETS.interior;
  }

  private isBimIdHiddenByBrowser(id: string): boolean {
    if (!this.model) return false;
    const entry = this.model.bimRegistry.get(id);
    if (!entry) return false;
    if (this.hiddenBimIds.has(id)) return true;
    if (this.hiddenLevels.has(entry.meta.level)) return true;
    if (this.isolatedBimIds !== null && !this.isolatedBimIds.has(id)) return true;
    return false;
  }

  private applyBimVisibilityFilters(): void {
    if (!this.model) return;

    this.model.root.traverse((child) => {
      const inst = child as THREE.InstancedMesh;
      if (!inst.isInstancedMesh) return;
      const instIds = inst.userData.instanceBimIds as string[] | undefined;
      if (!instIds || instIds.length === 0) return;

      if (!inst.userData.origMatrices) {
        inst.userData.origMatrices = new Float32Array(inst.instanceMatrix.array);
      }
      const orig = inst.userData.origMatrices as Float32Array;
      const arr = inst.instanceMatrix.array as Float32Array;
      let changed = false;

      for (let i = 0; i < inst.count; i++) {
        const id = instIds[i];
        const hidden = id ? this.isBimIdHiddenByBrowser(id) : false;
        const off = i * 16;
        if (hidden) {
          for (let k = 0; k < 16; k++) {
            const v = k < 12 ? 0 : orig[off + k];
            if (arr[off + k] !== v) {
              arr[off + k] = v;
              changed = true;
            }
          }
        } else {
          for (let k = 0; k < 16; k++) {
            const v = orig[off + k];
            if (arr[off + k] !== v) {
              arr[off + k] = v;
              changed = true;
            }
          }
        }
      }

      if (changed) {
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
      }
    });

    this.model.bimRegistry.forEach((entry, id) => {
      const obj = entry.object as THREE.Object3D;
      if (obj && obj.isObject3D) {
        obj.visible = !this.isBimIdHiddenByBrowser(id);
      }
    });
  }

  private getOrCreateCategoryMaterial(category: BimCategory): THREE.MeshStandardMaterial {
    const existing = this.categoryMaterials.get(category);
    if (existing) return existing;
    const hex = BIM_CATEGORY_COLORS[category] ?? '#94a3b8';
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(hex),
      roughness: 0.56,
      metalness: 0.14,
      wireframe: this.wireframe,
      clippingPlanes: this.sectionConfig.enabled ? [this.clipPlane] : [],
      transparent: category === 'Windows',
      opacity: category === 'Windows' ? 0.58 : 1,
      side: category === 'Roofs' || category === 'Landscape' ? THREE.DoubleSide : THREE.FrontSide,
    });
    this.categoryMaterials.set(category, mat);
    return mat;
  }

  private applyCategoryColorMode(): void {
    if (!this.model) return;
    if (!this.categoryColorMode) {
      this.savedOriginalMaterials.forEach((origMat, mesh) => {
        mesh.material = origMat;
      });
      return;
    }

    this.model.root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!(mesh.isMesh || (child as THREE.InstancedMesh).isInstancedMesh)) return;
      if (!this.savedOriginalMaterials.has(mesh)) {
        this.savedOriginalMaterials.set(mesh, mesh.material);
      }
      const instIds = mesh.userData.instanceBimIds as string[] | undefined;
      const bimId =
        (mesh.userData.bimId as string | undefined) ||
        (instIds && instIds[0]) ||
        (mesh.parent?.userData?.bimId as string | undefined);
      const entry = bimId ? this.model?.bimRegistry.get(bimId) : undefined;
      const cat: BimCategory =
        (mesh.userData.bimCategory as BimCategory | undefined) ||
        entry?.meta.category ||
        'Circulation elements';
      mesh.material = this.getOrCreateCategoryMaterial(cat);
    });
  }

  private clearSelectionHighlight(): void {
    if (this.selectionOutline) {
      this.scene.remove(this.selectionOutline);
      this.selectionOutline.dispose();
      this.selectionOutline = null;
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    this.pointerDownPos.set(e.clientX, e.clientY);
    if (this.walkthroughActive) {
      this.walkDragging = true;
      this.walkLastX = e.clientX;
      this.walkLastY = e.clientY;
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.walkthroughActive && this.walkDragging) {
      const dx = e.clientX - this.walkLastX;
      const dy = e.clientY - this.walkLastY;
      this.walkLastX = e.clientX;
      this.walkLastY = e.clientY;
      this.walkYaw -= dx * 0.0042;
      this.walkPitch = THREE.MathUtils.clamp(this.walkPitch - dy * 0.0035, -0.65, 0.72);
      this.applyWalkOrientation();
      this.requestRender();
      return;
    }

    if (
      this.visMode === 'circulation' &&
      this.circulationSim.rootGroup.visible &&
      this.circulationConfig.layers.showHeatmap &&
      e.target === this.renderer.domElement
    ) {
      const now = performance.now();
      if (now - this.lastHoverCheckMs < 90) return;
      this.lastHoverCheckMs = now;

      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.hoverRaycaster.setFromCamera(this.pointerNdc, this.activeCamera);
      const hits = this.hoverRaycaster.intersectObjects(this.circulationSim.heatmapTargets, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        this.callbacks.onHeatmapHover?.(this.circulationSim.sampleHeatmapAt(pt.x, pt.z));
      } else {
        this.callbacks.onHeatmapHover?.(null);
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (this.walkthroughActive) {
      this.walkDragging = false;
      return;
    }

    // Only treat as a click selection if pointer moved < 5px (distinguishes orbit drag vs click)
    const moveDist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (moveDist > 5 || !this.model) return;
    if (e.target !== this.renderer.domElement) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.activeCamera);
    const hits = this.raycaster.intersectObjects(this.model.root.children, true);

    for (const hit of hits) {
      // Skip hidden layers
      let curr: THREE.Object3D | null = hit.object;
      let visible = true;
      while (curr) {
        if (!curr.visible) {
          visible = false;
          break;
        }
        curr = curr.parent;
      }
      if (!visible) continue;

      let bimId: string | undefined;
      const instIds = hit.object.userData.instanceBimIds as string[] | undefined;
      if (hit.instanceId !== undefined && instIds) {
        const inst = hit.object as THREE.InstancedMesh;
        const m = new THREE.Matrix4();
        inst.getMatrixAt(hit.instanceId, m);
        const sx = Math.hypot(m.elements[0], m.elements[1], m.elements[2]);
        if (sx < 1e-5) continue;
        bimId = instIds[hit.instanceId];
      } else {
        bimId = hit.object.userData.bimId as string | undefined;
      }

      if (bimId && this.model.bimRegistry.has(bimId) && !this.isBimIdHiddenByBrowser(bimId)) {
        this.selectBimById(bimId, false);
        return;
      }
    }

    if (this.visMode === 'bim') {
      this.selectBimById(null, false);
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.walkthroughActive) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      this.pressedKeys.add(e.code);
      this.requestRender();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.pressedKeys.delete(e.code);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    const aspect = w / h;

    this.perspCamera.aspect = aspect;
    this.perspCamera.updateProjectionMatrix();

    const frustum = this.orthoCamera.top - this.orthoCamera.bottom;
    this.orthoCamera.left = (-frustum * aspect) / 2;
    this.orthoCamera.right = (frustum * aspect) / 2;
    this.orthoCamera.updateProjectionMatrix();

    this.renderer.setSize(w, h);
    this.requestRender();
  }

  private needsContinuousFrames(): boolean {
    const simAnimating = this.visMode === 'circulation' && this.circulationConfig.isPlaying;
    const animatingOverlays =
      simAnimating ||
      (this.visMode === 'masterplan' && this.masterPlanConfig.layers.showCirculation) ||
      (this.visMode === 'sustainability' && this.sustainabilityConfig.showRainwater);
    const explodeMoving = Math.abs(this.explodeCurrent - this.explodeTarget) > 0.002;
    const walking = this.walkthroughActive && this.pressedKeys.size > 0;
    return animatingOverlays || explodeMoving || this.camTransitioning || walking;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  public requestRender(): void {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;
      const dt = Math.min(this.clock.getDelta(), 0.08);
      this.elapsedTime += dt;

      this.stepSimulation(dt);
      this.renderer.render(this.scene, this.activeCamera);

      const done = () => {
        this.renderBusy = false;
        if (this.disposed) return;
        if (this.renderDirty || this.needsContinuousFrames()) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  private stepSimulation(dt: number): void {
    // 1. Damped camera preset glide
    if (this.camTransitioning && !this.walkthroughActive) {
      const lambda = 6.5;
      this.activeCamera.position.x = THREE.MathUtils.damp(
        this.activeCamera.position.x,
        this.camTargetPos.x,
        lambda,
        dt,
      );
      this.activeCamera.position.y = THREE.MathUtils.damp(
        this.activeCamera.position.y,
        this.camTargetPos.y,
        lambda,
        dt,
      );
      this.activeCamera.position.z = THREE.MathUtils.damp(
        this.activeCamera.position.z,
        this.camTargetPos.z,
        lambda,
        dt,
      );
      this.controls.target.x = THREE.MathUtils.damp(
        this.controls.target.x,
        this.camTargetLook.x,
        lambda,
        dt,
      );
      this.controls.target.y = THREE.MathUtils.damp(
        this.controls.target.y,
        this.camTargetLook.y,
        lambda,
        dt,
      );
      this.controls.target.z = THREE.MathUtils.damp(
        this.controls.target.z,
        this.camTargetLook.z,
        lambda,
        dt,
      );
      if (
        this.activeCamera.position.distanceTo(this.camTargetPos) < 0.2 &&
        this.controls.target.distanceTo(this.camTargetLook) < 0.15
      ) {
        this.activeCamera.position.copy(this.camTargetPos);
        this.controls.target.copy(this.camTargetLook);
        this.camTransitioning = false;
      }
    }

    // 2. First-person walkthrough movement
    if (this.walkthroughActive && this.pressedKeys.size > 0) {
      const speed = 16 * dt;
      this._forward.set(-Math.sin(this.walkYaw), 0, -Math.cos(this.walkYaw)).normalize();
      this._right.crossVectors(this._forward, this._up).normalize();
      if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) {
        this.perspCamera.position.addScaledVector(this._forward, speed);
      }
      if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) {
        this.perspCamera.position.addScaledVector(this._forward, -speed);
      }
      if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) {
        this.perspCamera.position.addScaledVector(this._right, speed);
      }
      if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) {
        this.perspCamera.position.addScaledVector(this._right, -speed);
      }
      this.perspCamera.position.y = 2.15;
    }

    // 3. Smoothly damped exploded axonometric layer separation
    if (Math.abs(this.explodeCurrent - this.explodeTarget) > 0.001) {
      this.explodeCurrent = THREE.MathUtils.damp(this.explodeCurrent, this.explodeTarget, 7.0, dt);
      if (Math.abs(this.explodeCurrent - this.explodeTarget) < 0.002) {
        this.explodeCurrent = this.explodeTarget;
      }
      this.applyExplodePositions(this.explodeCurrent);
    }

    // 4. OrbitControls update
    if (!this.walkthroughActive) {
      this.controls.update();
    }

    // 5. Animated circulation & monsoon overlays
    this.overlays?.updateAnimation(this.elapsedTime);
    if (this.circulationSim.step(dt, this.circulationConfig)) {
      this.callbacks.onCirculationMetrics?.(this.circulationSim.getMetrics());
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    dom.removeEventListener('webglcontextlost', this.onContextLostBound);
    dom.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.clearSelectionHighlight();
    this.savedOriginalMaterials.clear();
    this.categoryMaterials.forEach((m) => m.dispose());
    this.categoryMaterials.clear();
    this.controls.dispose();
    this.model?.dispose();
    this.overlays?.dispose();
    this.circulationSim.dispose();
    this.siteMasterPlan?.dispose();
    this.materials.dispose();
    this.textures.dispose();
    if (this.scene.environment) {
      this.scene.environment.dispose();
    }
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
