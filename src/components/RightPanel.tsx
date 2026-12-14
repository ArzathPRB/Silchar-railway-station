import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileJson,
  FileSpreadsheet,
  ImagePlus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScanLine,
  SlidersHorizontal,
  Sun,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  BimLevel,
  BimQaReport,
  IfcValidationResult,
  QtoRatesInr,
  QtoReport,
} from '../types/bim';
import { BimWorkbenchTab } from './BimWorkbenchTab';
import {
  CIRCULATION_DISCLAIMER,
  DEFAULT_CIRCULATION_CONFIG,
  type CirculationLayerToggles,
  type CirculationMetrics,
  type CirculationOriginHub,
  type CirculationScenario,
  type CirculationSimConfig,
  type HeatmapHoverSample,
} from '../types/circulation';
import {
  DEFAULT_MASTER_PLAN_CONFIG,
  DEFAULT_SITE_BOUNDARY,
  MASTER_PLAN_DISCLAIMER,
  computeSiteMetrics,
  type MasterPlanConfig,
  type MasterPlanLayerToggles,
} from '../types/masterPlan';
import {
  DEFAULT_DESIGN_CONSTRAINTS,
  OPTIMIZATION_DISCLAIMER,
  type DesignConstraints,
  type EnvironmentalMetrics,
  type GenerativeAlternative,
  type ValidationReport,
} from '../types/optimization';
import type {
  ArchitecturalConceptId,
  BimMetadata,
  ClipAxis,
  ParametricConfig,
  SectionClipConfig,
  StationMetrics,
  SustainabilityConfig,
  VisualizationMode,
} from '../types/station';

export type RightPanelTab =
  | 'parametric'
  | 'optimize'
  | 'environment'
  | 'circulation'
  | 'masterplan'
  | 'bim';

interface RightPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  activeTab: RightPanelTab;
  onTabChange: (tab: RightPanelTab) => void;
  concept: ArchitecturalConceptId;
  params: ParametricConfig;
  onParamChange: <K extends keyof ParametricConfig>(key: K, value: ParametricConfig[K]) => void;
  onResetParams: () => void;
  metrics: StationMetrics | null;
  selectedBim: BimMetadata | null;
  bimList: BimMetadata[];
  onSelectBimId: (id: string, focus: boolean) => void;
  visMode: VisualizationMode;
  onActivateSustainabilityMode: () => void;
  sustainability: SustainabilityConfig;
  onSustainabilityChange: (next: SustainabilityConfig) => void;
  envMetrics: EnvironmentalMetrics;
  constraints: DesignConstraints;
  onChangeConstraints: (next: DesignConstraints) => void;
  alternatives: GenerativeAlternative[];
  onApplyAlternative: (alt: GenerativeAlternative) => void;
  validationReport: ValidationReport;
  onExportJson: () => void;
  onExportCsv: () => void;
  onExportComparisonPng: () => void;
  explodeFactor: number;
  onExplodeChange: (val: number) => void;
  sectionClip: SectionClipConfig;
  onSectionClipChange: (next: SectionClipConfig) => void;
  masterPlan: MasterPlanConfig;
  onChangeMasterPlan: (next: MasterPlanConfig) => void;
  onOpen2DBoundaryEdit: () => void;
  onOpen2DCalibrate: () => void;
  onNotify: (msg: string) => void;
  circulation: CirculationSimConfig;
  circulationMetrics: CirculationMetrics | null;
  hoveredHeatmap: HeatmapHoverSample | null;
  onChangeCirculation: (next: CirculationSimConfig) => void;
  onResetCirculation: () => void;
  onFocusCirculationPoint: (x: number, y: number, z: number) => void;
  onExportCirculationPng: () => void;
  hiddenBimIds: Set<string>;
  isolatedBimIds: Set<string> | null;
  hiddenLevels: Set<BimLevel>;
  categoryColorMode: boolean;
  onToggleHideBimId: (id: string) => void;
  onToggleIsolateBimId: (id: string) => void;
  onToggleLevelVisibility: (level: BimLevel) => void;
  onToggleCategoryColorMode: () => void;
  onResetBimVisibility: () => void;
  qtoRates: QtoRatesInr;
  onChangeQtoRates: (next: QtoRatesInr) => void;
  qtoReport: QtoReport;
  qaReport: BimQaReport;
  ifcValidation: IfcValidationResult;
  exportingMesh: boolean;
  onExportGlb: () => void;
  onExportGltf: () => void;
  onExportObj: () => void;
  onExportBimJson: () => void;
  onExportQtoCsv: () => void;
  onExportPlanSvg: () => void;
  onExportIfc4: () => void;
}

interface SliderSpec {
  key: keyof ParametricConfig;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const SLIDERS: SliderSpec[] = [
  { key: 'stationLength', label: 'Station Length', min: 80, max: 168, step: 4, format: (v) => `${v.toFixed(0)} m` },
  { key: 'stationWidth', label: 'Station Width', min: 24, max: 44, step: 2, format: (v) => `${v.toFixed(0)} m` },
  { key: 'buildingHeight', label: 'Building Height', min: 10, max: 19, step: 0.5, format: (v) => `${v.toFixed(1)} m` },
  { key: 'roofCurvature', label: 'Roof Curvature', min: 0, max: 1, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { key: 'roofSlope', label: 'Roof Slope (Pitch)', min: 0, max: 0.3, step: 0.02, format: (v) => `${Math.round(v * 100)}% (${(Math.atan(v) * 180 / Math.PI).toFixed(1)}°)` },
  { key: 'roofOverhang', label: 'Roof Overhang', min: 2.5, max: 9, step: 0.5, format: (v) => `${v.toFixed(1)} m` },
  { key: 'baySpacing', label: 'Structural Bay Spacing', min: 8, max: 16, step: 1, format: (v) => `${v.toFixed(0)} m` },
  { key: 'platformCount', label: 'Number of Platforms', min: 2, max: 6, step: 1, format: (v) => `${v.toFixed(0)} PFs` },
  { key: 'platformLength', label: 'Platform Length', min: 140, max: 240, step: 5, format: (v) => `${v.toFixed(0)} m` },
  { key: 'platformWidth', label: 'Platform Width', min: 6, max: 11, step: 0.5, format: (v) => `${v.toFixed(1)} m` },
  { key: 'facadeTransparency', label: 'Façade Opening Ratio', min: 0.25, max: 0.9, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { key: 'canopyCoverage', label: 'Platform Canopy Coverage', min: 0.35, max: 1, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  { key: 'landscapeDensity', label: 'Landscape Density', min: 0.2, max: 1, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
];

function formatSolarHour(h: number): string {
  const hrs = Math.floor(h);
  const mins = Math.round((h - hrs) * 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function RightPanel({
  open,
  onToggleOpen,
  activeTab,
  onTabChange,
  concept,
  params,
  onParamChange,
  onResetParams,
  metrics,
  selectedBim,
  bimList,
  onSelectBimId,
  visMode,
  onActivateSustainabilityMode,
  sustainability,
  onSustainabilityChange,
  envMetrics,
  constraints,
  onChangeConstraints,
  alternatives,
  onApplyAlternative,
  validationReport,
  onExportJson,
  onExportCsv,
  onExportComparisonPng,
  explodeFactor,
  onExplodeChange,
  sectionClip,
  onSectionClipChange,
  masterPlan,
  onChangeMasterPlan,
  onOpen2DBoundaryEdit,
  onOpen2DCalibrate,
  onNotify,
  circulation,
  circulationMetrics,
  hoveredHeatmap,
  onChangeCirculation,
  onResetCirculation,
  onFocusCirculationPoint,
  onExportCirculationPng,
  hiddenBimIds,
  isolatedBimIds,
  hiddenLevels,
  categoryColorMode,
  onToggleHideBimId,
  onToggleIsolateBimId,
  onToggleLevelVisibility,
  onToggleCategoryColorMode,
  onResetBimVisibility,
  qtoRates,
  onChangeQtoRates,
  qtoReport,
  qaReport,
  ifcValidation,
  exportingMesh,
  onExportGlb,
  onExportGltf,
  onExportObj,
  onExportBimJson,
  onExportQtoCsv,
  onExportPlanSvg,
  onExportIfc4,
}: RightPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [constraintsOpen, setConstraintsOpen] = useState(false);

  const siteMetrics = useMemo(
    () => computeSiteMetrics(masterPlan, params.stationLength, params.stationWidth),
    [masterPlan, params.stationLength, params.stationWidth],
  );

  const handleUploadUnderlay = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        onChangeMasterPlan({
          ...masterPlan,
          underlay: {
            ...masterPlan.underlay,
            imageDataUrl: dataUrl,
            fileName: file.name,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            visible: true,
          },
        });
        onNotify(`Loaded reference underlay: ${file.name}`);
      };
      img.onerror = () => {
        onNotify('Could not decode selected image file');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleMpLayer = (key: keyof MasterPlanLayerToggles) => {
    onChangeMasterPlan({
      ...masterPlan,
      layers: {
        ...masterPlan.layers,
        [key]: !masterPlan.layers[key],
      },
    });
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        title="Expand Parametric Engine, Site Plan & BIM Inspector"
        className="fixed top-14 right-3 z-20 h-8 px-2.5 flex items-center gap-1.5 rounded bg-[#141518]/95 border border-white/[0.09] text-[12px] font-medium text-[#D2D6DE] hover:text-white hover:border-white/20 transition-colors cursor-pointer"
      >
        <ChevronLeft className="w-3.5 h-3.5 text-[#8A909C]" />
        <SlidersHorizontal className="w-3.5 h-3.5" />
        <span>Inspector</span>
      </button>
    );
  }

  return (
    <aside className="fixed top-14 right-3 bottom-16 z-20 w-[332px] flex flex-col rounded bg-[#141518]/95 border border-white/[0.08] overflow-hidden select-none">
      {/* Header Tabs */}
      <div className="h-9 px-2 flex items-center justify-between border-b border-white/[0.07] shrink-0">
        <div className="flex items-center gap-0.5 overflow-x-auto">
          {([
            ['parametric', 'Param'],
            ['optimize', 'Opt'],
            ['environment', 'Env'],
            ['circulation', 'Flow'],
            ['masterplan', 'Site'],
            ['bim', 'BIM'],
          ] as Array<[RightPanelTab, string]>).map(([id, label]) => {
            const hasOptAlert =
              id === 'optimize' && (validationReport.errorCount > 0 || validationReport.warningCount > 0);
            const hasBimAlert =
              id === 'bim' && (qaReport.errorCount > 0 || qaReport.warningCount > 0);
            const hasAlert = hasOptAlert || hasBimAlert;
            const isErrorDot =
              (id === 'optimize' && validationReport.errorCount > 0) ||
              (id === 'bim' && qaReport.errorCount > 0);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1 ${
                  activeTab === id
                    ? 'bg-white/[0.12] text-white'
                    : 'text-[#8F96A3] hover:text-[#DCE0E8]'
                }`}
              >
                <span>{label}</span>
                {hasAlert && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isErrorDot ? 'bg-[#EF4444]' : 'bg-[#FBBF24]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          title="Collapse Right Panel"
          className="w-6 h-6 flex items-center justify-center rounded text-[#8A909C] hover:text-white hover:bg-white/[0.06] shrink-0 cursor-pointer"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto arch-scroll p-3 space-y-4">
        {/* Contextual Mode Controls (Sustainability quick card when viewing another tab) */}
        {visMode === 'sustainability' && activeTab !== 'environment' && (
          <section className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#ECEEF2]">
                Solar & Monsoon Study Active
              </span>
              <button
                type="button"
                onClick={() => onTabChange('environment')}
                className="px-2 py-0.5 text-[10.5px] font-medium rounded bg-[#D97742] text-white hover:bg-[#e1824f] cursor-pointer"
              >
                Open Env Tab
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[10.5px]">
              <div>
                <div className="text-[#868D9B]">Shaded Pedestrian</div>
                <div className="font-mono-tabular text-[#38BDF8] font-medium">
                  {envMetrics.shadedPedestrianAreaM2.toLocaleString()} m²
                </div>
              </div>
              <div>
                <div className="text-[#868D9B]">RWH Potential</div>
                <div className="font-mono-tabular text-[#7DD3FC] font-medium">
                  {envMetrics.annualRainwaterML} ML/yr
                </div>
              </div>
            </div>
          </section>
        )}

        {visMode === 'circulation' && activeTab !== 'circulation' && (
          <section className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#DCE0E8]">Circulation Simulation Active</span>
            <button
              type="button"
              onClick={() => onTabChange('circulation')}
              className="px-2 py-1 text-[10.5px] font-medium rounded bg-[#D97742] text-white hover:bg-[#e1824f] cursor-pointer"
            >
              Open Flow Tab
            </button>
          </section>
        )}

        {(explodeFactor > 0 || sectionClip.enabled) && (
          <section className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-2.5">
            {explodeFactor > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#C8CDD6] font-medium">Exploded Axonometric</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {Math.round(explodeFactor * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={explodeFactor}
                  onChange={(e) => onExplodeChange(parseFloat(e.target.value))}
                  className="arch-slider"
                />
              </div>
            )}

            {sectionClip.enabled && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#C8CDD6] font-medium">Section Clipping Plane</span>
                  <button
                    type="button"
                    onClick={() =>
                      onSectionClipChange({ ...sectionClip, invert: !sectionClip.invert })
                    }
                    className="text-[10.5px] text-[#D97742] hover:underline cursor-pointer"
                  >
                    Flip Cut
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {([
                    { id: 'x', label: 'X · Long' },
                    { id: 'z', label: 'Z · Cross' },
                    { id: 'y', label: 'Y · Plan' },
                  ] as Array<{ id: ClipAxis; label: string }>).map((ax) => (
                    <button
                      key={ax.id}
                      type="button"
                      onClick={() => onSectionClipChange({ ...sectionClip, axis: ax.id })}
                      className={`py-1 text-[10.5px] font-medium rounded border cursor-pointer ${
                        sectionClip.axis === ax.id
                          ? 'bg-[#ECEEF2] text-[#111214] border-[#ECEEF2]'
                          : 'bg-[#141518] text-[#9BA1AE] border-white/[0.08]'
                      }`}
                    >
                      {ax.label}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.02}
                  value={sectionClip.position}
                  onChange={(e) =>
                    onSectionClipChange({
                      ...sectionClip,
                      position: parseFloat(e.target.value),
                    })
                  }
                  className="arch-slider"
                />
              </div>
            )}
          </section>
        )}

        {/* TAB 1: PARAMETRIC DESIGN ENGINE */}
        {activeTab === 'parametric' ? (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#8F96A3]">
                Live Geometry Parameters
              </span>
              <button
                type="button"
                onClick={onResetParams}
                className="flex items-center gap-1 text-[10.5px] text-[#9BA1AE] hover:text-white cursor-pointer"
                title="Reset to Concept Defaults"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {SLIDERS.map((s) => (
                <div key={s.key} className="space-y-1">
                  <div className="flex items-center justify-between text-[11.5px]">
                    <label htmlFor={`param-${s.key}`} className="text-[#C8CDD6]">
                      {s.label}
                    </label>
                    <span className="font-mono-tabular text-[11px] text-[#ECEEF2]">
                      {s.format(params[s.key])}
                    </span>
                  </div>
                  <input
                    id={`param-${s.key}`}
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={params[s.key]}
                    onChange={(e) => onParamChange(s.key, parseFloat(e.target.value))}
                    className="arch-slider"
                  />
                </div>
              ))}
            </div>

            {/* Live Geometry Calculations (All 8 Required Metrics) */}
            {metrics && (
              <div className="pt-3 border-t border-white/[0.07] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#8F96A3]">
                    Live Geometry Calculations
                  </span>
                  <span className="text-[10px] text-[#757C8A]">Model-Derived</span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Gross Floor Area</div>
                    <div className="font-mono-tabular text-[#ECEEF2]">
                      {metrics.grossFloorAreaM2.toLocaleString()} m²
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Building Footprint</div>
                    <div className="font-mono-tabular text-[#ECEEF2]">
                      {metrics.buildingFootprintM2.toLocaleString()} m²
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Roof Surface Area</div>
                    <div className="font-mono-tabular text-[#ECEEF2]">
                      {metrics.roofSurfaceAreaM2.toLocaleString()} m²
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Façade Surface Area</div>
                    <div className="font-mono-tabular text-[#ECEEF2]">
                      {metrics.facadeSurfaceAreaM2.toLocaleString()} m²
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Structural Columns</div>
                    <div className="font-mono-tabular text-[#ECEEF2]">
                      {metrics.columnCount} Y-Cols ({metrics.structuralBays} bays)
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Clear Structural Span</div>
                    <div className="font-mono-tabular text-[#ECEEF2]">
                      {metrics.structuralSpanM.toFixed(1)} m
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Covered Platform Area</div>
                    <div className="font-mono-tabular text-[#38BDF8]">
                      {metrics.coveredPlatformAreaM2.toLocaleString()} m²
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Landscape Coverage</div>
                    <div className="font-mono-tabular text-[#34D399]">
                      {metrics.landscapeCoveragePercent.toFixed(1)}% ({metrics.treeCount} trees)
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Est. Steel (Proxy)</div>
                    <div className="font-mono-tabular text-[#C8CDD6]">
                      ~{metrics.estimatedSteelTonnes.toLocaleString()} t
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[10px]">Est. Concrete (Proxy)</div>
                    <div className="font-mono-tabular text-[#C8CDD6]">
                      ~{metrics.estimatedConcreteM3.toLocaleString()} m³
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        ) : activeTab === 'optimize' ? (
          /* TAB 2: V4.0 GENERATIVE DESIGN, VALIDATION & DATA EXPORT */
          <section className="space-y-3.5">
            <div className="p-2.5 rounded bg-[#1A1C20] border border-[#38BDF8]/30 space-y-1">
              <div className="text-[11px] font-semibold text-[#7DD3FC]">
                Computational Design Engine
              </div>
              <p className="text-[10px] text-[#9BA1AE] leading-relaxed">
                {OPTIMIZATION_DISCLAIMER}
              </p>
            </div>

            {/* Generative Design Alternatives A / B / C */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#8F96A3]">
                  Generative Alternatives (Apply to 3D)
                </span>
                <span className="text-[10px] font-mono-tabular text-[#757C8A]">
                  Active: {concept}
                </span>
              </div>

              <div className="space-y-1.5">
                {alternatives.map((alt) => (
                  <div
                    key={alt.id}
                    className="p-2 rounded bg-[#1A1C20] border border-white/[0.07] space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-semibold text-[#F3F4F6] truncate">
                          {alt.title}
                        </div>
                        <div className="text-[10px] text-[#8F96A3] leading-snug">
                          {alt.objective}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onApplyAlternative(alt)}
                        className="px-2 py-1 text-[10.5px] font-medium rounded bg-[#D97742] hover:bg-[#e1824f] text-white shrink-0 cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-white/[0.05] text-[10px] font-mono-tabular">
                      <div>
                        <span className="text-[#7D8492] block">GFA</span>
                        <span className="text-[#ECEEF2]">{alt.metrics.grossFloorAreaM2.toLocaleString()} m²</span>
                      </div>
                      <div>
                        <span className="text-[#7D8492] block">Covered PF</span>
                        <span className="text-[#38BDF8]">{alt.metrics.coveredPlatformAreaM2.toLocaleString()} m²</span>
                      </div>
                      <div>
                        <span className="text-[#7D8492] block">Steel Proxy</span>
                        <span className="text-[#34D399]">{alt.metrics.estimatedSteelTonnes.toLocaleString()} t</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Calculated Comparison Table */}
            {metrics && (
              <div className="pt-2 border-t border-white/[0.07] space-y-2">
                <div className="text-[11px] font-medium text-[#8F96A3]">
                  Calculated Comparison Matrix
                </div>
                <div className="overflow-x-auto rounded border border-white/[0.07] bg-[#121316]">
                  <table className="w-full text-[10px] font-mono-tabular border-collapse">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[#8A909C] text-left">
                        <th className="py-1.5 px-2 font-medium">Metric</th>
                        <th className="py-1.5 px-1.5 font-medium text-[#ECEEF2]">Cur</th>
                        <th className="py-1.5 px-1.5 font-medium text-[#34D399]">A</th>
                        <th className="py-1.5 px-1.5 font-medium text-[#38BDF8]">B</th>
                        <th className="py-1.5 px-1.5 font-medium text-[#D97742]">C</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05] text-[#C8CDD6]">
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">GFA (m²)</td>
                        <td className="py-1 px-1.5 text-white">{metrics.grossFloorAreaM2}</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.metrics.grossFloorAreaM2}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">Footprint</td>
                        <td className="py-1 px-1.5 text-white">{metrics.buildingFootprintM2}</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.metrics.buildingFootprintM2}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">Roof Area</td>
                        <td className="py-1 px-1.5 text-white">{metrics.roofSurfaceAreaM2}</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.metrics.roofSurfaceAreaM2}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">Façade</td>
                        <td className="py-1 px-1.5 text-white">{metrics.facadeSurfaceAreaM2}</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.metrics.facadeSurfaceAreaM2}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">Columns</td>
                        <td className="py-1 px-1.5 text-white">{metrics.columnCount}</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.metrics.columnCount}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">Span (m)</td>
                        <td className="py-1 px-1.5 text-white">{metrics.structuralSpanM}</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.metrics.structuralSpanM}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">Cov. PF</td>
                        <td className="py-1 px-1.5 text-white">{metrics.coveredPlatformAreaM2}</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.metrics.coveredPlatformAreaM2}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">Land. %</td>
                        <td className="py-1 px-1.5 text-white">{metrics.landscapeCoveragePercent}%</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.metrics.landscapeCoveragePercent}%</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">Steel (t)</td>
                        <td className="py-1 px-1.5 text-white">{metrics.estimatedSteelTonnes}</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.metrics.estimatedSteelTonnes}</td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-1 px-2 text-[#9BA1AE] font-sans">Shaded</td>
                        <td className="py-1 px-1.5 text-white">{envMetrics.shadedPedestrianAreaM2}</td>
                        {alternatives.map((a) => (
                          <td key={a.id} className="py-1 px-1.5">{a.envMetrics.shadedPedestrianAreaM2}</td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Normalized Visual Bar Chart */}
                <div className="p-2 rounded bg-[#181A1F] border border-white/[0.06] space-y-2">
                  <div className="flex items-center justify-between text-[10px] text-[#8F96A3]">
                    <span>Normalized Metric Bars</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[#ECEEF2]">Cur</span>
                      <span className="text-[#34D399]">A</span>
                      <span className="text-[#38BDF8]">B</span>
                      <span className="text-[#D97742]">C</span>
                    </div>
                  </div>
                  {(
                    [
                      ['Roof Surface', (a: GenerativeAlternative) => a.metrics.roofSurfaceAreaM2, metrics.roofSurfaceAreaM2],
                      ['Covered PF', (a: GenerativeAlternative) => a.metrics.coveredPlatformAreaM2, metrics.coveredPlatformAreaM2],
                      ['Steel Proxy', (a: GenerativeAlternative) => a.metrics.estimatedSteelTonnes, metrics.estimatedSteelTonnes],
                    ] as Array<[string, (a: GenerativeAlternative) => number, number]>
                  ).map(([lbl, getter, curVal]) => {
                    const vals = [curVal, ...alternatives.map(getter)];
                    const maxV = Math.max(1, ...vals);
                    const cols = ['#ECEEF2', '#34D399', '#38BDF8', '#D97742'];
                    return (
                      <div key={lbl} className="space-y-1">
                        <div className="text-[10px] text-[#9BA1AE]">{lbl}</div>
                        <div className="space-y-0.5">
                          {vals.map((v, idx) => (
                            <div key={idx} className="h-1.5 rounded-xs bg-white/[0.05] overflow-hidden">
                              <div
                                className="h-full"
                                style={{
                                  width: `${Math.max(4, (v / maxV) * 100)}%`,
                                  backgroundColor: cols[idx],
                                }}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Live Design Validation Report & User Constraints */}
            <div className="pt-2 border-t border-white/[0.07] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#8F96A3]">
                  Live Design Validation Report
                </span>
                <button
                  type="button"
                  onClick={() => setConstraintsOpen((o) => !o)}
                  className="text-[10.5px] text-[#D97742] hover:underline cursor-pointer"
                >
                  {constraintsOpen ? 'Hide Limits' : 'Edit Limits'}
                </button>
              </div>

              {/* Validation Status Summary */}
              <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono-tabular">
                <div className="px-2 py-1.5 rounded bg-[#181A1F] border border-[#34D399]/30 text-[#34D399]">
                  {validationReport.passCount} Pass
                </div>
                <div className="px-2 py-1.5 rounded bg-[#181A1F] border border-[#FBBF24]/30 text-[#FBBF24]">
                  {validationReport.warningCount} Warn
                </div>
                <div className="px-2 py-1.5 rounded bg-[#181A1F] border border-[#EF4444]/30 text-[#EF4444]">
                  {validationReport.errorCount} Err
                </div>
              </div>

              {/* Editable Dimensional Constraints */}
              {constraintsOpen && (
                <div className="p-2 rounded bg-[#1A1C20] border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-[#ECEEF2] font-medium">User Dimensional Constraints</span>
                    <button
                      type="button"
                      onClick={() => onChangeConstraints({ ...DEFAULT_DESIGN_CONSTRAINTS })}
                      className="text-[#9BA1AE] hover:text-white cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                    {(
                      [
                        ['maxBuildingFootprintM2', 'Max Footprint (m²)', 2500, 12000, 100],
                        ['maxBuildingHeightM', 'Max Height (m)', 10, 24, 0.5],
                        ['maxStructuralSpanM', 'Max Span (m)', 20, 50, 1],
                        ['minCoveredPlatformPct', 'Min Canopy (%)', 25, 100, 5],
                        ['minSetbackClearanceM', 'Min Clearance (m)', 2, 25, 1],
                        ['maxGroundCoveragePct', 'Max Coverage (%)', 10, 75, 1],
                      ] as Array<[keyof DesignConstraints, string, number, number, number]>
                    ).map(([k, lbl, minV, maxV, stepV]) => (
                      <label key={k} className="space-y-0.5">
                        <span className="text-[9.5px] text-[#8F96A3] block">{lbl}</span>
                        <input
                          type="number"
                          min={minV}
                          max={maxV}
                          step={stepV}
                          value={constraints[k]}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isNaN(val)) return;
                            onChangeConstraints({ ...constraints, [k]: val });
                          }}
                          className="w-full h-6 px-1.5 rounded bg-[#121316] border border-white/[0.1] font-mono-tabular text-[#ECEEF2]"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Validation Issues List */}
              <div className="space-y-1 max-h-56 overflow-y-auto arch-scroll pr-0.5">
                {validationReport.issues.map((iss) => {
                  const Icon =
                    iss.severity === 'error'
                      ? XCircle
                      : iss.severity === 'warning'
                        ? AlertTriangle
                        : CheckCircle2;
                  const iconCol =
                    iss.severity === 'error'
                      ? 'text-[#EF4444]'
                      : iss.severity === 'warning'
                        ? 'text-[#FBBF24]'
                        : 'text-[#34D399]';
                  return (
                    <div
                      key={iss.id}
                      className="p-2 rounded bg-[#181A1F] border border-white/[0.06] space-y-0.5"
                    >
                      <div className="flex items-start justify-between gap-2 text-[10.5px]">
                        <span className="flex items-center gap-1.5 text-[#ECEEF2] font-medium">
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${iconCol}`} />
                          <span>{iss.title}</span>
                        </span>
                        <span className="font-mono-tabular text-[10px] text-[#9BA1AE] shrink-0">
                          {iss.actualValue}
                        </span>
                      </div>
                      <p className="text-[9.5px] text-[#868D9B] leading-snug">{iss.detail}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* JSON, CSV & Comparison PNG Exports */}
            <div className="pt-2 border-t border-white/[0.07] space-y-1.5">
              <div className="text-[11px] font-medium text-[#8F96A3]">
                Optimization & Quantity Exports
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onExportJson}
                  className="h-7 px-2 flex items-center justify-center gap-1.5 rounded bg-[#1A1C20] border border-white/[0.1] text-[11px] font-medium text-[#ECEEF2] hover:border-white/25 cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>Params JSON</span>
                </button>
                <button
                  type="button"
                  onClick={onExportCsv}
                  className="h-7 px-2 flex items-center justify-center gap-1.5 rounded bg-[#1A1C20] border border-white/[0.1] text-[11px] font-medium text-[#ECEEF2] hover:border-white/25 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#34D399]" />
                  <span>Quantities CSV</span>
                </button>
              </div>
              <button
                type="button"
                onClick={onExportComparisonPng}
                className="w-full h-8 px-3 flex items-center justify-center gap-1.5 rounded bg-[#D97742] hover:bg-[#e1824f] text-white text-[11.5px] font-medium cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Comparison Chart + View PNG</span>
              </button>
            </div>
          </section>
        ) : activeTab === 'environment' ? (
          /* TAB 3: V4.0 ENVIRONMENTAL SOLAR, SHADOW & RAINWATER ENGINE */
          <section className="space-y-3.5">
            <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#ECEEF2]">
                  Sun Position & Dynamic Shadows
                </span>
                {visMode !== 'sustainability' ? (
                  <button
                    type="button"
                    onClick={onActivateSustainabilityMode}
                    className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded bg-[#D97742] text-white hover:bg-[#e1824f] cursor-pointer"
                  >
                    <Sun className="w-3 h-3" />
                    <span>Show 3D Sun</span>
                  </button>
                ) : (
                  <span className="text-[10px] text-[#FBBF24]">3D Active</span>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9EA5B3]">Solar Time (Silchar 24.83°N)</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {formatSolarHour(sustainability.solarHour)} IST
                  </span>
                </div>
                <input
                  type="range"
                  min={6.5}
                  max={17.5}
                  step={0.25}
                  value={sustainability.solarHour}
                  onChange={(e) =>
                    onSustainabilityChange({
                      ...sustainability,
                      solarHour: parseFloat(e.target.value),
                    })
                  }
                  className="arch-slider"
                />
              </div>

              <div className="grid grid-cols-3 gap-1">
                {(['monsoon', 'equinox', 'winter'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => onSustainabilityChange({ ...sustainability, season: s })}
                    className={`py-1 text-[10.5px] font-medium rounded border capitalize cursor-pointer ${
                      sustainability.season === s
                        ? 'bg-[#ECEEF2] text-[#111214] border-[#ECEEF2]'
                        : 'bg-[#141518] text-[#9BA1AE] border-white/[0.08] hover:text-white'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 pt-0.5 text-[11px]">
                <label className="flex items-center gap-1.5 text-[#C8CDD6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sustainability.showShading}
                    onChange={(e) =>
                      onSustainabilityChange({ ...sustainability, showShading: e.target.checked })
                    }
                    className="accent-[#D97742]"
                  />
                  Dynamic Shading
                </label>
                <label className="flex items-center gap-1.5 text-[#C8CDD6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sustainability.showRainwater}
                    onChange={(e) =>
                      onSustainabilityChange({ ...sustainability, showRainwater: e.target.checked })
                    }
                    className="accent-[#38BDF8]"
                  />
                  Rainwater Flow
                </label>
              </div>

              <div className="pt-2 border-t border-white/[0.06] grid grid-cols-2 gap-2 text-[10.5px]">
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Solar Altitude</div>
                  <div className="font-mono-tabular text-[#FBBF24] font-medium">
                    {envMetrics.solarAltitudeDeg}°
                  </div>
                </div>
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Solar Azimuth</div>
                  <div className="font-mono-tabular text-[#ECEEF2] font-medium">
                    {envMetrics.solarDirectionLabel}
                  </div>
                </div>
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Conceptual Exposure</div>
                  <div className="font-mono-tabular text-[#ECEEF2]">
                    {envMetrics.conceptualSolarExposureKWhM2Day} kWh/m²·d
                  </div>
                </div>
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Envelope Shading</div>
                  <div className="font-mono-tabular text-[#34D399]">
                    {envMetrics.shadingEffectivenessPct}% Index
                  </div>
                </div>
              </div>
            </div>

            {/* Shaded Pedestrian Area Calculation */}
            <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#ECEEF2]">
                  Shaded Pedestrian Area
                </span>
                <span className="font-mono-tabular text-[11.5px] font-semibold text-[#38BDF8]">
                  {envMetrics.shadedPedestrianAreaM2.toLocaleString()} m²
                </span>
              </div>
              <div className="space-y-1 text-[10.5px]">
                <div className="flex justify-between">
                  <span className="text-[#8F96A3]">Roof Overhang + Cast Shadow</span>
                  <span className="font-mono-tabular text-[#DCE0E8]">
                    {envMetrics.roofOverhangShadeM2.toLocaleString()} m²
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8F96A3]">Platform Weather Canopies</span>
                  <span className="font-mono-tabular text-[#DCE0E8]">
                    {envMetrics.platformCanopyShadeM2.toLocaleString()} m²
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8F96A3]">Pergolas & Tree Crowns</span>
                  <span className="font-mono-tabular text-[#DCE0E8]">
                    {envMetrics.pergolaAndTreeShadeM2.toLocaleString()} m²
                  </span>
                </div>
              </div>
            </div>

            {/* Editable Rainwater Harvesting Assumptions */}
            <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-2.5">
              <div className="text-[11px] font-medium text-[#ECEEF2]">
                Roof Rainwater Collection
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#C8CDD6]">Annual Rainfall Assumption</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {sustainability.annualRainfallMm.toLocaleString()} mm/yr
                  </span>
                </div>
                <input
                  type="range"
                  min={800}
                  max={5500}
                  step={50}
                  value={sustainability.annualRainfallMm}
                  onChange={(e) =>
                    onSustainabilityChange({
                      ...sustainability,
                      annualRainfallMm: parseFloat(e.target.value),
                    })
                  }
                  className="arch-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#C8CDD6]">Roof Runoff Coefficient</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {sustainability.runoffCoefficient.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={0.95}
                  step={0.02}
                  value={sustainability.runoffCoefficient}
                  onChange={(e) =>
                    onSustainabilityChange({
                      ...sustainability,
                      runoffCoefficient: parseFloat(e.target.value),
                    })
                  }
                  className="arch-slider"
                />
              </div>

              <div className="pt-2 border-t border-white/[0.06] grid grid-cols-2 gap-2 text-[10.5px]">
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Annual Potential</div>
                  <div className="font-mono-tabular text-[#7DD3FC] font-medium">
                    {envMetrics.annualRainwaterML} ML/yr
                  </div>
                </div>
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Annual Volume</div>
                  <div className="font-mono-tabular text-[#7DD3FC]">
                    {(envMetrics.annualRainwaterLiters / 1000).toLocaleString()} kL
                  </div>
                </div>
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Peak Monsoon Day</div>
                  <div className="font-mono-tabular text-[#ECEEF2]">
                    ~{envMetrics.peakMonsoonRunoffKL} kL/day
                  </div>
                </div>
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Catchment Roof</div>
                  <div className="font-mono-tabular text-[#ECEEF2]">
                    {metrics ? `${metrics.roofSurfaceAreaM2.toLocaleString()} m²` : '—'}
                  </div>
                </div>
              </div>
              <p className="text-[9.5px] text-[#7D8492] leading-snug">
                Conceptual solar exposure and catchment calculations from explicit model inputs; not certified energy or hydrological engineering.
              </p>
            </div>
          </section>
        ) : activeTab === 'circulation' ? (
          /* TAB 2: V3.0 PASSENGER CIRCULATION INTELLIGENCE */
          <section className="space-y-3.5">
            {/* Illustrative Pedestrian Simulation Disclaimer */}
            <div className="p-2.5 rounded bg-[#1A1C20] border border-[#F59E0B]/35 space-y-1">
              <div className="text-[11px] font-semibold text-[#FBBF24]">
                Illustrative Pedestrian Simulation
              </div>
              <p className="text-[10px] text-[#9BA1AE] leading-relaxed">
                {CIRCULATION_DISCLAIMER}
              </p>
            </div>

            {/* Scenario Preset & Playback Controls */}
            <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#ECEEF2]">Scenario & Playback</span>
                {circulationMetrics && (
                  <span className="text-[10px] font-mono-tabular text-[#8F96A3]">
                    t = {circulationMetrics.simElapsedSec.toFixed(0)}s
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1">
                {([
                  ['peak', 'Peak Hour'],
                  ['offpeak', 'Off-Peak'],
                  ['evacuation', 'Evacuation'],
                ] as Array<[CirculationScenario, string]>).map(([sc, lbl]) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() =>
                      onChangeCirculation({
                        ...circulation,
                        scenario: sc,
                        passengerCount:
                          sc === 'peak' ? 220 : sc === 'offpeak' ? 85 : 320,
                        layers: {
                          ...circulation.layers,
                          showEvacuation:
                            sc === 'evacuation' ? true : circulation.layers.showEvacuation,
                        },
                      })
                    }
                    className={`py-1 text-[10.5px] font-medium rounded border cursor-pointer ${
                      circulation.scenario === sc
                        ? sc === 'evacuation'
                          ? 'bg-[#EF4444] text-white border-[#EF4444]'
                          : 'bg-[#ECEEF2] text-[#111214] border-[#ECEEF2]'
                        : 'bg-[#141518] text-[#9BA1AE] border-white/[0.08] hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onChangeCirculation({ ...circulation, isPlaying: !circulation.isPlaying })
                  }
                  className={`flex-1 h-7 px-2 flex items-center justify-center gap-1.5 rounded text-[11px] font-medium cursor-pointer ${
                    circulation.isPlaying
                      ? 'bg-[#D97742] text-white'
                      : 'bg-[#ECEEF2] text-[#111214]'
                  }`}
                >
                  {circulation.isPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>Play</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onResetCirculation}
                  title="Reset simulation clock and agent positions"
                  className="h-7 px-2 flex items-center gap-1 rounded bg-[#141518] border border-white/[0.1] text-[11px] text-[#C8CDD6] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-1 text-[10.5px]">
                <span className="text-[#8F96A3]">Sim Speed</span>
                <div className="flex items-center gap-1">
                  {([0.5, 1, 2, 4] as const).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => onChangeCirculation({ ...circulation, simSpeed: spd })}
                      className={`px-1.5 py-0.5 rounded font-mono-tabular border cursor-pointer ${
                        circulation.simSpeed === spd
                          ? 'bg-white/[0.14] text-white border-white/30'
                          : 'bg-[#141518] text-[#8F96A3] border-white/[0.07] hover:text-white'
                      }`}
                    >
                      {spd}×
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Adjustable Crowd & Path Query Parameters */}
            <div className="space-y-2.5 pt-1 border-t border-white/[0.07]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#8F96A3]">
                  Simulation Parameters
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeCirculation({
                      ...DEFAULT_CIRCULATION_CONFIG,
                      layers: { ...DEFAULT_CIRCULATION_CONFIG.layers },
                    })
                  }
                  className="text-[10.5px] text-[#8F96A3] hover:text-white cursor-pointer"
                >
                  Defaults
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#C8CDD6]">Simulated Passengers</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {circulation.passengerCount} pax
                  </span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={400}
                  step={10}
                  value={circulation.passengerCount}
                  onChange={(e) =>
                    onChangeCirculation({
                      ...circulation,
                      passengerCount: parseInt(e.target.value, 10),
                    })
                  }
                  className="arch-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#C8CDD6]">Nominal Walking Speed</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {circulation.walkingSpeedMps.toFixed(2)} m/s
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.8}
                  step={0.05}
                  value={circulation.walkingSpeedMps}
                  onChange={(e) =>
                    onChangeCirculation({
                      ...circulation,
                      walkingSpeedMps: parseFloat(e.target.value),
                    })
                  }
                  className="arch-slider"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                <label className="space-y-1">
                  <span className="text-[#8F96A3] block">City Entry Hub</span>
                  <select
                    value={circulation.originHub}
                    onChange={(e) =>
                      onChangeCirculation({
                        ...circulation,
                        originHub: e.target.value as CirculationOriginHub,
                      })
                    }
                    className="w-full h-7 px-1.5 rounded bg-[#1A1C20] border border-white/[0.1] text-[#ECEEF2]"
                  >
                    <option value="taxi">Taxi Drop-Off</option>
                    <option value="bus">Bus Terminal</option>
                    <option value="auto">Auto Stand</option>
                    <option value="parking">Parking Lot</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#8F96A3] block">Target Platform</span>
                  <select
                    value={
                      circulation.targetPlatformIndex === 'all'
                        ? 'all'
                        : String(circulation.targetPlatformIndex)
                    }
                    onChange={(e) =>
                      onChangeCirculation({
                        ...circulation,
                        targetPlatformIndex:
                          e.target.value === 'all' ? 'all' : parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full h-7 px-1.5 rounded bg-[#1A1C20] border border-white/[0.1] text-[#ECEEF2]"
                  >
                    <option value="all">All ({params.platformCount} PFs)</option>
                    {Array.from({ length: params.platformCount }, (_, idx) => (
                      <option key={idx} value={String(idx)}>
                        Platform {idx + 1}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Calculated Metrics Summary */}
            {circulationMetrics && (
              <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#ECEEF2]">
                    Calculated Flow Metrics
                  </span>
                  <span className="text-[10px] font-mono-tabular text-[#8F96A3]">
                    {circulationMetrics.navNodeCount}N / {circulationMetrics.navEdgeCount}E
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[10.5px]">
                  <div>
                    <div className="text-[#868D9B] text-[9.5px]">Entry→Ticket→PF Dist</div>
                    <div className="font-mono-tabular text-[#818CF8] font-medium">
                      {circulationMetrics.primaryDistanceM.toFixed(1)} m
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[9.5px]">Est. Walking Time</div>
                    <div className="font-mono-tabular text-[#ECEEF2] font-medium">
                      {Math.floor(circulationMetrics.primaryWalkTimeSec / 60)}m{' '}
                      {circulationMetrics.primaryWalkTimeSec % 60}s
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[9.5px]">Mean / Peak Density</div>
                    <div className="font-mono-tabular text-[#FBBF24] font-medium">
                      {circulationMetrics.meanDensityPaxPerM2.toFixed(2)} /{' '}
                      {circulationMetrics.peakDensityPaxPerM2.toFixed(2)} /m²
                    </div>
                  </div>
                  <div>
                    <div className="text-[#868D9B] text-[9.5px]">Bottlenecks / LOS</div>
                    <div className="font-mono-tabular text-[#FB7185] font-medium">
                      {circulationMetrics.bottlenecks.length} · LOS {circulationMetrics.losGrade}
                    </div>
                  </div>
                </div>

                {/* Live Hovered Heatmap Probe */}
                {hoveredHeatmap && (
                  <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-[10.5px]">
                    <span className="text-[#9BA1AE] truncate">{hoveredHeatmap.zoneHint}</span>
                    <span className="font-mono-tabular text-[#38BDF8] shrink-0">
                      {hoveredHeatmap.densityPaxPerM2.toFixed(2)} pax/m² · LOS{' '}
                      {hoveredHeatmap.losGrade}
                    </span>
                  </div>
                )}

                {/* Shortest-Path Dijkstra Route Breakdown */}
                <div className="pt-2 border-t border-white/[0.06] space-y-1">
                  <div className="text-[10px] text-[#868D9B]">
                    Dijkstra Shortest Paths
                  </div>
                  {circulationMetrics.routes.map((rt) => (
                    <div
                      key={rt.id}
                      className="flex items-center justify-between gap-2 text-[10.5px]"
                    >
                      <span className="flex items-center gap-1.5 text-[#C8CDD6] truncate">
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: rt.colorHex }}
                        />
                        <span className="truncate">{rt.label}</span>
                      </span>
                      <span className="font-mono-tabular text-[#ECEEF2] shrink-0">
                        {rt.distanceM.toFixed(0)}m · {rt.estimatedTimeSec}s
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Identified Bottlenecks (Clickable to Frame in 3D) */}
            {circulationMetrics && (
              <div className="space-y-1.5 pt-1 border-t border-white/[0.07]">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#8F96A3]">
                    Circulation Bottlenecks ({circulationMetrics.bottlenecks.length})
                  </span>
                  <span className="text-[9.5px] text-[#7D8492]">Click to focus</span>
                </div>
                <div className="space-y-1">
                  {circulationMetrics.bottlenecks.map((bn) => {
                    const col =
                      bn.severity === 'critical'
                        ? 'text-[#EF4444]'
                        : bn.severity === 'high'
                          ? 'text-[#F97316]'
                          : 'text-[#FBBF24]';
                    return (
                      <button
                        key={bn.id}
                        type="button"
                        onClick={() => onFocusCirculationPoint(bn.x, bn.y, bn.z)}
                        className="w-full text-left px-2 py-1.5 rounded bg-[#181A1E] border border-white/[0.05] hover:border-white/20 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10.5px]">
                          <span className="text-[#ECEEF2] font-medium truncate">{bn.label}</span>
                          <span className={`font-mono-tabular shrink-0 ${col}`}>
                            {Math.round(bn.utilizationRatio * 100)}%
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[9.5px] font-mono-tabular text-[#8A909C] mt-0.5">
                          <span>Width {bn.clearWidthM} m</span>
                          <span>
                            {bn.flowPaxPerMin} / {bn.capacityPaxPerMin} pax/m ·{' '}
                            {bn.densityPaxPerM2.toFixed(2)}/m²
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Pedestrian-Vehicular Conflict Zones */}
            {circulationMetrics && (
              <div className="space-y-1.5 pt-1 border-t border-white/[0.07]">
                <div className="text-[11px] font-medium text-[#8F96A3]">
                  Pedestrian–Vehicular Conflicts
                </div>
                <div className="space-y-1">
                  {circulationMetrics.conflicts.map((cf) => (
                    <button
                      key={cf.id}
                      type="button"
                      onClick={() => onFocusCirculationPoint(cf.x, cf.y + 1, cf.z)}
                      className="w-full text-left px-2 py-1.5 rounded bg-[#181A1E] border border-white/[0.05] hover:border-white/20 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="text-[#ECEEF2] truncate">{cf.label}</span>
                        <span
                          className={`font-mono-tabular uppercase text-[9.5px] shrink-0 ${
                            cf.riskLevel === 'elevated'
                              ? 'text-[#FB7185]'
                              : cf.riskLevel === 'moderate'
                                ? 'text-[#F59E0B]'
                                : 'text-[#38BDF8]'
                          }`}
                        >
                          {cf.riskLevel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[9.5px] font-mono-tabular text-[#8A909C] mt-0.5">
                        <span>{cf.vehicularZone}</span>
                        <span>{cf.pedCrossingPerMin} pax/min crossing</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Circulation Layer Toggles */}
            <div className="space-y-1.5 pt-1 border-t border-white/[0.07]">
              <div className="text-[11px] font-medium text-[#8F96A3]">
                Circulation Layers
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                {([
                  ['showArrival', 'Arrival Routes'],
                  ['showDeparture', 'Departure Routes'],
                  ['showTicketingPath', 'Ticketing Spine'],
                  ['showAccessible', 'Wheelchair Routes'],
                  ['showEvacuation', 'Evacuation Egress'],
                  ['showConflicts', 'Vehicle Conflicts'],
                  ['showHeatmap', 'Density Heatmap'],
                  ['showBottlenecks', 'Bottlenecks'],
                  ['showAgents', 'Animated Crowd'],
                  ['showNavGraph', 'Nav Graph'],
                ] as Array<[keyof CirculationLayerToggles, string]>).map(([k, lbl]) => (
                  <label
                    key={k}
                    className="flex items-center gap-1.5 px-1.5 py-1 rounded bg-[#1A1C20] border border-white/[0.05] text-[#C8CDD6] cursor-pointer hover:border-white/15"
                  >
                    <input
                      type="checkbox"
                      checked={circulation.layers[k]}
                      onChange={() =>
                        onChangeCirculation({
                          ...circulation,
                          layers: {
                            ...circulation.layers,
                            [k]: !circulation.layers[k],
                          },
                        })
                      }
                      className="accent-[#D97742]"
                    />
                    <span className="truncate">{lbl}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Export Circulation Analysis PNG */}
            <button
              type="button"
              onClick={onExportCirculationPng}
              className="w-full h-8 px-3 flex items-center justify-center gap-1.5 rounded bg-[#D97742] hover:bg-[#e1824f] text-white text-[11.5px] font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Circulation Analysis PNG</span>
            </button>
          </section>
        ) : activeTab === 'masterplan' ? (
          /* TAB 2: SITE-CONTEXT & MASTER-PLANNING MODULE */
          <section className="space-y-3.5">
            {/* Illustrative Geometry Notice */}
            <div className="p-2.5 rounded bg-[#1A1C20] border border-[#F59E0B]/35 space-y-1">
              <div className="text-[11px] font-semibold text-[#FBBF24]">
                Illustrative Site Geometry
              </div>
              <p className="text-[10px] text-[#9BA1AE] leading-relaxed">
                {MASTER_PLAN_DISCLAIMER}
              </p>
            </div>

            {/* Site & Setback Schedule */}
            <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#ECEEF2]">
                  Site Parcel Summary
                </span>
                <span
                  className={`text-[10px] font-medium ${
                    siteMetrics.setbackCompliant ? 'text-[#34D399]' : 'text-[#FB7185]'
                  }`}
                >
                  {siteMetrics.setbackCompliant ? 'Setback OK' : 'Encroachment'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10.5px]">
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Site Area</div>
                  <div className="font-mono-tabular text-[#ECEEF2]">
                    {siteMetrics.siteAreaM2.toLocaleString()} m² ({siteMetrics.siteAreaHectares} ha)
                  </div>
                </div>
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Buildable Envelope</div>
                  <div className="font-mono-tabular text-[#ECEEF2]">
                    {siteMetrics.buildableAreaM2.toLocaleString()} m²
                  </div>
                </div>
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Ground Coverage</div>
                  <div className="font-mono-tabular text-[#ECEEF2]">
                    {siteMetrics.groundCoveragePercent}%
                  </div>
                </div>
                <div>
                  <div className="text-[#868D9B] text-[9.5px]">Min Edge Clearance</div>
                  <div className="font-mono-tabular text-[#ECEEF2]">
                    {siteMetrics.minClearanceM} m
                  </div>
                </div>
              </div>
            </div>

            {/* Existing vs Proposed & Master Plan Layer Toggles */}
            <div className="space-y-1.5 pt-1 border-t border-white/[0.07]">
              <div className="text-[11px] font-medium text-[#8F96A3]">
                Master Plan Layers
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                {([
                  ['showExisting', 'Existing Rail/Ctx'],
                  ['showProposed', 'Proposed Station'],
                  ['showBoundariesAndSetbacks', 'Boundary & Setback'],
                  ['showApproachRoads', 'Approach Roads'],
                  ['showPlazas', 'Entry & Exit Plazas'],
                  ['showMultimodal', 'Multimodal Zones'],
                  ['showParking', 'Parking & Drop-off'],
                  ['showPlatformConnectivity', 'Platform Links'],
                  ['showCirculation', 'Circulation Flows'],
                  ['showLandscapeBuffers', 'Landscape Buffers'],
                ] as Array<[keyof MasterPlanLayerToggles, string]>).map(([k, label]) => (
                  <label
                    key={k}
                    className="flex items-center gap-1.5 px-1.5 py-1 rounded bg-[#1A1C20] border border-white/[0.05] text-[#C8CDD6] cursor-pointer hover:border-white/15"
                  >
                    <input
                      type="checkbox"
                      checked={masterPlan.layers[k]}
                      onChange={() => toggleMpLayer(k)}
                      className="accent-[#D97742]"
                    />
                    <span className="truncate">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Building Setbacks */}
            <div className="space-y-2 pt-2 border-t border-white/[0.07]">
              <div className="text-[11px] font-medium text-[#8F96A3]">
                Building Setbacks (m)
              </div>
              {([
                ['frontSouth', 'South Frontage (City)'],
                ['rearNorth', 'North Corridor (Rail)'],
                ['westSide', 'West Boundary'],
                ['eastSide', 'East Boundary'],
              ] as Array<[keyof MasterPlanConfig['setbacks'], string]>).map(([key, label]) => (
                <div key={key} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#C8CDD6]">{label}</span>
                    <span className="font-mono-tabular text-[#ECEEF2]">
                      {masterPlan.setbacks[key].toFixed(0)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={1}
                    value={masterPlan.setbacks[key]}
                    onChange={(e) =>
                      onChangeMasterPlan({
                        ...masterPlan,
                        setbacks: {
                          ...masterPlan.setbacks,
                          [key]: parseFloat(e.target.value),
                        },
                      })
                    }
                    className="arch-slider"
                  />
                </div>
              ))}
            </div>

            {/* Editable Site Boundary Vertices */}
            <div className="space-y-2 pt-2 border-t border-white/[0.07]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#8F96A3]">
                  Site Boundary Vertices (m)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpen2DBoundaryEdit}
                    className="text-[10.5px] text-[#F59E0B] hover:underline cursor-pointer"
                    title="Drag vertices directly on 2D Master Plan"
                  >
                    2D Drag
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeMasterPlan({
                        ...masterPlan,
                        siteBoundary: DEFAULT_SITE_BOUNDARY.map((p) => ({ ...p })),
                      })
                    }
                    className="text-[10.5px] text-[#9BA1AE] hover:text-white cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="space-y-1 max-h-36 overflow-y-auto arch-scroll pr-1">
                {masterPlan.siteBoundary.map((pt, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 text-[10.5px]">
                    <span className="w-6 font-mono-tabular text-[#FBBF24]">V{idx + 1}</span>
                    <input
                      type="number"
                      value={pt.x}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (Number.isNaN(val)) return;
                        const next = masterPlan.siteBoundary.map((p, i) =>
                          i === idx ? { ...p, x: val } : p,
                        );
                        onChangeMasterPlan({ ...masterPlan, siteBoundary: next });
                      }}
                      aria-label={`Vertex ${idx + 1} East-West X`}
                      className="w-20 h-6 px-1.5 rounded bg-[#1A1C20] border border-white/[0.08] font-mono-tabular text-[#ECEEF2]"
                    />
                    <input
                      type="number"
                      value={pt.z}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (Number.isNaN(val)) return;
                        const next = masterPlan.siteBoundary.map((p, i) =>
                          i === idx ? { ...p, z: val } : p,
                        );
                        onChangeMasterPlan({ ...masterPlan, siteBoundary: next });
                      }}
                      aria-label={`Vertex ${idx + 1} North-South Z`}
                      className="w-20 h-6 px-1.5 rounded bg-[#1A1C20] border border-white/[0.08] font-mono-tabular text-[#ECEEF2]"
                    />
                    {masterPlan.siteBoundary.length > 3 && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeMasterPlan({
                            ...masterPlan,
                            siteBoundary: masterPlan.siteBoundary.filter((_, i) => i !== idx),
                          })
                        }
                        aria-label={`Delete vertex ${idx + 1}`}
                        className="w-5 h-6 flex items-center justify-center text-[#868D9B] hover:text-[#FB7185] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  const pts = masterPlan.siteBoundary;
                  const last = pts[pts.length - 1];
                  const first = pts[0];
                  onChangeMasterPlan({
                    ...masterPlan,
                    siteBoundary: [
                      ...pts,
                      {
                        x: Math.round((last.x + first.x) * 0.5),
                        z: Math.round((last.z + first.z) * 0.5),
                      },
                    ],
                  });
                }}
                className="w-full h-7 flex items-center justify-center gap-1 rounded bg-[#1A1C20] border border-white/[0.08] text-[11px] text-[#C8CDD6] hover:text-white hover:border-white/20 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Boundary Vertex</span>
              </button>
            </div>

            {/* Railway & Approach Road Alignment Manual Correction */}
            <div className="space-y-2 pt-2 border-t border-white/[0.07]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#8F96A3]">
                  Alignment Correction
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeMasterPlan({
                      ...masterPlan,
                      alignment: { ...DEFAULT_MASTER_PLAN_CONFIG.alignment },
                    })
                  }
                  className="text-[10.5px] text-[#9BA1AE] hover:text-white cursor-pointer"
                >
                  Reset
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#C8CDD6]">Existing Rail Bearing</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {masterPlan.alignment.railBearingDeg}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-20}
                  max={20}
                  step={0.5}
                  value={masterPlan.alignment.railBearingDeg}
                  onChange={(e) =>
                    onChangeMasterPlan({
                      ...masterPlan,
                      alignment: {
                        ...masterPlan.alignment,
                        railBearingDeg: parseFloat(e.target.value),
                      },
                    })
                  }
                  className="arch-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#C8CDD6]">Existing Rail Offset (N/S)</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {masterPlan.alignment.railOffsetZ} m
                  </span>
                </div>
                <input
                  type="range"
                  min={-25}
                  max={25}
                  step={1}
                  value={masterPlan.alignment.railOffsetZ}
                  onChange={(e) =>
                    onChangeMasterPlan({
                      ...masterPlan,
                      alignment: {
                        ...masterPlan.alignment,
                        railOffsetZ: parseFloat(e.target.value),
                      },
                    })
                  }
                  className="arch-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#C8CDD6]">Approach Road Angle</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {masterPlan.alignment.approachAngleDeg}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-35}
                  max={35}
                  step={1}
                  value={masterPlan.alignment.approachAngleDeg}
                  onChange={(e) =>
                    onChangeMasterPlan({
                      ...masterPlan,
                      alignment: {
                        ...masterPlan.alignment,
                        approachAngleDeg: parseFloat(e.target.value),
                      },
                    })
                  }
                  className="arch-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#C8CDD6]">Approach Junction Offset</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {masterPlan.alignment.approachOffsetX} m
                  </span>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={1}
                  value={masterPlan.alignment.approachOffsetX}
                  onChange={(e) =>
                    onChangeMasterPlan({
                      ...masterPlan,
                      alignment: {
                        ...masterPlan.alignment,
                        approachOffsetX: parseFloat(e.target.value),
                      },
                    })
                  }
                  className="arch-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#C8CDD6]">Approach Road Width</span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {masterPlan.alignment.approachWidthM} m
                  </span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={28}
                  step={1}
                  value={masterPlan.alignment.approachWidthM}
                  onChange={(e) =>
                    onChangeMasterPlan({
                      ...masterPlan,
                      alignment: {
                        ...masterPlan.alignment,
                        approachWidthM: parseFloat(e.target.value),
                      },
                    })
                  }
                  className="arch-slider"
                />
              </div>
            </div>

            {/* Scaled Satellite / Site Plan Reference Underlay */}
            <div className="space-y-2 pt-2 border-t border-white/[0.07]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#8F96A3]">
                  Reference Underlay (Satellite / Plan)
                </span>
                {masterPlan.underlay.imageDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeMasterPlan({
                        ...masterPlan,
                        underlay: {
                          ...DEFAULT_MASTER_PLAN_CONFIG.underlay,
                        },
                      })
                    }
                    className="text-[10.5px] text-[#FB7185] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadUnderlay}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-8 px-2.5 flex items-center justify-center gap-1.5 rounded bg-[#1A1C20] border border-white/[0.1] text-[11px] font-medium text-[#ECEEF2] hover:border-white/25 cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#D97742]" />
                <span className="truncate">
                  {masterPlan.underlay.fileName
                    ? `Replace (${masterPlan.underlay.fileName})`
                    : 'Upload Satellite / Site Plan Image'}
                </span>
              </button>

              {masterPlan.underlay.imageDataUrl && (
                <div className="p-2 rounded bg-[#1A1C20] border border-white/[0.06] space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <label className="flex items-center gap-1.5 text-[#C8CDD6] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={masterPlan.underlay.visible}
                        onChange={(e) =>
                          onChangeMasterPlan({
                            ...masterPlan,
                            underlay: {
                              ...masterPlan.underlay,
                              visible: e.target.checked,
                            },
                          })
                        }
                        className="accent-[#D97742]"
                      />
                      Show Underlay
                    </label>
                    <button
                      type="button"
                      onClick={onOpen2DCalibrate}
                      className="flex items-center gap-1 text-[10.5px] text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      <ScanLine className="w-3 h-3" />
                      <span>2-Pt Calibrate</span>
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10.5px]">
                      <span className="text-[#9BA1AE]">Opacity</span>
                      <span className="font-mono-tabular text-[#ECEEF2]">
                        {Math.round(masterPlan.underlay.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={masterPlan.underlay.opacity}
                      onChange={(e) =>
                        onChangeMasterPlan({
                          ...masterPlan,
                          underlay: {
                            ...masterPlan.underlay,
                            opacity: parseFloat(e.target.value),
                          },
                        })
                      }
                      className="arch-slider"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10.5px]">
                      <span className="text-[#9BA1AE]">Scaled Width (m)</span>
                      <span className="font-mono-tabular text-[#ECEEF2]">
                        {masterPlan.underlay.widthMeters} m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={80}
                      max={900}
                      step={5}
                      value={masterPlan.underlay.widthMeters}
                      onChange={(e) =>
                        onChangeMasterPlan({
                          ...masterPlan,
                          underlay: {
                            ...masterPlan.underlay,
                            widthMeters: parseFloat(e.target.value),
                          },
                        })
                      }
                      className="arch-slider"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10.5px]">
                      <span className="text-[#9BA1AE]">Rotation</span>
                      <span className="font-mono-tabular text-[#ECEEF2]">
                        {masterPlan.underlay.rotationDeg}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={masterPlan.underlay.rotationDeg}
                      onChange={(e) =>
                        onChangeMasterPlan({
                          ...masterPlan,
                          underlay: {
                            ...masterPlan.underlay,
                            rotationDeg: parseFloat(e.target.value),
                          },
                        })
                      }
                      className="arch-slider"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-[#9BA1AE]">Offset X</span>
                        <span className="font-mono-tabular text-[#ECEEF2]">
                          {masterPlan.underlay.offsetX}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-150}
                        max={150}
                        step={1}
                        value={masterPlan.underlay.offsetX}
                        onChange={(e) =>
                          onChangeMasterPlan({
                            ...masterPlan,
                            underlay: {
                              ...masterPlan.underlay,
                              offsetX: parseFloat(e.target.value),
                            },
                          })
                        }
                        className="arch-slider"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-[#9BA1AE]">Offset Z</span>
                        <span className="font-mono-tabular text-[#ECEEF2]">
                          {masterPlan.underlay.offsetZ}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-150}
                        max={150}
                        step={1}
                        value={masterPlan.underlay.offsetZ}
                        onChange={(e) =>
                          onChangeMasterPlan({
                            ...masterPlan,
                            underlay: {
                              ...masterPlan.underlay,
                              offsetZ: parseFloat(e.target.value),
                            },
                          })
                        }
                        className="arch-slider"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        ) : (
          /* TAB 6: V5.0 BIM INTELLIGENCE, BROWSER, QTO, QA/QC & EXCHANGE */
          <BimWorkbenchTab
            bimList={bimList}
            selectedBim={selectedBim}
            onSelectBimId={onSelectBimId}
            hiddenBimIds={hiddenBimIds}
            isolatedBimIds={isolatedBimIds}
            hiddenLevels={hiddenLevels}
            categoryColorMode={categoryColorMode}
            onToggleHideBimId={onToggleHideBimId}
            onToggleIsolateBimId={onToggleIsolateBimId}
            onToggleLevelVisibility={onToggleLevelVisibility}
            onToggleCategoryColorMode={onToggleCategoryColorMode}
            onResetBimVisibility={onResetBimVisibility}
            qtoRates={qtoRates}
            onChangeQtoRates={onChangeQtoRates}
            qtoReport={qtoReport}
            qaReport={qaReport}
            ifcValidation={ifcValidation}
            exportingMesh={exportingMesh}
            onExportGlb={onExportGlb}
            onExportGltf={onExportGltf}
            onExportObj={onExportObj}
            onExportBimJson={onExportBimJson}
            onExportQtoCsv={onExportQtoCsv}
            onExportPlanSvg={onExportPlanSvg}
            onExportIfc4={onExportIfc4}
          />
        )}
      </div>
    </aside>
  );
}
