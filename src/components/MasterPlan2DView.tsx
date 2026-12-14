import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Compass,
  Download,
  Hand,
  Maximize,
  PenTool,
  Plus,
  Ruler,
  ScanLine,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  MASTER_PLAN_DISCLAIMER,
  computeSetbackPolygon,
  computeSiteMetrics,
  type MasterPlanConfig,
  type MasterPlanToolMode,
  type SitePoint2D,
} from '../types/masterPlan';
import {
  ARCHITECTURAL_CONCEPTS,
  type ArchitecturalConceptId,
  type ParametricConfig,
} from '../types/station';

export interface MasterPlan2DHandle {
  exportMasterPlanPng: () => void;
  fitToSite: () => void;
}

interface MasterPlan2DViewProps {
  params: ParametricConfig;
  concept: ArchitecturalConceptId;
  masterPlan: MasterPlanConfig;
  onChangeMasterPlan: (next: MasterPlanConfig) => void;
  toolMode: MasterPlanToolMode;
  onToolModeChange: (mode: MasterPlanToolMode) => void;
  onNotify: (msg: string) => void;
}

interface ViewTransform {
  panX: number; // world X at canvas center
  panZ: number; // world Z at canvas center
  pxPerMeter: number;
}

const SNAP_STEP_M = 1;

function snapM(v: number): number {
  return Math.round(v / SNAP_STEP_M) * SNAP_STEP_M;
}

export const MasterPlan2DView = forwardRef<MasterPlan2DHandle, MasterPlan2DViewProps>(
  function MasterPlan2DView(
    {
      params,
      concept,
      masterPlan,
      onChangeMasterPlan,
      toolMode,
      onToolModeChange,
      onNotify,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const underlayImgRef = useRef<HTMLImageElement | null>(null);
    const underlaySrcRef = useRef<string | null>(null);

    const [canvasSize, setCanvasSize] = useState({ w: 1200, h: 760 });
    const [view, setView] = useState<ViewTransform>({
      panX: 0,
      panZ: 12,
      pxPerMeter: 3.1,
    });

    // Interactive boundary editing state
    const [selectedVertexIdx, setSelectedVertexIdx] = useState<number | null>(null);
    const [hoveredVertexIdx, setHoveredVertexIdx] = useState<number | null>(null);
    const [hoveredMidIdx, setHoveredMidIdx] = useState<number | null>(null);
    const [draggingVertexIdx, setDraggingVertexIdx] = useState<number | null>(null);
    const [panning, setPanning] = useState(false);
    const dragStartRef = useRef<{ sx: number; sy: number; panX: number; panZ: number }>({
      sx: 0,
      sy: 0,
      panX: 0,
      panZ: 0,
    });

    // Cursor world coordinates readout
    const [cursorWorld, setCursorWorld] = useState<SitePoint2D | null>(null);

    // Measure tool points
    const [measurePts, setMeasurePts] = useState<SitePoint2D[]>([]);

    // 2-Point Underlay Scale Calibration state
    const [calibPts, setCalibPts] = useState<SitePoint2D[]>([]);
    const [calibKnownDistM, setCalibKnownDistM] = useState('100');

    const siteMetrics = useMemo(
      () => computeSiteMetrics(masterPlan, params.stationLength, params.stationWidth),
      [masterPlan, params.stationLength, params.stationWidth],
    );

    const setbackPolygon = useMemo(
      () => computeSetbackPolygon(masterPlan.siteBoundary, masterPlan.setbacks),
      [masterPlan.siteBoundary, masterPlan.setbacks],
    );

    // Load underlay image element whenever imageDataUrl changes
    useEffect(() => {
      const src = masterPlan.underlay.imageDataUrl;
      if (!src) {
        underlayImgRef.current = null;
        underlaySrcRef.current = null;
        return;
      }
      if (underlaySrcRef.current === src && underlayImgRef.current) return;
      underlaySrcRef.current = src;
      const img = new Image();
      img.onload = () => {
        if (underlaySrcRef.current === src) {
          underlayImgRef.current = img;
          drawScene();
        }
      };
      img.src = src;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [masterPlan.underlay.imageDataUrl]);

    // Track container resize
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(320, Math.floor(entry.contentRect.width));
          const h = Math.max(240, Math.floor(entry.contentRect.height));
          setCanvasSize({ w, h });
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    // Coordinate helpers
    const worldToScreen = useCallback(
      (wx: number, wz: number, vt: ViewTransform, w: number, h: number) => ({
        x: w * 0.5 + (wx - vt.panX) * vt.pxPerMeter,
        y: h * 0.5 + (wz - vt.panZ) * vt.pxPerMeter,
      }),
      [],
    );

    const screenToWorld = useCallback(
      (sx: number, sy: number, vt: ViewTransform, w: number, h: number): SitePoint2D => ({
        x: vt.panX + (sx - w * 0.5) / vt.pxPerMeter,
        z: vt.panZ + (sy - h * 0.5) / vt.pxPerMeter,
      }),
      [],
    );

    const fitToSite = useCallback(() => {
      const pts = masterPlan.siteBoundary;
      let minX = -130;
      let maxX = 130;
      let minZ = -90;
      let maxZ = 120;
      if (pts.length >= 3) {
        minX = Math.min(...pts.map((p) => p.x), -110);
        maxX = Math.max(...pts.map((p) => p.x), 110);
        minZ = Math.min(...pts.map((p) => p.z), -75);
        maxZ = Math.max(...pts.map((p) => p.z), 105);
      }
      const spanX = Math.max(80, maxX - minX + 70);
      const spanZ = Math.max(80, maxZ - minZ + 70);
      const availW = Math.max(320, canvasSize.w - 120);
      const availH = Math.max(240, canvasSize.h - 140);
      const pxPerM = Math.min(availW / spanX, availH / spanZ);
      setView({
        panX: (minX + maxX) * 0.5,
        panZ: (minZ + maxZ) * 0.5,
        pxPerMeter: Math.min(12, Math.max(1.0, pxPerM)),
      });
    }, [masterPlan.siteBoundary, canvasSize.w, canvasSize.h]);

    // Core 2D Master Plan CAD Renderer (reused for both interactive viewport and PNG export!)
    const renderMasterPlanToContext = useCallback(
      (
        ctx: CanvasRenderingContext2D,
        width: number,
        height: number,
        vt: ViewTransform,
        isExport: boolean,
      ) => {
        const L = params.stationLength;
        const W = params.stationWidth;
        const trackCorridorW = 8.4;
        const platformCentersZ: number[] = [];
        for (let i = 0; i < params.platformCount; i++) {
          platformCentersZ.push(
            -W * 0.5 - params.platformWidth * 0.5 - i * (params.platformWidth + trackCorridorW),
          );
        }
        const farthestEdgeZ =
          platformCentersZ[platformCentersZ.length - 1] - params.platformWidth * 0.5;
        const trackSpanZ = Math.abs(farthestEdgeZ - -W * 0.5);
        const platformLen = Math.max(120, params.platformLength);
        const plazaMaxZ = W * 0.5 + 64;
        const dropOffZ = W * 0.5 + 33;
        const parkingZ = W * 0.5 + 53;

        const toPx = (wx: number, wz: number) => ({
          x: width * 0.5 + (wx - vt.panX) * vt.pxPerMeter,
          y: height * 0.5 + (wz - vt.panZ) * vt.pxPerMeter,
        });

        const drawArrow = (
          pts: SitePoint2D[],
          color: string,
          lineWidth: number,
          dashed = false,
        ) => {
          if (pts.length < 2) return;
          ctx.save();
          ctx.strokeStyle = color;
          ctx.fillStyle = color;
          ctx.lineWidth = lineWidth;
          if (dashed) ctx.setLineDash([6, 4]);
          ctx.beginPath();
          pts.forEach((p, idx) => {
            const sp = toPx(p.x, p.z);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.stroke();
          ctx.setLineDash([]);
          // Arrowhead at end
          const a = toPx(pts[pts.length - 2].x, pts[pts.length - 2].z);
          const b = toPx(pts[pts.length - 1].x, pts[pts.length - 1].z);
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          const headLen = Math.max(6, lineWidth * 3.2);
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(b.x - headLen * Math.cos(ang - 0.42), b.y - headLen * Math.sin(ang - 0.42));
          ctx.lineTo(b.x - headLen * Math.cos(ang + 0.42), b.y - headLen * Math.sin(ang + 0.42));
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        };

        const drawRectWorld = (
          cx: number,
          cz: number,
          wM: number,
          dM: number,
          fill: string | null,
          stroke: string | null,
          lineWidth = 1.2,
          dashed = false,
        ) => {
          const tl = toPx(cx - wM * 0.5, cz - dM * 0.5);
          const rw = wM * vt.pxPerMeter;
          const rh = dM * vt.pxPerMeter;
          ctx.save();
          if (dashed) ctx.setLineDash([5, 4]);
          if (fill) {
            ctx.fillStyle = fill;
            ctx.fillRect(tl.x, tl.y, rw, rh);
          }
          if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = lineWidth;
            ctx.strokeRect(tl.x, tl.y, rw, rh);
          }
          ctx.restore();
        };

        const drawLabel = (
          text: string,
          wx: number,
          wz: number,
          color = '#D5DBE5',
          size = 10,
          align: CanvasTextAlign = 'center',
        ) => {
          const p = toPx(wx, wz);
          ctx.save();
          ctx.font = `600 ${size}px "DM Sans", sans-serif`;
          ctx.textAlign = align;
          ctx.textBaseline = 'middle';
          ctx.fillStyle = 'rgba(13, 15, 19, 0.72)';
          const metrics = ctx.measureText(text);
          const pad = 4;
          const bx =
            align === 'center'
              ? p.x - metrics.width * 0.5 - pad
              : align === 'left'
                ? p.x - pad
                : p.x - metrics.width - pad;
          ctx.fillRect(bx, p.y - size * 0.7, metrics.width + pad * 2, size * 1.4);
          ctx.fillStyle = color;
          ctx.fillText(text, p.x, p.y);
          ctx.restore();
        };

        // 1. Background Canvas
        ctx.fillStyle = '#0F1115';
        ctx.fillRect(0, 0, width, height);

        // 2. Scaled Reference Underlay (Satellite / Site Plan)
        const u = masterPlan.underlay;
        if (u.imageDataUrl && u.visible && underlayImgRef.current) {
          const img = underlayImgRef.current;
          const aspect = img.naturalHeight / Math.max(1, img.naturalWidth);
          const wPx = u.widthMeters * vt.pxPerMeter;
          const hPx = wPx * aspect;
          const center = toPx(u.offsetX, u.offsetZ);
          ctx.save();
          ctx.globalAlpha = u.opacity;
          ctx.translate(center.x, center.y);
          ctx.rotate((u.rotationDeg * Math.PI) / 180);
          ctx.drawImage(img, -wPx * 0.5, -hPx * 0.5, wPx, hPx);
          ctx.restore();
        }

        // 3. Metric Coordinate Grid (10m minor, 50m major)
        const worldLeft = vt.panX - width / (2 * vt.pxPerMeter);
        const worldRight = vt.panX + width / (2 * vt.pxPerMeter);
        const worldTop = vt.panZ - height / (2 * vt.pxPerMeter);
        const worldBottom = vt.panZ + height / (2 * vt.pxPerMeter);

        const startX = Math.floor(worldLeft / 10) * 10;
        const startZ = Math.floor(worldTop / 10) * 10;

        ctx.save();
        for (let gx = startX; gx <= worldRight; gx += 10) {
          const isMajor = Math.abs(gx % 50) < 0.01;
          const sx = toPx(gx, 0).x;
          ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.035)';
          ctx.lineWidth = isMajor ? 1 : 0.6;
          ctx.beginPath();
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, height);
          ctx.stroke();
        }
        for (let gz = startZ; gz <= worldBottom; gz += 10) {
          const isMajor = Math.abs(gz % 50) < 0.01;
          const sy = toPx(0, gz).y;
          ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.035)';
          ctx.lineWidth = isMajor ? 1 : 0.6;
          ctx.beginPath();
          ctx.moveTo(0, sy);
          ctx.lineTo(width, sy);
          ctx.stroke();
        }
        ctx.restore();

        // 4. EXISTING DEVELOPMENT & CONTEXT LAYER
        if (masterPlan.layers.showExisting) {
          const railCenterZ =
            -W * 0.5 - trackSpanZ * 0.48 + masterPlan.alignment.railOffsetZ;
          const railRad = (masterPlan.alignment.railBearingDeg * Math.PI) / 180;
          const rowHalfZ = Math.max(16, trackSpanZ * 0.52);

          // Rotated Existing Railway Corridor ROW & Centerline
          const railOrigin = toPx(0, railCenterZ);
          ctx.save();
          ctx.translate(railOrigin.x, railOrigin.y);
          ctx.rotate(railRad);

          const corrLenPx = 560 * vt.pxPerMeter;
          const rowHalfPx = rowHalfZ * vt.pxPerMeter;
          ctx.fillStyle = 'rgba(56, 189, 248, 0.05)';
          ctx.fillRect(-corrLenPx * 0.5, -rowHalfPx, corrLenPx, rowHalfPx * 2);

          ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([7, 5]);
          ctx.strokeRect(-corrLenPx * 0.5, -rowHalfPx, corrLenPx, rowHalfPx * 2);

          // Existing Rail Alignment Centerline
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 2.0;
          ctx.setLineDash([12, 6, 3, 6]);
          ctx.beginPath();
          ctx.moveTo(-corrLenPx * 0.5, 0);
          ctx.lineTo(corrLenPx * 0.5, 0);
          ctx.stroke();
          ctx.restore();

          drawLabel(
            'EXISTING RAIL CORRIDOR (ILLUSTRATIVE)',
            -L * 0.45,
            railCenterZ - rowHalfZ - 5,
            '#7DD3FC',
            9,
          );
          drawLabel('← BADARPUR JN', -L * 0.88, railCenterZ, '#7DD3FC', 9);
          drawLabel('JIRIBAM / AGARTALA →', L * 0.88, railCenterZ, '#7DD3FC', 9);

          // Illustrative Existing Station Footprint
          drawRectWorld(
            0,
            -W * 0.5 + 10,
            72,
            16,
            'rgba(100, 116, 139, 0.16)',
            'rgba(148, 163, 184, 0.78)',
            1.4,
            true,
          );
          drawLabel('EXISTING STATION FOOTPRINT (ILLUSTRATIVE)', 0, -W * 0.5 + 10, '#CBD5E1', 8.5);

          // Illustrative Surrounding Urban Context Massing Blocks
          const urbanBlocks = [
            { x: -165, z: 32, w: 32, d: 22 },
            { x: -168, z: 75, w: 28, d: 24 },
            { x: -110, z: 132, w: 34, d: 20 },
            { x: -55, z: 136, w: 28, d: 18 },
            { x: 58, z: 135, w: 30, d: 20 },
            { x: 115, z: 130, w: 34, d: 22 },
            { x: 168, z: 72, w: 28, d: 24 },
            { x: 165, z: 26, w: 30, d: 20 },
          ];
          for (const b of urbanBlocks) {
            drawRectWorld(
              b.x,
              b.z,
              b.w,
              b.d,
              'rgba(108, 114, 124, 0.22)',
              'rgba(148, 163, 184, 0.32)',
              1,
            );
          }
          drawLabel('URBAN CONTEXT (ILLUSTRATIVE)', -110, 132, '#94A3B8', 8.5);
        }

        // 5. PROPOSED DEVELOPMENT LAYERS
        if (masterPlan.layers.showProposed) {
          // 5A. Landscape Buffers & Monsoon Bioswales
          if (masterPlan.layers.showLandscapeBuffers) {
            for (const side of [-1, 1]) {
              drawRectWorld(
                side * (L * 0.5 + 32),
                20,
                10,
                130,
                'rgba(52, 211, 153, 0.14)',
                'rgba(52, 211, 153, 0.48)',
                1.1,
              );
              drawRectWorld(
                side * (L * 0.5 + 19),
                16,
                2.6,
                W + 46,
                'rgba(14, 165, 233, 0.24)',
                'rgba(56, 189, 248, 0.55)',
                1,
              );
            }
            drawRectWorld(
              0,
              farthestEdgeZ - 9,
              L + 84,
              11,
              'rgba(52, 211, 153, 0.14)',
              'rgba(52, 211, 153, 0.48)',
              1.1,
            );
            drawLabel('NORTH RAIL LANDSCAPE BUFFER', 0, farthestEdgeZ - 9, '#6EE7B7', 8.5);
            drawLabel('WEST BUFFER', -(L * 0.5 + 32), 20, '#6EE7B7', 8);
            drawLabel('EAST BUFFER', L * 0.5 + 32, 20, '#6EE7B7', 8);

            // Rainwater Retention Cistern
            const cPos = toPx(L * 0.5 + 24, W * 0.5 + 16);
            const cRad = 5.5 * vt.pxPerMeter;
            ctx.save();
            ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(cPos.x, cPos.y, cRad, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
            drawLabel('RWH CISTERN', L * 0.5 + 24, W * 0.5 + 23.5, '#7DD3FC', 8);
          }

          // 5B. Approach Roads
          if (masterPlan.layers.showApproachRoads) {
            const roadW = masterPlan.alignment.approachWidthM;
            const roadLen = 130;
            const startPx = toPx(masterPlan.alignment.approachOffsetX, plazaMaxZ - 2);
            const roadRad = (masterPlan.alignment.approachAngleDeg * Math.PI) / 180;
            const wPx = roadW * vt.pxPerMeter;
            const lenPx = roadLen * vt.pxPerMeter;
            const swPx = 2.6 * vt.pxPerMeter;

            ctx.save();
            ctx.translate(startPx.x, startPx.y);
            ctx.rotate(roadRad);
            // Sidewalks
            ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
            ctx.fillRect(-wPx * 0.5 - swPx, 0, swPx, lenPx);
            ctx.fillRect(wPx * 0.5, 0, swPx, lenPx);
            // Carriageway
            ctx.fillStyle = 'rgba(55, 65, 81, 0.72)';
            ctx.fillRect(-wPx * 0.5, 0, wPx, lenPx);
            ctx.strokeStyle = 'rgba(203, 213, 225, 0.5)';
            ctx.lineWidth = 1.1;
            ctx.strokeRect(-wPx * 0.5, 0, wPx, lenPx);
            // Centerline
            ctx.strokeStyle = '#E2E8F0';
            ctx.setLineDash([8, 6]);
            ctx.beginPath();
            ctx.moveTo(0, 2);
            ctx.lineTo(0, lenPx - 2);
            ctx.stroke();
            ctx.restore();

            drawLabel(
              'STATION APPROACH ROAD (ILLUSTRATIVE)',
              masterPlan.alignment.approachOffsetX,
              plazaMaxZ + 44,
              '#E2E8F0',
              9,
            );
          }

          // 5C. Parking & Solar Carports
          if (masterPlan.layers.showParking) {
            const parkW = L + 34;
            drawRectWorld(
              0,
              parkingZ,
              parkW,
              19,
              'rgba(55, 65, 81, 0.55)',
              'rgba(148, 163, 184, 0.5)',
              1.2,
            );
            for (const sx of [-L * 0.28, L * 0.28]) {
              drawRectWorld(
                sx,
                parkingZ,
                36,
                6.2,
                'rgba(59, 130, 246, 0.22)',
                '#60A5FA',
                1.2,
              );
            }
            drawLabel('PARKING & SOLAR CARPORTS', 0, parkingZ, '#93C5FD', 9);
          }

          // 5D. Multimodal Transport Zones & Drop-Off Loop
          if (masterPlan.layers.showMultimodal) {
            const roadW = L + 96;
            drawRectWorld(
              0,
              dropOffZ,
              roadW,
              18,
              'rgba(55, 65, 81, 0.65)',
              'rgba(203, 213, 225, 0.45)',
              1.2,
            );
            // Transit divider median
            drawRectWorld(
              0,
              dropOffZ,
              L + 24,
              3.2,
              'rgba(180, 174, 162, 0.35)',
              'rgba(214, 211, 209, 0.5)',
              1,
            );
            // Dedicated Zones
            drawRectWorld(
              -L * 0.32,
              dropOffZ - 4.2,
              26,
              6.5,
              'rgba(245, 158, 11, 0.2)',
              '#FBBF24',
              1.3,
            );
            drawLabel('BUS TERMINAL BAY', -L * 0.32, dropOffZ - 4.2, '#FDE68A', 8.5);

            drawRectWorld(
              0,
              dropOffZ - 4.2,
              24,
              6.5,
              'rgba(251, 113, 133, 0.2)',
              '#FB7185',
              1.3,
            );
            drawLabel('TAXI DROP-OFF', 0, dropOffZ - 4.2, '#FECDD3', 8.5);

            drawRectWorld(
              L * 0.32,
              dropOffZ - 4.2,
              26,
              6.5,
              'rgba(52, 211, 153, 0.2)',
              '#34D399',
              1.3,
            );
            drawLabel('AUTO-RICKSHAW STAND', L * 0.32, dropOffZ - 4.2, '#A7F3D0', 8.5);
          }

          // 5E. Entry & Exit Plazas + Water Courts
          if (masterPlan.layers.showPlazas) {
            const plazaW = L + 52;
            const plazaD = 24;
            const plazaZ = W * 0.5 + plazaD * 0.5;
            drawRectWorld(
              0,
              plazaZ,
              plazaW,
              plazaD,
              'rgba(194, 185, 168, 0.22)',
              'rgba(214, 207, 195, 0.55)',
              1.3,
            );
            // Reflecting water courts
            for (const side of [-1, 1]) {
              drawRectWorld(
                side * (L * 0.24),
                W * 0.5 + 11.5,
                16.6,
                6.6,
                'rgba(14, 165, 233, 0.32)',
                '#38BDF8',
                1.1,
              );
            }
            drawLabel('ENTRY PLAZA (WEST)', -L * 0.38, W * 0.5 + 14, '#FDE68A', 9);
            drawLabel('CENTRAL FORECOURT', 0, W * 0.5 + 14, '#F3F4F6', 9);
            drawLabel('EXIT PLAZA (EAST)', L * 0.38, W * 0.5 + 14, '#A7F3D0', 9);
          }

          // 5F. Platforms & Broad-Gauge Tracks
          for (let i = 0; i < params.platformCount; i++) {
            const pz = platformCentersZ[i];
            drawRectWorld(
              0,
              pz,
              platformLen,
              params.platformWidth,
              'rgba(155, 154, 150, 0.28)',
              'rgba(209, 213, 219, 0.6)',
              1.1,
            );
            drawRectWorld(
              0,
              pz,
              platformLen * params.canopyCoverage,
              params.platformWidth * 0.86,
              'rgba(56, 189, 248, 0.12)',
              'rgba(56, 189, 248, 0.45)',
              0.9,
            );
            drawLabel(`PF ${i + 1}`, -platformLen * 0.45, pz, '#E5E7EB', 8.5);

            if (i < params.platformCount - 1) {
              const cz = (platformCentersZ[i] + platformCentersZ[i + 1]) * 0.5;
              for (const tz of [cz + 2.1, cz - 2.1]) {
                const p1 = toPx(-210, tz);
                const p2 = toPx(210, tz);
                ctx.save();
                ctx.strokeStyle = 'rgba(156, 163, 175, 0.65)';
                ctx.lineWidth = 1.1;
                ctx.beginPath();
                ctx.moveTo(p1.x, p1.y);
                ctx.lineTo(p2.x, p2.y);
                ctx.stroke();
                ctx.restore();
              }
            }
          }

          // 5G. Proposed Station Concourse, Retail Wings & Roof Projection
          const wingW = 14;
          const wingD = Math.min(18, W * 0.62);
          for (const side of [-1, 1]) {
            drawRectWorld(
              side * (L * 0.5 + wingW * 0.5 + 1.5),
              W * 0.16,
              wingW,
              wingD,
              'rgba(217, 119, 66, 0.24)',
              '#D97742',
              1.3,
            );
          }

          // Station Building Footprint
          drawRectWorld(
            0,
            0,
            L,
            W,
            'rgba(217, 119, 66, 0.28)',
            '#F4B48C',
            2.0,
          );
          // Roof Overhang Dashed Projection
          drawRectWorld(
            0,
            0,
            L + params.roofOverhang * 2.1,
            W + params.roofOverhang * 2.0,
            null,
            'rgba(236, 238, 242, 0.55)',
            1.1,
            true,
          );
          drawLabel(
            `PROPOSED CONCOURSE (${L.toFixed(0)}m × ${W.toFixed(0)}m)`,
            0,
            0,
            '#FFFFFF',
            10,
          );

          // 5H. Platform Connectivity (FOB Skybridge + Lifts + Ramps)
          if (masterPlan.layers.showPlatformConnectivity) {
            const fobStartZ = -W * 0.16;
            const fobEndZ = platformCentersZ[platformCentersZ.length - 1] - 1.5;
            const fobLenZ = Math.abs(fobEndZ - fobStartZ);
            const fobMidZ = (fobStartZ + fobEndZ) * 0.5;
            drawRectWorld(
              0,
              fobMidZ,
              6.2,
              fobLenZ,
              'rgba(52, 211, 153, 0.28)',
              '#34D399',
              1.6,
            );
            for (const pz of platformCentersZ) {
              // Lift + Stair + Ramp footprints
              drawRectWorld(4.95, pz, 2.6, 2.6, 'rgba(56, 189, 248, 0.45)', '#7DD3FC', 1);
              drawRectWorld(12.2, pz + 1.6, 11.5, 2.2, 'rgba(203, 213, 225, 0.25)', '#CBD5E1', 0.9);
              drawRectWorld(-13.7, pz, 20, 1.85, 'rgba(245, 158, 11, 0.28)', '#FBBF24', 0.9);
            }
            drawLabel('FOB + LIFTS + RAMPS', 0, fobMidZ, '#6EE7B7', 8.5);
          }
        }

        // 6. PEDESTRIAN & VEHICULAR CIRCULATION OVERLAYS
        if (masterPlan.layers.showCirculation) {
          // Pedestrian Arrival Flow (West Plaza -> Concourse)
          drawArrow(
            [
              { x: -L * 0.35, z: dropOffZ - 7 },
              { x: -L * 0.25, z: W * 0.5 + 15 },
              { x: -3, z: W * 0.5 + 2 },
              { x: -3, z: 2 },
            ],
            '#38BDF8',
            2.1,
          );
          // Departure -> FOB -> Platforms
          drawArrow(
            [
              { x: L * 0.3, z: W * 0.5 + 18 },
              { x: 4, z: W * 0.5 + 3 },
              { x: 0.5, z: -W * 0.16 },
              { x: 0.5, z: platformCentersZ[platformCentersZ.length - 1] },
              { x: 24, z: platformCentersZ[platformCentersZ.length - 1] },
            ],
            '#34D399',
            2.1,
          );
          // Vehicular Drop-Off & Exit Circulation Loop
          drawArrow(
            [
              { x: masterPlan.alignment.approachOffsetX - 4, z: plazaMaxZ + 28 },
              { x: -L * 0.35, z: dropOffZ + 4 },
              { x: 0, z: dropOffZ + 4 },
              { x: L * 0.35, z: dropOffZ + 4 },
              { x: masterPlan.alignment.approachOffsetX + 4, z: plazaMaxZ + 28 },
            ],
            '#FB7185',
            2.2,
            true,
          );
        }

        // 7. EDITABLE SITE BOUNDARY & BUILDING SETBACK ENVELOPE
        if (masterPlan.layers.showBoundariesAndSetbacks && masterPlan.siteBoundary.length >= 3) {
          const pts = masterPlan.siteBoundary;

          // Building Setback Envelope
          if (setbackPolygon.length >= 3) {
            ctx.save();
            ctx.beginPath();
            setbackPolygon.forEach((p, idx) => {
              const sp = toPx(p.x, p.z);
              if (idx === 0) ctx.moveTo(sp.x, sp.y);
              else ctx.lineTo(sp.x, sp.y);
            });
            ctx.closePath();
            ctx.fillStyle = siteMetrics.setbackCompliant
              ? 'rgba(52, 211, 153, 0.04)'
              : 'rgba(244, 63, 94, 0.07)';
            ctx.fill();
            ctx.strokeStyle = siteMetrics.setbackCompliant ? '#34D399' : '#F43F5E';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([7, 5]);
            ctx.stroke();
            ctx.restore();
          }

          // Site Boundary Polygon
          ctx.save();
          ctx.beginPath();
          pts.forEach((p, idx) => {
            const sp = toPx(p.x, p.z);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.closePath();
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          ctx.restore();

          // Edge length dimension labels & midpoints
          for (let i = 0; i < pts.length; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % pts.length];
            const lenM = Math.hypot(b.x - a.x, b.z - a.z);
            const mx = (a.x + b.x) * 0.5;
            const mz = (a.z + b.z) * 0.5;
            drawLabel(`${lenM.toFixed(1)} m`, mx, mz, '#FCD34D', 9.5);

            if (!isExport && toolMode === 'editBoundary') {
              const mPx = toPx(mx, mz);
              const isMidHover = hoveredMidIdx === i;
              ctx.save();
              ctx.fillStyle = isMidHover ? '#F59E0B' : '#1E2128';
              ctx.strokeStyle = '#F59E0B';
              ctx.lineWidth = 1.4;
              ctx.beginPath();
              ctx.arc(mPx.x, mPx.y + 12, 6, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = isMidHover ? '#111214' : '#F59E0B';
              ctx.font = '700 10px sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('+', mPx.x, mPx.y + 12);
              ctx.restore();
            }
          }

          // Corner Vertex Handles
          pts.forEach((p, idx) => {
            const sp = toPx(p.x, p.z);
            const isSel = !isExport && selectedVertexIdx === idx;
            const isHov = !isExport && hoveredVertexIdx === idx;
            ctx.save();
            ctx.fillStyle = isSel ? '#FFFFFF' : isHov ? '#FCD34D' : '#F59E0B';
            ctx.strokeStyle = '#111214';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, isSel || isHov ? 6.5 : 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#FDE68A';
            ctx.font = '600 9px "IBM Plex Mono", monospace';
            ctx.textAlign = 'left';
            ctx.fillText(`V${idx + 1}`, sp.x + 8, sp.y - 8);
            ctx.restore();
          });
        }

        // 8. Interactive Measure Line & 2-Point Calibration Markers (only in interactive view)
        if (!isExport && measurePts.length > 0) {
          ctx.save();
          measurePts.forEach((pt, i) => {
            const sp = toPx(pt.x, pt.z);
            ctx.fillStyle = '#38BDF8';
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
            ctx.fill();
            if (i === 1) {
              const sp0 = toPx(measurePts[0].x, measurePts[0].z);
              ctx.strokeStyle = '#38BDF8';
              ctx.lineWidth = 1.8;
              ctx.setLineDash([4, 3]);
              ctx.beginPath();
              ctx.moveTo(sp0.x, sp0.y);
              ctx.lineTo(sp.x, sp.y);
              ctx.stroke();
              const dist = Math.hypot(pt.x - measurePts[0].x, pt.z - measurePts[0].z);
              const bearing =
                ((Math.atan2(pt.x - measurePts[0].x, -(pt.z - measurePts[0].z)) * 180) / Math.PI +
                  360) %
                360;
              drawLabel(
                `${dist.toFixed(1)} m · ${bearing.toFixed(0)}°`,
                (pt.x + measurePts[0].x) * 0.5,
                (pt.z + measurePts[0].z) * 0.5 - 6,
                '#7DD3FC',
                10.5,
              );
            }
          });
          ctx.restore();
        }

        if (!isExport && calibPts.length > 0) {
          ctx.save();
          calibPts.forEach((pt, i) => {
            const sp = toPx(pt.x, pt.z);
            ctx.fillStyle = '#F43F5E';
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
            ctx.fill();
            if (i === 1) {
              const sp0 = toPx(calibPts[0].x, calibPts[0].z);
              ctx.strokeStyle = '#F43F5E';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(sp0.x, sp0.y);
              ctx.lineTo(sp.x, sp.y);
              ctx.stroke();
            }
          });
          ctx.restore();
        }

        // 9. NORTH ARROW & METRIC SCALE BAR (Drawn directly into canvas & exported PNG)
        const drawNorthArrow = (nx: number, ny: number) => {
          ctx.save();
          ctx.translate(nx, ny);
          ctx.fillStyle = 'rgba(20, 21, 24, 0.88)';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(0, 0, 26, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // North pointer triangle
          ctx.fillStyle = '#ECEEF2';
          ctx.beginPath();
          ctx.moveTo(0, -17);
          ctx.lineTo(6, 4);
          ctx.lineTo(0, 0);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#D97742';
          ctx.beginPath();
          ctx.moveTo(0, -17);
          ctx.lineTo(-6, 4);
          ctx.lineTo(0, 0);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#F3F4F6';
          ctx.font = '700 10px "DM Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('N', 0, -21);
          ctx.fillStyle = '#8A909C';
          ctx.font = '500 8px "IBM Plex Mono", monospace';
          ctx.fillText('E', 19, 0);
          ctx.fillText('W', -19, 0);
          ctx.fillText('S', 0, 19);
          ctx.restore();
        };

        const drawMetricScaleBar = (sx: number, sy: number) => {
          // Pick a clean metric scale bar length (20m, 50m, 100m, or 200m)
          const candidates = [10, 20, 50, 100, 200];
          let barM = 50;
          for (const c of candidates) {
            const px = c * vt.pxPerMeter;
            if (px >= 90 && px <= 240) {
              barM = c;
              break;
            }
          }
          const barPx = barM * vt.pxPerMeter;
          const segs = 4;
          const segPx = barPx / segs;

          ctx.save();
          ctx.fillStyle = 'rgba(20, 21, 24, 0.88)';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.lineWidth = 1;
          ctx.fillRect(sx - 10, sy - 22, barPx + 42, 42);
          ctx.strokeRect(sx - 10, sy - 22, barPx + 42, 42);

          for (let i = 0; i < segs; i++) {
            ctx.fillStyle = i % 2 === 0 ? '#ECEEF2' : '#32363F';
            ctx.fillRect(sx + i * segPx, sy, segPx, 6);
            ctx.strokeStyle = '#ECEEF2';
            ctx.lineWidth = 0.8;
            ctx.strokeRect(sx + i * segPx, sy, segPx, 6);
          }

          ctx.fillStyle = '#D2D6DE';
          ctx.font = '500 9px "IBM Plex Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText('0', sx, sy - 7);
          ctx.textAlign = 'center';
          ctx.fillText(`${barM / 2} m`, sx + barPx * 0.5, sy - 7);
          ctx.textAlign = 'left';
          ctx.fillText(`${barM} m`, sx + barPx - 6, sy - 7);
          ctx.fillStyle = '#8A909C';
          ctx.fillText('METRIC SCALE (ILLUSTRATIVE)', sx, sy + 16);
          ctx.restore();
        };

        if (isExport) {
          drawNorthArrow(width - 54, 54);
          drawMetricScaleBar(28, height - 38);
        } else {
          // Leave room for right/left panels in interactive mode
          drawNorthArrow(width - 332, 92);
          drawMetricScaleBar(280, height - 88);
        }
      },
      [
        params,
        masterPlan,
        setbackPolygon,
        siteMetrics.setbackCompliant,
        toolMode,
        selectedVertexIdx,
        hoveredVertexIdx,
        hoveredMidIdx,
        measurePts,
        calibPts,
      ],
    );

    const drawScene = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = canvasSize.w * dpr;
      canvas.height = canvasSize.h * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      renderMasterPlanToContext(ctx, canvasSize.w, canvasSize.h, view, false);
      ctx.restore();
    }, [canvasSize, view, renderMasterPlanToContext]);

    useEffect(() => {
      drawScene();
    }, [drawScene]);

    // Export high-resolution 2400x1600 architectural Master Plan PNG sheet
    const exportMasterPlanPng = useCallback(() => {
      const outW = 2400;
      const outH = 1600;
      const mapW = 1860;
      const mapH = 1600;

      const sheet = document.createElement('canvas');
      sheet.width = outW;
      sheet.height = outH;
      const ctx = sheet.getContext('2d');
      if (!ctx) return;

      // Compute auto-fit transform for the 1860x1600 map area
      const pts = masterPlan.siteBoundary;
      const minX = Math.min(...pts.map((p) => p.x), -125);
      const maxX = Math.max(...pts.map((p) => p.x), 125);
      const minZ = Math.min(...pts.map((p) => p.z), -90);
      const maxZ = Math.max(...pts.map((p) => p.z), 125);
      const spanX = maxX - minX + 60;
      const spanZ = maxZ - minZ + 60;
      const pxPerM = Math.min((mapW - 140) / spanX, (mapH - 140) / spanZ);

      const exportVt: ViewTransform = {
        panX: (minX + maxX) * 0.5,
        panZ: (minZ + maxZ) * 0.5,
        pxPerMeter: pxPerM,
      };

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, mapW, mapH);
      ctx.clip();
      renderMasterPlanToContext(ctx, mapW, mapH, exportVt, true);
      ctx.restore();

      // Sheet border & Title Block sidebar (x = 1860..2400)
      ctx.fillStyle = '#141518';
      ctx.fillRect(mapW, 0, outW - mapW, outH);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mapW, 0);
      ctx.lineTo(mapW, outH);
      ctx.stroke();

      const tx = mapW + 34;
      const maxTw = outW - mapW - 68;
      let cy = 54;

      ctx.fillStyle = '#D97742';
      ctx.font = '600 16px "IBM Plex Mono", monospace';
      ctx.fillText('SCL · SILCHAR RAILWAY STATION · V2.0', tx, cy);
      cy += 34;

      ctx.fillStyle = '#F3F4F6';
      ctx.font = '700 28px "DM Sans", sans-serif';
      ctx.fillText('Conceptual Site Master Plan', tx, cy);
      cy += 28;

      ctx.fillStyle = '#9BA1AE';
      ctx.font = '400 15px "DM Sans", sans-serif';
      ctx.fillText(`${ARCHITECTURAL_CONCEPTS[concept].name} (Concept ${concept})`, tx, cy);
      cy += 36;

      // Divider
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(tx, cy);
      ctx.lineTo(tx + maxTw, cy);
      ctx.stroke();
      cy += 30;

      // Site & Setback Schedule
      ctx.fillStyle = '#ECEEF2';
      ctx.font = '600 16px "DM Sans", sans-serif';
      ctx.fillText('Site & Setback Schedule (Illustrative)', tx, cy);
      cy += 28;

      const scheduleRows: Array<[string, string]> = [
        ['Site Parcel Area', `${siteMetrics.siteAreaM2.toLocaleString()} m² (${siteMetrics.siteAreaHectares} ha)`],
        ['Site Perimeter', `${siteMetrics.sitePerimeterM.toLocaleString()} m`],
        ['Buildable Envelope', `${siteMetrics.buildableAreaM2.toLocaleString()} m²`],
        ['Station Footprint', `${siteMetrics.proposedStationFootprintM2.toLocaleString()} m²`],
        ['Ground Coverage', `${siteMetrics.groundCoveragePercent}%`],
        ['Setbacks (N / S / W / E)', `${masterPlan.setbacks.rearNorth}m / ${masterPlan.setbacks.frontSouth}m / ${masterPlan.setbacks.westSide}m / ${masterPlan.setbacks.eastSide}m`],
        ['Setback Check', siteMetrics.setbackCompliant ? 'Within Envelope' : 'Encroachment Alert'],
        ['Station Dimensions', `${params.stationLength}m × ${params.stationWidth}m · ${params.platformCount} PFs`],
      ];

      ctx.font = '500 14px "IBM Plex Mono", monospace';
      for (const [k, v] of scheduleRows) {
        ctx.fillStyle = '#8F96A3';
        ctx.fillText(k, tx, cy);
        ctx.fillStyle = '#ECEEF2';
        ctx.textAlign = 'right';
        ctx.fillText(v, tx + maxTw, cy);
        ctx.textAlign = 'left';
        cy += 28;
      }

      cy += 18;
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(tx, cy);
      ctx.lineTo(tx + maxTw, cy);
      ctx.stroke();
      cy += 32;

      // Legend
      ctx.fillStyle = '#ECEEF2';
      ctx.font = '600 16px "DM Sans", sans-serif';
      ctx.fillText('Master Plan Legend', tx, cy);
      cy += 28;

      const legendItems: Array<[string, string]> = [
        ['#38BDF8', 'Existing Rail Alignment (Illustrative)'],
        ['#94A3B8', 'Existing Station & Urban Context'],
        ['#D97742', 'Proposed Station Concourse & Retail'],
        ['#34D399', 'FOB Skybridge, Lifts & Ramps'],
        ['#D6CFC3', 'Entry (West) & Exit (East) Plazas'],
        ['#FBBF24', 'Multimodal Bus / Taxi / Auto Zones'],
        ['#60A5FA', 'Parking & Solar Carports'],
        ['#4ADE80', 'Landscape Buffers & Bioswales'],
        ['#F59E0B', 'Editable Site Boundary'],
        ['#34D399', 'Computed Building Setback Line'],
      ];

      for (const [hex, label] of legendItems) {
        ctx.fillStyle = hex;
        ctx.fillRect(tx, cy - 10, 18, 12);
        ctx.fillStyle = '#C8CDD6';
        ctx.font = '400 14px "DM Sans", sans-serif';
        ctx.fillText(label, tx + 28, cy);
        cy += 27;
      }

      // Disclaimer Box at bottom of title block
      const boxY = outH - 220;
      ctx.fillStyle = '#1B1D22';
      ctx.fillRect(tx, boxY, maxTw, 180);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.strokeRect(tx, boxY, maxTw, 180);
      ctx.fillStyle = '#FBBF24';
      ctx.font = '600 14px "DM Sans", sans-serif';
      ctx.fillText('ILLUSTRATIVE GEOMETRY NOTICE', tx + 16, boxY + 28);

      ctx.fillStyle = '#A8AEB9';
      ctx.font = '400 13px "DM Sans", sans-serif';
      const words = MASTER_PLAN_DISCLAIMER.split(' ');
      let line = '';
      let ly = boxY + 56;
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxTw - 32) {
          ctx.fillText(line, tx + 16, ly);
          line = word;
          ly += 20;
        } else {
          line = test;
        }
      }
      if (line) ctx.fillText(line, tx + 16, ly);

      const url = sheet.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = url;
      link.download = `SCL-Silchar-Master-Plan-Concept${concept}-V2.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onNotify('2D Master Plan PNG sheet exported (2400 × 1600)');
    }, [
      masterPlan,
      params,
      concept,
      siteMetrics,
      renderMasterPlanToContext,
      onNotify,
    ]);

    useImperativeHandle(ref, () => ({
      exportMasterPlanPng,
      fitToSite,
    }));

    // Hit testing helpers for boundary vertices & midpoints
    const findHitVertex = (sx: number, sy: number): number | null => {
      const pts = masterPlan.siteBoundary;
      for (let i = 0; i < pts.length; i++) {
        const sp = worldToScreen(pts[i].x, pts[i].z, view, canvasSize.w, canvasSize.h);
        if (Math.hypot(sp.x - sx, sp.y - sy) <= 11) return i;
      }
      return null;
    };

    const findHitMidpoint = (sx: number, sy: number): number | null => {
      const pts = masterPlan.siteBoundary;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const sp = worldToScreen(
          (a.x + b.x) * 0.5,
          (a.z + b.z) * 0.5,
          view,
          canvasSize.w,
          canvasSize.h,
        );
        if (Math.hypot(sp.x - sx, sp.y + 12 - sy) <= 10) return i;
      }
      return null;
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const wPt = screenToWorld(sx, sy, view, canvasSize.w, canvasSize.h);

      if (toolMode === 'measure') {
        const snapped = { x: snapM(wPt.x), z: snapM(wPt.z) };
        setMeasurePts((prev) => (prev.length >= 2 ? [snapped] : [...prev, snapped]));
        return;
      }

      if (toolMode === 'calibrate') {
        const snapped = { x: wPt.x, z: wPt.z };
        setCalibPts((prev) => (prev.length >= 2 ? [snapped] : [...prev, snapped]));
        return;
      }

      if (toolMode === 'editBoundary') {
        const vHit = findHitVertex(sx, sy);
        if (vHit !== null) {
          setSelectedVertexIdx(vHit);
          setDraggingVertexIdx(vHit);
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
        const mHit = findHitMidpoint(sx, sy);
        if (mHit !== null) {
          const pts = [...masterPlan.siteBoundary];
          const a = pts[mHit];
          const b = pts[(mHit + 1) % pts.length];
          const newPt: SitePoint2D = {
            x: snapM((a.x + b.x) * 0.5),
            z: snapM((a.z + b.z) * 0.5),
          };
          pts.splice(mHit + 1, 0, newPt);
          onChangeMasterPlan({ ...masterPlan, siteBoundary: pts });
          setSelectedVertexIdx(mHit + 1);
          onNotify(`Inserted boundary vertex V${mHit + 2}`);
          return;
        }
      }

      // Otherwise pan
      setPanning(true);
      dragStartRef.current = { sx, sy, panX: view.panX, panZ: view.panZ };
      e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const wPt = screenToWorld(sx, sy, view, canvasSize.w, canvasSize.h);
      setCursorWorld({ x: Number(wPt.x.toFixed(1)), z: Number(wPt.z.toFixed(1)) });

      if (draggingVertexIdx !== null) {
        const nextPts = masterPlan.siteBoundary.map((p, idx) =>
          idx === draggingVertexIdx ? { x: snapM(wPt.x), z: snapM(wPt.z) } : p,
        );
        onChangeMasterPlan({ ...masterPlan, siteBoundary: nextPts });
        return;
      }

      if (panning) {
        const dx = (sx - dragStartRef.current.sx) / view.pxPerMeter;
        const dy = (sy - dragStartRef.current.sy) / view.pxPerMeter;
        setView((v) => ({
          ...v,
          panX: dragStartRef.current.panX - dx,
          panZ: dragStartRef.current.panZ - dy,
        }));
        return;
      }

      if (toolMode === 'editBoundary') {
        setHoveredVertexIdx(findHitVertex(sx, sy));
        setHoveredMidIdx(findHitMidpoint(sx, sy));
      } else {
        if (hoveredVertexIdx !== null) setHoveredVertexIdx(null);
        if (hoveredMidIdx !== null) setHoveredMidIdx(null);
      }
    };

    const handlePointerUp = () => {
      setDraggingVertexIdx(null);
      setPanning(false);
    };

    const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      setView((v) => ({
        ...v,
        pxPerMeter: Math.min(16, Math.max(0.75, v.pxPerMeter * factor)),
      }));
    };

    const handleDeleteSelectedVertex = () => {
      if (selectedVertexIdx === null) return;
      if (masterPlan.siteBoundary.length <= 3) {
        onNotify('Site boundary requires at least 3 vertices');
        return;
      }
      const nextPts = masterPlan.siteBoundary.filter((_, idx) => idx !== selectedVertexIdx);
      onChangeMasterPlan({ ...masterPlan, siteBoundary: nextPts });
      setSelectedVertexIdx(null);
    };

    const handleApplyCalibration = () => {
      if (calibPts.length < 2) return;
      const targetM = parseFloat(calibKnownDistM);
      if (!Number.isFinite(targetM) || targetM <= 0) {
        onNotify('Enter a valid positive distance in meters');
        return;
      }
      const currentM = Math.hypot(calibPts[1].x - calibPts[0].x, calibPts[1].z - calibPts[0].z);
      if (currentM < 0.5) {
        onNotify('Calibration points are too close');
        return;
      }
      const ratio = targetM / currentM;
      const nextWidthM = Math.round(
        Math.min(2000, Math.max(20, masterPlan.underlay.widthMeters * ratio)),
      );
      onChangeMasterPlan({
        ...masterPlan,
        underlay: {
          ...masterPlan.underlay,
          widthMeters: nextWidthM,
        },
      });
      setCalibPts([]);
      onToolModeChange('pan');
      onNotify(`Reference underlay calibrated to ${nextWidthM} m width`);
    };

    const canvasCursor =
      draggingVertexIdx !== null || panning
        ? 'grabbing'
        : toolMode === 'editBoundary' && (hoveredVertexIdx !== null || hoveredMidIdx !== null)
          ? 'pointer'
          : toolMode === 'measure' || toolMode === 'calibrate'
            ? 'crosshair'
            : 'grab';

    return (
      <div
        ref={containerRef}
        className="absolute inset-0 z-10 bg-[#0F1115] select-none overflow-hidden"
        aria-label="Interactive 2D Site Master Plan Canvas"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
          style={{ cursor: canvasCursor }}
          className="w-full h-full block touch-none"
        />

        {/* Top-Center 2D Master Plan CAD Toolstrip */}
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2 py-1.5 rounded bg-[#141518]/95 border border-white/[0.1] max-w-[94vw] overflow-x-auto">
          <button
            type="button"
            onClick={() => onToolModeChange('pan')}
            className={`h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer ${
              toolMode === 'pan'
                ? 'bg-[#ECEEF2] text-[#111214]'
                : 'text-[#B8BEC9] hover:text-white hover:bg-white/[0.06]'
            }`}
            title="Pan & Zoom Plan"
          >
            <Hand className="w-3.5 h-3.5" />
            <span>Pan</span>
          </button>

          <button
            type="button"
            onClick={() => onToolModeChange('editBoundary')}
            className={`h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer ${
              toolMode === 'editBoundary'
                ? 'bg-[#F59E0B] text-[#111214]'
                : 'text-[#B8BEC9] hover:text-white hover:bg-white/[0.06]'
            }`}
            title="Drag site boundary corners or click + midpoints to insert vertices"
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Edit Boundary</span>
          </button>

          {toolMode === 'editBoundary' && selectedVertexIdx !== null && (
            <button
              type="button"
              onClick={handleDeleteSelectedVertex}
              className="h-7 px-2 flex items-center gap-1 text-[11px] font-medium rounded bg-[#F43F5E]/20 text-[#FDA4AF] border border-[#F43F5E]/40 hover:bg-[#F43F5E]/30 whitespace-nowrap cursor-pointer"
              title="Remove selected boundary vertex"
            >
              <Trash2 className="w-3 h-3" />
              <span>Del V{selectedVertexIdx + 1}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMeasurePts([]);
              onToolModeChange('measure');
            }}
            className={`h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer ${
              toolMode === 'measure'
                ? 'bg-[#38BDF8] text-[#111214]'
                : 'text-[#B8BEC9] hover:text-white hover:bg-white/[0.06]'
            }`}
            title="Click 2 points to measure distance & bearing"
          >
            <Ruler className="w-3.5 h-3.5" />
            <span>Measure</span>
          </button>

          {masterPlan.underlay.imageDataUrl && (
            <button
              type="button"
              onClick={() => {
                setCalibPts([]);
                onToolModeChange('calibrate');
              }}
              className={`h-7 px-2 flex items-center gap-1.5 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer ${
                toolMode === 'calibrate'
                  ? 'bg-[#F43F5E] text-white'
                  : 'text-[#B8BEC9] hover:text-white hover:bg-white/[0.06]'
              }`}
              title="Pick 2 known points on the uploaded image to calibrate metric scale"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Calibrate Scale</span>
            </button>
          )}

          <div className="w-px h-4 bg-white/[0.1] mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() =>
              setView((v) => ({ ...v, pxPerMeter: Math.min(16, v.pxPerMeter * 1.2) }))
            }
            aria-label="Zoom in 2D plan"
            className="h-7 w-7 flex items-center justify-center rounded text-[#B8BEC9] hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              setView((v) => ({ ...v, pxPerMeter: Math.max(0.75, v.pxPerMeter * 0.83) }))
            }
            aria-label="Zoom out 2D plan"
            className="h-7 w-7 flex items-center justify-center rounded text-[#B8BEC9] hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={fitToSite}
            title="Fit Site to View"
            className="h-7 px-2 flex items-center gap-1 rounded text-[11px] text-[#B8BEC9] hover:text-white hover:bg-white/[0.06] whitespace-nowrap cursor-pointer"
          >
            <Maximize className="w-3.5 h-3.5" />
            <span>Fit</span>
          </button>

          <div className="w-px h-4 bg-white/[0.1] mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={exportMasterPlanPng}
            className="h-7 px-2.5 flex items-center gap-1.5 rounded bg-[#D97742] text-white hover:bg-[#e1824f] text-[11px] font-medium whitespace-nowrap cursor-pointer"
            title="Export High-Resolution Architectural Master Plan PNG Sheet"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Plan PNG</span>
          </button>
        </div>

        {/* 2-Point Underlay Calibration Inline Prompt */}
        {toolMode === 'calibrate' && (
          <div className="fixed top-36 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-2 rounded bg-[#181A1F] border border-[#F43F5E]/50 text-[11.5px] text-[#ECEEF2]">
            <span>
              {calibPts.length === 0
                ? 'Click first known point on uploaded underlay'
                : calibPts.length === 1
                  ? 'Click second known point on uploaded underlay'
                  : 'Enter real distance (m):'}
            </span>
            {calibPts.length === 2 && (
              <>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={calibKnownDistM}
                  onChange={(e) => setCalibKnownDistM(e.target.value)}
                  className="w-20 h-6 px-2 rounded bg-[#0F1115] border border-white/15 font-mono-tabular text-[11px] text-white"
                />
                <button
                  type="button"
                  onClick={handleApplyCalibration}
                  className="h-6 px-2.5 rounded bg-[#F43F5E] text-white text-[11px] font-medium cursor-pointer"
                >
                  Apply
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setCalibPts([]);
                onToolModeChange('pan');
              }}
              className="text-[11px] text-[#9BA1AE] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Quiet Illustrative Notice & Live Cursor Metric Readout */}
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-1 rounded bg-[#141518]/90 border border-white/[0.08] text-[10.5px] text-[#9BA1AE] max-w-[92vw] whitespace-nowrap overflow-hidden">
          <span className="flex items-center gap-1 text-[#FBBF24]">
            <Compass className="w-3 h-3 shrink-0" />
            <span>North Up</span>
          </span>
          <span>·</span>
          <span className="truncate">
            Illustrative conceptual site geometry — unverified alignment; edit boundary or calibrate underlay manually
          </span>
          {cursorWorld && (
            <>
              <span className="hidden sm:inline">·</span>
              <span className="hidden sm:inline font-mono-tabular text-[#D2D6DE]">
                X {cursorWorld.x}m, Z {cursorWorld.z}m
              </span>
            </>
          )}
          {toolMode === 'editBoundary' && (
            <>
              <span>·</span>
              <span className="flex items-center gap-1 text-[#F59E0B]">
                <Plus className="w-3 h-3" />
                <span>Drag V-nodes or click + midpoints</span>
              </span>
            </>
          )}
        </div>
      </div>
    );
  },
);
