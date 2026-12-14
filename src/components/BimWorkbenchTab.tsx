import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Cuboid,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  Focus,
  Layers,
  Palette,
  RotateCcw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  BIM_CATEGORIES,
  BIM_CATEGORY_COLORS,
  BIM_LEVELS,
  DEFAULT_QTO_RATES_INR,
  formatInrCompact,
  type BimCategory,
  type BimLevel,
  type BimQaReport,
  type IfcValidationResult,
  type QtoRatesInr,
  type QtoReport,
} from '../types/bim';
import type { BimMetadata } from '../types/station';

type BimSubTab = 'browser' | 'qto' | 'qaqc' | 'export';

interface BimWorkbenchTabProps {
  bimList: BimMetadata[];
  selectedBim: BimMetadata | null;
  onSelectBimId: (id: string, focus: boolean) => void;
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

function shortLevelName(level: BimLevel): string {
  switch (level) {
    case 'Level 0 · Site (+0.00m)':
      return 'Site +0.0m';
    case 'Level 0 · Concourse (+0.60m)':
      return 'Conc +0.6m';
    case 'Level 0 · Platform (+0.95m)':
      return 'Plat +0.95m';
    case 'Level 1 · Mezzanine (+5.90m)':
      return 'Mezz +5.9m';
    case 'Level 1 · FOB (+6.35m)':
      return 'FOB +6.35m';
    case 'Roof Level (+13.50m+)':
      return 'Roof +13.5m';
  }
}

export function BimWorkbenchTab({
  bimList,
  selectedBim,
  onSelectBimId,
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
}: BimWorkbenchTabProps) {
  const [subTab, setSubTab] = useState<BimSubTab>('browser');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<BimCategory | 'all'>('all');
  const [collapsedCategories, setCollapsedCategories] = useState<Set<BimCategory>>(new Set());

  const hasVisibilityOverrides =
    hiddenBimIds.size > 0 || isolatedBimIds !== null || hiddenLevels.size > 0;

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bimList.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.family.toLowerCase().includes(q) ||
        item.typeName.toLowerCase().includes(q) ||
        item.material.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [bimList, searchQuery, categoryFilter]);

  const groupedTree = useMemo(() => {
    const map = new Map<BimCategory, BimMetadata[]>();
    for (const cat of BIM_CATEGORIES) {
      map.set(cat, []);
    }
    for (const item of filteredItems) {
      const list = map.get(item.category);
      if (list) list.push(item);
    }
    return BIM_CATEGORIES.map((cat) => ({
      category: cat,
      items: map.get(cat) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [filteredItems]);

  const toggleCategoryCollapse = (cat: BimCategory) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  return (
    <section className="space-y-3">
      {/* Sub-Navigation Bar */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded bg-[#1A1C20] border border-white/[0.07]">
        {([
          ['browser', 'Browser'],
          ['qto', 'QTO ₹'],
          ['qaqc', 'QA/QC'],
          ['export', 'Export'],
        ] as Array<[BimSubTab, string]>).map(([id, label]) => {
          const hasQaAlert =
            id === 'qaqc' && (qaReport.errorCount > 0 || qaReport.warningCount > 0);
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`py-1 px-1.5 text-[10.5px] font-medium rounded-[3px] transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                subTab === id
                  ? 'bg-[#ECEEF2] text-[#111214]'
                  : 'text-[#9BA1AE] hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <span>{label}</span>
              {hasQaAlert && (
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    qaReport.errorCount > 0 ? 'bg-[#EF4444]' : 'bg-[#FBBF24]'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* SUB-TAB 1: BIM MODEL BROWSER & ELEMENT INSPECTOR                  */}
      {/* ================================================================= */}
      {subTab === 'browser' && (
        <div className="space-y-3">
          {/* Interactive Selected Element Property Inspector */}
          {selectedBim ? (
            <div className="p-2.5 rounded bg-[#1A1C20] border border-[#D97742]/45 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: BIM_CATEGORY_COLORS[selectedBim.category] }}
                    />
                    <span className="text-[#D97742] font-medium">{selectedBim.id}</span>
                    <span className="text-[#7D8492]">·</span>
                    <span className="text-[#8F96A3] truncate">{selectedBim.ifcClass}</span>
                  </div>
                  <h3 className="text-[12px] font-semibold text-[#F3F4F6] mt-0.5 leading-snug">
                    {selectedBim.name}
                  </h3>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleIsolateBimId(selectedBim.id)}
                    title={
                      isolatedBimIds?.has(selectedBim.id)
                        ? 'Exit isolation'
                        : 'Isolate this element'
                    }
                    className={`w-6 h-6 flex items-center justify-center rounded border cursor-pointer ${
                      isolatedBimIds?.has(selectedBim.id)
                        ? 'bg-[#D97742] border-[#D97742] text-white'
                        : 'bg-[#141518] border-white/[0.08] text-[#9BA1AE] hover:text-white'
                    }`}
                  >
                    <Focus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleHideBimId(selectedBim.id)}
                    title={hiddenBimIds.has(selectedBim.id) ? 'Show element' : 'Hide element'}
                    className={`w-6 h-6 flex items-center justify-center rounded border cursor-pointer ${
                      hiddenBimIds.has(selectedBim.id)
                        ? 'bg-[#EF4444]/20 border-[#EF4444]/50 text-[#FCA5A5]'
                        : 'bg-[#141518] border-white/[0.08] text-[#9BA1AE] hover:text-white'
                    }`}
                  >
                    {hiddenBimIds.has(selectedBim.id) ? (
                      <EyeOff className="w-3 h-3" />
                    ) : (
                      <Eye className="w-3 h-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectBimId(selectedBim.id, true)}
                    title="Zoom camera to element"
                    className="w-6 h-6 flex items-center justify-center rounded bg-[#141518] border border-white/[0.08] text-[#9BA1AE] hover:text-white cursor-pointer"
                  >
                    <Crosshair className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* All 10 Required Geometry-Computed BIM Properties */}
              <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5 pt-2 border-t border-white/[0.06] text-[10.5px]">
                <div>
                  <div className="text-[9.5px] text-[#7D8492]">Category</div>
                  <div className="text-[#ECEEF2] font-medium truncate">{selectedBim.category}</div>
                </div>
                <div>
                  <div className="text-[9.5px] text-[#7D8492]">Level</div>
                  <div className="text-[#ECEEF2] truncate" title={selectedBim.level}>
                    {shortLevelName(selectedBim.level)}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-[9.5px] text-[#7D8492]">Family & Type</div>
                  <div className="text-[#DCE0E8] truncate">
                    {selectedBim.family} · {selectedBim.typeName}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-[9.5px] text-[#7D8492]">Material</div>
                  <div className="text-[#C8CDD6] leading-snug">{selectedBim.material}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-[9.5px] text-[#7D8492]">Dimensions (L × W × H)</div>
                  <div className="font-mono-tabular text-[#ECEEF2]">
                    {selectedBim.dimensionsMeters.length.toFixed(2)} m ×{' '}
                    {selectedBim.dimensionsMeters.width.toFixed(2)} m ×{' '}
                    {selectedBim.dimensionsMeters.height.toFixed(2)} m
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-[#7D8492]">Surface Area</div>
                  <div className="font-mono-tabular text-[#38BDF8] font-medium">
                    {selectedBim.surfaceAreaM2.toLocaleString()} m²
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-[#7D8492]">Volume</div>
                  <div className="font-mono-tabular text-[#34D399] font-medium">
                    {selectedBim.volumeM3.toLocaleString()} m³
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-[#7D8492]">Quantity</div>
                  <div className="font-mono-tabular text-[#ECEEF2]">
                    {selectedBim.quantityCount.toLocaleString()} {selectedBim.quantityUnit}
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-[#7D8492]">Spatial Coords (m)</div>
                  <div className="font-mono-tabular text-[#C8CDD6] text-[10px]">
                    {selectedBim.coordinates.x.toFixed(1)}, {selectedBim.coordinates.y.toFixed(1)},{' '}
                    {selectedBim.coordinates.z.toFixed(1)}
                  </div>
                </div>
              </div>

              {selectedBim.properties.length > 0 && (
                <div className="space-y-1 pt-1.5 border-t border-white/[0.06]">
                  {selectedBim.properties.map((prop) => (
                    <div key={prop.label} className="flex justify-between gap-2 text-[10px]">
                      <span className="text-[#868D9B]">{prop.label}</span>
                      <span className="font-mono-tabular text-[#C8CDD6] text-right">
                        {prop.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-[10px] text-[#7D8492] leading-snug pt-1 border-t border-white/[0.06]">
                {selectedBim.notes}
              </p>
            </div>
          ) : (
            <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.06] text-[11px] text-[#9BA1AE] space-y-1">
              <div className="flex items-center gap-1.5 text-[#ECEEF2] font-medium">
                <Cuboid className="w-3.5 h-3.5 text-[#D97742]" />
                <span>Interactive BIM Inspector</span>
              </div>
              <p className="text-[10.5px] leading-snug">
                Click any element in the 3D scene or select from the categorized model tree below to inspect geometry metrics, isolate, or toggle visibility.
              </p>
            </div>
          )}

          {/* Browser Controls: Category Color Coding + Reset Visibility */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleCategoryColorMode}
              className={`flex-1 h-7 px-2 flex items-center justify-center gap-1.5 rounded border text-[10.5px] font-medium cursor-pointer transition-colors ${
                categoryColorMode
                  ? 'bg-[#D97742] border-[#D97742] text-white'
                  : 'bg-[#1A1C20] border-white/[0.08] text-[#C8CDD6] hover:border-white/20'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>{categoryColorMode ? 'Category Colors: ON' : 'Category Colors'}</span>
            </button>
            {hasVisibilityOverrides && (
              <button
                type="button"
                onClick={onResetBimVisibility}
                title="Show all hidden/isolated BIM elements and levels"
                className="h-7 px-2 flex items-center gap-1 rounded bg-[#1A1C20] border border-[#38BDF8]/40 text-[#7DD3FC] text-[10.5px] hover:bg-[#38BDF8]/10 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Show All</span>
              </button>
            )}
          </div>

          {/* Level-Based Visibility Strip */}
          <div className="p-2 rounded bg-[#181A1E] border border-white/[0.06] space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-[#8F96A3]">
              <span className="flex items-center gap-1 font-medium">
                <Layers className="w-3 h-3" />
                <span>Level Visibility</span>
              </span>
              <span className="font-mono-tabular">
                {BIM_LEVELS.length - hiddenLevels.size}/{BIM_LEVELS.length} visible
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {BIM_LEVELS.map((lvl) => {
                const isHidden = hiddenLevels.has(lvl);
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => onToggleLevelVisibility(lvl)}
                    title={lvl}
                    className={`px-1.5 py-1 rounded text-[9.5px] font-mono-tabular truncate border cursor-pointer transition-colors ${
                      isHidden
                        ? 'bg-[#121316] border-white/[0.04] text-[#5B616E] line-through'
                        : 'bg-[#1E2127] border-white/[0.09] text-[#DCE0E8] hover:border-white/25'
                    }`}
                  >
                    {shortLevelName(lvl)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search & Category Filter */}
          <div className="space-y-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7D8492] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, category, family, material..."
                aria-label="Search BIM elements"
                className="w-full h-7 pl-7 pr-2 rounded bg-[#1A1C20] border border-white/[0.08] text-[11px] text-[#ECEEF2] placeholder:text-[#6B7280] focus:outline-none focus:border-[#D97742]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as BimCategory | 'all')}
              aria-label="Filter by BIM category"
              className="w-full h-7 px-2 rounded bg-[#1A1C20] border border-white/[0.08] text-[11px] text-[#DCE0E8] focus:outline-none focus:border-[#D97742] cursor-pointer"
            >
              <option value="all">All 12 Categories ({bimList.length} assemblies)</option>
              {BIM_CATEGORIES.map((cat) => {
                const cnt = bimList.filter((b) => b.category === cat).length;
                return (
                  <option key={cat} value={cat}>
                    {cat} ({cnt})
                  </option>
                );
              })}
            </select>
          </div>

          {/* Hierarchical Category Tree */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] text-[#8F96A3]">
              <span>Model Hierarchy</span>
              <span className="font-mono-tabular">
                {filteredItems.length} of {bimList.length}
              </span>
            </div>

            <div className="space-y-1 max-h-[340px] overflow-y-auto arch-scroll pr-0.5">
              {groupedTree.map(({ category, items }) => {
                const isCollapsed = collapsedCategories.has(category);
                const catColor = BIM_CATEGORY_COLORS[category];
                return (
                  <div
                    key={category}
                    className="rounded border border-white/[0.06] bg-[#16181C] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleCategoryCollapse(category)}
                      className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] font-medium text-[#ECEEF2] hover:bg-white/[0.04] cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 text-[#7D8492] shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#7D8492] shrink-0" />
                        )}
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: catColor }}
                        />
                        <span className="truncate">{category}</span>
                      </span>
                      <span className="font-mono-tabular text-[10px] text-[#8F96A3] shrink-0">
                        {items.length}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <div className="divide-y divide-white/[0.04] border-t border-white/[0.05]">
                        {items.map((item) => {
                          const isSel = selectedBim?.id === item.id;
                          const isHidden =
                            hiddenBimIds.has(item.id) ||
                            hiddenLevels.has(item.level) ||
                            (isolatedBimIds !== null && !isolatedBimIds.has(item.id));
                          const isIso = isolatedBimIds?.has(item.id) ?? false;

                          return (
                            <div
                              key={item.id}
                              className={`flex items-center gap-1 px-2 py-1 transition-colors ${
                                isSel ? 'bg-[#D97742]/15' : 'hover:bg-white/[0.03]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => onSelectBimId(item.id, true)}
                                className={`flex-1 min-w-0 text-left cursor-pointer ${
                                  isHidden ? 'opacity-45' : ''
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono-tabular text-[#8F96A3]">
                                  <span className={isSel ? 'text-[#F59E0B] font-semibold' : ''}>
                                    {item.id}
                                  </span>
                                  <span>{shortLevelName(item.level)}</span>
                                </div>
                                <div className="text-[10.5px] text-[#DCE0E8] truncate">
                                  {item.name}
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() => onToggleIsolateBimId(item.id)}
                                title={isIso ? 'Un-isolate element' : 'Isolate element'}
                                className={`w-5 h-5 flex items-center justify-center rounded cursor-pointer shrink-0 ${
                                  isIso
                                    ? 'bg-[#D97742] text-white'
                                    : 'text-[#7D8492] hover:text-white hover:bg-white/[0.08]'
                                }`}
                              >
                                <Focus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onToggleHideBimId(item.id)}
                                title={hiddenBimIds.has(item.id) ? 'Show element' : 'Hide element'}
                                className={`w-5 h-5 flex items-center justify-center rounded cursor-pointer shrink-0 ${
                                  hiddenBimIds.has(item.id)
                                    ? 'text-[#FCA5A5] bg-[#EF4444]/20'
                                    : 'text-[#7D8492] hover:text-white hover:bg-white/[0.08]'
                                }`}
                              >
                                {hiddenBimIds.has(item.id) ? (
                                  <EyeOff className="w-3 h-3" />
                                ) : (
                                  <Eye className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 2: QUANTITY TAKEOFF (QTO) & PRELIMINARY INR COSTING       */}
      {/* ================================================================= */}
      {subTab === 'qto' && (
        <div className="space-y-3">
          <div className="p-2 rounded bg-[#1A1C20] border border-[#FBBF24]/30 text-[10px] text-[#C8CDD6] leading-snug">
            <span className="font-semibold text-[#FBBF24] block mb-0.5">
              Conceptual Model Quantities vs. Validated BOQ
            </span>
            {qtoReport.disclaimer}
          </div>

          {/* Core Geometry QTO KPIs */}
          <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
            <div className="p-2 rounded bg-[#181A1F] border border-white/[0.06]">
              <div className="text-[#868D9B] text-[9.5px]">Concrete Volume</div>
              <div className="font-mono-tabular text-[#ECEEF2] font-semibold">
                {qtoReport.concreteVolumeM3.toLocaleString()} m³
              </div>
            </div>
            <div className="p-2 rounded bg-[#181A1F] border border-white/[0.06]">
              <div className="text-[#868D9B] text-[9.5px]">Structural Steel</div>
              <div className="font-mono-tabular text-[#38BDF8] font-semibold">
                {qtoReport.structuralSteelTonnes.toLocaleString()} t ({qtoReport.structuralSteelVolumeM3} m³)
              </div>
            </div>
            <div className="p-2 rounded bg-[#181A1F] border border-white/[0.06]">
              <div className="text-[#868D9B] text-[9.5px]">Floor Area</div>
              <div className="font-mono-tabular text-[#ECEEF2] font-semibold">
                {qtoReport.floorAreaM2.toLocaleString()} m²
              </div>
            </div>
            <div className="p-2 rounded bg-[#181A1F] border border-white/[0.06]">
              <div className="text-[#868D9B] text-[9.5px]">Roof Surface Area</div>
              <div className="font-mono-tabular text-[#D97742] font-semibold">
                {qtoReport.roofAreaM2.toLocaleString()} m²
              </div>
            </div>
            <div className="p-2 rounded bg-[#181A1F] border border-white/[0.06]">
              <div className="text-[#868D9B] text-[9.5px]">Glazing & Portal Area</div>
              <div className="font-mono-tabular text-[#67E8F9] font-semibold">
                {qtoReport.glazingAreaM2.toLocaleString()} m²
              </div>
            </div>
            <div className="p-2 rounded bg-[#181A1F] border border-white/[0.06]">
              <div className="text-[#868D9B] text-[9.5px]">Landscape Area</div>
              <div className="font-mono-tabular text-[#34D399] font-semibold">
                {qtoReport.landscapeAreaM2.toLocaleString()} m²
              </div>
            </div>
          </div>

          {/* Preliminary Cost Total Banner */}
          <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.09] flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-[#8F96A3]">
                Preliminary Conceptual Estimate (INR)
              </div>
              <div className="text-[16px] font-semibold font-mono-tabular text-[#ECEEF2]">
                {formatInrCompact(qtoReport.totalEstimatedCostInr)}
              </div>
              <div className="text-[9.5px] font-mono-tabular text-[#7D8492]">
                ₹{Math.round(qtoReport.totalEstimatedCostInr).toLocaleString('en-IN')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onChangeQtoRates({ ...DEFAULT_QTO_RATES_INR })}
              className="px-2 py-1 rounded bg-[#141518] border border-white/[0.1] text-[10px] text-[#C8CDD6] hover:text-white cursor-pointer flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset ₹</span>
            </button>
          </div>

          {/* Live Schedule with Editable INR Unit Rates */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] text-[#8F96A3]">
              <span>Live Quantity & Rate Schedule</span>
              <span className="font-mono-tabular">{qtoReport.elementCountTotal} elements</span>
            </div>

            <div className="space-y-1.5 max-h-[300px] overflow-y-auto arch-scroll pr-0.5">
              {qtoReport.items.map((row) => (
                <div
                  key={row.id}
                  className="p-2 rounded bg-[#181A1F] border border-white/[0.06] space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[#ECEEF2] leading-snug">
                        {row.label}
                      </div>
                      <div className="text-[9.5px] text-[#7D8492]">{row.categoryScope}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-tabular text-[11px] font-semibold text-[#ECEEF2]">
                        {row.quantity.toLocaleString()} {row.unit}
                      </div>
                      {row.rateKey && (
                        <div className="font-mono-tabular text-[10px] text-[#34D399]">
                          {formatInrCompact(row.estimatedCostInr)}
                        </div>
                      )}
                    </div>
                  </div>

                  {row.rateKey && row.unitRateInr !== null && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.05] text-[10px]">
                      <span className="text-[#868D9B]">Unit Rate (₹ / {row.unit})</span>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={row.unitRateInr}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          if (Number.isNaN(val) || val < 0) return;
                          onChangeQtoRates({
                            ...qtoRates,
                            [row.rateKey!]: val,
                          });
                        }}
                        aria-label={`${row.label} unit rate INR`}
                        className="w-24 h-6 px-1.5 rounded bg-[#121316] border border-white/[0.1] font-mono-tabular text-right text-[#ECEEF2]"
                      />
                    </div>
                  )}

                  <p className="text-[9.5px] text-[#7D8492] leading-snug">{row.derivationNote}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 12-Category Element Counts */}
          <div className="p-2 rounded bg-[#181A1F] border border-white/[0.06] space-y-1.5">
            <div className="text-[10.5px] font-medium text-[#8F96A3]">
              Category Element Counts
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
              {BIM_CATEGORIES.map((cat) => (
                <div key={cat} className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[#C8CDD6] truncate">
                    <span
                      className="w-1.5 h-1.5 rounded-xs shrink-0"
                      style={{ backgroundColor: BIM_CATEGORY_COLORS[cat] }}
                    />
                    <span className="truncate">{cat}</span>
                  </span>
                  <span className="font-mono-tabular text-[#ECEEF2]">
                    {qtoReport.categoryCounts[cat] ?? 0}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 3: BIM QA/QC LIVE QUALITY REPORT                          */}
      {/* ================================================================= */}
      {subTab === 'qaqc' && (
        <div className="space-y-3">
          <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#ECEEF2]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#34D399]" />
                <span>Live BIM QA/QC Audit</span>
              </span>
              <span className="text-[10px] font-mono-tabular text-[#8F96A3]">
                {qaReport.totalElementsChecked} objs · {qaReport.totalSceneMeshesChecked} meshes
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono-tabular">
              <div className="px-2 py-1.5 rounded bg-[#141518] border border-[#34D399]/30 text-[#34D399]">
                {qaReport.passCount} Pass
              </div>
              <div className="px-2 py-1.5 rounded bg-[#141518] border border-[#FBBF24]/30 text-[#FBBF24]">
                {qaReport.warningCount} Warn
              </div>
              <div className="px-2 py-1.5 rounded bg-[#141518] border border-[#EF4444]/30 text-[#EF4444]">
                {qaReport.errorCount} Err
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/[0.06] text-[10px]">
              <div>
                <span className="text-[#7D8492]">AABB Clash Pairs:</span>{' '}
                <span className="font-mono-tabular text-[#ECEEF2]">{qaReport.clashPairsCount}</span>
              </div>
              <div>
                <span className="text-[#7D8492]">Unclassified:</span>{' '}
                <span
                  className={`font-mono-tabular ${
                    qaReport.unclassifiedMeshesCount === 0 ? 'text-[#34D399]' : 'text-[#EF4444]'
                  }`}
                >
                  {qaReport.unclassifiedMeshesCount}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-1.5 max-h-[380px] overflow-y-auto arch-scroll pr-0.5">
            {qaReport.issues.map((issue) => {
              const Icon =
                issue.severity === 'error'
                  ? XCircle
                  : issue.severity === 'warning'
                    ? AlertTriangle
                    : CheckCircle2;
              const colorCls =
                issue.severity === 'error'
                  ? 'text-[#EF4444]'
                  : issue.severity === 'warning'
                    ? 'text-[#FBBF24]'
                    : 'text-[#34D399]';
              return (
                <div
                  key={issue.id}
                  className="p-2 rounded bg-[#181A1F] border border-white/[0.06] space-y-1"
                >
                  <div className="flex items-start justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1.5 font-medium text-[#ECEEF2]">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${colorCls}`} />
                      <span>{issue.title}</span>
                    </span>
                    {issue.focusId && (
                      <button
                        type="button"
                        onClick={() => onSelectBimId(issue.focusId!, true)}
                        className="text-[10px] text-[#D97742] hover:underline shrink-0 cursor-pointer"
                      >
                        Inspect
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-[#8F96A3] leading-snug">{issue.detail}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 4: INTEROPERABILITY & BIM EXCHANGE EXPORTS                */}
      {/* ================================================================= */}
      {subTab === 'export' && (
        <div className="space-y-3">
          <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.07] space-y-1">
            <div className="text-[11px] font-semibold text-[#ECEEF2]">
              Metric BIM Interoperability & Data Exchange
            </div>
            <p className="text-[10px] text-[#9BA1AE] leading-snug">
              Exports preserve metric units (1 unit = 1 m), persistent SCL element IDs, and coordinate consistency (Y-Up in GLB/GLTF/OBJ/JSON; mapped Z-Up in IFC4).
            </p>
          </div>

          {/* 3D Geometry Exports */}
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-medium text-[#8F96A3]">3D Mesh & Scene Geometry</div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={exportingMesh}
                onClick={onExportGlb}
                className="h-8 px-2 flex items-center justify-center gap-1 rounded bg-[#1A1C20] border border-white/[0.1] text-[10.5px] font-medium text-[#ECEEF2] hover:border-white/25 disabled:opacity-50 cursor-pointer"
              >
                <Box className="w-3.5 h-3.5 text-[#D97742]" />
                <span>GLB</span>
              </button>
              <button
                type="button"
                disabled={exportingMesh}
                onClick={onExportGltf}
                className="h-8 px-2 flex items-center justify-center gap-1 rounded bg-[#1A1C20] border border-white/[0.1] text-[10.5px] font-medium text-[#ECEEF2] hover:border-white/25 disabled:opacity-50 cursor-pointer"
              >
                <Box className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>GLTF</span>
              </button>
              <button
                type="button"
                disabled={exportingMesh}
                onClick={onExportObj}
                className="h-8 px-2 flex items-center justify-center gap-1 rounded bg-[#1A1C20] border border-white/[0.1] text-[10.5px] font-medium text-[#ECEEF2] hover:border-white/25 disabled:opacity-50 cursor-pointer"
              >
                <Cuboid className="w-3.5 h-3.5 text-[#A78BFA]" />
                <span>OBJ</span>
              </button>
            </div>
          </div>

          {/* BIM Properties, QTO Schedules & CAD Plan */}
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-medium text-[#8F96A3]">
              BIM Properties, Schedules & 2D CAD Plan
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onExportBimJson}
                className="h-8 px-2 flex items-center justify-center gap-1.5 rounded bg-[#1A1C20] border border-white/[0.1] text-[10.5px] font-medium text-[#ECEEF2] hover:border-white/25 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>BIM JSON</span>
              </button>
              <button
                type="button"
                onClick={onExportQtoCsv}
                className="h-8 px-2 flex items-center justify-center gap-1.5 rounded bg-[#1A1C20] border border-white/[0.1] text-[10.5px] font-medium text-[#ECEEF2] hover:border-white/25 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#34D399]" />
                <span>QTO CSV</span>
              </button>
            </div>
            <button
              type="button"
              onClick={onExportPlanSvg}
              className="w-full h-8 px-3 flex items-center justify-center gap-1.5 rounded bg-[#1A1C20] border border-white/[0.1] text-[11px] font-medium text-[#ECEEF2] hover:border-white/25 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#FBBF24]" />
              <span>Architectural Plan (SVG)</span>
            </button>
          </div>

          {/* Schema-Validated IFC4 STEP Export */}
          <div className="p-2.5 rounded bg-[#181A1F] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#ECEEF2]">
                <FileCode2 className="w-3.5 h-3.5 text-[#34D399]" />
                <span>IFC4 ISO-10303-21 STEP</span>
              </span>
              <span
                className={`text-[10px] font-mono-tabular ${
                  ifcValidation.valid ? 'text-[#34D399]' : 'text-[#EF4444]'
                }`}
              >
                {ifcValidation.valid ? 'STEP Validated' : 'Validation Failed'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[10px] font-mono-tabular text-[#9BA1AE]">
              <div>Schema: {ifcValidation.schema}</div>
              <div>Entities: #{ifcValidation.entityCount}</div>
              <div>Storey Links: {ifcValidation.spatialContainmentCount}</div>
              <div>Errors: {ifcValidation.errors.length}</div>
            </div>

            <button
              type="button"
              disabled={!ifcValidation.valid}
              onClick={onExportIfc4}
              className="w-full h-8 px-3 flex items-center justify-center gap-1.5 rounded bg-[#D97742] hover:bg-[#e1824f] disabled:opacity-45 text-white text-[11px] font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Validated IFC4 (.ifc)</span>
            </button>

            <p className="text-[9.5px] text-[#7D8492] leading-snug">
              Generates a structurally validated ISO-10303-21 IFC4 STEP coordination file (extruded metric bounding solids &amp; Pset_SCL_BIMMetadata). Does not claim proprietary native Revit family interoperability.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
