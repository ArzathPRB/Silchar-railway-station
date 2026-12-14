import {
  Eye,
  EyeOff,
  Grid2x2,
  Home,
  Info,
  Moon,
  Sun,
} from 'lucide-react';
import type { TimeOfDayMode, VisualizationMode } from '../types/station';

interface TopToolbarProps {
  visMode: VisualizationMode;
  onVisModeChange: (mode: VisualizationMode) => void;
  timeOfDay: TimeOfDayMode;
  onToggleTimeOfDay: () => void;
  roofVisible: boolean;
  onToggleRoof: () => void;
  wireframe: boolean;
  onToggleWireframe: () => void;
  onOpenPortfolio: () => void;
  zenMode: boolean;
  onToggleZenMode: () => void;
}

const MODES: Array<{ id: VisualizationMode; label: string; keyHint: string }> = [
  { id: 'architecture', label: 'Architecture', keyHint: '1' },
  { id: 'structure', label: 'Structure', keyHint: '2' },
  { id: 'circulation', label: 'Circulation', keyHint: '3' },
  { id: 'sustainability', label: 'Sustainability', keyHint: '4' },
  { id: 'masterplan', label: 'Master Plan', keyHint: '5' },
  { id: 'bim', label: 'BIM', keyHint: '6' },
];

export function TopToolbar({
  visMode,
  onVisModeChange,
  timeOfDay,
  onToggleTimeOfDay,
  roofVisible,
  onToggleRoof,
  wireframe,
  onToggleWireframe,
  onOpenPortfolio,
  zenMode,
  onToggleZenMode,
}: TopToolbarProps) {
  return (
    <header className="fixed top-0 left-0 right-0 z-20 h-11 px-3 flex items-center justify-between gap-4 bg-[#141518]/95 border-b border-white/[0.08] select-none">
      {/* Zone 1: Brand Wordmark */}
      <div className="flex items-center gap-2 min-w-0 shrink-0">
        <span className="text-[13px] font-semibold tracking-tight text-[#F3F4F6] whitespace-nowrap">
          SCL · Silchar Railway Station
        </span>
      </div>

      {/* Zone 2: Visualization Modes */}
      <nav
        aria-label="Visualization modes"
        className="flex items-center gap-0.5 p-0.5 bg-[#0D0E10] border border-white/[0.07] rounded overflow-x-auto max-w-[54vw] sm:max-w-none"
      >
        {MODES.map((m) => {
          const active = visMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onVisModeChange(m.id)}
              title={`${m.label} (${m.keyHint})`}
              className={`px-2.5 py-1 text-[12px] font-medium rounded-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#ECEEF2] text-[#111214]'
                  : 'text-[#A0A5B0] hover:text-[#ECEEF2] hover:bg-white/[0.05]'
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Compact Display Utilities */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onToggleTimeOfDay}
          title={timeOfDay === 'day' ? 'Switch to Night Lighting' : 'Switch to Day Lighting'}
          className="h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded border border-white/[0.08] bg-[#1A1C20] text-[#D2D6DE] hover:text-white hover:border-white/20 transition-colors whitespace-nowrap cursor-pointer"
        >
          {timeOfDay === 'day' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span className="hidden lg:inline">{timeOfDay === 'day' ? 'Day' : 'Night'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleRoof}
          title="Toggle Parametric Roof Visibility"
          className={`h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
            roofVisible
              ? 'border-white/[0.08] bg-[#1A1C20] text-[#D2D6DE] hover:text-white'
              : 'border-[#D97742]/50 bg-[#D97742]/15 text-[#F4B48C]'
          }`}
        >
          <Home className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">{roofVisible ? 'Roof' : 'No Roof'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleWireframe}
          title="Toggle Wireframe Overlay"
          className={`h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
            wireframe
              ? 'border-[#ECEEF2] bg-[#ECEEF2] text-[#111214]'
              : 'border-white/[0.08] bg-[#1A1C20] text-[#D2D6DE] hover:text-white'
          }`}
        >
          <Grid2x2 className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Wireframe</span>
        </button>

        <button
          type="button"
          onClick={onOpenPortfolio}
          title="Project Brief & Disclaimer"
          className="h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded border border-white/[0.08] bg-[#1A1C20] text-[#D2D6DE] hover:text-white hover:border-white/20 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Info className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Brief</span>
        </button>

        <button
          type="button"
          onClick={onToggleZenMode}
          title="Hide / Show Workspace Panels (H)"
          className="h-7 w-7 flex items-center justify-center rounded border border-white/[0.08] bg-[#1A1C20] text-[#D2D6DE] hover:text-white hover:border-white/20 transition-colors cursor-pointer"
        >
          {zenMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>
      </div>
    </header>
  );
}
