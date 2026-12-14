import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Layers,
} from 'lucide-react';
import {
  ARCHITECTURAL_CONCEPTS,
  LAYER_DEFINITIONS,
  type ArchitecturalConceptId,
  type LayerKey,
  type LayerVisibility,
} from '../types/station';

interface LeftPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  concept: ArchitecturalConceptId;
  onSelectConcept: (c: ArchitecturalConceptId) => void;
  layers: LayerVisibility;
  onToggleLayer: (key: LayerKey) => void;
  onSetAllLayers: (visible: boolean) => void;
  onFocusLayerBim: (key: LayerKey) => void;
  showExistingDev: boolean;
  showProposedDev: boolean;
  onToggleExistingDev: () => void;
  onToggleProposedDev: () => void;
}

const GROUPS: Array<'Station Building' | 'Rail Infrastructure' | 'Site & Mobility'> = [
  'Station Building',
  'Rail Infrastructure',
  'Site & Mobility',
];

export function LeftPanel({
  open,
  onToggleOpen,
  concept,
  onSelectConcept,
  layers,
  onToggleLayer,
  onSetAllLayers,
  onFocusLayerBim,
  showExistingDev,
  showProposedDev,
  onToggleExistingDev,
  onToggleProposedDev,
}: LeftPanelProps) {
  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        title="Expand Model Hierarchy & Concepts"
        className="fixed top-14 left-3 z-20 h-8 px-2.5 flex items-center gap-1.5 rounded bg-[#141518]/95 border border-white/[0.09] text-[12px] font-medium text-[#D2D6DE] hover:text-white hover:border-white/20 transition-colors cursor-pointer"
      >
        <Layers className="w-3.5 h-3.5" />
        <span>Layers</span>
        <ChevronRight className="w-3.5 h-3.5 text-[#8A909C]" />
      </button>
    );
  }

  const activeConcept = ARCHITECTURAL_CONCEPTS[concept];

  return (
    <aside className="fixed top-14 left-3 bottom-16 z-20 w-[252px] flex flex-col rounded bg-[#141518]/95 border border-white/[0.08] overflow-hidden select-none">
      {/* Panel Header */}
      <div className="h-9 px-3 flex items-center justify-between border-b border-white/[0.07] shrink-0">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#ECEEF2]">
          <Layers className="w-3.5 h-3.5 text-[#9BA1AE]" />
          <span>Model & Concepts</span>
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          title="Collapse Left Panel"
          className="w-6 h-6 flex items-center justify-center rounded text-[#8A909C] hover:text-white hover:bg-white/[0.06] cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto arch-scroll p-3 space-y-4">
        {/* Architectural Concepts Switcher */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-medium text-[#8F96A3]">
              Architectural Concept
            </span>
            <span className="text-[11px] font-mono-tabular text-[#D97742]">
              {activeConcept.shortLabel}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1 mb-2">
            {(['A', 'B', 'C'] as ArchitecturalConceptId[]).map((cid) => {
              const isSelected = concept === cid;
              return (
                <button
                  key={cid}
                  type="button"
                  onClick={() => onSelectConcept(cid)}
                  className={`py-1.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#ECEEF2] text-[#111214] border-[#ECEEF2]'
                      : 'bg-[#1A1C20] text-[#B8BEC9] border-white/[0.07] hover:border-white/20 hover:text-white'
                  }`}
                >
                  Option {cid}
                </button>
              );
            })}
          </div>

          <div className="p-2.5 rounded bg-[#1A1C20] border border-white/[0.06] space-y-1.5">
            <div className="text-[12px] font-medium text-[#ECEEF2] leading-snug">
              {activeConcept.name}
            </div>
            <p className="text-[11px] text-[#949BA8] leading-relaxed">
              {activeConcept.summary}
            </p>
            <div className="flex items-center gap-1.5 pt-1">
              {activeConcept.paletteSwatches.map((hex) => (
                <span
                  key={hex}
                  className="w-4 h-2.5 rounded-[2px] border border-white/15"
                  style={{ backgroundColor: hex }}
                  title={hex}
                />
              ))}
              <span className="text-[10px] text-[#7A818E] ml-auto">Material Palette</span>
            </div>
          </div>
        </section>

        {/* Model Hierarchy & Layer Visibility */}
        <section className="pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-medium text-[#8F96A3]">
              Hierarchy & Layers
            </span>
            <div className="flex items-center gap-2 text-[10px]">
              <button
                type="button"
                onClick={() => onSetAllLayers(true)}
                className="text-[#9BA1AE] hover:text-white cursor-pointer"
              >
                All
              </button>
              <span className="text-white/20">/</span>
              <button
                type="button"
                onClick={() => onSetAllLayers(false)}
                className="text-[#9BA1AE] hover:text-white cursor-pointer"
              >
                Minimal
              </button>
            </div>
          </div>

          {/* Existing vs Proposed Development Phase Toggles */}
          <div className="grid grid-cols-2 gap-1 mb-2.5">
            <button
              type="button"
              onClick={onToggleExistingDev}
              className={`py-1 px-2 text-[10.5px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                showExistingDev
                  ? 'bg-[#38BDF8]/15 text-[#7DD3FC] border-[#38BDF8]/40'
                  : 'bg-[#1A1C20] text-[#757C8A] border-white/[0.06] hover:text-[#B8BEC9]'
              }`}
              title="Toggle Existing Railway & Urban Context Layer"
            >
              Existing {showExistingDev ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={onToggleProposedDev}
              className={`py-1 px-2 text-[10.5px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                showProposedDev
                  ? 'bg-[#D97742]/20 text-[#F4B48C] border-[#D97742]/50'
                  : 'bg-[#1A1C20] text-[#757C8A] border-white/[0.06] hover:text-[#B8BEC9]'
              }`}
              title="Toggle Proposed Station & Master Plan Layer"
            >
              Proposed {showProposedDev ? 'On' : 'Off'}
            </button>
          </div>

          <div className="space-y-3">
            {GROUPS.map((groupName) => {
              const items = LAYER_DEFINITIONS.filter((l) => l.group === groupName);
              return (
                <div key={groupName} className="space-y-1">
                  <div className="text-[10px] font-medium text-[#757C8A] px-1">
                    {groupName}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((item) => {
                      const visible = layers[item.key];
                      return (
                        <div
                          key={item.key}
                          className="group flex items-center justify-between gap-1 px-1.5 py-1 rounded hover:bg-white/[0.04] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onFocusLayerBim(item.key)}
                            className={`flex-1 text-left text-[11.5px] truncate cursor-pointer ${
                              visible ? 'text-[#DCE0E8]' : 'text-[#686E7A] line-through'
                            }`}
                            title={`Inspect ${item.label}`}
                          >
                            {item.label}
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleLayer(item.key)}
                            aria-label={`Toggle ${item.label}`}
                            className={`w-6 h-6 flex items-center justify-center rounded transition-colors cursor-pointer ${
                              visible
                                ? 'text-[#B2B8C4] hover:text-white'
                                : 'text-[#555B66] hover:text-[#9BA1AE]'
                            }`}
                          >
                            {visible ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Quiet Conceptual Attribution Footer */}
      <div className="px-3 py-2 border-t border-white/[0.07] bg-[#111215] text-[10px] text-[#787F8C] leading-snug shrink-0">
        Independent conceptual study · Silchar, Assam (24.83°N, 92.78°E)
      </div>
    </aside>
  );
}
