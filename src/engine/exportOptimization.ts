import {
  OPTIMIZATION_DISCLAIMER,
  type DesignConstraints,
  type EnvironmentalMetrics,
  type GenerativeAlternative,
  type ValidationReport,
} from '../types/optimization';
import {
  ARCHITECTURAL_CONCEPTS,
  type ArchitecturalConceptId,
  type ParametricConfig,
  type StationMetrics,
  type SustainabilityConfig,
} from '../types/station';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function exportDesignParametersJson(
  concept: ArchitecturalConceptId,
  params: ParametricConfig,
  constraints: DesignConstraints,
  sustainability: SustainabilityConfig,
  metrics: StationMetrics,
  envMetrics: EnvironmentalMetrics,
  validation: ValidationReport,
): void {
  const payload = {
    project: 'SCL — Silchar Railway Station Conceptual Computational Design (V4.0)',
    exportedAt: new Date().toISOString(),
    disclaimer: OPTIMIZATION_DISCLAIMER,
    architecturalConcept: {
      id: concept,
      name: ARCHITECTURAL_CONCEPTS[concept].name,
    },
    parametricInputs: params,
    environmentalInputs: sustainability,
    dimensionalConstraints: constraints,
    calculatedQuantities: metrics,
    environmentalAnalysis: envMetrics,
    validationSummary: {
      status: validation.status,
      passCount: validation.passCount,
      warningCount: validation.warningCount,
      errorCount: validation.errorCount,
      issues: validation.issues,
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `SCL-Station-Parameters-Concept${concept}.json`);
}

function csvCell(val: string | number): string {
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportQuantitiesCsv(
  concept: ArchitecturalConceptId,
  params: ParametricConfig,
  metrics: StationMetrics,
  envMetrics: EnvironmentalMetrics,
  alternatives: GenerativeAlternative[],
  validation: ValidationReport,
): void {
  const rows: string[][] = [
    ['SCL — Silchar Railway Station Computational Design Quantities (V4.0)'],
    ['Conceptual Disclaimer', OPTIMIZATION_DISCLAIMER],
    ['Exported At', new Date().toISOString()],
    ['Active Concept', `${concept} - ${ARCHITECTURAL_CONCEPTS[concept].name}`],
    [],
    ['SECTION 1: LIVE GEOMETRY & ENVIRONMENTAL QUANTITIES'],
    ['Metric', 'Value', 'Unit', 'Basis'],
    ['Gross Floor Area (GFA)', String(metrics.grossFloorAreaM2), 'm2', 'Concourse + Mezzanine + Retail Wings'],
    ['Building Footprint', String(metrics.buildingFootprintM2), 'm2', 'Ground slab + Retail wings'],
    ['Roof Surface Area', String(metrics.roofSurfaceAreaM2), 'm2', 'Triangulated parametric shell mesh'],
    ['Facade Surface Area', String(metrics.facadeSurfaceAreaM2), 'm2', 'Full perimeter vertical envelope'],
    ['Glazed Area (Net Opening)', String(metrics.glazingAreaM2), 'm2', 'Curtain wall x transparency factor'],
    ['Structural Column Count', String(metrics.columnCount), 'units', 'Primary branching Y-columns'],
    ['Clear Structural Span', String(metrics.structuralSpanM), 'm', 'Transverse column-to-column span'],
    ['Covered Platform Area', String(metrics.coveredPlatformAreaM2), 'm2', 'Platforms x canopy length x width'],
    ['Landscape Area', String(metrics.landscapeAreaM2), 'm2', 'Rain trees + palms + rain gardens'],
    ['Landscape Coverage', String(metrics.landscapeCoveragePercent), '%', 'Share of site parcel area'],
    ['Est. Structural Steel (Proxy)', String(metrics.estimatedSteelTonnes), 't', 'Linear truss/column member proxy'],
    ['Est. Concrete Volume (Proxy)', String(metrics.estimatedConcreteM3), 'm3', 'Slabs, decks & concrete shell proxy'],
    ['Solar Altitude / Azimuth', `${envMetrics.solarAltitudeDeg} / ${envMetrics.solarAzimuthDeg}`, 'deg', 'Silchar 24.83N conceptual sun vector'],
    ['Conceptual Solar Exposure', String(envMetrics.conceptualSolarExposureKWhM2Day), 'kWh/m2/day', 'Clear-sky geometric proxy'],
    ['Shaded Pedestrian Area', String(envMetrics.shadedPedestrianAreaM2), 'm2', 'Overhang + canopies + pergola/trees'],
    ['Annual Rainwater Potential', String(envMetrics.annualRainwaterLiters), 'L/yr', 'Roof area x rainfall x runoff coeff'],
    [],
    ['SECTION 2: GENERATIVE ALTERNATIVES COMPARISON'],
    [
      'Option',
      'Length (m)',
      'Width (m)',
      'Height (m)',
      'GFA (m2)',
      'Footprint (m2)',
      'Roof Area (m2)',
      'Facade Area (m2)',
      'Columns',
      'Span (m)',
      'Covered PF (m2)',
      'Landscape (%)',
      'Steel Proxy (t)',
      'Shaded Area (m2)',
      'Rainwater (ML/yr)',
    ],
    [
      'Current Design',
      String(params.stationLength),
      String(params.stationWidth),
      String(params.buildingHeight),
      String(metrics.grossFloorAreaM2),
      String(metrics.buildingFootprintM2),
      String(metrics.roofSurfaceAreaM2),
      String(metrics.facadeSurfaceAreaM2),
      String(metrics.columnCount),
      String(metrics.structuralSpanM),
      String(metrics.coveredPlatformAreaM2),
      String(metrics.landscapeCoveragePercent),
      String(metrics.estimatedSteelTonnes),
      String(envMetrics.shadedPedestrianAreaM2),
      String(envMetrics.annualRainwaterML),
    ],
    ...alternatives.map((alt) => [
      alt.title,
      String(alt.params.stationLength),
      String(alt.params.stationWidth),
      String(alt.params.buildingHeight),
      String(alt.metrics.grossFloorAreaM2),
      String(alt.metrics.buildingFootprintM2),
      String(alt.metrics.roofSurfaceAreaM2),
      String(alt.metrics.facadeSurfaceAreaM2),
      String(alt.metrics.columnCount),
      String(alt.metrics.structuralSpanM),
      String(alt.metrics.coveredPlatformAreaM2),
      String(alt.metrics.landscapeCoveragePercent),
      String(alt.metrics.estimatedSteelTonnes),
      String(alt.envMetrics.shadedPedestrianAreaM2),
      String(alt.envMetrics.annualRainwaterML),
    ]),
    [],
    ['SECTION 3: DESIGN VALIDATION REPORT'],
    ['Code', 'Category', 'Severity', 'Rule', 'Actual', 'Limit', 'Detail'],
    ...validation.issues.map((iss) => [
      iss.id,
      iss.category,
      iss.severity,
      iss.title,
      iss.actualValue,
      iss.limitValue,
      iss.detail,
    ]),
  ];

  const csvText = rows.map((r) => r.map(csvCell).join(',')).join('\n');
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `SCL-Station-Quantities-Concept${concept}.csv`);
}

export async function exportOptimizationComparisonPng(
  viewportDataUrl: string,
  concept: ArchitecturalConceptId,
  params: ParametricConfig,
  metrics: StationMetrics,
  envMetrics: EnvironmentalMetrics,
  alternatives: GenerativeAlternative[],
  validation: ValidationReport,
): Promise<void> {
  const width = 2200;
  const height = 1400;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Dark CAD Background
  ctx.fillStyle = '#0F1115';
  ctx.fillRect(0, 0, width, height);

  // Outer Frame
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, width - 48, height - 48);

  // Header Strip
  ctx.fillStyle = '#171A21';
  ctx.fillRect(26, 26, width - 52, 86);
  ctx.fillStyle = '#F3F4F6';
  ctx.font = '600 26px "DM Sans", sans-serif';
  ctx.fillText('SCL · SILCHAR RAILWAY STATION — COMPUTATIONAL DESIGN & OPTIMIZATION SHEET', 48, 66);
  ctx.fillStyle = '#9BA1AE';
  ctx.font = '400 14px "DM Sans", sans-serif';
  ctx.fillText(
    `Active: Concept ${concept} (${ARCHITECTURAL_CONCEPTS[concept].name})  ·  ${params.stationLength}m × ${params.stationWidth}m × ${params.buildingHeight}m  ·  Validation: ${validation.status.toUpperCase()} (${validation.errorCount} Err / ${validation.warningCount} Warn)`,
    48,
    94,
  );

  // Top-Left: Architectural 3D View Image
  const viewX = 48;
  const viewY = 136;
  const viewW = 1040;
  const viewH = 620;
  ctx.fillStyle = '#14171D';
  ctx.fillRect(viewX, viewY, viewW, viewH);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.strokeRect(viewX, viewY, viewW, viewH);

  await new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(viewW / img.width, viewH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, viewX + (viewW - dw) * 0.5, viewY + (viewH - dh) * 0.5, dw, dh);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = viewportDataUrl;
  });

  // Caption overlay inside image box
  ctx.fillStyle = 'rgba(15, 17, 21, 0.85)';
  ctx.fillRect(viewX + 12, viewY + viewH - 42, 410, 30);
  ctx.fillStyle = '#ECEEF2';
  ctx.font = '500 13px "IBM Plex Mono", monospace';
  ctx.fillText(
    `ARCHITECTURAL 3D VIEW · GFA ${metrics.grossFloorAreaM2.toLocaleString()} m² · ROOF ${metrics.roofSurfaceAreaM2.toLocaleString()} m²`,
    viewX + 22,
    viewY + viewH - 22,
  );

  // Top-Right: Multi-Metric Generative Comparison Bar Charts (Current vs Alt A, B, C)
  const chartX = 1116;
  const chartY = 136;
  const chartW = 1036;
  const chartH = 620;
  ctx.fillStyle = '#15181F';
  ctx.fillRect(chartX, chartY, chartW, chartH);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.strokeRect(chartX, chartY, chartW, chartH);

  ctx.fillStyle = '#F3F4F6';
  ctx.font = '600 18px "DM Sans", sans-serif';
  ctx.fillText('GENERATIVE ALTERNATIVES COMPARISON (CALCULATED GEOMETRY)', chartX + 24, chartY + 38);

  const series = [
    {
      label: 'Current',
      color: '#ECEEF2',
      gfa: metrics.grossFloorAreaM2,
      roof: metrics.roofSurfaceAreaM2,
      coveredPf: metrics.coveredPlatformAreaM2,
      shade: envMetrics.shadedPedestrianAreaM2,
      steel: metrics.estimatedSteelTonnes,
    },
    ...alternatives.map((a, idx) => ({
      label: `Alt ${a.id}`,
      color: idx === 0 ? '#34D399' : idx === 1 ? '#38BDF8' : '#D97742',
      gfa: a.metrics.grossFloorAreaM2,
      roof: a.metrics.roofSurfaceAreaM2,
      coveredPf: a.metrics.coveredPlatformAreaM2,
      shade: a.envMetrics.shadedPedestrianAreaM2,
      steel: a.metrics.estimatedSteelTonnes,
    })),
  ];

  // Legend
  series.forEach((s, idx) => {
    const lx = chartX + 24 + idx * 165;
    ctx.fillStyle = s.color;
    ctx.fillRect(lx, chartY + 58, 14, 14);
    ctx.fillStyle = '#D2D6DE';
    ctx.font = '500 13px "DM Sans", sans-serif';
    ctx.fillText(s.label, lx + 22, chartY + 70);
  });

  const metricBars: Array<{ key: 'gfa' | 'roof' | 'coveredPf' | 'shade' | 'steel'; label: string; unit: string }> = [
    { key: 'gfa', label: 'Gross Floor Area', unit: 'm²' },
    { key: 'roof', label: 'Roof Surface Area', unit: 'm²' },
    { key: 'coveredPf', label: 'Covered Platform Area', unit: 'm²' },
    { key: 'shade', label: 'Shaded Pedestrian Area', unit: 'm²' },
    { key: 'steel', label: 'Est. Steel Proxy', unit: 't' },
  ];

  metricBars.forEach((mb, rowIdx) => {
    const ry = chartY + 115 + rowIdx * 96;
    const maxVal = Math.max(1, ...series.map((s) => s[mb.key]));
    ctx.fillStyle = '#9BA1AE';
    ctx.font = '500 13px "DM Sans", sans-serif';
    ctx.fillText(`${mb.label} (${mb.unit})`, chartX + 24, ry);

    series.forEach((s, sIdx) => {
      const by = ry + 10 + sIdx * 16;
      const val = s[mb.key];
      const barMaxW = chartW - 220;
      const bw = Math.max(4, (val / maxVal) * barMaxW);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(chartX + 24, by, barMaxW, 11);
      ctx.fillStyle = s.color;
      ctx.fillRect(chartX + 24, by, bw, 11);
      ctx.fillStyle = '#E5E7EB';
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.fillText(`${s.label}: ${val.toLocaleString()}`, chartX + barMaxW + 38, by + 10);
    });
  });

  // Bottom Section: Calculated Comparison Matrix Table
  const tblX = 48;
  const tblY = 784;
  const tblW = width - 96;
  const tblH = 510;
  ctx.fillStyle = '#15181F';
  ctx.fillRect(tblX, tblY, tblW, tblH);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.strokeRect(tblX, tblY, tblW, tblH);

  ctx.fillStyle = '#F3F4F6';
  ctx.font = '600 18px "DM Sans", sans-serif';
  ctx.fillText('CALCULATED GEOMETRIC & ENVIRONMENTAL COMPARISON MATRIX', tblX + 24, tblY + 38);

  const cols = [
    'Alternative',
    'Dims (L×W×H)',
    'GFA (m²)',
    'Footprint (m²)',
    'Roof (m²)',
    'Façade (m²)',
    'Cols / Span',
    'Covered PF (m²)',
    'Landscape',
    'Shaded (m²)',
    'RWH (ML/yr)',
    'Steel (t)',
  ];
  const colWidths = [240, 175, 130, 145, 130, 135, 165, 160, 125, 145, 145, 135];
  let cx = tblX + 24;
  ctx.fillStyle = '#8F96A3';
  ctx.font = '600 13px "DM Sans", sans-serif';
  cols.forEach((c, idx) => {
    ctx.fillText(c, cx, tblY + 78);
    cx += colWidths[idx];
  });

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.moveTo(tblX + 24, tblY + 90);
  ctx.lineTo(tblX + tblW - 24, tblY + 90);
  ctx.stroke();

  const tableRows = [
    {
      name: `Current (Concept ${concept})`,
      dims: `${params.stationLength}×${params.stationWidth}×${params.buildingHeight}m`,
      gfa: metrics.grossFloorAreaM2.toLocaleString(),
      fp: metrics.buildingFootprintM2.toLocaleString(),
      roof: metrics.roofSurfaceAreaM2.toLocaleString(),
      fac: metrics.facadeSurfaceAreaM2.toLocaleString(),
      colSpan: `${metrics.columnCount} / ${metrics.structuralSpanM}m`,
      covPf: metrics.coveredPlatformAreaM2.toLocaleString(),
      lnd: `${metrics.landscapeCoveragePercent}%`,
      shd: envMetrics.shadedPedestrianAreaM2.toLocaleString(),
      rwh: envMetrics.annualRainwaterML.toFixed(2),
      stl: metrics.estimatedSteelTonnes.toLocaleString(),
      color: '#ECEEF2',
    },
    ...alternatives.map((a, idx) => ({
      name: a.title,
      dims: `${a.params.stationLength}×${a.params.stationWidth}×${a.params.buildingHeight}m`,
      gfa: a.metrics.grossFloorAreaM2.toLocaleString(),
      fp: a.metrics.buildingFootprintM2.toLocaleString(),
      roof: a.metrics.roofSurfaceAreaM2.toLocaleString(),
      fac: a.metrics.facadeSurfaceAreaM2.toLocaleString(),
      colSpan: `${a.metrics.columnCount} / ${a.metrics.structuralSpanM}m`,
      covPf: a.metrics.coveredPlatformAreaM2.toLocaleString(),
      lnd: `${a.metrics.landscapeCoveragePercent}%`,
      shd: a.envMetrics.shadedPedestrianAreaM2.toLocaleString(),
      rwh: a.envMetrics.annualRainwaterML.toFixed(2),
      stl: a.metrics.estimatedSteelTonnes.toLocaleString(),
      color: idx === 0 ? '#34D399' : idx === 1 ? '#38BDF8' : '#D97742',
    })),
  ];

  tableRows.forEach((r, rIdx) => {
    const ry = tblY + 126 + rIdx * 48;
    const vals = [r.name, r.dims, r.gfa, r.fp, r.roof, r.fac, r.colSpan, r.covPf, r.lnd, r.shd, r.rwh, r.stl];
    let rx = tblX + 24;
    vals.forEach((v, cIdx) => {
      ctx.fillStyle = cIdx === 0 ? r.color : '#E5E7EB';
      ctx.font = cIdx === 0 ? '600 14px "DM Sans", sans-serif' : '500 13px "IBM Plex Mono", monospace';
      ctx.fillText(v, rx, ry);
      rx += colWidths[cIdx];
    });
  });

  // Validation Summary Footer inside bottom panel
  ctx.fillStyle = '#1D212B';
  ctx.fillRect(tblX + 24, tblY + 340, tblW - 48, 92);
  ctx.fillStyle = '#FBBF24';
  ctx.font = '600 14px "DM Sans", sans-serif';
  ctx.fillText(
    `LIVE DESIGN VALIDATION: ${validation.passCount} Passed · ${validation.warningCount} Warnings · ${validation.errorCount} Errors`,
    tblX + 42,
    tblY + 368,
  );
  ctx.fillStyle = '#9BA1AE';
  ctx.font = '400 12.5px "DM Sans", sans-serif';
  const flagged = validation.issues
    .filter((i) => i.severity !== 'pass')
    .slice(0, 3)
    .map((i) => `[${i.severity.toUpperCase()}] ${i.title}: ${i.actualValue} (limit ${i.limitValue})`)
    .join('   |   ');
  ctx.fillText(
    flagged || 'All positive geometry, architectural overlap, and dimensional constraint checks passed.',
    tblX + 42,
    tblY + 394,
  );
  ctx.fillStyle = '#7D8492';
  ctx.fillText(OPTIMIZATION_DISCLAIMER, tblX + 42, tblY + 418);

  // Sheet Footer
  ctx.fillStyle = '#8A909C';
  ctx.font = '400 12px "IBM Plex Mono", monospace';
  ctx.fillText(
    `SCL — GATEWAY TO BARAK VALLEY (V4.0) · GENERATED ${new Date().toISOString().slice(0, 10)}`,
    48,
    height - 42,
  );

  await new Promise<void>((resolve) => {
    canvas.toBlob((blob) => {
      if (blob) {
        triggerDownload(blob, `SCL-Station-Optimization-Comparison-Concept${concept}.png`);
      }
      resolve();
    }, 'image/png');
  });
}
