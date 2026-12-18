import { useEffect, useRef, useState, type MouseEvent } from "react";

import {
  DEFAULT_DRAWING_STYLE,
  type CreatableDrawingTool,
  type DrawingLineStyle,
  type DrawingStyle,
  type DrawingTool,
  isVisibleOnTimeframe,
} from "./chartConstants";
import type { OhlcvCandle } from "./indicators";

export interface ChartPoint {
  time: number;
  price: number;
}

export interface ChartDrawing {
  id: string;
  tool: CreatableDrawingTool;
  p1: ChartPoint;
  p2?: ChartPoint;
  points?: ChartPoint[]; // For freehand brush strokes
  text?: string;
  hidden?: boolean;
  locked?: boolean;
  style?: DrawingStyle;
}

export interface CoordinateConverter {
  toPixel: (point: ChartPoint) => { x: number; y: number } | null;
  toPoint: (x: number, y: number) => ChartPoint | null;
}

interface DrawingOverlayProps {
  activeTool: DrawingTool;
  timeframe: string;
  drawings: ChartDrawing[];
  defaultStyle: DrawingStyle;
  candles: OhlcvCandle[];
  magnetMode: boolean;
  converter: CoordinateConverter;
  width: number;
  height: number;
  hidden?: boolean;
  locked?: boolean;
  selectedId: string | null;
  onSelectDrawing: (id: string | null) => void;
  onEditDrawing?: (id: string) => void;
  onAddDrawing: (drawing: ChartDrawing) => void;
  onUpdateDrawing?: (drawing: ChartDrawing) => void;
  onDeleteDrawing: (id: string) => void;
  onToolComplete: () => void;
}

const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const FIB_EXT_RATIOS = [0, 0.618, 1, 1.272, 1.618, 2.0, 2.618];
const GANN_SLOPES = [0.5, 1, 2];

function fmtPrice(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1) return value.toFixed(2);
  if (abs >= 0.01) return value.toFixed(4);
  return value.toFixed(6);
}

function toDashArray(style: DrawingLineStyle): string | undefined {
  if (style === "dashed") return "6 4";
  if (style === "dotted") return "2 3";
  return undefined;
}

function snapToOhlc(
  point: ChartPoint,
  candles: OhlcvCandle[],
  enabled: boolean
): ChartPoint {
  if (!enabled || candles.length === 0) return point;
  let nearest = candles[0];
  let bestDt = Math.abs(candles[0].time - point.time);
  for (let i = 1; i < candles.length; i++) {
    const dt = Math.abs(candles[i].time - point.time);
    if (dt < bestDt) {
      bestDt = dt;
      nearest = candles[i];
    }
  }
  const candidates = [nearest.open, nearest.high, nearest.low, nearest.close];
  let bestPrice = candidates[0];
  let bestDp = Math.abs(candidates[0] - point.price);
  for (let i = 1; i < candidates.length; i++) {
    const dp = Math.abs(candidates[i] - point.price);
    if (dp < bestDp) {
      bestDp = dp;
      bestPrice = candidates[i];
    }
  }
  return { time: nearest.time, price: bestPrice };
}

export function DrawingOverlay({
  activeTool,
  timeframe,
  drawings,
  defaultStyle,
  candles,
  magnetMode,
  converter,
  width,
  height,
  hidden = false,
  locked = false,
  selectedId,
  onSelectDrawing,
  onEditDrawing,
  onAddDrawing,
  onUpdateDrawing,
  onDeleteDrawing,
  onToolComplete,
}: DrawingOverlayProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draftStart, setDraftStart] = useState<ChartPoint | null>(null);
  const [hoverPoint, setHoverPoint] = useState<ChartPoint | null>(null);
  const [cursorPixel, setCursorPixel] = useState<{
    x: number;
    y: number;
    price: number;
  } | null>(null);
  const [brushPoints, setBrushPoints] = useState<ChartPoint[] | null>(null);
  const lastBrushPixelRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const [hoveredDrawingId, setHoveredDrawingId] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<ChartDrawing | null>(null);
  const draggedRef = useRef(false);
  const [pendingText, setPendingText] = useState<{
    tool: "text" | "callout";
    p1: ChartPoint;
    p2?: ChartPoint;
    x: number;
    y: number;
    value: string;
  } | null>(null);

  const isCreating =
    !locked && activeTool !== "cursor" && activeTool !== "eraser";

  useEffect(() => {
    setDraftStart(null);
    setHoverPoint(null);
    setCursorPixel(null);
    setBrushPoints(null);
    lastBrushPixelRef.current = null;
    setPendingText(null);
  }, [activeTool, locked]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setDraftStart(null);
        setHoverPoint(null);
        setBrushPoints(null);
        setPendingText(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (hidden) return null;

  function toChartPoint(e: MouseEvent<SVGSVGElement>): {
    point: ChartPoint | null;
    x: number;
    y: number;
  } {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const raw = converter.toPoint(x, y);
    return {
      point: raw ? snapToOhlc(raw, candles, magnetMode) : null,
      x,
      y,
    };
  }

  function handleMouseDown(e: MouseEvent<SVGSVGElement>) {
    if (!isCreating || activeTool !== "brush") return;
    if (e.button !== 0) return;
    const { point, x, y } = toChartPoint(e);
    if (point) {
      setBrushPoints([point]);
      lastBrushPixelRef.current = { x, y };
    }
  }

  function handleMouseUp() {
    if (!isCreating || activeTool !== "brush" || !brushPoints) return;
    if (brushPoints.length >= 2) {
      onAddDrawing({
        id: crypto.randomUUID(),
        tool: "brush",
        p1: brushPoints[0],
        points: brushPoints,
        style: { ...defaultStyle },
      });
    }
    setBrushPoints(null);
    lastBrushPixelRef.current = null;
    onToolComplete();
  }

  function handleCanvasClick(e: MouseEvent<SVGSVGElement>) {
    if (!isCreating || activeTool === "brush") return;
    const { point, x, y } = toChartPoint(e);
    if (!point) return;

    if (
      activeTool === "horizontal" ||
      activeTool === "vertical" ||
      activeTool === "price_label"
    ) {
      onAddDrawing({
        id: crypto.randomUUID(),
        tool: activeTool,
        p1: point,
        style: { ...defaultStyle },
      });
      onToolComplete();
      return;
    }

    if (activeTool === "text") {
      setPendingText({
        tool: "text",
        p1: point,
        x: Math.min(Math.max(12, x), Math.max(12, width - 210)),
        y: Math.min(Math.max(12, y), Math.max(12, height - 48)),
        value: "",
      });
      return;
    }

    if (!draftStart) {
      setDraftStart(point);
      setHoverPoint(point);
    } else if (activeTool === "callout") {
      setPendingText({
        tool: "callout",
        p1: draftStart,
        p2: point,
        x: Math.min(Math.max(12, x), Math.max(12, width - 210)),
        y: Math.min(Math.max(12, y), Math.max(12, height - 48)),
        value: "",
      });
      setDraftStart(null);
      setHoverPoint(null);
    } else {
      onAddDrawing({
        id: crypto.randomUUID(),
        tool: activeTool as CreatableDrawingTool,
        p1: draftStart,
        p2: point,
        style: { ...defaultStyle },
      });
      setDraftStart(null);
      setHoverPoint(null);
      onToolComplete();
    }
  }

  function handleMouseMove(e: MouseEvent<SVGSVGElement>) {
    if (!isCreating) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const raw = converter.toPoint(x, y);
      if (!raw) return;
      const point = snapToOhlc(raw, candles, magnetMode);
      const snappedPx = converter.toPixel(point);
      setCursorPixel({
        x: snappedPx ? snappedPx.x : x,
        y: snappedPx ? snappedPx.y : y,
        price: point.price,
      });

      if (activeTool === "brush" && brushPoints) {
        const last = lastBrushPixelRef.current;
        if (!last || Math.hypot(x - last.x, y - last.y) >= 4) {
          lastBrushPixelRef.current = { x, y };
          setBrushPoints((prev) => (prev ? [...prev, point] : [point]));
        }
        return;
      }
      if (draftStart) {
        setHoverPoint(point);
      }
    });
  }

  function handleMouseLeave() {
    setCursorPixel(null);
  }

  function handleCancelDraft(e: MouseEvent<SVGSVGElement>) {
    if (isCreating && (draftStart || brushPoints)) {
      e.preventDefault();
      e.stopPropagation();
      setDraftStart(null);
      setHoverPoint(null);
      setBrushPoints(null);
      lastBrushPixelRef.current = null;
    }
  }

  function commitPendingText() {
    if (!pendingText) return;
    const trimmed = pendingText.value.trim();
    if (trimmed) {
      onAddDrawing({
        id: crypto.randomUUID(),
        tool: pendingText.tool,
        p1: pendingText.p1,
        p2: pendingText.p2,
        text: trimmed,
        style: { ...defaultStyle },
      });
    }
    setPendingText(null);
    onToolComplete();
  }

  function startDrag(
    e: MouseEvent,
    drawing: ChartDrawing,
    mode: "move" | "p1" | "p2"
  ) {
    if (
      activeTool !== "cursor" ||
      locked ||
      drawing.locked ||
      !onUpdateDrawing ||
      e.button !== 0
    ) {
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    onSelectDrawing(drawing.id);

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origP1Px = converter.toPixel(drawing.p1);
    const origP2Px = drawing.p2 ? converter.toPixel(drawing.p2) : null;
    const origPtsPx = drawing.points
      ? drawing.points.map((pt) => converter.toPixel(pt))
      : null;

    draggedRef.current = false;
    let latestDraft: ChartDrawing | null = null;

    const onMove = (ev: globalThis.MouseEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      if (!draggedRef.current && Math.hypot(dx, dy) < 3) return;
      draggedRef.current = true;

      const svgRect = svgRef.current?.getBoundingClientRect();
      if (!svgRect) return;

      if (mode === "p1") {
        const raw = converter.toPoint(
          ev.clientX - svgRect.left,
          ev.clientY - svgRect.top
        );
        if (!raw) return;
        latestDraft = {
          ...drawing,
          p1: snapToOhlc(raw, candles, magnetMode),
        };
        setDragPreview(latestDraft);
      } else if (mode === "p2" && drawing.p2) {
        const raw = converter.toPoint(
          ev.clientX - svgRect.left,
          ev.clientY - svgRect.top
        );
        if (!raw) return;
        latestDraft = {
          ...drawing,
          p2: snapToOhlc(raw, candles, magnetMode),
        };
        setDragPreview(latestDraft);
      } else if (mode === "move" && origP1Px) {
        const nextP1 = converter.toPoint(origP1Px.x + dx, origP1Px.y + dy);
        if (!nextP1) return;
        const nextP2 =
          origP2Px && drawing.p2
            ? converter.toPoint(origP2Px.x + dx, origP2Px.y + dy) ?? drawing.p2
            : drawing.p2;
        const nextPoints =
          origPtsPx && drawing.points
            ? origPtsPx.map((px, i) =>
                px
                  ? converter.toPoint(px.x + dx, px.y + dy) ??
                    drawing.points![i]
                  : drawing.points![i]
              )
            : drawing.points;

        latestDraft = {
          ...drawing,
          p1: nextP1,
          p2: nextP2,
          points: nextPoints,
        };
        setDragPreview(latestDraft);
      }
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      if (latestDraft) {
        onUpdateDrawing(latestDraft);
      }
      setDragPreview(null);
    };

    document.body.style.cursor = mode === "move" ? "grabbing" : "move";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function handleDrawingClick(
    e: MouseEvent<SVGGElement>,
    drawing: ChartDrawing
  ) {
    if (isCreating) return;
    e.stopPropagation();
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    if (activeTool === "eraser") {
      if (!locked && !drawing.locked) onDeleteDrawing(drawing.id);
      return;
    }
    if (activeTool === "cursor") {
      onSelectDrawing(selectedId === drawing.id ? null : drawing.id);
    }
  }

  function renderDrawing(d: ChartDrawing, isDraft = false) {
    if (!isDraft && (d.hidden || !isVisibleOnTimeframe(timeframe, d.style?.visibility))) {
      return null;
    }

    const style = d.style ?? DEFAULT_DRAWING_STYLE;
    const isSelected = !isDraft && selectedId === d.id;
    const isEraseHover =
      !isDraft && activeTool === "eraser" && hoveredDrawingId === d.id;
    const stroke = isEraseHover
      ? "#ef4444"
      : isSelected
        ? "#38bdf8"
        : style.color;
    const baseWidth = style.lineWidth || 2;
    const strokeWidth = isSelected || isEraseHover ? baseWidth + 1 : baseWidth;
    const dash = toDashArray(style.lineStyle);
    const fillOpacity = isEraseHover ? 0.22 : style.fillOpacity;
    const fontSize = style.fontSize ?? 11;

    const interactiveProps = isDraft
      ? {}
      : {
          className:
            activeTool === "eraser"
              ? "pointer-events-auto cursor-pointer"
              : activeTool === "cursor"
                ? "pointer-events-auto cursor-grab"
                : undefined,
          onMouseDown: (e: MouseEvent<SVGGElement>) => startDrag(e, d, "move"),
          onClick: (e: MouseEvent<SVGGElement>) => handleDrawingClick(e, d),
          onDoubleClick: (e: MouseEvent<SVGGElement>) => {
            if (isCreating) return;
            e.stopPropagation();
            onSelectDrawing(d.id);
            onEditDrawing?.(d.id);
          },
          onMouseEnter: () => setHoveredDrawingId(d.id),
          onMouseLeave: () =>
            setHoveredDrawingId((prev) => (prev === d.id ? null : prev)),
        };

    // Brush Freehand
    if (d.tool === "brush" && d.points && d.points.length >= 2) {
      const pts = d.points
        .map((pt) => converter.toPixel(pt))
        .filter((p): p is { x: number; y: number } => p !== null);
      if (pts.length < 2) return null;
      const poly = pts.map((p) => `${p.x},${p.y}`).join(" ");
      return (
        <g key={d.id} {...interactiveProps}>
          <polyline
            points={poly}
            fill="none"
            stroke="transparent"
            strokeWidth={12}
          />
          <polyline
            points={poly}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={dash}
          />
        </g>
      );
    }

    const a = converter.toPixel(d.p1);
    if (!a) return null;

    if (d.tool === "horizontal") {
      return (
        <g key={d.id} {...interactiveProps}>
          <line
            x1={0}
            y1={a.y}
            x2={width}
            y2={a.y}
            stroke="transparent"
            strokeWidth={12}
          />
          <line
            x1={0}
            y1={a.y}
            x2={width}
            y2={a.y}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash ?? "5 4"}
          />
          {style.showLabel !== false && (
            <>
              <rect
                x={Math.max(4, width - 86)}
                y={a.y - 10}
                width={82}
                height={18}
                rx={3}
                fill={stroke}
              />
              <text
                x={Math.max(8, width - 80)}
                y={a.y + 3}
                fontSize={10}
                fontWeight={700}
                fill="#0a0e17"
              >
                {fmtPrice(d.p1.price)}
              </text>
            </>
          )}
        </g>
      );
    }

    if (d.tool === "vertical") {
      return (
        <g key={d.id} {...interactiveProps}>
          <line
            x1={a.x}
            y1={0}
            x2={a.x}
            y2={height}
            stroke="transparent"
            strokeWidth={12}
          />
          <line
            x1={a.x}
            y1={0}
            x2={a.x}
            y2={height}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash ?? "5 4"}
          />
        </g>
      );
    }

    if (d.tool === "price_label") {
      const label = fmtPrice(d.p1.price);
      const boxW = Math.max(66, label.length * 7 + 16);
      return (
        <g key={d.id} {...interactiveProps}>
          <circle cx={a.x} cy={a.y} r={3.5} fill={stroke} />
          <polygon
            points={`${a.x + 4},${a.y} ${a.x + 12},${a.y - 10} ${a.x + 12 + boxW},${a.y - 10} ${a.x + 12 + boxW},${a.y + 10} ${a.x + 12},${a.y + 10}`}
            fill={stroke}
          />
          <text
            x={a.x + 18}
            y={a.y + 3.5}
            fontSize={10}
            fontWeight={700}
            fill="#0a0e17"
          >
            {label}
          </text>
        </g>
      );
    }

    if (d.tool === "text") {
      const label = d.text || "Note";
      const boxW = Math.max(56, label.length * (fontSize * 0.65) + 16);
      return (
        <g key={d.id} {...interactiveProps}>
          <rect
            x={a.x - 4}
            y={a.y - fontSize - 6}
            width={boxW}
            height={fontSize + 12}
            rx={4}
            fill={isEraseHover ? "#ef4444" : "rgba(15, 22, 35, 0.92)"}
            stroke={stroke}
            strokeWidth={isSelected || isEraseHover ? 2 : 1.2}
          />
          <text
            x={a.x + 4}
            y={a.y - 1}
            fontSize={fontSize}
            fontWeight={600}
            fill={isEraseHover ? "#ffffff" : style.color}
          >
            {label}
          </text>
        </g>
      );
    }

    if (!d.p2) return null;
    const b = converter.toPixel(d.p2);
    if (!b) return null;

    if (d.tool === "callout") {
      const label = d.text || "Callout";
      const boxW = Math.max(70, label.length * (fontSize * 0.65) + 18);
      return (
        <g key={d.id} {...interactiveProps}>
          <line
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke={stroke}
            strokeWidth={1.5}
          />
          <circle cx={a.x} cy={a.y} r={3.5} fill={stroke} />
          <rect
            x={b.x - 4}
            y={b.y - fontSize - 6}
            width={boxW}
            height={fontSize + 14}
            rx={6}
            fill={isEraseHover ? "#ef4444" : "rgba(15, 22, 35, 0.94)"}
            stroke={stroke}
            strokeWidth={1.5}
          />
          <text
            x={b.x + 5}
            y={b.y}
            fontSize={fontSize}
            fontWeight={600}
            fill="#f8fafc"
          >
            {label}
          </text>
        </g>
      );
    }

    if (d.tool === "trendline") {
      let ex = b.x;
      let ey = b.y;
      if (style.extendRight) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const scale = (Math.max(width, height) * 2) / len;
        ex = a.x + dx * scale;
        ey = a.y + dy * scale;
      }
      return (
        <g key={d.id} {...interactiveProps}>
          <line
            x1={a.x}
            y1={a.y}
            x2={ex}
            y2={ey}
            stroke="transparent"
            strokeWidth={12}
          />
          <line
            x1={a.x}
            y1={a.y}
            x2={ex}
            y2={ey}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
          />
          <circle
            cx={a.x}
            cy={a.y}
            r={4.5}
            fill={stroke}
            stroke="#0b0f17"
            strokeWidth={1.5}
          />
          <circle
            cx={b.x}
            cy={b.y}
            r={4.5}
            fill={stroke}
            stroke="#0b0f17"
            strokeWidth={1.5}
          />
        </g>
      );
    }

    if (d.tool === "ray") {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const scale = (Math.max(width, height) * 2) / len;
      const ex = a.x + dx * scale;
      const ey = a.y + dy * scale;
      return (
        <g key={d.id} {...interactiveProps}>
          <line
            x1={a.x}
            y1={a.y}
            x2={ex}
            y2={ey}
            stroke="transparent"
            strokeWidth={12}
          />
          <line
            x1={a.x}
            y1={a.y}
            x2={ex}
            y2={ey}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
          />
          <circle cx={a.x} cy={a.y} r={3.5} fill={stroke} />
          <circle cx={b.x} cy={b.y} r={3} fill={stroke} />
        </g>
      );
    }

    if (d.tool === "arrow") {
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const headLen = 11;
      const h1x = b.x - headLen * Math.cos(angle - Math.PI / 6);
      const h1y = b.y - headLen * Math.sin(angle - Math.PI / 6);
      const h2x = b.x - headLen * Math.cos(angle + Math.PI / 6);
      const h2y = b.y - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <g key={d.id} {...interactiveProps}>
          <line
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="transparent"
            strokeWidth={12}
          />
          <line
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
          />
          <polygon
            points={`${b.x},${b.y} ${h1x},${h1y} ${h2x},${h2y}`}
            fill={stroke}
          />
        </g>
      );
    }

    if (d.tool === "rectangle") {
      const rx = Math.min(a.x, b.x);
      const ry = Math.min(a.y, b.y);
      const rw = Math.max(4, Math.abs(b.x - a.x));
      const rh = Math.max(4, Math.abs(b.y - a.y));
      return (
        <g key={d.id} {...interactiveProps}>
          <rect
            x={rx}
            y={ry}
            width={rw}
            height={rh}
            fill={stroke}
            fillOpacity={fillOpacity}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
          />
        </g>
      );
    }

    if (d.tool === "ellipse") {
      const rx = Math.max(6, Math.abs(b.x - a.x));
      const ry = Math.max(6, Math.abs(b.y - a.y));
      return (
        <g key={d.id} {...interactiveProps}>
          <ellipse
            cx={a.x}
            cy={a.y}
            rx={rx}
            ry={ry}
            fill={stroke}
            fillOpacity={fillOpacity}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
          />
        </g>
      );
    }

    if (d.tool === "triangle") {
      const cx = (a.x + b.x) / 2;
      const topY = Math.min(a.y, b.y);
      const botY = Math.max(a.y, b.y);
      const pts = `${a.x},${botY} ${b.x},${botY} ${cx},${topY}`;
      return (
        <g key={d.id} {...interactiveProps}>
          <polygon
            points={pts}
            fill={stroke}
            fillOpacity={fillOpacity}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
          />
        </g>
      );
    }

    if (d.tool === "channel") {
      const offset = 36;
      return (
        <g key={d.id} {...interactiveProps}>
          <polygon
            points={`${a.x},${a.y} ${b.x},${b.y} ${b.x},${b.y - offset} ${a.x},${a.y - offset}`}
            fill={stroke}
            fillOpacity={fillOpacity}
          />
          <line
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
          />
          <line
            x1={a.x}
            y1={a.y - offset}
            x2={b.x}
            y2={b.y - offset}
            stroke={stroke}
            strokeWidth={Math.max(1, strokeWidth - 0.5)}
            strokeDasharray="4 3"
          />
        </g>
      );
    }

    if (d.tool === "fibonacci" || d.tool === "fib_extension") {
      const ratios = d.tool === "fib_extension" ? FIB_EXT_RATIOS : FIB_RATIOS;
      const xStart = Math.min(a.x, b.x);
      const xEnd = Math.max(a.x, b.x, xStart + 140);
      const priceDiff =
        d.tool === "fib_extension"
          ? d.p2.price - d.p1.price
          : d.p1.price - d.p2.price;
      const anchor = d.tool === "fib_extension" ? d.p1.price : d.p2.price;
      return (
        <g key={d.id} {...interactiveProps}>
          {ratios.map((ratio) => {
            const levelPrice = anchor + priceDiff * ratio;
            const py = converter.toPixel({
              time: d.p1.time,
              price: levelPrice,
            })?.y;
            if (py === undefined) return null;
            const lineColor = isEraseHover
              ? "#ef4444"
              : ratio === 0.618 || ratio === 1.618
                ? "#10b981"
                : stroke;
            return (
              <g key={ratio}>
                <line
                  x1={xStart}
                  y1={py}
                  x2={xEnd}
                  y2={py}
                  stroke="transparent"
                  strokeWidth={10}
                />
                <line
                  x1={xStart}
                  y1={py}
                  x2={xEnd}
                  y2={py}
                  stroke={lineColor}
                  strokeWidth={Math.max(1.2, strokeWidth - 0.5)}
                  strokeDasharray={dash ?? "3 3"}
                />
                {style.showLabel !== false && (
                  <text
                    x={xStart + 4}
                    y={py - 3}
                    fontSize={10}
                    fill={lineColor}
                  >
                    {(ratio * 100).toFixed(1)}% ({fmtPrice(levelPrice)})
                  </text>
                )}
              </g>
            );
          })}
        </g>
      );
    }

    if (d.tool === "gann") {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      return (
        <g key={d.id} {...interactiveProps}>
          {GANN_SLOPES.map((mult) => (
            <g key={mult}>
              <line
                x1={a.x}
                y1={a.y}
                x2={a.x + dx * 1.4}
                y2={a.y + dy * mult * 1.4}
                stroke="transparent"
                strokeWidth={10}
              />
              <line
                x1={a.x}
                y1={a.y}
                x2={a.x + dx * 1.4}
                y2={a.y + dy * mult * 1.4}
                stroke={
                  isEraseHover ? "#ef4444" : mult === 1 ? stroke : "#38bdf8"
                }
                strokeWidth={mult === 1 ? strokeWidth : 1.2}
                strokeDasharray={mult === 1 ? dash : "4 3"}
              />
            </g>
          ))}
          <circle cx={a.x} cy={a.y} r={3.5} fill={stroke} />
        </g>
      );
    }

    if (d.tool === "long_position" || d.tool === "short_position") {
      const isLong = d.tool === "long_position";
      const entry = d.p1.price;
      const target = d.p2.price;
      const reward = Math.abs(target - entry);
      const risk = reward * 0.5;
      const stopPrice = isLong ? entry - risk : entry + risk;
      const stopPixel = converter.toPixel({ time: d.p1.time, price: stopPrice });
      const stopY = stopPixel ? stopPixel.y : a.y + (isLong ? 40 : -40);
      const boxLeft = Math.min(a.x, b.x);
      const boxWidth = Math.max(90, Math.abs(b.x - a.x));
      const profitTop = Math.min(a.y, b.y);
      const profitH = Math.max(6, Math.abs(b.y - a.y));
      const riskTop = Math.min(a.y, stopY);
      const riskH = Math.max(6, Math.abs(stopY - a.y));
      const pct = entry > 0 ? (reward / entry) * 100 : 0;
      const rr = risk > 0 ? reward / risk : 2;

      return (
        <g key={d.id} {...interactiveProps}>
          <rect
            x={boxLeft}
            y={profitTop}
            width={boxWidth}
            height={profitH}
            fill={isEraseHover ? "#ef4444" : "#10b981"}
            fillOpacity={0.18}
            stroke={isEraseHover ? "#ef4444" : "#10b981"}
            strokeWidth={isSelected ? 2 : 1}
          />
          <rect
            x={boxLeft}
            y={riskTop}
            width={boxWidth}
            height={riskH}
            fill="#ef4444"
            fillOpacity={0.18}
            stroke="#ef4444"
            strokeWidth={isSelected ? 2 : 1}
          />
          <line
            x1={boxLeft}
            y1={a.y}
            x2={boxLeft + boxWidth}
            y2={a.y}
            stroke="#f8fafc"
            strokeWidth={1.2}
            strokeDasharray="3 3"
          />
          <rect
            x={boxLeft + 4}
            y={a.y - 10}
            width={Math.min(boxWidth - 8, 175)}
            height={18}
            rx={3}
            fill="rgba(15, 22, 35, 0.9)"
          />
          <text
            x={boxLeft + 8}
            y={a.y + 3}
            fontSize={10}
            fontWeight={700}
            fill={isLong ? "#34d399" : "#f87171"}
          >
            {isLong ? "LONG" : "SHORT"} · R:R 1:{rr.toFixed(1)} (+{pct.toFixed(2)}%)
          </text>
        </g>
      );
    }

    if (d.tool === "measure") {
      const rx = Math.min(a.x, b.x);
      const ry = Math.min(a.y, b.y);
      const rw = Math.max(4, Math.abs(b.x - a.x));
      const rh = Math.max(4, Math.abs(b.y - a.y));
      const diff = d.p2.price - d.p1.price;
      const pct = d.p1.price !== 0 ? (diff / d.p1.price) * 100 : 0;
      const up = diff >= 0;
      const boxColor = isEraseHover
        ? "#ef4444"
        : up
          ? "#10b981"
          : "#ef4444";
      const label = `${up ? "+" : ""}${fmtPrice(diff)} (${up ? "+" : ""}${pct.toFixed(2)}%)`;

      return (
        <g key={d.id} {...interactiveProps}>
          <rect
            x={rx}
            y={ry}
            width={rw}
            height={rh}
            fill={boxColor}
            fillOpacity={fillOpacity}
            stroke={boxColor}
            strokeWidth={isSelected || isEraseHover ? 2 : 1.2}
            strokeDasharray="4 3"
          />
          <rect
            x={rx + rw / 2 - 64}
            y={ry + rh / 2 - 11}
            width={128}
            height={22}
            rx={4}
            fill={boxColor}
          />
          <text
            x={rx + rw / 2}
            y={ry + rh / 2 + 4}
            textAnchor="middle"
            fontSize={10}
            fontWeight={700}
            fill="#0a0e17"
          >
            {label}
          </text>
        </g>
      );
    }

    return null;
  }

  const displayedDrawings = drawings.map((d) =>
    dragPreview && dragPreview.id === d.id ? dragPreview : d
  );

  const selectedObj = displayedDrawings.find((d) => d.id === selectedId);
  const selectedP1 = selectedObj ? converter.toPixel(selectedObj.p1) : null;
  const selectedP2 =
    selectedObj && selectedObj.p2 ? converter.toPixel(selectedObj.p2) : null;

  return (
    <div className="pointer-events-none absolute left-0 top-0 z-10 h-full w-full">
      <svg
        ref={svgRef}
        width={width}
        height={height}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onClick={handleCanvasClick}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onContextMenu={handleCancelDraft}
        className={`block ${
          isCreating
            ? "pointer-events-auto cursor-crosshair"
            : "pointer-events-none"
        }`}
      >
        <defs>
          <filter id="cm-draw-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow
              dx="0"
              dy="0"
              stdDeviation="1.4"
              floodColor="#000000"
              floodOpacity="0.65"
            />
          </filter>
        </defs>

        <g filter="url(#cm-draw-glow)">
          {displayedDrawings.map((d) => renderDrawing(d, false))}
          {draftStart &&
            hoverPoint &&
            isCreating &&
            renderDrawing(
              {
                id: "draft",
                tool: activeTool as CreatableDrawingTool,
                p1: draftStart,
                p2: hoverPoint,
                style: defaultStyle,
              },
              true
            )}
          {brushPoints &&
            brushPoints.length >= 2 &&
            renderDrawing(
              {
                id: "draft-brush",
                tool: "brush",
                p1: brushPoints[0],
                points: brushPoints,
                style: defaultStyle,
              },
              true
            )}
        </g>

        {/* Interactive Drag Handles for Selected Drawing (Drag p1 / p2 endpoints to resize/adjust) */}
        {activeTool === "cursor" &&
          selectedObj &&
          !locked &&
          !selectedObj.locked && (
            <g>
              {selectedP1 && (
                <circle
                  cx={selectedP1.x}
                  cy={selectedP1.y}
                  r={6.5}
                  fill="#38bdf8"
                  stroke="#ffffff"
                  strokeWidth={2}
                  className="pointer-events-auto cursor-move"
                  onMouseDown={(e) => startDrag(e, selectedObj, "p1")}
                />
              )}
              {selectedP2 && (
                <circle
                  cx={selectedP2.x}
                  cy={selectedP2.y}
                  r={6.5}
                  fill="#38bdf8"
                  stroke="#ffffff"
                  strokeWidth={2}
                  className="pointer-events-auto cursor-move"
                  onMouseDown={(e) => startDrag(e, selectedObj, "p2")}
                />
              )}
            </g>
          )}

        {/* Crisp Live Crosshair + Exact Price Badge while drawing */}
        {isCreating && cursorPixel && (
          <g className="pointer-events-none">
            <line
              x1={cursorPixel.x}
              y1={0}
              x2={cursorPixel.x}
              y2={height}
              stroke="rgba(245, 166, 35, 0.45)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <line
              x1={0}
              y1={cursorPixel.y}
              x2={width}
              y2={cursorPixel.y}
              stroke="rgba(245, 166, 35, 0.45)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <circle
              cx={cursorPixel.x}
              cy={cursorPixel.y}
              r={5}
              fill={defaultStyle.color}
              stroke="#0b0f17"
              strokeWidth={1.8}
            />
            <rect
              x={Math.min(width - 84, cursorPixel.x + 10)}
              y={Math.max(6, cursorPixel.y - 24)}
              width={76}
              height={18}
              rx={4}
              fill={defaultStyle.color}
            />
            <text
              x={Math.min(width - 84, cursorPixel.x + 10) + 6}
              y={Math.max(6, cursorPixel.y - 24) + 12.5}
              fontSize={10}
              fontWeight={700}
              fill="#0a0e17"
            >
              {fmtPrice(cursorPixel.price)}
            </text>
          </g>
        )}
      </svg>

      {pendingText && (
        <div
          style={{ left: pendingText.x, top: pendingText.y }}
          className="pointer-events-auto absolute z-20 flex items-center gap-1 rounded-lg border border-brand bg-surface p-1.5 shadow-xl"
        >
          <input
            type="text"
            autoFocus
            value={pendingText.value}
            onChange={(e) =>
              setPendingText({ ...pendingText, value: e.target.value })
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") commitPendingText();
              if (e.key === "Escape") {
                setPendingText(null);
                onToolComplete();
              }
            }}
            placeholder={
              pendingText.tool === "callout" ? "Callout text..." : "Type note..."
            }
            className="w-36 rounded border border-subtle bg-surface-muted px-2 py-1 text-xs text-ink focus:border-brand focus:outline-none"
          />
          <button
            type="button"
            onClick={commitPendingText}
            className="rounded bg-brand px-2 py-1 text-xs font-semibold text-canvas"
          >
            Add
          </button>
        </div>
      )}
    </div>
  );
}
