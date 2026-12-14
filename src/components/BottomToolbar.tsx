import {
  Box,
  Camera,
  Download,
  Footprints,
  Layers2,
  Maximize2,
  Minimize2,
  Scissors,
} from 'lucide-react';
import type { CameraPreset, ProjectionMode } from '../types/station';

interface BottomToolbarProps {
  activePreset: CameraPreset;
  onSelectPreset: (preset: CameraPreset) => void;
  projection: ProjectionMode;
  onToggleProjection: () => void;
  explodeActive: boolean;
  onToggleExplode: () => void;
  sectionActive: boolean;
  onToggleSection: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onExportPng: () => void;
  onExportGlb: () => void;
  exportingGlb: boolean;
  is2DPlan: boolean;
  onToggle2DPlan: () => void;
}

const PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'aerial', label: 'Aerial' },
  { id: 'front', label: 'Front' },
  { id: 'rear', label: 'Rear' },
  { id: 'side', label: 'Side' },
  { id: 'top', label: 'Top' },
];

export function BottomToolbar({
  activePreset,
  onSelectPreset,
  projection,
  onToggleProjection,
  explodeActive,
  onToggleExplode,
  sectionActive,
  onToggleSection,
  isFullscreen,
  onToggleFullscreen,
  onExportPng,
  onExportGlb,
  exportingGlb,
  is2DPlan,
  onToggle2DPlan,
}: BottomToolbarProps) {
  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-20 max-w-[96vw] flex items-center gap-1.5 px-2 py-1.5 rounded bg-[#141518]/95 border border-white/[0.09] overflow-x-auto select-none">
      {/* Camera Presets */}
      <div className="flex items-center gap-0.5">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelectPreset(p.id)}
            className={`h-7 px-2.5 text-[11.5px] font-medium rounded-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              !is2DPlan && activePreset === p.id
                ? 'bg-[#ECEEF2] text-[#111214]'
                : 'text-[#A8AEB9] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            {p.label}
          </button>
        ))}

        <button
          type="button"
          onClick={onToggle2DPlan}
          title="Toggle Interactive 2D Site Master Plan View"
          className={`h-7 px-2.5 text-[11.5px] font-medium rounded-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            is2DPlan
              ? 'bg-[#D97742] text-white'
              : 'text-[#A8AEB9] hover:text-white hover:bg-white/[0.06]'
          }`}
        >
          2D Plan
        </button>

        <button
          type="button"
          onClick={() => onSelectPreset('walkthrough')}
          title="First-Person Walkthrough (WASD + Drag Look)"
          className={`h-7 px-2.5 flex items-center gap-1.5 text-[11.5px] font-medium rounded-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activePreset === 'walkthrough'
              ? 'bg-[#D97742] text-white'
              : 'text-[#A8AEB9] hover:text-white hover:bg-white/[0.06]'
          }`}
        >
          <Footprints className="w-3.5 h-3.5" />
          <span>Walk</span>
        </button>
      </div>

      <div className="w-px h-4 bg-white/[0.1] shrink-0" />

      {/* Projection & Analytical Spatial Tools */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onToggleProjection}
          title="Switch Perspective / Orthographic Projection"
          className="h-7 px-2 flex items-center gap-1.5 text-[11px] font-mono-tabular font-medium rounded bg-[#1C1E23] border border-white/[0.08] text-[#D2D6DE] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Box className="w-3.5 h-3.5" />
          <span>{projection === 'perspective' ? 'Persp' : 'Ortho'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleExplode}
          title="Toggle Exploded Axonometric View"
          className={`h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            explodeActive
              ? 'bg-[#ECEEF2] text-[#111214] border-[#ECEEF2]'
              : 'bg-[#1C1E23] border-white/[0.08] text-[#D2D6DE] hover:text-white'
          }`}
        >
          <Layers2 className="w-3.5 h-3.5" />
          <span>Explode</span>
        </button>

        <button
          type="button"
          onClick={onToggleSection}
          title="Toggle Live Section Clipping Plane"
          className={`h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            sectionActive
              ? 'bg-[#D97742] text-white border-[#D97742]'
              : 'bg-[#1C1E23] border-white/[0.08] text-[#D2D6DE] hover:text-white'
          }`}
        >
          <Scissors className="w-3.5 h-3.5" />
          <span>Section</span>
        </button>
      </div>

      <div className="w-px h-4 bg-white/[0.1] shrink-0" />

      {/* Export & Fullscreen Actions */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onExportPng}
          title={is2DPlan ? 'Export 2D Master Plan PNG Sheet' : 'Export High-Res 3D PNG Screenshot'}
          className="h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded bg-[#1C1E23] border border-white/[0.08] text-[#D2D6DE] hover:text-white hover:border-white/20 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Camera className="w-3.5 h-3.5" />
          <span>{is2DPlan ? 'Plan PNG' : 'PNG'}</span>
        </button>

        <button
          type="button"
          onClick={onExportGlb}
          disabled={exportingGlb}
          title="Export Procedural 3D Model (.glb)"
          className="h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded bg-[#1C1E23] border border-white/[0.08] text-[#D2D6DE] hover:text-white hover:border-white/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exportingGlb ? 'Exporting…' : 'GLB'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          className="h-7 w-7 flex items-center justify-center rounded bg-[#1C1E23] border border-white/[0.08] text-[#D2D6DE] hover:text-white hover:border-white/20 shrink-0 cursor-pointer"
        >
          {isFullscreen ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
    </div>
  );
}
