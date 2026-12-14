import type {
  IfcValidationResult,
  QtoReport,
} from '../types/bim';
import type {
  ArchitecturalConceptId,
  BimMetadata,
  ParametricConfig,
} from '../types/station';
import type { BuiltStationModel } from './stationBuilder';

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// =========================================================================
// 1. JSON — FULL BIM OBJECT PROPERTIES, QTO & QA/QC EXCHANGE
// =========================================================================

export function buildBimPropertiesJson(
  concept: ArchitecturalConceptId,
  params: ParametricConfig,
  bimList: BimMetadata[],
  qtoReport: QtoReport,
): string {
  const payload = {
    schema: 'SCL-BIM-JSON-V5',
    generatedAt: new Date().toISOString(),
    units: {
      length: 'metre',
      area: 'square_metre',
      volume: 'cubic_metre',
      mass: 'tonne',
      currency: 'INR',
      coordinateSystem: 'Right-Handed Y-Up (X: East-West, Y: Elevation, Z: South Plaza to North Tracks)',
    },
    disclaimer:
      'Conceptual architectural BIM export for Silchar Railway Station study. Quantities and geometry are illustrative.',
    concept,
    parametricInputs: params,
    quantityTakeoffSummary: {
      concreteVolumeM3: qtoReport.concreteVolumeM3,
      structuralSteelTonnes: qtoReport.structuralSteelTonnes,
      structuralSteelVolumeM3: qtoReport.structuralSteelVolumeM3,
      floorAreaM2: qtoReport.floorAreaM2,
      roofAreaM2: qtoReport.roofAreaM2,
      glazingAreaM2: qtoReport.glazingAreaM2,
      landscapeAreaM2: qtoReport.landscapeAreaM2,
      elementCountTotal: qtoReport.elementCountTotal,
      totalEstimatedCostInr: qtoReport.totalEstimatedCostInr,
      disclaimer: qtoReport.disclaimer,
      schedules: qtoReport.items,
    },
    elements: bimList.map((el) => ({
      id: el.id,
      name: el.name,
      category: el.category,
      ifcClass: el.ifcClass,
      family: el.family,
      typeName: el.typeName,
      level: el.level,
      layer: el.layer,
      system: el.system,
      material: el.material,
      materialGroup: el.materialGroup,
      dimensionsMeters: el.dimensionsMeters,
      surfaceAreaM2: el.surfaceAreaM2,
      volumeM3: el.volumeM3,
      quantityCount: el.quantityCount,
      quantityUnit: el.quantityUnit,
      coordinates: el.coordinates,
      properties: el.properties,
      notes: el.notes,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

// =========================================================================
// 2. CSV — QUANTITY TAKEOFF SCHEDULES & ELEMENT INVENTORY
// =========================================================================

function csvEscape(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildBimQtoCsv(
  concept: ArchitecturalConceptId,
  bimList: BimMetadata[],
  qtoReport: QtoReport,
): string {
  const lines: string[] = [];
  lines.push(`SCL Silchar Railway Station — Conceptual BIM Quantity Takeoff & Element Schedule (Concept ${concept})`);
  lines.push(csvEscape(qtoReport.disclaimer));
  lines.push('');
  lines.push('SECTION 1: QUANTITY TAKEOFF & PRELIMINARY INR COST SCHEDULE (CONCEPTUAL)');
  lines.push(
    [
      'Item ID',
      'Schedule Item',
      'BIM Category Scope',
      'Quantity',
      'Unit',
      'Unit Rate (INR)',
      'Estimated Cost (INR)',
      'Derivation Basis',
    ].join(','),
  );
  for (const row of qtoReport.items) {
    lines.push(
      [
        csvEscape(row.id),
        csvEscape(row.label),
        csvEscape(row.categoryScope),
        row.quantity,
        csvEscape(row.unit),
        row.unitRateInr ?? 'N/A',
        row.estimatedCostInr,
        csvEscape(row.derivationNote),
      ].join(','),
    );
  }
  lines.push(['TOTAL', 'Total Conceptual Preliminary Estimate', 'All Quantified Trades', '', '', '', qtoReport.totalEstimatedCostInr, 'Sum of preliminary geometric allowances'].map(csvEscape).join(','));
  lines.push('');
  lines.push('SECTION 2: BIM ELEMENT PROPERTY SCHEDULE (METRIC)');
  lines.push(
    [
      'Element ID',
      'Name',
      'Category',
      'IFC Class',
      'Family',
      'Type',
      'Level',
      'Material',
      'Length (m)',
      'Width (m)',
      'Height (m)',
      'Surface Area (m2)',
      'Volume (m3)',
      'Count',
      'Unit',
      'Coord X (m)',
      'Coord Y (m)',
      'Coord Z (m)',
    ].join(','),
  );

  for (const el of bimList) {
    lines.push(
      [
        csvEscape(el.id),
        csvEscape(el.name),
        csvEscape(el.category),
        csvEscape(el.ifcClass),
        csvEscape(el.family),
        csvEscape(el.typeName),
        csvEscape(el.level),
        csvEscape(el.material),
        el.dimensionsMeters.length,
        el.dimensionsMeters.width,
        el.dimensionsMeters.height,
        el.surfaceAreaM2,
        el.volumeM3,
        el.quantityCount,
        csvEscape(el.quantityUnit),
        el.coordinates.x,
        el.coordinates.y,
        el.coordinates.z,
      ].join(','),
    );
  }

  return lines.join('\r\n');
}

// =========================================================================
// 3. SVG — ARCHITECTURAL FLOOR & STATION PLAN (METRIC COORDINATE ACCURATE)
// =========================================================================

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildArchitecturalPlanSvg(
  params: ParametricConfig,
  concept: ArchitecturalConceptId,
  bimList: BimMetadata[],
  bounds: BuiltStationModel['bounds'],
): string {
  const L = bounds.stationLength;
  const W = bounds.stationWidth;
  const minX = -(L * 0.5 + 48);
  const maxX = L * 0.5 + 48;
  const minZ = Math.min(...bounds.platformCentersZ) - params.platformWidth * 0.5 - 26;
  const maxZ = bounds.plazaMaxZ + 12;

  const worldW = maxX - minX;
  const worldH = maxZ - minZ;
  const scale = 6; // 6 px per metre -> crisp CAD plan
  const padX = 70;
  const padTop = 76;
  const padBot = 95;
  const svgW = Math.round(worldW * scale + padX * 2);
  const svgH = Math.round(worldH * scale + padTop + padBot);

  const sx = (x: number) => ((x - minX) * scale + padX).toFixed(1);
  const sy = (z: number) => ((z - minZ) * scale + padTop).toFixed(1);
  const sw = (w: number) => (w * scale).toFixed(1);

  const parts: string[] = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="background:#0f1115;font-family:'IBM Plex Mono',monospace;">`,
  );

  // Subtle 10m metric grid
  parts.push(`<g stroke="#1d222c" stroke-width="0.8">`);
  for (let gx = Math.ceil(minX / 10) * 10; gx <= maxX; gx += 10) {
    parts.push(`<line x1="${sx(gx)}" y1="${sy(minZ)}" x2="${sx(gx)}" y2="${sy(maxZ)}" />`);
  }
  for (let gz = Math.ceil(minZ / 10) * 10; gz <= maxZ; gz += 10) {
    parts.push(`<line x1="${sx(minX)}" y1="${sy(gz)}" x2="${sx(maxX)}" y2="${sy(gz)}" />`);
  }
  parts.push(`</g>`);

  // Civic plaza forecourt & multi-modal road zones
  const plazaW = L + 52;
  parts.push(
    `<rect x="${sx(-plazaW * 0.5)}" y="${sy(W * 0.5)}" width="${sw(plazaW)}" height="${sw(24)}" fill="#1c212b" stroke="#3c4657" stroke-width="1.2" />`,
  );
  parts.push(
    `<rect x="${sx(-(L + 96) * 0.5)}" y="${sy(W * 0.5 + 24)}" width="${sw(L + 96)}" height="${sw(18)}" fill="#161920" stroke="#333b48" stroke-dasharray="6,4" />`,
  );
  parts.push(
    `<rect x="${sx(-(L + 34) * 0.5)}" y="${sy(W * 0.5 + 43.5)}" width="${sw(L + 34)}" height="${sw(19)}" fill="#181c24" stroke="#2d3542" />`,
  );

  // Platforms & Track Corridors
  const platformLen = Math.max(120, params.platformLength);
  const trackTotalLen = Math.max(420, platformLen + 180);
  const clampedTrackX0 = Math.max(minX + 6, -trackTotalLen * 0.5);
  const clampedTrackX1 = Math.min(maxX - 6, trackTotalLen * 0.5);

  bounds.platformCentersZ.forEach((pz, i) => {
    const zTop = pz - params.platformWidth * 0.5;
    parts.push(
      `<rect x="${sx(-platformLen * 0.5)}" y="${sy(zTop)}" width="${sw(platformLen)}" height="${sw(params.platformWidth)}" fill="#272e3a" stroke="#f472b6" stroke-width="1.5" />`,
    );
    parts.push(
      `<text x="${sx(-platformLen * 0.5 + 4)}" y="${sy(pz + 1.2)}" fill="#f9a8d4" font-size="11" font-weight="600">PLATFORM ${i + 1} (+0.95m)</text>`,
    );

    if (i < bounds.platformCentersZ.length - 1) {
      const corridorZ = (bounds.platformCentersZ[i] + bounds.platformCentersZ[i + 1]) * 0.5;
      for (const tz of [corridorZ - 2.1, corridorZ + 2.1]) {
        parts.push(
          `<line x1="${sx(clampedTrackX0)}" y1="${sy(tz - 0.838)}" x2="${sx(clampedTrackX1)}" y2="${sy(tz - 0.838)}" stroke="#94a3b8" stroke-width="1.2" />`,
        );
        parts.push(
          `<line x1="${sx(clampedTrackX0)}" y1="${sy(tz + 0.838)}" x2="${sx(clampedTrackX1)}" y2="${sy(tz + 0.838)}" stroke="#94a3b8" stroke-width="1.2" />`,
        );
      }
    }
  });

  // Retail flanking wings
  const retD = Math.min(18, W * 0.62);
  for (const side of [-1, 1]) {
    const rx = side < 0 ? -L * 0.5 - 14 : L * 0.5;
    parts.push(
      `<rect x="${sx(rx)}" y="${sy(-retD * 0.5)}" width="${sw(14)}" height="${sw(retD)}" fill="#1f2733" stroke="#e07a5f" stroke-width="1.2" />`,
    );
  }

  // Main Concourse Footprint
  parts.push(
    `<rect x="${sx(-L * 0.5)}" y="${sy(-W * 0.5)}" width="${sw(L)}" height="${sw(W)}" fill="#1e2631" stroke="#e2e8f0" stroke-width="2.2" />`,
  );

  // Upper Mezzanine dashed outline
  const mezW = L * 0.72;
  const mezD = W * 0.44;
  parts.push(
    `<rect x="${sx(-mezW * 0.5)}" y="${sy(-W * 0.04 - mezD * 0.5)}" width="${sw(mezW)}" height="${sw(mezD)}" fill="none" stroke="#67e8f9" stroke-width="1.2" stroke-dasharray="6,4" />`,
  );

  // Roof overhang dashed perimeter
  const ovh = params.roofOverhang;
  const roofLen = L + ovh * 2.1;
  const roofWid = W + ovh * 2.0;
  parts.push(
    `<rect x="${sx(-roofLen * 0.5)}" y="${sy(-roofWid * 0.5)}" width="${sw(roofLen)}" height="${sw(roofWid)}" fill="none" stroke="#d97742" stroke-width="1.3" stroke-dasharray="10,5" />`,
  );

  // Elevated FOB Skybridge & Vertical Cores
  const fobStartZ = -W * 0.16;
  const fobEndZ = bounds.platformCentersZ[bounds.platformCentersZ.length - 1] - 1.5;
  const fobMinZ = Math.min(fobStartZ, fobEndZ);
  const fobLenZ = Math.abs(fobEndZ - fobStartZ);
  parts.push(
    `<rect x="${sx(-3.1)}" y="${sy(fobMinZ)}" width="${sw(6.2)}" height="${sw(fobLenZ)}" fill="#334155" fill-opacity="0.55" stroke="#facc15" stroke-width="1.8" />`,
  );
  parts.push(
    `<text x="${sx(0)}" y="${sy(fobMinZ + fobLenZ * 0.5)}" fill="#fde047" font-size="10" text-anchor="middle" transform="rotate(-90 ${sx(0)} ${sy(fobMinZ + fobLenZ * 0.5)})">FOB SKYBRIDGE (+6.35m)</text>`,
  );

  // Structural column dots from BIM coordinates
  const columns = bimList.filter((b) => b.category === 'Columns' && b.id.startsWith('SCL-COL-'));
  parts.push(`<g fill="#38bdf8" stroke="#0f1115" stroke-width="0.6">`);
  for (const col of columns) {
    if (col.id.includes('-S-') || col.id.includes('-N-')) {
      parts.push(`<circle cx="${sx(col.coordinates.x)}" cy="${sy(col.coordinates.z)}" r="3.4" />`);
    }
  }
  parts.push(`</g>`);

  // Labels & Dimensions
  parts.push(
    `<text x="${sx(0)}" y="${sy(0)}" fill="#eceef2" font-size="13" font-weight="700" text-anchor="middle">MAIN CONCOURSE (+0.60m)</text>`,
  );
  parts.push(
    `<text x="${sx(0)}" y="${sy(W * 0.5 + 12)}" fill="#cbd5e1" font-size="11" text-anchor="middle">ARRIVAL &amp; DEPARTURE CIVIC FORECORT (${L.toFixed(0)} m × ${W.toFixed(0)} m TERMINAL)</text>`,
  );
  parts.push(
    `<text x="${sx(0)}" y="${sy(W * 0.5 + 33)}" fill="#94a3b8" font-size="10" text-anchor="middle">MULTI-MODAL DROP-OFF CORRIDOR (BUS / TAXI / AUTO)</text>`,
  );

  // Title Block & Metric Scale Bar
  parts.push(
    `<text x="70" y="34" fill="#eceef2" font-size="16" font-weight="700">SCL — SILCHAR RAILWAY STATION · CONCEPTUAL ARCHITECTURAL PLAN (CONCEPT ${escXml(concept)})</text>`,
  );
  parts.push(
    `<text x="70" y="54" fill="#94a3b8" font-size="11">UNITS: METRES · FOOTPRINT: ${L.toFixed(1)}m × ${W.toFixed(1)}m · PLATFORMS: ${params.platformCount} × ${params.platformLength}m · BIM OBJECTS: ${bimList.length}</text>`,
  );

  // North Arrow (top right)
  const naX = svgW - 88;
  const naY = 44;
  parts.push(
    `<g transform="translate(${naX},${naY})"><circle r="18" fill="#181b22" stroke="#475569" stroke-width="1.2"/><polygon points="0,-13 5,5 0,1 -5,5" fill="#d97742"/><text x="0" y="14" fill="#eceef2" font-size="9" text-anchor="middle">N</text></g>`,
  );

  // Bottom Scale Bar (0 — 20 — 50 m)
  const barY = svgH - 42;
  parts.push(`<g transform="translate(70,${barY})">`);
  parts.push(`<rect x="0" y="0" width="${sw(20)}" height="6" fill="#eceef2"/>`);
  parts.push(`<rect x="${sw(20)}" y="0" width="${sw(30)}" height="6" fill="#d97742"/>`);
  parts.push(`<text x="0" y="-6" fill="#94a3b8" font-size="10">0m</text>`);
  parts.push(`<text x="${sw(20)}" y="-6" fill="#94a3b8" font-size="10" text-anchor="middle">20m</text>`);
  parts.push(`<text x="${sw(50)}" y="-6" fill="#94a3b8" font-size="10" text-anchor="middle">50m METRIC SCALE</text>`);
  parts.push(`<text x="${svgW - 140}" y="4" fill="#64748b" font-size="10" text-anchor="end">ILLUSTRATIVE CONCEPTUAL BIM PLAN — NOT FOR CONSTRUCTION</text>`);
  parts.push(`</g>`);

  parts.push(`</svg>`);
  return parts.join('\n');
}

// =========================================================================
// 4. IFC4 ISO-10303-21 STEP GENERATOR & STRUCTURAL VALIDATOR
// =========================================================================

const IFC_GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

function makeDeterministicIfcGuid(seedStr: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seedStr.length; i++) {
    const ch = seedStr.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  let out = '';
  for (let i = 0; i < 22; i++) {
    const mix = i % 2 === 0 ? (h1 = Math.imul(h1 ^ (i + 7), 0x45d9f3b) >>> 0) : (h2 = Math.imul(h2 ^ (i + 13), 0x27d4eb2f) >>> 0);
    const limit = i === 0 ? 4 : 64;
    out += IFC_GUID_CHARS[mix % limit];
  }
  return out;
}

function stepStr(val: string): string {
  // ASCII-safe STEP single-quoted string
  const safe = val
    .replace(/·/g, '-')
    .replace(/×/g, 'x')
    .replace(/Ø/g, 'Dia ')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/'/g, "''");
  return `'${safe}'`;
}

function stepReal(n: number): string {
  const v = Number.isFinite(n) ? Number(n.toFixed(4)) : 0;
  const s = v.toString();
  return s.includes('.') ? s : `${s}.`;
}

function mapToIfc4Entity(meta: BimMetadata): {
  entity: string;
  buildArgs: (
    guid: string,
    ownerId: number,
    placementId: number,
    shapeId: number,
  ) => string;
} {
  const name = stepStr(meta.name);
  const desc = stepStr(`${meta.family} - ${meta.typeName}`);
  const objType = stepStr(meta.typeName);
  const tag = stepStr(meta.id);

  switch (meta.category) {
    case 'Walls':
      return {
        entity: 'IFCWALL',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.STANDARD.)`,
      };
    case 'Floors':
      return {
        entity: 'IFCSLAB',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.FLOOR.)`,
      };
    case 'Platforms':
      return {
        entity: 'IFCSLAB',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.LANDING.)`,
      };
    case 'Roofs':
      return {
        entity: 'IFCROOF',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.FREEFORM.)`,
      };
    case 'Columns':
      return {
        entity: 'IFCCOLUMN',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.COLUMN.)`,
      };
    case 'Beams':
      return {
        entity: 'IFCBEAM',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.BEAM.)`,
      };
    case 'Doors':
      return {
        entity: 'IFCDOOR',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},${stepReal(Math.max(1, meta.dimensionsMeters.height))},${stepReal(Math.max(1, meta.dimensionsMeters.length))},.DOOR.,.SLIDING_TO_RIGHT.,$)`,
      };
    case 'Windows':
      return {
        entity: 'IFCWINDOW',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},${stepReal(Math.max(0.5, meta.dimensionsMeters.height))},${stepReal(Math.max(0.5, meta.dimensionsMeters.length))},.WINDOW.,.SINGLE_PANEL.,$)`,
      };
    case 'Structural trusses':
      return {
        entity: 'IFCMEMBER',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.MEMBER.)`,
      };
    case 'Landscape':
      return {
        entity: 'IFCGEOGRAPHICELEMENT',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.TERRAIN.)`,
      };
    case 'Circulation elements':
      if (meta.ifcClass === 'IfcRamp') {
        return {
          entity: 'IFCRAMP',
          buildArgs: (g, oh, lp, sh) =>
            `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.STRAIGHT_RUN_RAMP.)`,
        };
      }
      if (meta.ifcClass === 'IfcStair') {
        return {
          entity: 'IFCSTAIR',
          buildArgs: (g, oh, lp, sh) =>
            `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.STRAIGHT_RUN_STAIR.)`,
        };
      }
      if (meta.ifcClass === 'IfcFurnishingElement') {
        return {
          entity: 'IFCFURNISHINGELEMENT',
          buildArgs: (g, oh, lp, sh) =>
            `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag})`,
        };
      }
      return {
        entity: 'IFCBUILDINGELEMENTPROXY',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${objType},#${lp},#${sh},${tag},.ELEMENT.)`,
      };
    case 'Railway tracks':
    default:
      return {
        entity: 'IFCBUILDINGELEMENTPROXY',
        buildArgs: (g, oh, lp, sh) =>
          `('${g}',#${oh},${name},${desc},${stepStr(`${meta.ifcClass} - ${meta.typeName}`)},#${lp},#${sh},${tag},.ELEMENT.)`,
      };
  }
}

export function buildAndValidateIfc4Step(
  concept: ArchitecturalConceptId,
  params: ParametricConfig,
  bimList: BimMetadata[],
): { content: string; validation: IfcValidationResult } {
  let nextId = 1;
  const lines: string[] = [];
  const emit = (body: string): number => {
    const id = nextId++;
    lines.push(`#${id}=${body};`);
    return id;
  };

  const isoNow = new Date().toISOString().replace(/\.\d{3}Z$/, '');

  // Header & Ownership
  const personId = emit(`IFCPERSON($,'Conceptual BIM','Engineer',$,$,$,$,$)`);
  const orgId = emit(`IFCORGANIZATION($,'SCL Silchar Station Conceptual BIM Study',$,$,$)`);
  const pAndOId = emit(`IFCPERSONANDORGANIZATION(#${personId},#${orgId},$)`);
  const appId = emit(`IFCAPPLICATION(#${orgId},'5.0','SCL Web3D Conceptual BIM','SCL-BIM-V5')`);
  const ownerId = emit(`IFCOWNERHISTORY(#${pAndOId},#${appId},$,.NOCHANGE.,$,$,$,0)`);

  // Geometry Context & Metric SI Units
  const originId = emit(`IFCCARTESIANPOINT((0.,0.,0.))`);
  const zDirId = emit(`IFCDIRECTION((0.,0.,1.))`);
  const xDirId = emit(`IFCDIRECTION((1.,0.,0.))`);
  const worldAxisId = emit(`IFCAXIS2PLACEMENT3D(#${originId},#${zDirId},#${xDirId})`);
  const geomCtxId = emit(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#${worldAxisId},$)`);
  const bodySubCtxId = emit(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#${geomCtxId},$,.MODEL_VIEW.,$)`);

  const origin2dId = emit(`IFCCARTESIANPOINT((0.,0.))`);
  const xDir2dId = emit(`IFCDIRECTION((1.,0.))`);
  const axis2dId = emit(`IFCAXIS2PLACEMENT2D(#${origin2dId},#${xDir2dId})`);

  const lenUnitId = emit(`IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)`);
  const areaUnitId = emit(`IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)`);
  const volUnitId = emit(`IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)`);
  const unitAssignId = emit(`IFCUNITASSIGNMENT((#${lenUnitId},#${areaUnitId},#${volUnitId}))`);

  // Project -> Site -> Building
  const projId = emit(
    `IFCPROJECT('${makeDeterministicIfcGuid(`PROJ-${concept}`)}',#${ownerId},${stepStr(`SCL Silchar Railway Station Conceptual BIM (${concept})`)},${stepStr(`Length ${params.stationLength}m Width ${params.stationWidth}m`)},$,$,$,(#${geomCtxId}),#${unitAssignId})`,
  );

  const sitePlcId = emit(`IFCLOCALPLACEMENT($,#${worldAxisId})`);
  const siteId = emit(
    `IFCSITE('${makeDeterministicIfcGuid('SITE-SCL')}',#${ownerId},'Silchar Station Precinct (Conceptual)',$,$,#${sitePlcId},$,$,.ELEMENT.,$,$,$,$,$)`,
  );
  emit(`IFCRELAGGREGATES('${makeDeterministicIfcGuid('REL-PROJ-SITE')}',#${ownerId},$,$,#${projId},(#${siteId}))`);

  const bldgPlcId = emit(`IFCLOCALPLACEMENT(#${sitePlcId},#${worldAxisId})`);
  const bldgId = emit(
    `IFCBUILDING('${makeDeterministicIfcGuid('BLDG-SCL')}',#${ownerId},'SCL Terminal Building',$,$,#${bldgPlcId},$,$,.ELEMENT.,$,$,$)`,
  );
  emit(`IFCRELAGGREGATES('${makeDeterministicIfcGuid('REL-SITE-BLDG')}',#${ownerId},$,$,#${siteId},(#${bldgId}))`);

  // Building Storeys per active BIM level
  const levelElevations: Record<string, number> = {
    'Level 0 · Site (+0.00m)': 0.0,
    'Level 0 · Concourse (+0.60m)': 0.6,
    'Level 0 · Platform (+0.95m)': 0.95,
    'Level 1 · Mezzanine (+5.90m)': 5.9,
    'Level 1 · FOB (+6.35m)': 6.35,
    'Roof Level (+13.50m+)': 13.5,
  };

  const levelGroups = new Map<string, BimMetadata[]>();
  for (const el of bimList) {
    const arr = levelGroups.get(el.level) ?? [];
    arr.push(el);
    levelGroups.set(el.level, arr);
  }

  const storeyIds: number[] = [];
  const levelToStoreyId = new Map<string, number>();

  for (const [levelName] of levelGroups) {
    const elev = levelElevations[levelName] ?? 0;
    const ptId = emit(`IFCCARTESIANPOINT((0.,0.,${stepReal(elev)}))`);
    const axId = emit(`IFCAXIS2PLACEMENT3D(#${ptId},#${zDirId},#${xDirId})`);
    const stPlcId = emit(`IFCLOCALPLACEMENT(#${bldgPlcId},#${axId})`);
    const stId = emit(
      `IFCBUILDINGSTOREY('${makeDeterministicIfcGuid(`STOREY-${levelName}`)}',#${ownerId},${stepStr(levelName)},$,$,#${stPlcId},$,$,.ELEMENT.,${stepReal(elev)})`,
    );
    storeyIds.push(stId);
    levelToStoreyId.set(levelName, stId);
  }

  if (storeyIds.length > 0) {
    emit(
      `IFCRELAGGREGATES('${makeDeterministicIfcGuid('REL-BLDG-STOREYS')}',#${ownerId},$,$,#${bldgId},(${storeyIds.map((id) => `#${id}`).join(',')}))`,
    );
  }

  // Emit each BIM element with Z-up metric extruded bounding geometry & Pset metadata
  const storeyElementsMap = new Map<number, number[]>();
  for (const el of bimList) {
    const lx = Math.max(0.1, el.dimensionsMeters.length);
    const wy = Math.max(0.1, el.dimensionsMeters.width);
    const hz = Math.max(0.1, el.dimensionsMeters.height);

    // Three.js (x, y_up, z_south) -> IFC Z-up (x, -z_south, y_bottom)
    const ifcX = el.coordinates.x;
    const ifcY = -el.coordinates.z;
    const ifcZBottom = el.coordinates.y - hz * 0.5;

    const ptId = emit(`IFCCARTESIANPOINT((${stepReal(ifcX)},${stepReal(ifcY)},${stepReal(ifcZBottom)}))`);
    const axId = emit(`IFCAXIS2PLACEMENT3D(#${ptId},#${zDirId},#${xDirId})`);
    const plcId = emit(`IFCLOCALPLACEMENT(#${sitePlcId},#${axId})`);

    const profId = emit(
      `IFCRECTANGLEPROFILEDEF(.AREA.,$,#${axis2dId},${stepReal(lx)},${stepReal(wy)})`,
    );
    const solidId = emit(`IFCEXTRUDEDAREASOLID(#${profId},#${worldAxisId},#${zDirId},${stepReal(hz)})`);
    const shapeRepId = emit(
      `IFCSHAPEREPRESENTATION(#${bodySubCtxId},'Body','SweptSolid',(#${solidId}))`,
    );
    const prodShapeId = emit(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${shapeRepId}))`);

    const mapped = mapToIfc4Entity(el);
    const prodId = emit(
      `${mapped.entity}${mapped.buildArgs(makeDeterministicIfcGuid(`EL-${el.id}`), ownerId, plcId, prodShapeId)}`,
    );

    // Attach conceptual BIM property set
    const p1 = emit(`IFCPROPERTYSINGLEVALUE('ElementID',$,IFCIDENTIFIER(${stepStr(el.id)}),$)`);
    const p2 = emit(`IFCPROPERTYSINGLEVALUE('BIMCategory',$,IFCLABEL(${stepStr(el.category)}),$)`);
    const p3 = emit(`IFCPROPERTYSINGLEVALUE('Material',$,IFCLABEL(${stepStr(el.material)}),$)`);
    const p4 = emit(`IFCPROPERTYSINGLEVALUE('SurfaceAreaM2',$,IFCAREAMEASURE(${stepReal(el.surfaceAreaM2)}),$)`);
    const p5 = emit(`IFCPROPERTYSINGLEVALUE('VolumeM3',$,IFCVOLUMEMEASURE(${stepReal(el.volumeM3)}),$)`);
    const p6 = emit(`IFCPROPERTYSINGLEVALUE('QuantityCount',$,IFCINTEGER(${Math.max(1, Math.round(el.quantityCount))}),$)`);

    const psetId = emit(
      `IFCPROPERTYSET('${makeDeterministicIfcGuid(`PSET-${el.id}`)}',#${ownerId},'Pset_SCL_BIMMetadata',$,(#${p1},#${p2},#${p3},#${p4},#${p5},#${p6}))`,
    );
    emit(
      `IFCRELDEFINESBYPROPERTIES('${makeDeterministicIfcGuid(`REL-PSET-${el.id}`)}',#${ownerId},$,$,(#${prodId}),#${psetId})`,
    );

    const stId = levelToStoreyId.get(el.level) ?? storeyIds[0];
    if (stId) {
      const list = storeyElementsMap.get(stId) ?? [];
      list.push(prodId);
      storeyElementsMap.set(stId, list);
    }
  }

  let relIdx = 0;
  for (const [stId, elemIds] of storeyElementsMap) {
    if (elemIds.length === 0) continue;
    emit(
      `IFCRELCONTAINEDINSPATIALSTRUCTURE('${makeDeterministicIfcGuid(`REL-CONT-${relIdx++}`)}',#${ownerId},$,$,(${elemIds.map((id) => `#${id}`).join(',')}),#${stId})`,
    );
  }

  const content = [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [CoordinationView_V2.0]'),'2;1');",
    `FILE_NAME('SCL_Silchar_Station_${concept}_BIM.ifc','${isoNow}',('Conceptual BIM Author'),('SCL Study'),'SCL-IFC4-V5','SCL Conceptual BIM Web3D','');`,
    "FILE_SCHEMA(('IFC4'));",
    'ENDSEC;',
    'DATA;',
    ...lines,
    'ENDSEC;',
    'END-ISO-10303-21;',
    '',
  ].join('\n');

  const validation = validateIfc4StepString(content);
  return { content, validation };
}

export function validateIfc4StepString(stepContent: string): IfcValidationResult {
  const errors: string[] = [];
  const trimmed = stepContent.trim();

  if (!trimmed.startsWith('ISO-10303-21;')) {
    errors.push('Missing ISO-10303-21; STEP physical file header marker.');
  }
  if (!trimmed.endsWith('END-ISO-10303-21;')) {
    errors.push('Missing END-ISO-10303-21; STEP physical file terminator.');
  }
  if (!/FILE_SCHEMA\s*\(\s*\(\s*'IFC4'\s*\)\s*\)\s*;/.test(trimmed)) {
    errors.push('Missing or non-IFC4 FILE_SCHEMA declaration.');
  }

  const dataMatch = trimmed.match(/DATA;([\s\S]*?)ENDSEC;/);
  if (!dataMatch) {
    return {
      valid: false,
      schema: 'IFC4',
      entityCount: 0,
      spatialContainmentCount: 0,
      errors: [...errors, 'Missing DATA; ... ENDSEC; section.'],
    };
  }

  const rawLines = dataMatch[1]
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const definedIds = new Set<number>();
  const referencedIds: number[] = [];
  const entityTypeCounts = new Map<string, number>();

  for (const line of rawLines) {
    const m = line.match(/^#(\d+)\s*=\s*([A-Z0-9_]+)\((.*)\);$/);
    if (!m) {
      errors.push(`Invalid STEP entity syntax: ${line.slice(0, 60)}`);
      continue;
    }
    const id = Number(m[1]);
    const entityName = m[2];
    const args = m[3];

    if (definedIds.has(id)) {
      errors.push(`Duplicate STEP instance ID #${id}.`);
    }
    definedIds.add(id);
    entityTypeCounts.set(entityName, (entityTypeCounts.get(entityName) ?? 0) + 1);

    // Verify balanced parentheses & single quotes + extract #ref IDs outside string literals
    let depth = 1; // opening paren already consumed
    let inString = false;
    for (let i = 0; i < args.length; i++) {
      const ch = args[i];
      if (ch === "'") {
        if (inString && args[i + 1] === "'") {
          i++; // escaped quote in STEP
        } else {
          inString = !inString;
        }
      } else if (!inString) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === '#') {
          const refMatch = args.slice(i + 1).match(/^(\d+)/);
          if (refMatch) {
            referencedIds.push(Number(refMatch[1]));
            i += refMatch[1].length;
          }
        }
      }
      if (depth < 1) {
        errors.push(`Unbalanced parentheses in #${id} (${entityName}).`);
        break;
      }
    }
    if (inString || depth !== 1) {
      errors.push(`Unclosed string or parenthesis in #${id} (${entityName}).`);
    }
  }

  for (const ref of referencedIds) {
    if (!definedIds.has(ref)) {
      errors.push(`Dangling STEP entity reference #${ref}.`);
      if (errors.length > 12) break;
    }
  }

  const requiredEntities = [
    'IFCPROJECT',
    'IFCSITE',
    'IFCBUILDING',
    'IFCBUILDINGSTOREY',
    'IFCRELAGGREGATES',
    'IFCRELCONTAINEDINSPATIALSTRUCTURE',
  ];
  for (const req of requiredEntities) {
    if (!entityTypeCounts.get(req)) {
      errors.push(`Missing required IFC4 spatial hierarchy entity: ${req}.`);
    }
  }

  return {
    valid: errors.length === 0,
    schema: 'IFC4',
    entityCount: definedIds.size,
    spatialContainmentCount: entityTypeCounts.get('IFCRELCONTAINEDINSPATIALSTRUCTURE') ?? 0,
    errors,
  };
}
