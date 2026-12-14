import { X } from 'lucide-react';
import { PORTFOLIO_INFO } from '../types/station';

interface PortfolioModalProps {
  open: boolean;
  onClose: () => void;
}

export function PortfolioModal({ open, onClose }: PortfolioModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="portfolio-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded bg-[#16181C] border border-white/[0.1] p-6 space-y-5 text-[#DCE0E8]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="portfolio-modal-title"
              className="text-[18px] font-semibold text-white tracking-tight"
            >
              {PORTFOLIO_INFO.project}
            </h2>
            <p className="text-[12px] text-[#9BA1AE] mt-0.5">
              {PORTFOLIO_INFO.location}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close project brief"
            className="w-7 h-7 flex items-center justify-center rounded text-[#8F96A3] hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-white/[0.07] text-[12px]">
          <div>
            <dt className="text-[#868D9B] text-[11px]">Category</dt>
            <dd className="text-[#ECEEF2] font-medium mt-0.5">{PORTFOLIO_INFO.category}</dd>
          </div>
          <div>
            <dt className="text-[#868D9B] text-[11px]">Status</dt>
            <dd className="text-[#ECEEF2] font-medium mt-0.5">{PORTFOLIO_INFO.status}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[#868D9B] text-[11px]">Discipline</dt>
            <dd className="text-[#ECEEF2] font-medium mt-0.5">{PORTFOLIO_INFO.discipline}</dd>
          </div>
        </dl>

        <div className="p-3.5 rounded bg-[#111215] border border-white/[0.07] space-y-2 text-[11.5px] leading-relaxed">
          <div className="font-semibold text-[#F4B48C]">Conceptual Study Disclaimer</div>
          <p className="text-[#C8CDD6]">{PORTFOLIO_INFO.disclaimer}</p>
          <p className="text-[#8F96A3]">{PORTFOLIO_INFO.assumptionsNote}</p>
        </div>

        <div className="pt-2 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8F96A3]">
          <span>Shortcuts: 1–6 Modes · H Hide UI · WASD Walkthrough · Esc Reset</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-[12px] font-medium rounded bg-[#ECEEF2] text-[#111214] hover:bg-white transition-colors cursor-pointer"
          >
            Return to Viewport
          </button>
        </div>
      </div>
    </div>
  );
}
