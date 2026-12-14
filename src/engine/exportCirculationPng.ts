import {
  CIRCULATION_DISCLAIMER,
  type CirculationMetrics,
  type CirculationSimConfig,
} from '../types/circulation';
import { ARCHITECTURAL_CONCEPTS, type ArchitecturalConceptId, type ParametricConfig } from '../types/station';

export function exportCirculationAnalysisPng(
  viewportDataUrl: string,
  metrics: CirculationMetrics,
  simConfig: CirculationSimConfig,
  params: ParametricConfig,
  concept: ArchitecturalConceptId,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const W = 2200;
      const H = 1400;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not acquire 2D canvas context for analysis export.'));
        return;
      }

      // Sheet Background
      ctx.fillStyle = '#0F1115';
      ctx.fillRect(0, 0, W, H);

      // Header Band
      ctx.fillStyle = '#15181E';
      ctx.fillRect(0, 0, W, 92);
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 92);
      ctx.lineTo(W, 92);
      ctx.stroke();

      ctx.fillStyle = '#F3F4F6';
      ctx.font = '600 26px "DM Sans", sans-serif';
      ctx.fillText('SCL — Silchar Railway Station · Passenger Circulation Intelligence (V3.0)', 40, 44);

      ctx.fillStyle = '#9BA1AE';
      ctx.font = '400 15px "IBM Plex Mono", monospace';
      const scenLabel =
        simConfig.scenario === 'peak'
          ? 'PEAK HOUR'
          : simConfig.scenario === 'offpeak'
            ? 'OFF-PEAK'
            : 'EMERGENCY EVACUATION';
      ctx.fillText(
        `${ARCHITECTURAL_CONCEPTS[concept].shortLabel}: ${ARCHITECTURAL_CONCEPTS[concept].name}  |  SCENARIO: ${scenLabel}  |  AGENTS: ${simConfig.passengerCount}  |  WALK SPEED: ${simConfig.walkingSpeedMps.toFixed(2)} m/s`,
        40,
        74,
      );

      // Left / Main 3D Viewport Frame
      const vpX = 40;
      const vpY = 120;
      const vpW = 1480;
      const vpH = 1130;
      ctx.fillStyle = '#090A0D';
      ctx.fillRect(vpX, vpY, vpW, vpH);

      // Aspect-fit screenshot inside vpW x vpH
      const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      const boxAspect = vpW / vpH;
      let drawW = vpW;
      let drawH = vpH;
      let drawX = vpX;
      let drawY = vpY;
      if (imgAspect > boxAspect) {
        drawH = vpW / imgAspect;
        drawY = vpY + (vpH - drawH) * 0.5;
      } else {
        drawW = vpH * imgAspect;
        drawX = vpX + (vpW - drawW) * 0.5;
      }
      ctx.drawImage(img, drawX, drawY, drawW, drawH);

      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      ctx.strokeRect(vpX, vpY, vpW, vpH);

      // Right Engineering Metrics Sidebar
      const sbX = 1550;
      const sbW = 610;
      ctx.fillStyle = '#15181E';
      ctx.fillRect(sbX, vpY, sbW, vpH);
      ctx.strokeRect(sbX, vpY, sbW, vpH);

      let cy = vpY + 42;
      const padX = sbX + 28;

      const sectionTitle = (title: string) => {
        ctx.fillStyle = '#D97742';
        ctx.font = '600 15px "IBM Plex Mono", monospace';
        ctx.fillText(title.toUpperCase(), padX, cy);
        cy += 10;
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padX, cy);
        ctx.lineTo(sbX + sbW - 28, cy);
        ctx.stroke();
        cy += 26;
      };

      const kvRow = (k: string, v: string, valColor = '#ECEEF2') => {
        ctx.fillStyle = '#9BA1AE';
        ctx.font = '400 15px "DM Sans", sans-serif';
        ctx.fillText(k, padX, cy);
        ctx.fillStyle = valColor;
        ctx.font = '500 15px "IBM Plex Mono", monospace';
        const m = ctx.measureText(v);
        ctx.fillText(v, sbX + sbW - 28 - m.width, cy);
        cy += 26;
      };

      sectionTitle('Simulation Parameters & Station Geometry');
      kvRow('Station Footprint', `${params.stationLength} m × ${params.stationWidth} m (${params.platformCount} PFs)`);
      kvRow('Simulated Crowd', `${metrics.activeAgents} active agents`);
      kvRow('Nominal Walking Speed', `${simConfig.walkingSpeedMps.toFixed(2)} m/s`);
      kvRow('Navigation Graph', `${metrics.navNodeCount} nodes / ${metrics.navEdgeCount} edges`);
      cy += 12;

      sectionTitle('Calculated Shortest-Path Routes (Dijkstra)');
      for (const r of metrics.routes) {
        const mins = Math.floor(r.estimatedTimeSec / 60);
        const secs = r.estimatedTimeSec % 60;
        const timeStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
        kvRow(r.label, `${r.distanceM.toFixed(1)} m · ${timeStr}`, r.colorHex);
      }
      cy += 12;

      sectionTitle('Simulated Pedestrian Density & LOS');
      kvRow('Mean Active Density', `${metrics.meanDensityPaxPerM2.toFixed(2)} pax/m²`);
      kvRow('Peak Localized Density', `${metrics.peakDensityPaxPerM2.toFixed(2)} pax/m²`, '#FBBF24');
      kvRow('Illustrative LOS Band', `LOS ${metrics.losGrade}`, metrics.losGrade >= 'E' ? '#EF4444' : '#34D399');

      // Heatmap legend bar
      const gradX = padX;
      const gradW = sbW - 56;
      const grad = ctx.createLinearGradient(gradX, 0, gradX + gradW, 0);
      grad.addColorStop(0, '#38BDF8');
      grad.addColorStop(0.35, '#34D399');
      grad.addColorStop(0.7, '#F59E0B');
      grad.addColorStop(1, '#EF4444');
      ctx.fillStyle = grad;
      ctx.fillRect(gradX, cy, gradW, 12);
      cy += 28;
      ctx.fillStyle = '#8A909C';
      ctx.font = '400 12px "IBM Plex Mono", monospace';
      ctx.fillText('0.0 pax/m² (Free Flow)', gradX, cy);
      const hiText = '2.2+ pax/m² (Congested)';
      ctx.fillText(hiText, gradX + gradW - ctx.measureText(hiText).width, cy);
      cy += 34;

      sectionTitle('Identified Circulation Bottlenecks');
      if (metrics.bottlenecks.length === 0) {
        kvRow('Status', 'No critical bottlenecks at current demand', '#34D399');
      } else {
        for (const bn of metrics.bottlenecks.slice(0, 5)) {
          const pct = Math.round(bn.utilizationRatio * 100);
          const col =
            bn.severity === 'critical'
              ? '#EF4444'
              : bn.severity === 'high'
                ? '#F97316'
                : '#FBBF24';
          kvRow(
            `${bn.label} (${bn.clearWidthM}m)`,
            `${pct}% cap · ${bn.densityPaxPerM2.toFixed(2)}/m²`,
            col,
          );
        }
      }
      cy += 12;

      sectionTitle('Pedestrian–Vehicular Crossing Conflicts');
      for (const c of metrics.conflicts) {
        const col =
          c.riskLevel === 'elevated'
            ? '#FB7185'
            : c.riskLevel === 'moderate'
              ? '#F59E0B'
              : '#38BDF8';
        kvRow(c.label, `${c.pedCrossingPerMin} pax/min · ${c.riskLevel.toUpperCase()}`, col);
      }

      // Bottom Disclaimer Band
      ctx.fillStyle = '#15181E';
      ctx.fillRect(40, 1274, W - 80, 92);
      ctx.strokeStyle = 'rgba(217,119,66,0.45)';
      ctx.strokeRect(40, 1274, W - 80, 92);

      ctx.fillStyle = '#F4B48C';
      ctx.font = '600 14px "DM Sans", sans-serif';
      ctx.fillText('SIMULATION SCOPE & DISCLAIMER', 64, 1304);
      ctx.fillStyle = '#C8CDD6';
      ctx.font = '400 14px "DM Sans", sans-serif';
      ctx.fillText(CIRCULATION_DISCLAIMER, 64, 1332);

      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `SCL-Circulation-Analysis-Concept${concept}-${simConfig.scenario}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      resolve();
    };
    img.onerror = () => reject(new Error('Failed to load WebGL capture for analysis export.'));
    img.src = viewportDataUrl;
  });
}
