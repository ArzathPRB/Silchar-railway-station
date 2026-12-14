import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { BottomToolbar } from './components/BottomToolbar';
import { LeftPanel } from './components/LeftPanel';
import { MasterPlan2DView, type MasterPlan2DHandle } from './components/MasterPlan2DView';
import { PortfolioModal } from './components/PortfolioModal';
import { RightPanel, type RightPanelTab } from './components/RightPanel';
import { TopToolbar } from './components/TopToolbar';
import {
  computeEnvironmentalAnalysis,
  computeExactStationMetrics,
  generateDesignAlternatives,
  validateStationDesign,
} from './engine/computationalEngine';
import { computeQuantityTakeoff, runBimQaQc } from './engine/bimAnalytics';
import {
  buildAndValidateIfc4Step,
  buildArchitecturalPlanSvg,
  buildBimPropertiesJson,
  buildBimQtoCsv,
  triggerBlobDownload,
} from './engine/exportBimFormats';
import { exportCirculationAnalysisPng } from './engine/exportCirculationPng';
import {
  exportDesignParametersJson,
  exportOptimizationComparisonPng,
  exportQuantitiesCsv,
} from './engine/exportOptimization';
import { StationViewerEngine } from './engine/StationViewerEngine';
import {
  loadQtoRatesInr,
  saveQtoRatesInr,
  type BimLevel,
  type QtoRatesInr,
} from './types/bim';
import {
  loadCirculationConfig,
  saveCirculationConfig,
  type CirculationMetrics,
  type CirculationScenario,
  type CirculationSimConfig,
  type HeatmapHoverSample,
} from './types/circulation';
import {
  loadMasterPlanConfig,
  saveMasterPlanConfig,
  type MasterPlanConfig,
  type MasterPlanToolMode,
} from './types/masterPlan';
import {
  loadDesignConstraints,
  saveDesignConstraints,
  type DesignConstraints,
  type GenerativeAlternative,
} from './types/optimization';
import {
  ARCHITECTURAL_CONCEPTS,
  DEFAULT_LAYERS,
  PORTFOLIO_INFO,
  loadPersistedState,
  savePersistedState,
  type ArchitecturalConceptId,
  type BimMetadata,
  type CameraPreset,
  type LayerKey,
  type LayerVisibility,
  type ParametricConfig,
  type ProjectionMode,
  type SectionClipConfig,
  type StationMetrics,
  type SustainabilityConfig,
  type TimeOfDayMode,
  type VisualizationMode,
} from './types/station';

export default function App() {
  const initialPersisted = useRef(loadPersistedState());
  const initialMasterPlan = useRef(loadMasterPlanConfig());
  const initialCirculation = useRef(loadCirculationConfig());
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<StationViewerEngine | null>(null);
  const masterPlan2DRef = useRef<MasterPlan2DHandle | null>(null);
  const rebuildTimerRef = useRef<number | null>(null);

  // Core Architectural & Parametric State
  const [concept, setConcept] = useState<ArchitecturalConceptId>(initialPersisted.current.concept);
  const [params, setParams] = useState<ParametricConfig>(initialPersisted.current.params);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDayMode>(initialPersisted.current.timeOfDay);
  const [visMode, setVisMode] = useState<VisualizationMode>('architecture');
  const [layers, setLayers] = useState<LayerVisibility>(() => ({ ...DEFAULT_LAYERS }));
  const [wireframe, setWireframe] = useState(false);

  // V2.0 Site Context & Master Plan State
  const [masterPlanConfig, setMasterPlanConfig] = useState<MasterPlanConfig>(
    initialMasterPlan.current,
  );
  const [is2DPlan, setIs2DPlan] = useState(false);
  const [mpToolMode, setMpToolMode] = useState<MasterPlanToolMode>('pan');

  // V3.0 Passenger Circulation Intelligence State
  const [circulationConfig, setCirculationConfig] = useState<CirculationSimConfig>(
    initialCirculation.current,
  );
  const [circulationMetrics, setCirculationMetrics] = useState<CirculationMetrics | null>(null);
  const [hoveredHeatmap, setHoveredHeatmap] = useState<HeatmapHoverSample | null>(null);

  // Camera & Spatial State
  const [activePreset, setActivePreset] = useState<CameraPreset>('aerial');
  const [projection, setProjection] = useState<ProjectionMode>('perspective');
  const [walkthroughActive, setWalkthroughActive] = useState(false);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [sectionClip, setSectionClip] = useState<SectionClipConfig>({
    enabled: false,
    axis: 'z',
    position: 0,
    invert: false,
  });
  const initialConstraints = useRef(loadDesignConstraints());
  const [constraints, setConstraints] = useState<DesignConstraints>(initialConstraints.current);

  const [sustainability, setSustainability] = useState<SustainabilityConfig>({
    solarHour: 10.5,
    season: 'monsoon',
    showRainwater: true,
    showShading: true,
    annualRainfallMm: 3180,
    runoffCoefficient: 0.8,
  });

  // BIM & Live Metrics
  const [metrics, setMetrics] = useState<StationMetrics | null>(null);
  const [bimList, setBimList] = useState<BimMetadata[]>([]);
  const [selectedBim, setSelectedBim] = useState<BimMetadata | null>(null);

  // V5.0 BIM Browser, QTO, QA/QC & Exchange State
  const [hiddenBimIds, setHiddenBimIds] = useState<Set<string>>(() => new Set());
  const [isolatedBimIds, setIsolatedBimIds] = useState<Set<string> | null>(null);
  const [hiddenLevels, setHiddenLevels] = useState<Set<BimLevel>>(() => new Set());
  const [categoryColorMode, setCategoryColorMode] = useState(false);
  const initialQtoRates = useRef(loadQtoRatesInr());
  const [qtoRates, setQtoRates] = useState<QtoRatesInr>(initialQtoRates.current);

  // V4.0 Live Computed Geometry, Environmental, Generative & Validation Data
  const liveMetrics = useMemo(
    () => computeExactStationMetrics(params, concept, sustainability, masterPlanConfig),
    [params, concept, sustainability, masterPlanConfig],
  );
  const effectiveMetrics = liveMetrics ?? metrics;
  const envMetrics = useMemo(
    () => computeEnvironmentalAnalysis(params, effectiveMetrics, sustainability),
    [params, effectiveMetrics, sustainability],
  );
  const alternatives = useMemo(
    () => generateDesignAlternatives(params, sustainability, masterPlanConfig, constraints),
    [params, sustainability, masterPlanConfig, constraints],
  );
  const validationReport = useMemo(
    () => validateStationDesign(params, effectiveMetrics, masterPlanConfig, constraints),
    [params, effectiveMetrics, masterPlanConfig, constraints],
  );

  // V5.0 Live QTO, QA/QC & Validated IFC4 Exchange Bundle
  const qtoReport = useMemo(
    () => computeQuantityTakeoff(bimList, params, effectiveMetrics, qtoRates),
    [bimList, params, effectiveMetrics, qtoRates],
  );
  const qaReport = useMemo(
    () => runBimQaQc(engineRef.current?.getBuiltModel() ?? null, bimList),
    [bimList],
  );
  const ifcBundle = useMemo(
    () => buildAndValidateIfc4Step(concept, params, bimList),
    [concept, params, bimList],
  );

  // Workspace Layout State (Responsive: collapse side panels on narrow screens initially)
  const isCompactViewport = typeof window !== 'undefined' && window.innerWidth < 1024;
  const [leftOpen, setLeftOpen] = useState(!isCompactViewport);
  const [rightOpen, setRightOpen] = useState(!isCompactViewport);
  const [rightTab, setRightTab] = useState<RightPanelTab>('parametric');
  const [zenMode, setZenMode] = useState(false);
  const [portfolioOpen, setPortfolioOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Lifecycle & Feedback States
  const [loading, setLoading] = useState(true);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [exportingGlb, setExportingGlb] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  // Initialize Three.js WebGL Engine ONCE inside isolated canvas ref container
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    try {
      const engine = new StationViewerEngine(
        mountEl,
        initialPersisted.current.params,
        initialPersisted.current.concept,
        DEFAULT_LAYERS,
        initialPersisted.current.timeOfDay,
        {
          onReady: (nextMetrics, nextBimList) => {
            setMetrics(nextMetrics);
            setBimList(nextBimList);
            setLoading(false);
          },
          onSelectBim: (meta) => {
            setSelectedBim(meta);
            if (meta) {
              setRightTab('bim');
              setRightOpen(true);
            }
          },
          onWalkthroughChange: (active) => {
            setWalkthroughActive(active);
            if (!active) {
              setActivePreset('aerial');
            }
          },
          onError: (msg) => {
            setEngineError(msg);
            setLoading(false);
          },
          onCirculationMetrics: (nextCircMetrics) => {
            setCirculationMetrics(nextCircMetrics);
          },
          onHeatmapHover: (sample) => {
            setHoveredHeatmap(sample);
          },
        },
      );
      engine.setMasterPlanConfig(initialMasterPlan.current);
      engine.setCirculationConfig(initialCirculation.current);
      engineRef.current = engine;
    } catch (err) {
      setEngineError(
        err instanceof Error
          ? err.message
          : 'WebGL initialization failed. Ensure hardware acceleration is enabled.',
      );
      setLoading(false);
    }

    return () => {
      if (rebuildTimerRef.current !== null) {
        window.clearTimeout(rebuildTimerRef.current);
      }
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Persist user design parameters & concept in localStorage
  useEffect(() => {
    savePersistedState({ concept, params, timeOfDay });
  }, [concept, params, timeOfDay]);

  // Sync V2.0 Site & Master Plan configuration to 3D engine and localStorage
  useEffect(() => {
    engineRef.current?.setMasterPlanConfig(masterPlanConfig);
    saveMasterPlanConfig(masterPlanConfig);
  }, [masterPlanConfig]);

  // Sync V3.0 Passenger Circulation configuration to 3D engine and localStorage
  useEffect(() => {
    engineRef.current?.setCirculationConfig(circulationConfig);
    saveCirculationConfig(circulationConfig);
  }, [circulationConfig]);

  // Persist V4.0 user-defined dimensional constraints
  useEffect(() => {
    saveDesignConstraints(constraints);
  }, [constraints]);

  // Persist V5.0 editable INR QTO unit rates
  useEffect(() => {
    saveQtoRatesInr(qtoRates);
  }, [qtoRates]);

  // Trigger parametric geometry rebuild smoothly on parameter or concept change
  const isFirstMount = useRef(true);
  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    if (rebuildTimerRef.current !== null) {
      window.clearTimeout(rebuildTimerRef.current);
    }
    rebuildTimerRef.current = window.setTimeout(() => {
      engineRef.current?.rebuildModel(params, concept);
    }, 28);
  }, [params, concept]);

  // Sync fullscreen document state
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard shortcuts (1-6 visualization modes, H Zen mode, Esc exit walkthrough/modal)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setZenMode((z) => !z);
      } else if (e.key === 'Escape') {
        if (portfolioOpen) {
          setPortfolioOpen(false);
        } else if (walkthroughActive) {
          engineRef.current?.exitWalkthrough();
        } else {
          engineRef.current?.selectBimById(null);
        }
      } else if (!walkthroughActive) {
        const modeMap: Record<string, VisualizationMode> = {
          '1': 'architecture',
          '2': 'structure',
          '3': 'circulation',
          '4': 'sustainability',
          '5': 'masterplan',
          '6': 'bim',
        };
        if (modeMap[e.key]) {
          handleVisModeChange(modeMap[e.key]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [portfolioOpen, walkthroughActive]);

  // =========================================================================
  // HANDLERS
  // =========================================================================

  const handleVisModeChange = (mode: VisualizationMode) => {
    setVisMode(mode);
    engineRef.current?.setVisualizationMode(mode);
    if (mode === 'masterplan') {
      setRightTab('masterplan');
      setRightOpen(true);
      setIs2DPlan(true);
    } else {
      setIs2DPlan(false);
      if (mode === 'bim') {
        setRightTab('bim');
        setRightOpen(true);
      } else if (mode === 'circulation') {
        setRightTab('circulation');
        setRightOpen(true);
      } else if (mode === 'sustainability') {
        setRightTab('environment');
        setRightOpen(true);
      }
    }
  };

  const handleSelectConcept = (nextConcept: ArchitecturalConceptId) => {
    setConcept(nextConcept);
    setParams({ ...ARCHITECTURAL_CONCEPTS[nextConcept].recommendedParams });
    showToast(`Switched to ${ARCHITECTURAL_CONCEPTS[nextConcept].name}`);
  };

  const handleParamChange = <K extends keyof ParametricConfig>(
    key: K,
    value: ParametricConfig[K],
  ) => {
    setParams((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetParams = () => {
    setParams({ ...ARCHITECTURAL_CONCEPTS[concept].recommendedParams });
    showToast(`Reset parameters to Option ${concept} defaults`);
  };

  const handleToggleTimeOfDay = () => {
    const next: TimeOfDayMode = timeOfDay === 'day' ? 'night' : 'day';
    setTimeOfDay(next);
    engineRef.current?.setTimeOfDay(next);
  };

  const handleToggleLayer = (key: LayerKey) => {
    setLayers((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      engineRef.current?.setLayerVisibility(next);
      return next;
    });
  };

  const handleSetAllLayers = (visible: boolean) => {
    const next: LayerVisibility = visible
      ? { ...DEFAULT_LAYERS }
      : {
          roof: true,
          structure: true,
          facade: true,
          interior: true,
          platforms: true,
          trains: false,
          fob: true,
          retail: false,
          plazas: false,
          vehicles: false,
          landscape: false,
          drainage: false,
          people: false,
          context: true,
          existingContext: false,
          siteBoundaries: false,
        };
    setLayers(next);
    engineRef.current?.setLayerVisibility(next);
  };

  const handleToggleExistingDev = () => {
    setMasterPlanConfig((prev) => ({
      ...prev,
      layers: { ...prev.layers, showExisting: !prev.layers.showExisting },
    }));
  };

  const handleToggleProposedDev = () => {
    setMasterPlanConfig((prev) => ({
      ...prev,
      layers: { ...prev.layers, showProposed: !prev.layers.showProposed },
    }));
  };

  const handleFocusLayerBim = (key: LayerKey) => {
    const match = bimList.find((b) => b.layer === key);
    if (match) {
      setIs2DPlan(false);
      setRightTab('bim');
      setRightOpen(true);
      engineRef.current?.selectBimById(match.id, true);
    }
  };

  const handleToggleRoof = () => {
    handleToggleLayer('roof');
  };

  const handleToggleWireframe = () => {
    setWireframe((prev) => {
      const next = !prev;
      engineRef.current?.setWireframe(next);
      return next;
    });
  };

  const handleSelectPreset = (preset: CameraPreset) => {
    setIs2DPlan(false);
    setActivePreset(preset);
    engineRef.current?.setCameraPreset(preset);
  };

  const handleToggle2DPlan = () => {
    setIs2DPlan((prev) => {
      const next = !prev;
      if (next) {
        setRightTab('masterplan');
        setRightOpen(true);
      }
      return next;
    });
  };

  const handleToggleProjection = () => {
    const next: ProjectionMode = projection === 'perspective' ? 'orthographic' : 'perspective';
    setProjection(next);
    engineRef.current?.setProjection(next);
  };

  const handleToggleExplode = () => {
    const next = explodeFactor > 0 ? 0 : 0.75;
    setExplodeFactor(next);
    engineRef.current?.setExplodeFactor(next);
    if (next > 0) setRightOpen(true);
  };

  const handleExplodeChange = (val: number) => {
    setExplodeFactor(val);
    engineRef.current?.setExplodeFactor(val);
  };

  const handleToggleSection = () => {
    const next = { ...sectionClip, enabled: !sectionClip.enabled };
    setSectionClip(next);
    engineRef.current?.setSectionClip(next);
    if (next.enabled) setRightOpen(true);
  };

  const handleSectionChange = (next: SectionClipConfig) => {
    setSectionClip(next);
    engineRef.current?.setSectionClip(next);
  };

  const handleSustainabilityChange = (next: SustainabilityConfig) => {
    setSustainability(next);
    engineRef.current?.setSustainabilityConfig(next);
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      showToast('Fullscreen is restricted by the current browser frame');
    }
  };

  const handleExportPng = () => {
    if (is2DPlan && masterPlan2DRef.current) {
      masterPlan2DRef.current.exportMasterPlanPng();
      return;
    }
    if (!engineRef.current) return;
    try {
      const dataUrl = engineRef.current.exportPngScreenshot();
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `SCL-Silchar-Station-Concept${concept}-${visMode}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast('PNG viewport screenshot downloaded');
    } catch {
      showToast('Screenshot capture failed');
    }
  };

  const handleExportCirculationPng = async () => {
    if (!engineRef.current) return;
    try {
      if (is2DPlan) setIs2DPlan(false);
      const dataUrl = engineRef.current.exportPngScreenshot();
      const latestMetrics = engineRef.current.getCirculationMetrics();
      await exportCirculationAnalysisPng(
        dataUrl,
        latestMetrics,
        circulationConfig,
        params,
        concept,
      );
      showToast('Circulation analysis PNG sheet exported');
    } catch {
      showToast('Circulation analysis PNG export failed');
    }
  };

  const handleApplyAlternative = (alt: GenerativeAlternative) => {
    setConcept(alt.conceptId);
    setParams({ ...alt.params });
    showToast(`Applied ${alt.title} to live 3D station`);
  };

  const handleExportJson = () => {
    exportDesignParametersJson(
      concept,
      params,
      constraints,
      sustainability,
      effectiveMetrics,
      envMetrics,
      validationReport,
    );
    showToast('Design parameters JSON exported');
  };

  const handleExportCsv = () => {
    exportQuantitiesCsv(
      concept,
      params,
      effectiveMetrics,
      envMetrics,
      alternatives,
      validationReport,
    );
    showToast('Calculated quantities CSV exported');
  };

  const handleExportComparisonPng = async () => {
    if (!engineRef.current) return;
    try {
      if (is2DPlan) setIs2DPlan(false);
      const dataUrl = engineRef.current.exportPngScreenshot();
      await exportOptimizationComparisonPng(
        dataUrl,
        concept,
        params,
        effectiveMetrics,
        envMetrics,
        alternatives,
        validationReport,
      );
      showToast('Comparison chart & architectural view PNG exported');
    } catch {
      showToast('Comparison PNG export failed');
    }
  };

  const handleExportGlb = async () => {
    if (!engineRef.current || exportingGlb) return;
    setExportingGlb(true);
    try {
      const blob = await engineRef.current.exportGlbModel();
      triggerBlobDownload(blob, `SCL-Silchar-Station-Concept${concept}.glb`);
      showToast('GLB 3D model exported');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'GLB export failed');
    } finally {
      setExportingGlb(false);
    }
  };

  const handleExportGltf = async () => {
    if (!engineRef.current || exportingGlb) return;
    setExportingGlb(true);
    try {
      const blob = await engineRef.current.exportGltfModel();
      triggerBlobDownload(blob, `SCL-Silchar-Station-Concept${concept}.gltf`);
      showToast('GLTF JSON 3D model exported');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'GLTF export failed');
    } finally {
      setExportingGlb(false);
    }
  };

  const handleExportObj = () => {
    if (!engineRef.current || exportingGlb) return;
    setExportingGlb(true);
    try {
      const blob = engineRef.current.exportObjModel();
      triggerBlobDownload(blob, `SCL-Silchar-Station-Concept${concept}.obj`);
      showToast('OBJ mesh geometry exported');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'OBJ export failed');
    } finally {
      setExportingGlb(false);
    }
  };

  const handleExportBimJson = () => {
    const json = buildBimPropertiesJson(concept, params, bimList, qtoReport);
    triggerBlobDownload(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      `SCL-Silchar-Station-BIM-Properties-${concept}.json`,
    );
    showToast('BIM properties JSON exported');
  };

  const handleExportBimQtoCsv = () => {
    const csv = buildBimQtoCsv(concept, bimList, qtoReport);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `SCL-Silchar-Station-QTO-INR-${concept}.csv`,
    );
    showToast('INR Quantity Takeoff & BIM schedule CSV exported');
  };

  const handleExportPlanSvg = () => {
    const model = engineRef.current?.getBuiltModel();
    const bounds = model?.bounds ?? {
      stationLength: params.stationLength,
      stationWidth: params.stationWidth,
      buildingHeight: params.buildingHeight,
      trackSpanZ: params.platformCount * (params.platformWidth + 8.4),
      plazaMaxZ: params.stationWidth * 0.5 + 64,
      platformCentersZ: Array.from(
        { length: params.platformCount },
        (_, i) => -params.stationWidth * 0.5 - params.platformWidth * 0.5 - i * (params.platformWidth + 8.4),
      ),
      fobElevation: 6.35,
    };
    const svg = buildArchitecturalPlanSvg(params, concept, bimList, bounds);
    triggerBlobDownload(
      new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
      `SCL-Silchar-Station-Architectural-Plan-${concept}.svg`,
    );
    showToast('Architectural CAD plan SVG exported');
  };

  const handleExportIfc4 = () => {
    if (!ifcBundle.validation.valid) {
      showToast(`IFC4 validation failed (${ifcBundle.validation.errors[0] ?? 'schema error'})`);
      return;
    }
    triggerBlobDownload(
      new Blob([ifcBundle.content], { type: 'application/x-step;charset=utf-8' }),
      `SCL-Silchar-Station-Concept${concept}-IFC4.ifc`,
    );
    showToast(`Validated IFC4 STEP exported (${ifcBundle.validation.entityCount} entities)`);
  };

  const handleToggleHideBimId = (id: string) => {
    setHiddenBimIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      engineRef.current?.setHiddenBimIds(next);
      return next;
    });
  };

  const handleToggleIsolateBimId = (id: string) => {
    setIsolatedBimIds((prev) => {
      const next = prev && prev.has(id) ? null : new Set([id]);
      engineRef.current?.setIsolatedBimIds(next);
      return next;
    });
  };

  const handleToggleLevelVisibility = (level: BimLevel) => {
    setHiddenLevels((prev) => {
      const next = new Set(prev);
      if (next.has(level)) next.delete(level);
      else next.add(level);
      engineRef.current?.setHiddenLevels(next);
      return next;
    });
  };

  const handleToggleCategoryColorMode = () => {
    setCategoryColorMode((prev) => {
      const next = !prev;
      engineRef.current?.setCategoryColorMode(next);
      return next;
    });
  };

  const handleResetBimVisibility = () => {
    const emptyIds = new Set<string>();
    const emptyLevels = new Set<BimLevel>();
    setHiddenBimIds(emptyIds);
    setIsolatedBimIds(null);
    setHiddenLevels(emptyLevels);
    engineRef.current?.setHiddenBimIds(emptyIds);
    engineRef.current?.setIsolatedBimIds(null);
    engineRef.current?.setHiddenLevels(emptyLevels);
    showToast('Restored visibility for all BIM elements and levels');
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#111214]">
      {/* Isolated Full-Bleed WebGL Canvas Container */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 w-full h-full"
        aria-label="Interactive 3D architectural model of Silchar Railway Station"
      />

      {/* Initial Loading Overlay */}
      {loading && !engineError && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#111214] text-[#ECEEF2] gap-3">
          <div className="w-7 h-7 border-2 border-white/15 border-t-[#D97742] rounded-full animate-spin" />
          <div className="text-[13px] font-medium tracking-tight">
            Generating Parametric Station Geometry
          </div>
          <div className="text-[11px] text-[#8A909C]">
            SCL · Silchar Railway Station Conceptual BIM
          </div>
        </div>
      )}

      {/* WebGL Error Fallback */}
      {engineError && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#111214] p-6">
          <div className="max-w-md rounded bg-[#181A1F] border border-white/[0.1] p-6 space-y-3">
            <h1 className="text-[16px] font-semibold text-white">3D Viewport Unavailable</h1>
            <p className="text-[12.5px] text-[#A8AEB9] leading-relaxed">{engineError}</p>
            <p className="text-[11px] text-[#7D8492]">{PORTFOLIO_INFO.disclaimer}</p>
          </div>
        </div>
      )}

      {/* Interactive 2D Master Plan Viewport */}
      {is2DPlan && (
        <MasterPlan2DView
          ref={masterPlan2DRef}
          params={params}
          concept={concept}
          masterPlan={masterPlanConfig}
          onChangeMasterPlan={setMasterPlanConfig}
          toolMode={mpToolMode}
          onToolModeChange={setMpToolMode}
          onNotify={showToast}
        />
      )}

      {/* Top Visualization Mode Bar */}
      <TopToolbar
        visMode={visMode}
        onVisModeChange={handleVisModeChange}
        timeOfDay={timeOfDay}
        onToggleTimeOfDay={handleToggleTimeOfDay}
        roofVisible={layers.roof}
        onToggleRoof={handleToggleRoof}
        wireframe={wireframe}
        onToggleWireframe={handleToggleWireframe}
        onOpenPortfolio={() => setPortfolioOpen(true)}
        zenMode={zenMode}
        onToggleZenMode={() => setZenMode((z) => !z)}
      />

      {/* 2D Master Plan / 3D Site Context Switcher */}
      {!zenMode && (visMode === 'masterplan' || is2DPlan) && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 p-1 rounded bg-[#141518]/95 border border-white/[0.1] select-none">
          <button
            type="button"
            onClick={() => setIs2DPlan(true)}
            className={`h-6 px-2.5 text-[11px] font-medium rounded-[3px] transition-colors cursor-pointer ${
              is2DPlan
                ? 'bg-[#ECEEF2] text-[#111214]'
                : 'text-[#A8AEB9] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            2D Master Plan
          </button>
          <button
            type="button"
            onClick={() => {
              setIs2DPlan(false);
              if (visMode !== 'masterplan') {
                setVisMode('masterplan');
                engineRef.current?.setVisualizationMode('masterplan');
              }
            }}
            className={`h-6 px-2.5 text-[11px] font-medium rounded-[3px] transition-colors cursor-pointer ${
              !is2DPlan
                ? 'bg-[#D97742] text-white'
                : 'text-[#A8AEB9] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            3D Site Context
          </button>
        </div>
      )}

      {/* V3.0 Circulation Playback, Scenario & Export Controls */}
      {!zenMode && visMode === 'circulation' && !is2DPlan && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2 py-1 rounded bg-[#141518]/95 border border-white/[0.1] max-w-[94vw] overflow-x-auto select-none">
          <div className="flex items-center gap-0.5">
            {([
              ['peak', 'Peak'],
              ['offpeak', 'Off-Peak'],
              ['evacuation', 'Evac'],
            ] as Array<[CirculationScenario, string]>).map(([sc, lbl]) => (
              <button
                key={sc}
                type="button"
                onClick={() =>
                  setCirculationConfig((prev) => ({
                    ...prev,
                    scenario: sc,
                    passengerCount: sc === 'peak' ? 220 : sc === 'offpeak' ? 85 : 320,
                    layers: {
                      ...prev.layers,
                      showEvacuation: sc === 'evacuation' ? true : prev.layers.showEvacuation,
                    },
                  }))
                }
                className={`h-6 px-2 text-[11px] font-medium rounded-[3px] whitespace-nowrap cursor-pointer ${
                  circulationConfig.scenario === sc
                    ? sc === 'evacuation'
                      ? 'bg-[#EF4444] text-white'
                      : 'bg-[#ECEEF2] text-[#111214]'
                    : 'text-[#A8AEB9] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="w-px h-4 bg-white/[0.1] shrink-0" />

          <button
            type="button"
            onClick={() =>
              setCirculationConfig((prev) => ({ ...prev, isPlaying: !prev.isPlaying }))
            }
            title={circulationConfig.isPlaying ? 'Pause simulation' : 'Play simulation'}
            className={`h-6 px-2 flex items-center gap-1 text-[11px] font-medium rounded-[3px] whitespace-nowrap cursor-pointer ${
              circulationConfig.isPlaying
                ? 'bg-[#D97742] text-white'
                : 'bg-[#ECEEF2] text-[#111214]'
            }`}
          >
            {circulationConfig.isPlaying ? (
              <Pause className="w-3 h-3" />
            ) : (
              <Play className="w-3 h-3" />
            )}
            <span>{circulationConfig.isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={() => engineRef.current?.resetCirculationSimulation()}
            title="Reset simulation"
            className="h-6 px-1.5 flex items-center gap-1 text-[11px] rounded-[3px] text-[#C8CDD6] hover:text-white hover:bg-white/[0.06] whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>

          <div className="flex items-center gap-0.5">
            {([0.5, 1, 2, 4] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setCirculationConfig((prev) => ({ ...prev, simSpeed: spd }))}
                className={`h-6 px-1.5 text-[10.5px] font-mono-tabular rounded-[3px] cursor-pointer ${
                  circulationConfig.simSpeed === spd
                    ? 'bg-white/[0.14] text-white'
                    : 'text-[#8F96A3] hover:text-white'
                }`}
              >
                {spd}×
              </button>
            ))}
          </div>

          <div className="w-px h-4 bg-white/[0.1] shrink-0" />

          <button
            type="button"
            onClick={handleExportCirculationPng}
            title="Export Circulation Analysis PNG Sheet"
            className="h-6 px-2 flex items-center gap-1 text-[11px] font-medium rounded-[3px] bg-[#1C1E23] border border-white/[0.1] text-[#ECEEF2] hover:border-white/25 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3 h-3 text-[#D97742]" />
            <span>Analysis PNG</span>
          </button>
        </div>
      )}

      {/* Interactive Heatmap Density Readout */}
      {!zenMode && visMode === 'circulation' && !is2DPlan && hoveredHeatmap && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3 py-1 rounded bg-[#141518]/95 border border-white/[0.1] text-[11px] text-[#DCE0E8] pointer-events-none select-none">
          <span className="text-[#9BA1AE]">{hoveredHeatmap.zoneHint}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular text-[#38BDF8] font-medium">
            {hoveredHeatmap.densityPaxPerM2.toFixed(2)} pax/m²
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular text-[#FBBF24]">
            LOS {hoveredHeatmap.losGrade} (Illustrative)
          </span>
        </div>
      )}

      {/* Collapsible Side Panels (Hidden in Zen Mode for unobstructed inspection) */}
      {!zenMode && (
        <>
          <LeftPanel
            open={leftOpen}
            onToggleOpen={() => setLeftOpen((o) => !o)}
            concept={concept}
            onSelectConcept={handleSelectConcept}
            layers={layers}
            onToggleLayer={handleToggleLayer}
            onSetAllLayers={handleSetAllLayers}
            onFocusLayerBim={handleFocusLayerBim}
            showExistingDev={masterPlanConfig.layers.showExisting}
            showProposedDev={masterPlanConfig.layers.showProposed}
            onToggleExistingDev={handleToggleExistingDev}
            onToggleProposedDev={handleToggleProposedDev}
          />

          <RightPanel
            open={rightOpen}
            onToggleOpen={() => setRightOpen((o) => !o)}
            activeTab={rightTab}
            onTabChange={setRightTab}
            concept={concept}
            params={params}
            onParamChange={handleParamChange}
            onResetParams={handleResetParams}
            metrics={effectiveMetrics}
            selectedBim={selectedBim}
            bimList={bimList}
            onSelectBimId={(id, focus) => {
              setIs2DPlan(false);
              engineRef.current?.selectBimById(id, focus);
            }}
            visMode={visMode}
            onActivateSustainabilityMode={() => {
              setIs2DPlan(false);
              setVisMode('sustainability');
              engineRef.current?.setVisualizationMode('sustainability');
            }}
            sustainability={sustainability}
            onSustainabilityChange={handleSustainabilityChange}
            envMetrics={envMetrics}
            constraints={constraints}
            onChangeConstraints={setConstraints}
            alternatives={alternatives}
            onApplyAlternative={handleApplyAlternative}
            validationReport={validationReport}
            onExportJson={handleExportJson}
            onExportCsv={handleExportCsv}
            onExportComparisonPng={handleExportComparisonPng}
            explodeFactor={explodeFactor}
            onExplodeChange={handleExplodeChange}
            sectionClip={sectionClip}
            onSectionClipChange={handleSectionChange}
            masterPlan={masterPlanConfig}
            onChangeMasterPlan={setMasterPlanConfig}
            onOpen2DBoundaryEdit={() => {
              setIs2DPlan(true);
              setMpToolMode('editBoundary');
              showToast('Drag boundary vertices or click + midpoints in 2D Master Plan');
            }}
            onOpen2DCalibrate={() => {
              setIs2DPlan(true);
              setMpToolMode('calibrate');
              showToast('Click 2 known points on the uploaded underlay to calibrate metric scale');
            }}
            onNotify={showToast}
            circulation={circulationConfig}
            circulationMetrics={circulationMetrics}
            hoveredHeatmap={hoveredHeatmap}
            onChangeCirculation={setCirculationConfig}
            onResetCirculation={() => engineRef.current?.resetCirculationSimulation()}
            onFocusCirculationPoint={(x, y, z) => {
              setIs2DPlan(false);
              if (visMode !== 'circulation') {
                setVisMode('circulation');
                engineRef.current?.setVisualizationMode('circulation');
              }
              engineRef.current?.focusWorldPoint(x, y, z);
            }}
            onExportCirculationPng={handleExportCirculationPng}
            hiddenBimIds={hiddenBimIds}
            isolatedBimIds={isolatedBimIds}
            hiddenLevels={hiddenLevels}
            categoryColorMode={categoryColorMode}
            onToggleHideBimId={handleToggleHideBimId}
            onToggleIsolateBimId={handleToggleIsolateBimId}
            onToggleLevelVisibility={handleToggleLevelVisibility}
            onToggleCategoryColorMode={handleToggleCategoryColorMode}
            onResetBimVisibility={handleResetBimVisibility}
            qtoRates={qtoRates}
            onChangeQtoRates={setQtoRates}
            qtoReport={qtoReport}
            qaReport={qaReport}
            ifcValidation={ifcBundle.validation}
            exportingMesh={exportingGlb}
            onExportGlb={handleExportGlb}
            onExportGltf={handleExportGltf}
            onExportObj={handleExportObj}
            onExportBimJson={handleExportBimJson}
            onExportQtoCsv={handleExportBimQtoCsv}
            onExportPlanSvg={handleExportPlanSvg}
            onExportIfc4={handleExportIfc4}
          />
        </>
      )}

      {/* First-Person Walkthrough Helper & Touch D-Pad */}
      {walkthroughActive && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-2 rounded bg-[#141518]/95 border border-white/[0.1] text-[11.5px] text-[#DCE0E8] select-none">
          <span>Drag to look · WASD / Arrows to walk</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => engineRef.current?.moveWalkthroughStep(0, 1)}
              aria-label="Walk forward"
              className="w-6 h-6 flex items-center justify-center rounded bg-[#1E2127] hover:bg-white/15 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.moveWalkthroughStep(0, -1)}
              aria-label="Walk backward"
              className="w-6 h-6 flex items-center justify-center rounded bg-[#1E2127] hover:bg-white/15 cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.moveWalkthroughStep(-1, 0)}
              aria-label="Strafe left"
              className="w-6 h-6 flex items-center justify-center rounded bg-[#1E2127] hover:bg-white/15 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.moveWalkthroughStep(1, 0)}
              aria-label="Strafe right"
              className="w-6 h-6 flex items-center justify-center rounded bg-[#1E2127] hover:bg-white/15 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => engineRef.current?.exitWalkthrough()}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#D97742] text-white text-[11px] font-medium cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Exit</span>
          </button>
        </div>
      )}

      {/* Bottom Camera & Export Toolbar */}
      <BottomToolbar
        activePreset={activePreset}
        onSelectPreset={handleSelectPreset}
        projection={projection}
        onToggleProjection={handleToggleProjection}
        explodeActive={explodeFactor > 0}
        onToggleExplode={handleToggleExplode}
        sectionActive={sectionClip.enabled}
        onToggleSection={handleToggleSection}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleFullscreen}
        onExportPng={handleExportPng}
        onExportGlb={handleExportGlb}
        exportingGlb={exportingGlb}
        is2DPlan={is2DPlan}
        onToggle2DPlan={handleToggle2DPlan}
      />

      {/* Action Confirmation Toast */}
      {toastMessage && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-40 px-3 py-1.5 rounded bg-[#181A1F] border border-white/[0.12] text-[11.5px] text-[#ECEEF2] pointer-events-none">
          {toastMessage}
        </div>
      )}

      {/* Project Brief & Disclaimer Modal */}
      <PortfolioModal open={portfolioOpen} onClose={() => setPortfolioOpen(false)} />
    </div>
  );
}
