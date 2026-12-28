import {
  memo,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";

import {
  DEFAULT_DRAWING_STYLE,
  type CreatableDrawingTool,
  type DrawingStyle,
  type DrawingTool,
  isVisibleOnTimeframe,
} from "../../../components/Chart/chartConstants";
import type { OhlcvCandle } from "../../../components/Chart/indicators";
import { useTheme } from "../../../context/ThemeContext";
import { fmtPrice } from "../../../lib/format";
import {
  FIB_ARC_RATIOS,
  FIB_CHANNEL_RATIOS,
  FIB_EXT_RATIOS,
  FIB_FAN_RATIOS,
  FIB_RATIOS,
  FIB_TIME_SEQ,
  GANN_BOX_RATIOS,
  GANN_SLOPES,
  MULTI_POINT_COUNTS,
  computeOlsRegression,
  fibColor,
  formatDurationSeconds,
  renderHandle,
  snapToOhlc,
  toDashArray,
  type ChartDrawing,
  type ChartPoint,
  type CoordinateConverter,
} from "./geometry";

export type { ChartDrawing, ChartPoint, CoordinateConverter };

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
  /** Bumped synchronously on chart pan/zoom/price-scale changes to bypass React.memo cleanly */
  renderTick?: number;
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



export const DrawingOverlay = memo(function DrawingOverlay({
  activeTool,
  timeframe,
  drawings,
  defaultStyle,
  candles,
  magnetMode,
  converter,
  width,
  height,
  renderTick,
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
  const { theme } = useTheme();
  void renderTick;
  const isDark = theme === "dark";
  const handleFill = isDark ? "#0b0f17" : "#ffffff";
  const panelBg = isDark ? "#0b0f17" : "#ffffff";
  const panelBgAlpha = isDark ? "rgba(15, 22, 35, 0.92)" : "rgba(255, 255, 255, 0.96)";
  const panelBgAlphaStrong = isDark ? "rgba(15, 22, 35, 0.94)" : "rgba(255, 255, 255, 0.98)";
  const panelText = isDark ? "#f8fafc" : "#0f172a";
  const mutedText = isDark ? "#cbd5e1" : "#334155";
  const subtleText = isDark ? "#94a3b8" : "#475569";
  const neutralLine = isDark ? "#f8fafc" : "#334155";
  const drawHandle = (x: number, y: number, color: string, key?: string | number) =>
    renderHandle(x, y, color, key, handleFill);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draftStart, setDraftStart] = useState<ChartPoint | null>(null);
  const [multiDraftPoints, setMultiDraftPoints] = useState<ChartPoint[]>([]);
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
  const lastTouchEndRef = useRef<number>(0);
  const touchOriginRef = useRef<{
    x: number;
    y: number;
    point: ChartPoint;
  } | null>(null);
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
    setMultiDraftPoints([]);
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

  function clientToChartPoint(
    clientX: number,
    clientY: number,
    target: SVGSVGElement
  ): {
    point: ChartPoint | null;
    x: number;
    y: number;
  } {
    const rect = target.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const raw = converter.toPoint(x, y);
    return {
      point: raw ? snapToOhlc(raw, candles, magnetMode) : null,
      x,
      y,
    };
  }

  function toChartPoint(e: MouseEvent<SVGSVGElement>): {
    point: ChartPoint | null;
    x: number;
    y: number;
  } {
    return clientToChartPoint(e.clientX, e.clientY, e.currentTarget);
  }

  function placePointAt(point: ChartPoint, x: number, y: number) {
    if (
      activeTool === "horizontal" ||
      activeTool === "horizontal_ray" ||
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

    const neededMulti = MULTI_POINT_COUNTS[activeTool];
    if (neededMulti) {
      const nextPts = [...multiDraftPoints, point];
      if (nextPts.length >= neededMulti) {
        onAddDrawing({
          id: crypto.randomUUID(),
          tool: activeTool as CreatableDrawingTool,
          p1: nextPts[0],
          p2: nextPts[nextPts.length - 1],
          points: nextPts,
          style: { ...defaultStyle },
        });
        setMultiDraftPoints([]);
        setHoverPoint(null);
        onToolComplete();
      } else {
        setMultiDraftPoints(nextPts);
        setHoverPoint(point);
      }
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
    // Prevent mobile synthetic click firing right after onTouchEnd
    if (Date.now() - lastTouchEndRef.current < 450) return;
    const { point, x, y } = toChartPoint(e);
    if (!point) return;
    placePointAt(point, x, y);
  }

  function handleTouchStart(e: ReactTouchEvent<SVGSVGElement>) {
    if (!isCreating || e.touches.length !== 1) return;
    const t = e.touches[0];
    const { point, x, y } = clientToChartPoint(t.clientX, t.clientY, e.currentTarget);
    if (!point) return;

    const snappedPx = converter.toPixel(point);
    setCursorPixel({
      x: snappedPx ? snappedPx.x : x,
      y: snappedPx ? snappedPx.y : y,
      price: point.price,
    });

    if (activeTool === "brush") {
      setBrushPoints([point]);
      lastBrushPixelRef.current = { x, y };
      return;
    }

    touchOriginRef.current = { x, y, point };
    if (!draftStart && !MULTI_POINT_COUNTS[activeTool]) {
      setHoverPoint(point);
    }
  }

  function handleTouchMove(e: ReactTouchEvent<SVGSVGElement>) {
    if (!isCreating || e.touches.length !== 1) return;
    const t = e.touches[0];
    const svg = e.currentTarget;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const { point, x, y } = clientToChartPoint(t.clientX, t.clientY, svg);
      if (!point) return;
      const snappedPx = converter.toPixel(point);
      setCursorPixel({
        x: snappedPx ? snappedPx.x : x,
        y: snappedPx ? snappedPx.y : y,
        price: point.price,
      });

      if (activeTool === "brush") {
        const last = lastBrushPixelRef.current;
        if (!last || Math.hypot(x - last.x, y - last.y) >= 4) {
          lastBrushPixelRef.current = { x, y };
          setBrushPoints((prev) => (prev ? [...prev, point] : [point]));
        }
        return;
      }

      if (
        touchOriginRef.current &&
        !draftStart &&
        !MULTI_POINT_COUNTS[activeTool] &&
        activeTool !== "horizontal" &&
        activeTool !== "horizontal_ray" &&
        activeTool !== "vertical" &&
        activeTool !== "price_label" &&
        activeTool !== "text"
      ) {
        setDraftStart(touchOriginRef.current.point);
      }
      setHoverPoint(point);
    });
  }

  function handleTouchEnd(e: ReactTouchEvent<SVGSVGElement>) {
    if (!isCreating) return;
    lastTouchEndRef.current = Date.now();

    if (activeTool === "brush") {
      if (brushPoints && brushPoints.length >= 2) {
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
      setCursorPixel(null);
      onToolComplete();
      return;
    }

    const t = e.changedTouches[0];
    const origin = touchOriginRef.current;
    touchOriginRef.current = null;
    if (!t) return;
    const { point, x, y } = clientToChartPoint(t.clientX, t.clientY, e.currentTarget);
    if (!point) return;

    const isTwoPoint =
      !MULTI_POINT_COUNTS[activeTool] &&
      activeTool !== "horizontal" &&
      activeTool !== "horizontal_ray" &&
      activeTool !== "vertical" &&
      activeTool !== "price_label" &&
      activeTool !== "text" &&
      activeTool !== "callout";

    // Smooth single-swipe drag-to-draw for 2-point tools on touchscreens
    if (isTwoPoint && origin && Math.hypot(x - origin.x, y - origin.y) >= 14) {
      onAddDrawing({
        id: crypto.randomUUID(),
        tool: activeTool as CreatableDrawingTool,
        p1: origin.point,
        p2: point,
        style: { ...defaultStyle },
      });
      setDraftStart(null);
      setHoverPoint(null);
      setCursorPixel(null);
      onToolComplete();
      return;
    }

    placePointAt(point, x, y);
    if (!draftStart && !MULTI_POINT_COUNTS[activeTool]) {
      setCursorPixel(null);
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
      if (draftStart || multiDraftPoints.length > 0) {
        setHoverPoint(point);
      }
    });
  }

  function handleMouseLeave() {
    setCursorPixel(null);
  }

  function handleCancelDraft(e: MouseEvent<SVGSVGElement>) {
    if (isCreating && (draftStart || brushPoints || multiDraftPoints.length > 0)) {
      e.preventDefault();
      e.stopPropagation();
      setDraftStart(null);
      setMultiDraftPoints([]);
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

  function startTouchDrag(
    e: ReactTouchEvent,
    drawing: ChartDrawing,
    mode: "move" | "p1" | "p2" | "sl"
  ) {
    if (
      activeTool !== "cursor" ||
      locked ||
      drawing.locked ||
      !onUpdateDrawing ||
      e.touches.length !== 1
    ) {
      return;
    }
    e.stopPropagation();
    onSelectDrawing(drawing.id);

    const t0 = e.touches[0];
    const startClientX = t0.clientX;
    const startClientY = t0.clientY;
    const origP1Px = converter.toPixel(drawing.p1);
    const origP2Px = drawing.p2 ? converter.toPixel(drawing.p2) : null;
    const origPtsPx = drawing.points
      ? drawing.points.map((pt) => converter.toPixel(pt))
      : null;
    const origStopPrice =
      typeof drawing.stopPrice === "number" && Number.isFinite(drawing.stopPrice)
        ? drawing.stopPrice
        : undefined;

    draggedRef.current = false;
    let latestDraft: ChartDrawing | null = null;

    const onMove = (ev: TouchEvent) => {
      if (ev.touches.length !== 1) return;
      const t = ev.touches[0];
      const dx = t.clientX - startClientX;
      const dy = t.clientY - startClientY;
      if (!draggedRef.current && Math.hypot(dx, dy) < 3) return;
      draggedRef.current = true;
      ev.preventDefault();
      const svgRect = svgRef.current?.getBoundingClientRect();
      if (!svgRect) return;

      if (mode === "sl") {
        const raw = converter.toPoint(t.clientX - svgRect.left, t.clientY - svgRect.top);
        if (!raw) return;
        const isLongPos = drawing.tool === "long_position";
        const minGap = Math.max(0.000001, Math.abs(drawing.p1.price) * 0.0005);
        const clampedStop = isLongPos
          ? Math.min(drawing.p1.price - minGap, raw.price)
          : Math.max(drawing.p1.price + minGap, raw.price);
        latestDraft = { ...drawing, stopPrice: clampedStop };
        setDragPreview(latestDraft);
      } else if (mode === "p1") {
        const raw = converter.toPoint(t.clientX - svgRect.left, t.clientY - svgRect.top);
        if (!raw) return;
        latestDraft = { ...drawing, p1: snapToOhlc(raw, candles, magnetMode) };
        setDragPreview(latestDraft);
      } else if (mode === "p2" && drawing.p2) {
        const raw = converter.toPoint(t.clientX - svgRect.left, t.clientY - svgRect.top);
        if (!raw) return;
        latestDraft = { ...drawing, p2: snapToOhlc(raw, candles, magnetMode) };
        setDragPreview(latestDraft);
      } else if (mode === "move" && origP1Px) {
        const nextP1 = converter.toPoint(origP1Px.x + dx, origP1Px.y + dy);
        if (!nextP1) return;
        const dPrice = nextP1.price - drawing.p1.price;
        const nextP2 =
          origP2Px && drawing.p2
            ? converter.toPoint(origP2Px.x + dx, origP2Px.y + dy) ?? drawing.p2
            : drawing.p2;
        const nextPoints =
          origPtsPx && drawing.points
            ? origPtsPx.map((px, i) =>
                px
                  ? converter.toPoint(px.x + dx, px.y + dy) ?? drawing.points![i]
                  : drawing.points![i]
              )
            : drawing.points;
        const nextStopPrice =
          origStopPrice !== undefined ? origStopPrice + dPrice : undefined;
        latestDraft = {
          ...drawing,
          p1: nextP1,
          p2: nextP2,
          points: nextPoints,
          ...(nextStopPrice !== undefined ? { stopPrice: nextStopPrice } : {}),
        };
        setDragPreview(latestDraft);
      }
    };

    const onEnd = () => {
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      if (latestDraft) onUpdateDrawing(latestDraft);
      setDragPreview(null);
    };

    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
  }

  function startDrag(
    e: MouseEvent,
    drawing: ChartDrawing,
    mode: "move" | "p1" | "p2" | "sl"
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
    const origStopPrice =
      typeof drawing.stopPrice === "number" && Number.isFinite(drawing.stopPrice)
        ? drawing.stopPrice
        : undefined;

    draggedRef.current = false;
    let latestDraft: ChartDrawing | null = null;

    const onMove = (ev: globalThis.MouseEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      if (!draggedRef.current && Math.hypot(dx, dy) < 3) return;
      draggedRef.current = true;

      const svgRect = svgRef.current?.getBoundingClientRect();
      if (!svgRect) return;

      if (mode === "sl") {
        const raw = converter.toPoint(
          ev.clientX - svgRect.left,
          ev.clientY - svgRect.top
        );
        if (!raw) return;
        const isLongPos = drawing.tool === "long_position";
        const minGap = Math.max(0.000001, Math.abs(drawing.p1.price) * 0.0005);
        const clampedStop = isLongPos
          ? Math.min(drawing.p1.price - minGap, raw.price)
          : Math.max(drawing.p1.price + minGap, raw.price);
        latestDraft = {
          ...drawing,
          stopPrice: clampedStop,
        };
        setDragPreview(latestDraft);
      } else if (mode === "p1") {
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
        const dPrice = nextP1.price - drawing.p1.price;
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
        const nextStopPrice =
          origStopPrice !== undefined ? origStopPrice + dPrice : undefined;

        latestDraft = {
          ...drawing,
          p1: nextP1,
          p2: nextP2,
          points: nextPoints,
          ...(nextStopPrice !== undefined ? { stopPrice: nextStopPrice } : {}),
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

    document.body.style.cursor =
      mode === "move" ? "grabbing" : mode === "sl" ? "ns-resize" : "move";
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
                ? "pointer-events-auto cursor-grab touch-none"
                : undefined,
          onMouseDown: (e: MouseEvent<SVGGElement>) => startDrag(e, d, "move"),
          onTouchStart: (e: ReactTouchEvent<SVGGElement>) =>
            startTouchDrag(e, d, "move"),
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
              {d.text && (
                <>
                  <rect
                    x={Math.max(4, width - 86 - Math.max(48, d.text.length * 6.2 + 12) - 4)}
                    y={a.y - 10}
                    width={Math.max(48, d.text.length * 6.2 + 12)}
                    height={18}
                    rx={3}
                    fill={panelBgAlphaStrong}
                    stroke={stroke}
                    strokeWidth={0.9}
                  />
                  <text
                    x={Math.max(10, width - 86 - Math.max(48, d.text.length * 6.2 + 12) + 2)}
                    y={a.y + 2.5}
                    fontSize={9.5}
                    fontWeight={700}
                    fill={stroke}
                  >
                    {d.text}
                  </text>
                </>
              )}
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
            fill={isEraseHover ? "#ef4444" : panelBgAlpha}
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
            fill={isEraseHover ? "#ef4444" : panelBgAlphaStrong}
            stroke={stroke}
            strokeWidth={1.5}
          />
          <text
            x={b.x + 5}
            y={b.y}
            fontSize={fontSize}
            fontWeight={600}
            fill={isEraseHover ? "#ffffff" : panelText}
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
            stroke={handleFill}
            strokeWidth={1.5}
          />
          <circle
            cx={b.x}
            cy={b.y}
            r={4.5}
            fill={stroke}
            stroke={handleFill}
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
          {d.text && style.showLabel !== false && (
            <>
              <rect
                x={rx + 4}
                y={Math.max(2, ry - 15)}
                width={Math.max(46, d.text.length * 5.9 + 12)}
                height={14}
                rx={3}
                fill={panelBgAlphaStrong}
                stroke={stroke}
                strokeWidth={0.85}
              />
              <text
                x={rx + 10}
                y={Math.max(12, ry - 5)}
                fontSize={9}
                fontWeight={700}
                fill={stroke}
              >
                {d.text}
              </text>
            </>
          )}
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
      const p2Pt = d.points && d.points.length >= 2 ? d.points[1] : d.p2;
      const p3Pt = d.points && d.points.length >= 3 ? d.points[2] : null;
      const bPx = p2Pt ? converter.toPixel(p2Pt) : b;
      if (!bPx) return null;
      const p3Px = p3Pt ? converter.toPixel(p3Pt) : null;
      const dyOff = p3Px
        ? (() => {
            const dx = bPx.x - a.x;
            const t = Math.abs(dx) > 0.5 ? (p3Px.x - a.x) / dx : 0;
            const projY = a.y + (bPx.y - a.y) * t;
            return p3Px.y - projY;
          })()
        : -44;
      const a2 = { x: a.x, y: a.y + dyOff };
      const b2 = { x: bPx.x, y: bPx.y + dyOff };
      const midA = { x: a.x, y: a.y + dyOff * 0.5 };
      const midB = { x: bPx.x, y: bPx.y + dyOff * 0.5 };
      return (
        <g key={d.id} {...interactiveProps}>
          <polygon
            points={`${a.x},${a.y} ${bPx.x},${bPx.y} ${b2.x},${b2.y} ${a2.x},${a2.y}`}
            fill={stroke}
            fillOpacity={Math.max(0.1, fillOpacity)}
          />
          <line x1={a.x} y1={a.y} x2={bPx.x} y2={bPx.y} stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <line x1={a2.x} y1={a2.y} x2={b2.x} y2={b2.y} stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <line x1={midA.x} y1={midA.y} x2={midB.x} y2={midB.y} stroke={stroke} strokeWidth={1.1} strokeDasharray="4 4" strokeOpacity={0.85} />
          {drawHandle(a.x, a.y, stroke, "h0")}
          {drawHandle(bPx.x, bPx.y, stroke, "h1")}
          {p3Px && drawHandle(p3Px.x, p3Px.y, stroke, "h2")}
        </g>
      );
    }

    if (d.tool === "fibonacci") {
      const p2 = d.p2;
      const xStart = Math.min(a.x, b.x);
      const xEnd = Math.max(a.x, b.x, xStart + 180);
      const priceDiff = d.p1.price - p2.price;
      const levels = FIB_RATIOS.map((ratio) => {
        const levelPrice = p2.price + priceDiff * ratio;
        const py = converter.toPixel({ time: d.p1.time, price: levelPrice })?.y;
        return { ratio, levelPrice, py };
      }).filter((l): l is { ratio: number; levelPrice: number; py: number } => l.py !== undefined);

      return (
        <g key={d.id} {...interactiveProps}>
          {levels.slice(0, -1).map((lv, idx) => {
            const next = levels[idx + 1];
            const top = Math.min(lv.py, next.py);
            const h = Math.abs(next.py - lv.py);
            const fill = isEraseHover ? "#ef4444" : fibColor(next.ratio, stroke);
            return (
              <rect
                key={`band-${lv.ratio}`}
                x={xStart}
                y={top}
                width={xEnd - xStart}
                height={h}
                fill={fill}
                fillOpacity={0.09}
              />
            );
          })}
          <line
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke={isEraseHover ? "#ef4444" : "#94a3b8"}
            strokeWidth={1.1}
            strokeDasharray="4 4"
            strokeOpacity={0.85}
          />
          {levels.map((lv) => {
            const lineColor = isEraseHover ? "#ef4444" : fibColor(lv.ratio, stroke);
            return (
              <g key={lv.ratio}>
                <line x1={xStart} y1={lv.py} x2={xEnd} y2={lv.py} stroke="transparent" strokeWidth={10} />
                <line
                  x1={xStart}
                  y1={lv.py}
                  x2={xEnd}
                  y2={lv.py}
                  stroke={lineColor}
                  strokeWidth={lv.ratio === 0 || lv.ratio === 1 || lv.ratio === 0.618 ? 1.5 : 1.15}
                  strokeDasharray={dash}
                />
                {style.showLabel !== false && (
                  <text
                    x={xStart + 6}
                    y={lv.py - 3.5}
                    fontSize={10}
                    fontWeight={600}
                    fill={lineColor}
                  >
                    {lv.ratio.toFixed(3).replace(/\.?0+$/, "") || "0"} ({fmtPrice(lv.levelPrice)})
                  </text>
                )}
              </g>
            );
          })}
          {drawHandle(a.x, a.y, stroke, "fa")}
          {drawHandle(b.x, b.y, stroke, "fb")}
        </g>
      );
    }

    if (d.tool === "fib_extension") {
      // Trend-based Fib Extension: 3-point A -> B -> C (backward compatible with 2-point)
      const ptA = d.points && d.points.length >= 1 ? d.points[0] : d.p1;
      const ptB = d.points && d.points.length >= 2 ? d.points[1] : d.p2;
      const ptC = d.points && d.points.length >= 3 ? d.points[2] : ptB;
      const pxA = converter.toPixel(ptA);
      const pxB = converter.toPixel(ptB);
      const pxC = converter.toPixel(ptC);
      if (!pxA || !pxB || !pxC) return null;

      const xStart = Math.min(pxC.x, pxB.x);
      const xEnd = Math.max(pxC.x + 170, pxB.x + 120);
      const waveDiff = ptB.price - ptA.price;
      const levels = FIB_EXT_RATIOS.map((ratio) => {
        const levelPrice = ptC.price + waveDiff * ratio;
        const py = converter.toPixel({ time: ptC.time, price: levelPrice })?.y;
        return { ratio, levelPrice, py };
      }).filter((l): l is { ratio: number; levelPrice: number; py: number } => l.py !== undefined);

      return (
        <g key={d.id} {...interactiveProps}>
          {levels.slice(0, -1).map((lv, idx) => {
            const next = levels[idx + 1];
            const top = Math.min(lv.py, next.py);
            const h = Math.abs(next.py - lv.py);
            return (
              <rect
                key={`eb-${lv.ratio}`}
                x={xStart}
                y={top}
                width={xEnd - xStart}
                height={h}
                fill={isEraseHover ? "#ef4444" : fibColor(next.ratio, stroke)}
                fillOpacity={0.075}
              />
            );
          })}
          <polyline
            points={`${pxA.x},${pxA.y} ${pxB.x},${pxB.y} ${pxC.x},${pxC.y}`}
            fill="none"
            stroke="#94a3b8"
            strokeWidth={1.2}
            strokeDasharray="4 3"
          />
          {levels.map((lv) => {
            const c = isEraseHover ? "#ef4444" : fibColor(lv.ratio, stroke);
            return (
              <g key={lv.ratio}>
                <line x1={xStart} y1={lv.py} x2={xEnd} y2={lv.py} stroke={c} strokeWidth={lv.ratio === 1 || lv.ratio === 1.618 ? 1.5 : 1.15} />
                {style.showLabel !== false && (
                  <text x={xStart + 6} y={lv.py - 3.5} fontSize={10} fontWeight={600} fill={c}>
                    {lv.ratio.toFixed(3).replace(/\.?0+$/, "") || "0"} ({fmtPrice(lv.levelPrice)})
                  </text>
                )}
              </g>
            );
          })}
          {drawHandle(pxA.x, pxA.y, stroke, "ea")}
          {drawHandle(pxB.x, pxB.y, stroke, "eb")}
          {d.points && d.points.length >= 3 && drawHandle(pxC.x, pxC.y, stroke, "ec")}
        </g>
      );
    }

    if (d.tool === "horizontal_ray") {
      return (
        <g key={d.id} {...interactiveProps}>
          <line
            x1={a.x}
            y1={a.y}
            x2={width}
            y2={a.y}
            stroke="transparent"
            strokeWidth={12}
          />
          <line
            x1={a.x}
            y1={a.y}
            x2={width}
            y2={a.y}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
          />
          <circle cx={a.x} cy={a.y} r={3.5} fill={stroke} />
          {style.showLabel !== false && (
            <text
              x={a.x + 8}
              y={a.y - 5}
              fontSize={10}
              fontWeight={700}
              fill={stroke}
            >
              {d.text ? `${d.text} · ${fmtPrice(d.p1.price)}` : fmtPrice(d.p1.price)}
            </text>
          )}
        </g>
      );
    }

    // Multi-point tools (Pitchforks, Elliott Waves, XABCD, Head & Shoulders)
    if (
      d.tool === "pitchfork" ||
      d.tool === "schiff_pitchfork" ||
      d.tool === "elliott_impulse" ||
      d.tool === "elliott_correction" ||
      d.tool === "xabcd" ||
      d.tool === "head_shoulders"
    ) {
      const pts = (d.points && d.points.length > 0 ? d.points : [d.p1, ...(d.p2 ? [d.p2] : [])])
        .map((pt) => {
          const px = converter.toPixel(pt);
          return px ? { ...px, price: pt.price, time: pt.time } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (pts.length === 0) return null;

      if (d.tool === "pitchfork" || d.tool === "schiff_pitchfork") {
        const p0 = pts[0];
        const p1 = pts[1];
        const p2 = pts[2];
        if (!p1) {
          return (
            <g key={d.id} {...interactiveProps}>
              <circle cx={p0.x} cy={p0.y} r={4} fill={stroke} />
            </g>
          );
        }
        if (!p2) {
          return (
            <g key={d.id} {...interactiveProps}>
              <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke={stroke} strokeWidth={strokeWidth} strokeDasharray="4 3" />
              <circle cx={p0.x} cy={p0.y} r={3.5} fill={stroke} />
              <circle cx={p1.x} cy={p1.y} r={3.5} fill={stroke} />
            </g>
          );
        }
        const origin =
          d.tool === "schiff_pitchfork"
            ? { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }
            : p0;
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const dx = midX - origin.x;
        const dy = midY - origin.y;
        const scale = Math.abs(dx) > 1 ? Math.max(2, (width - origin.x) / dx) : 2.5;
        const extDx = dx * Math.min(8, Math.max(1.8, scale));
        const extDy = dy * Math.min(8, Math.max(1.8, scale));
        const uEnd = { x: p1.x + extDx, y: p1.y + extDy };
        const lEnd = { x: p2.x + extDx, y: p2.y + extDy };
        const mEnd = { x: origin.x + extDx, y: origin.y + extDy };
        const uMid = { x: (p1.x + midX) / 2, y: (p1.y + midY) / 2 };
        const lMid = { x: (p2.x + midX) / 2, y: (p2.y + midY) / 2 };
        const uMidEnd = { x: uMid.x + extDx, y: uMid.y + extDy };
        const lMidEnd = { x: lMid.x + extDx, y: lMid.y + extDy };
        return (
          <g key={d.id} {...interactiveProps}>
            <polygon
              points={`${p1.x},${p1.y} ${uEnd.x},${uEnd.y} ${mEnd.x},${mEnd.y} ${midX},${midY}`}
              fill="#10b981"
              fillOpacity={0.1}
            />
            <polygon
              points={`${midX},${midY} ${mEnd.x},${mEnd.y} ${lEnd.x},${lEnd.y} ${p2.x},${p2.y}`}
              fill="#f43f5e"
              fillOpacity={0.1}
            />
            <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke="#94a3b8" strokeWidth={1} strokeDasharray="3 3" strokeOpacity={0.7} />
            <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#94a3b8" strokeWidth={1.1} strokeDasharray="4 3" />
            <line x1={origin.x} y1={origin.y} x2={mEnd.x} y2={mEnd.y} stroke={stroke} strokeWidth={strokeWidth} />
            <line x1={uMid.x} y1={uMid.y} x2={uMidEnd.x} y2={uMidEnd.y} stroke="#10b981" strokeWidth={1} strokeDasharray="4 4" strokeOpacity={0.75} />
            <line x1={lMid.x} y1={lMid.y} x2={lMidEnd.x} y2={lMidEnd.y} stroke="#f43f5e" strokeWidth={1} strokeDasharray="4 4" strokeOpacity={0.75} />
            <line x1={p1.x} y1={p1.y} x2={uEnd.x} y2={uEnd.y} stroke="#10b981" strokeWidth={1.5} />
            <line x1={p2.x} y1={p2.y} x2={lEnd.x} y2={lEnd.y} stroke="#f43f5e" strokeWidth={1.5} />
            {[p0, p1, p2].map((p, idx) => drawHandle(p.x, p.y, stroke, idx))}
          </g>
        );
      }

      const labels =
        d.tool === "elliott_impulse"
          ? ["0", "1", "2", "3", "4", "5"]
          : d.tool === "elliott_correction"
            ? ["0", "A", "B", "C"]
            : d.tool === "xabcd"
              ? ["X", "A", "B", "C", "D"]
              : ["", "Left Shoulder", "N1", "Head", "N2", "Right Shoulder", ""];

      const pathD = pts
        .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(" ");

      // Helper for XABCD live Fibonacci ratios
      const fmtRatio = (num: number, den: number) =>
        Math.abs(den) > 1e-9 ? Math.abs(num / den).toFixed(3) : "—";
      const ratioPill = (
        x: number,
        y: number,
        text: string,
        color: string,
        key: string
      ) => (
        <g key={key}>
          <rect
            x={x - 21}
            y={y - 9}
            width={42}
            height={16}
            rx={4}
            fill={panelBg}
            fillOpacity={0.92}
            stroke={color}
            strokeWidth={0.9}
          />
          <text
            x={x}
            y={y + 2.5}
            textAnchor="middle"
            fontSize={9}
            fontWeight={700}
            fill={color}
          >
            {text}
          </text>
        </g>
      );

      return (
        <g key={d.id} {...interactiveProps}>
          {d.tool === "xabcd" && pts.length >= 3 && (
            <polygon
              points={`${pts[0].x},${pts[0].y} ${pts[1].x},${pts[1].y} ${pts[2].x},${pts[2].y}`}
              fill={stroke}
              fillOpacity={0.16}
            />
          )}
          {d.tool === "xabcd" && pts.length >= 5 && (
            <polygon
              points={`${pts[2].x},${pts[2].y} ${pts[3].x},${pts[3].y} ${pts[4].x},${pts[4].y}`}
              fill="#38bdf8"
              fillOpacity={0.16}
            />
          )}
          {d.tool === "xabcd" && pts.length >= 3 && (
            <line
              x1={pts[0].x}
              y1={pts[0].y}
              x2={pts[2].x}
              y2={pts[2].y}
              stroke="#f59e0b"
              strokeWidth={1.1}
              strokeDasharray="4 3"
            />
          )}
          {d.tool === "xabcd" && pts.length >= 4 && (
            <line
              x1={pts[1].x}
              y1={pts[1].y}
              x2={pts[3].x}
              y2={pts[3].y}
              stroke="#a855f7"
              strokeWidth={1.1}
              strokeDasharray="4 3"
            />
          )}
          {d.tool === "xabcd" && pts.length >= 5 && (
            <>
              <line
                x1={pts[2].x}
                y1={pts[2].y}
                x2={pts[4].x}
                y2={pts[4].y}
                stroke="#38bdf8"
                strokeWidth={1.1}
                strokeDasharray="4 3"
              />
              <line
                x1={pts[0].x}
                y1={pts[0].y}
                x2={pts[4].x}
                y2={pts[4].y}
                stroke="#10b981"
                strokeWidth={1.1}
                strokeDasharray="4 3"
              />
            </>
          )}
          {d.tool === "head_shoulders" && pts.length >= 5 && (() => {
            const nSlope = (pts[4].y - pts[2].y) / Math.max(1, pts[4].x - pts[2].x);
            const neckY = (x: number) => pts[2].y + nSlope * (x - pts[2].x);
            const xL = pts[0].x - 24;
            const xR = pts[pts.length - 1].x + 30;
            return (
              <>
                <polygon
                  points={`${pts[0].x},${neckY(pts[0].x)} ${pts[1].x},${pts[1].y} ${pts[2].x},${pts[2].y}`}
                  fill={stroke}
                  fillOpacity={0.14}
                />
                <polygon
                  points={`${pts[2].x},${pts[2].y} ${pts[3].x},${pts[3].y} ${pts[4].x},${pts[4].y}`}
                  fill="#f59e0b"
                  fillOpacity={0.18}
                />
                {pts.length >= 6 && (
                  <polygon
                    points={`${pts[4].x},${pts[4].y} ${pts[5].x},${pts[5].y} ${pts[pts.length - 1].x},${neckY(pts[pts.length - 1].x)}`}
                    fill={stroke}
                    fillOpacity={0.14}
                  />
                )}
                <line
                  x1={xL}
                  y1={neckY(xL)}
                  x2={xR}
                  y2={neckY(xR)}
                  stroke="#f59e0b"
                  strokeWidth={1.6}
                  strokeDasharray="5 3"
                />
                <text x={xR - 4} y={neckY(xR) - 6} textAnchor="end" fontSize={9.5} fontWeight={700} fill="#f59e0b">
                  Neckline
                </text>
              </>
            );
          })()}
          <path d={pathD} fill="none" stroke="transparent" strokeWidth={12} />
          <path
            d={pathD}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={dash}
            strokeLinejoin="round"
          />
          {d.tool === "xabcd" && pts.length >= 3 &&
            ratioPill(
              (pts[0].x + pts[2].x) / 2,
              (pts[0].y + pts[2].y) / 2,
              fmtRatio(pts[2].price - pts[1].price, pts[1].price - pts[0].price),
              "#f59e0b",
              "xb"
            )}
          {d.tool === "xabcd" && pts.length >= 4 &&
            ratioPill(
              (pts[1].x + pts[3].x) / 2,
              (pts[1].y + pts[3].y) / 2,
              fmtRatio(pts[3].price - pts[2].price, pts[2].price - pts[1].price),
              "#a855f7",
              "ac"
            )}
          {d.tool === "xabcd" && pts.length >= 5 && (
            <>
              {ratioPill(
                (pts[2].x + pts[4].x) / 2,
                (pts[2].y + pts[4].y) / 2,
                fmtRatio(pts[4].price - pts[3].price, pts[3].price - pts[2].price),
                "#38bdf8",
                "bd"
              )}
              {ratioPill(
                (pts[0].x + pts[4].x) / 2,
                (pts[0].y + pts[4].y) / 2 + 16,
                fmtRatio(pts[4].price - pts[1].price, pts[1].price - pts[0].price),
                "#10b981",
                "xd"
              )}
            </>
          )}
          {pts.map((p, idx) => {
            const label = labels[idx];
            const prevY = idx > 0 ? pts[idx - 1].y : p.y + 1;
            const nextY = idx < pts.length - 1 ? pts[idx + 1].y : p.y + 1;
            const isPeak = p.y <= prevY && p.y <= nextY;
            const offsetY = isPeak ? -18 : 20;
            const isLongLabel = label && label.length > 2;
            const pillW = isLongLabel ? label.length * 6 + 12 : 20;
            return (
              <g key={idx}>
                {drawHandle(p.x, p.y, stroke, `mp-${idx}`)}
                {label && (
                  d.tool === "elliott_impulse" || d.tool === "elliott_correction" || d.tool === "xabcd" ? (
                    <g>
                      <circle cx={p.x} cy={p.y + offsetY} r={10} fill={panelBg} stroke={stroke} strokeWidth={1.3} />
                      <text
                        x={p.x}
                        y={p.y + offsetY + 3.5}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={800}
                        fill={stroke}
                      >
                        {label}
                      </text>
                    </g>
                  ) : (
                    <g>
                      <rect
                        x={p.x - pillW / 2}
                        y={p.y + (idx === 1 || idx === 3 || idx === 5 ? -26 : 10)}
                        width={pillW}
                        height={17}
                        rx={4}
                        fill={panelBg}
                        fillOpacity={0.92}
                        stroke={idx === 3 ? "#f59e0b" : stroke}
                        strokeWidth={0.9}
                      />
                      <text
                        x={p.x}
                        y={p.y + (idx === 1 || idx === 3 || idx === 5 ? -14 : 22)}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={700}
                        fill={idx === 3 ? "#f59e0b" : stroke}
                      >
                        {label}
                      </text>
                    </g>
                  )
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

    if (d.tool === "extended_line") {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      let x1 = 0;
      let y1 = a.y;
      let x2 = width;
      let y2 = a.y;
      if (Math.abs(dx) > 0.5) {
        const slope = dy / dx;
        y1 = a.y + slope * (0 - a.x);
        y2 = a.y + slope * (width - a.x);
      } else {
        x1 = a.x;
        x2 = a.x;
        y1 = 0;
        y2 = height;
      }
      return (
        <g key={d.id} {...interactiveProps}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={12} />
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <circle cx={a.x} cy={a.y} r={3.5} fill={stroke} />
          <circle cx={b.x} cy={b.y} r={3.5} fill={stroke} />
        </g>
      );
    }

    if (d.tool === "info_line" || d.tool === "trend_angle") {
      const diff = d.p2.price - d.p1.price;
      const pct = d.p1.price !== 0 ? (diff / d.p1.price) * 100 : 0;
      const angleRad = Math.atan2(a.y - b.y, b.x - a.x);
      const angleDeg = Number(((angleRad * 180) / Math.PI).toFixed(1));
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const minT = Math.min(d.p1.time, d.p2.time);
      const maxT = Math.max(d.p1.time, d.p2.time);
      const barsCount = Math.max(
        1,
        candles.filter((c) => c.time >= minT && c.time <= maxT).length
      );
      const durText = formatDurationSeconds(maxT - minT);

      if (d.tool === "trend_angle") {
        const arcR = Math.min(44, Math.max(24, Math.hypot(b.x - a.x, b.y - a.y) * 0.35));
        const endX = a.x + Math.cos(angleRad) * arcR;
        const endY = a.y - Math.sin(angleRad) * arcR;
        const sweep = angleDeg >= 0 ? 0 : 1;
        return (
          <g key={d.id} {...interactiveProps}>
            <line
              x1={a.x}
              y1={a.y}
              x2={a.x + Math.max(58, Math.abs(b.x - a.x) * 0.65)}
              y2={a.y}
              stroke={stroke}
              strokeOpacity={0.55}
              strokeWidth={1.1}
              strokeDasharray="3 3"
            />
            <path
              d={`M ${a.x + arcR} ${a.y} A ${arcR} ${arcR} 0 0 ${sweep} ${endX} ${endY}`}
              fill="none"
              stroke="#38bdf8"
              strokeWidth={1.4}
            />
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={12} />
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
            <rect x={a.x + arcR + 6} y={a.y - (angleDeg >= 0 ? 18 : -4)} width={44} height={17} rx={4} fill={panelBg} fillOpacity={0.92} stroke="#38bdf8" strokeWidth={0.9} />
            <text x={a.x + arcR + 28} y={a.y - (angleDeg >= 0 ? 6 : -16)} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={isDark ? "#38bdf8" : "#0284c7"}>
              {angleDeg}°
            </text>
            {drawHandle(a.x, a.y, stroke, "ta0")}
            {drawHandle(b.x, b.y, stroke, "ta1")}
          </g>
        );
      }

      // Structured TradingView Info Line card
      const cardW = 166;
      const cardH = 44;
      return (
        <g key={d.id} {...interactiveProps}>
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={12} />
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash} />
          <rect x={midX - cardW / 2} y={midY - cardH - 8} width={cardW} height={cardH} rx={6} fill={panelBg} fillOpacity={0.94} stroke={stroke} strokeWidth={1} />
          <text x={midX} y={midY - cardH + 8} textAnchor="middle" fontSize={10} fontWeight={700} fill={diff >= 0 ? (isDark ? "#34d399" : "#059669") : (isDark ? "#f87171" : "#dc2626")}>
            {diff >= 0 ? "+" : ""}{fmtPrice(diff)} ({pct >= 0 ? "+" : ""}{pct.toFixed(2)}%)
          </text>
          <text x={midX} y={midY - cardH + 22} textAnchor="middle" fontSize={9.5} fill={mutedText}>
            {barsCount} bars · {durText}
          </text>
          <text x={midX} y={midY - cardH + 34} textAnchor="middle" fontSize={9} fill={subtleText}>
            Angle: {angleDeg}°
          </text>
          {drawHandle(a.x, a.y, stroke, "il0")}
          {drawHandle(b.x, b.y, stroke, "il1")}
        </g>
      );
    }

    if (d.tool === "regression_trend") {
      const ols = computeOlsRegression(candles, d.p1.time, d.p2.time);
      if (ols) {
        const sMid = converter.toPixel({ time: ols.startTime, price: ols.yStart });
        const eMid = converter.toPixel({ time: ols.endTime, price: ols.yEnd });
        const sUp = converter.toPixel({ time: ols.startTime, price: ols.yStart + ols.stdDev * 2 });
        const eUp = converter.toPixel({ time: ols.endTime, price: ols.yEnd + ols.stdDev * 2 });
        const sLo = converter.toPixel({ time: ols.startTime, price: ols.yStart - ols.stdDev * 2 });
        const eLo = converter.toPixel({ time: ols.endTime, price: ols.yEnd - ols.stdDev * 2 });
        if (sMid && eMid && sUp && eUp && sLo && eLo) {
          return (
            <g key={d.id} {...interactiveProps}>
              <polygon
                points={`${sUp.x},${sUp.y} ${eUp.x},${eUp.y} ${eMid.x},${eMid.y} ${sMid.x},${sMid.y}`}
                fill="#2962ff"
                fillOpacity={0.14}
              />
              <polygon
                points={`${sMid.x},${sMid.y} ${eMid.x},${eMid.y} ${eLo.x},${eLo.y} ${sLo.x},${sLo.y}`}
                fill="#f23645"
                fillOpacity={0.14}
              />
              <line x1={sUp.x} y1={sUp.y} x2={eUp.x} y2={eUp.y} stroke="#2962ff" strokeWidth={1.3} />
              <line x1={sMid.x} y1={sMid.y} x2={eMid.x} y2={eMid.y} stroke={neutralLine} strokeWidth={1.2} strokeDasharray="4 4" />
              <line x1={sLo.x} y1={sLo.y} x2={eLo.x} y2={eLo.y} stroke="#f23645" strokeWidth={1.3} />
              <rect x={eUp.x - 62} y={eUp.y - 20} width={60} height={16} rx={4} fill={panelBg} fillOpacity={0.92} stroke="#2962ff" strokeWidth={0.9} />
              <text x={eUp.x - 32} y={eUp.y - 9} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={isDark ? "#93c5fd" : "#1d4ed8"}>
                R = {ols.r.toFixed(2)}
              </text>
              {drawHandle(a.x, a.y, stroke, "rg0")}
              {drawHandle(b.x, b.y, stroke, "rg1")}
            </g>
          );
        }
      }
      // Fallback if fewer than 2 candles between p1 & p2
      const spread = Math.max(24, Math.min(70, Math.hypot(b.x - a.x, b.y - a.y) * 0.22));
      return (
        <g key={d.id} {...interactiveProps}>
          <polygon points={`${a.x},${a.y - spread} ${b.x},${b.y - spread} ${b.x},${b.y} ${a.x},${a.y}`} fill="#2962ff" fillOpacity={0.14} />
          <polygon points={`${a.x},${a.y} ${b.x},${b.y} ${b.x},${b.y + spread} ${a.x},${a.y + spread}`} fill="#f23645" fillOpacity={0.14} />
          <line x1={a.x} y1={a.y - spread} x2={b.x} y2={b.y - spread} stroke="#2962ff" strokeWidth={1.3} />
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={neutralLine} strokeWidth={1.2} strokeDasharray="4 4" />
          <line x1={a.x} y1={a.y + spread} x2={b.x} y2={b.y + spread} stroke="#f23645" strokeWidth={1.3} />
          {drawHandle(a.x, a.y, stroke, "rgf0")}
          {drawHandle(b.x, b.y, stroke, "rgf1")}
        </g>
      );
    }

    if (d.tool === "disjoint_channel") {
      const p2Pt = d.points && d.points.length >= 2 ? d.points[1] : d.p2;
      const p3Pt = d.points && d.points.length >= 3 ? d.points[2] : null;
      const bPx = p2Pt ? converter.toPixel(p2Pt) : b;
      if (!bPx) return null;
      const p3Px = p3Pt ? converter.toPixel(p3Pt) : null;
      const topA = p3Px ? { x: a.x, y: a.y + (p3Px.y - bPx.y) * 0.65 } : { x: a.x, y: a.y - 28 };
      const topB = p3Px ? { x: bPx.x, y: p3Px.y } : { x: bPx.x, y: bPx.y - 54 };
      const midA = { x: a.x, y: (a.y + topA.y) / 2 };
      const midB = { x: bPx.x, y: (bPx.y + topB.y) / 2 };
      return (
        <g key={d.id} {...interactiveProps}>
          <polygon
            points={`${a.x},${a.y} ${bPx.x},${bPx.y} ${topB.x},${topB.y} ${topA.x},${topA.y}`}
            fill={stroke}
            fillOpacity={0.12}
          />
          <line x1={topA.x} y1={topA.y} x2={topB.x} y2={topB.y} stroke="#10b981" strokeWidth={1.4} />
          <line x1={midA.x} y1={midA.y} x2={midB.x} y2={midB.y} stroke={stroke} strokeWidth={1} strokeDasharray="4 4" strokeOpacity={0.8} />
          <line x1={a.x} y1={a.y} x2={bPx.x} y2={bPx.y} stroke="#f43f5e" strokeWidth={1.4} />
          {drawHandle(a.x, a.y, stroke, "dc0")}
          {drawHandle(bPx.x, bPx.y, stroke, "dc1")}
          {p3Px && drawHandle(p3Px.x, p3Px.y, stroke, "dc2")}
        </g>
      );
    }

    if (d.tool === "fib_ext_basic") {
      const p2 = d.p2;
      const xStart = Math.min(a.x, b.x);
      const xEnd = Math.max(a.x, b.x, xStart + 180);
      const diff = p2.price - d.p1.price;
      const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2.0];
      const levels = ratios.map((ratio) => {
        const levelPrice = d.p1.price + diff * ratio;
        const pt = converter.toPixel({ time: p2.time, price: levelPrice });
        const py = pt ? pt.y : a.y + (b.y - a.y) * ratio;
        return { ratio, levelPrice, py };
      });
      return (
        <g key={d.id} {...interactiveProps}>
          {levels.slice(0, -1).map((lv, idx) => {
            const next = levels[idx + 1];
            return (
              <rect
                key={`feb-${lv.ratio}`}
                x={xStart}
                y={Math.min(lv.py, next.py)}
                width={xEnd - xStart}
                height={Math.abs(next.py - lv.py)}
                fill={fibColor(next.ratio, stroke)}
                fillOpacity={0.08}
              />
            );
          })}
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#94a3b8" strokeWidth={1.1} strokeDasharray="4 4" />
          {levels.map((lv) => {
            const c = fibColor(lv.ratio, stroke);
            return (
              <g key={lv.ratio}>
                <line x1={xStart} y1={lv.py} x2={xEnd} y2={lv.py} stroke={c} strokeWidth={lv.ratio === 1.618 ? 1.5 : 1.15} />
                <text x={xStart + 6} y={lv.py - 3.5} fontSize={9.5} fontWeight={600} fill={c}>
                  {lv.ratio.toFixed(3).replace(/\.?0+$/, "") || "0"} ({fmtPrice(lv.levelPrice)})
                </text>
              </g>
            );
          })}
          {drawHandle(a.x, a.y, stroke, "fe0")}
          {drawHandle(b.x, b.y, stroke, "fe1")}
        </g>
      );
    }

    if (d.tool === "fib_fan") {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const rayEnds = FIB_FAN_RATIOS.map((r) => ({
        r,
        x: a.x + dx * 1.8,
        y: a.y + dy * r * 1.8,
      }));
      return (
        <g key={d.id} {...interactiveProps}>
          <rect
            x={Math.min(a.x, b.x)}
            y={Math.min(a.y, b.y)}
            width={Math.abs(dx)}
            height={Math.abs(dy)}
            fill="none"
            stroke="#94a3b8"
            strokeWidth={1}
            strokeDasharray="3 3"
            strokeOpacity={0.7}
          />
          {rayEnds.slice(0, -1).map((ray, idx) => {
            const next = rayEnds[idx + 1];
            return (
              <polygon
                key={`ffw-${ray.r}`}
                points={`${a.x},${a.y} ${ray.x},${ray.y} ${next.x},${next.y}`}
                fill={fibColor(next.r, stroke)}
                fillOpacity={0.09}
              />
            );
          })}
          {rayEnds.map((ray) => {
            const c = fibColor(ray.r, stroke);
            return (
              <g key={ray.r}>
                <line x1={a.x} y1={a.y} x2={ray.x} y2={ray.y} stroke={c} strokeWidth={1.3} />
                <text x={a.x + dx * 1.1} y={a.y + dy * ray.r * 1.1 - 3} fontSize={9.5} fontWeight={700} fill={c}>
                  {ray.r}
                </text>
              </g>
            );
          })}
          {drawHandle(a.x, a.y, stroke, "ff0")}
          {drawHandle(b.x, b.y, stroke, "ff1")}
        </g>
      );
    }

    if (d.tool === "fib_channel") {
      const p2Pt = d.points && d.points.length >= 2 ? d.points[1] : d.p2;
      const p3Pt = d.points && d.points.length >= 3 ? d.points[2] : null;
      const bPx = p2Pt ? converter.toPixel(p2Pt) : b;
      if (!bPx) return null;
      const p3Px = p3Pt ? converter.toPixel(p3Pt) : null;
      const dyOff = p3Px
        ? (() => {
            const dx = bPx.x - a.x;
            const t = Math.abs(dx) > 0.5 ? (p3Px.x - a.x) / dx : 0;
            const projY = a.y + (bPx.y - a.y) * t;
            return p3Px.y - projY;
          })()
        : -60;
      const lines = FIB_CHANNEL_RATIOS.map((r) => ({
        r,
        yA: a.y + dyOff * r,
        yB: bPx.y + dyOff * r,
      }));
      return (
        <g key={d.id} {...interactiveProps}>
          {lines.slice(0, -1).map((ln, idx) => {
            const next = lines[idx + 1];
            return (
              <polygon
                key={`fcb-${ln.r}`}
                points={`${a.x},${ln.yA} ${bPx.x},${ln.yB} ${bPx.x},${next.yB} ${a.x},${next.yA}`}
                fill={fibColor(next.r, stroke)}
                fillOpacity={0.08}
              />
            );
          })}
          {lines.map((ln) => {
            const c = fibColor(ln.r, stroke);
            return (
              <g key={ln.r}>
                <line x1={a.x} y1={ln.yA} x2={bPx.x} y2={ln.yB} stroke={c} strokeWidth={ln.r === 0 || ln.r === 1 ? 1.5 : 1.1} />
                <text x={bPx.x + 5} y={ln.yB + 3} fontSize={9} fontWeight={700} fill={c}>
                  {ln.r}
                </text>
              </g>
            );
          })}
          {drawHandle(a.x, a.y, stroke, "fc0")}
          {drawHandle(bPx.x, bPx.y, stroke, "fc1")}
          {p3Px && drawHandle(p3Px.x, p3Px.y, stroke, "fc2")}
        </g>
      );
    }

    if (d.tool === "fib_time_zones") {
      const unitDx = Math.max(12, Math.abs(b.x - a.x));
      const dir = b.x >= a.x ? 1 : -1;
      const lines = FIB_TIME_SEQ.map((n) => ({ n, x: a.x + unitDx * n * dir })).filter(
        (l) => l.x >= -20 && l.x <= width + 20
      );
      return (
        <g key={d.id} {...interactiveProps}>
          {lines.slice(0, -1).map((ln, idx) => {
            if (idx % 2 === 1) return null;
            const next = lines[idx + 1];
            return (
              <rect
                key={`ftz-bg-${ln.n}`}
                x={Math.min(ln.x, next.x)}
                y={0}
                width={Math.abs(next.x - ln.x)}
                height={height}
                fill={stroke}
                fillOpacity={0.055}
              />
            );
          })}
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#94a3b8" strokeWidth={1.1} strokeDasharray="4 3" />
          {lines.map((ln) => (
            <g key={ln.n}>
              <line x1={ln.x} y1={0} x2={ln.x} y2={height} stroke={fibColor(ln.n === 0 ? 0 : 0.618, stroke)} strokeWidth={1.2} strokeDasharray={ln.n === 0 || ln.n === 1 ? undefined : "3 3"} strokeOpacity={0.8} />
              <rect x={ln.x - 10} y={6} width={20} height={15} rx={4} fill={panelBg} fillOpacity={0.9} stroke={stroke} strokeWidth={0.8} />
              <text x={ln.x} y={17} textAnchor="middle" fontSize={9} fontWeight={700} fill={stroke}>
                {ln.n}
              </text>
            </g>
          ))}
          {drawHandle(a.x, a.y, stroke, "ft0")}
          {drawHandle(b.x, b.y, stroke, "ft1")}
        </g>
      );
    }

    if (d.tool === "fib_arc") {
      // TradingView Fib Speed Resistance Arcs are centered at p2 (b)
      const baseR = Math.max(24, Math.hypot(b.x - a.x, b.y - a.y));
      const arcDir = a.y >= b.y ? 1 : 0;
      return (
        <g key={d.id} {...interactiveProps}>
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#94a3b8" strokeWidth={1.1} strokeDasharray="4 3" />
          {[...FIB_ARC_RATIOS].reverse().map((r) => {
            const rad = baseR * r;
            const c = fibColor(r, stroke);
            return (
              <g key={r}>
                <path
                  d={`M ${b.x - rad} ${b.y} A ${rad} ${rad} 0 0 ${arcDir} ${b.x + rad} ${b.y}`}
                  fill={c}
                  fillOpacity={0.07}
                  stroke={c}
                  strokeWidth={r === 0.618 ? 1.5 : 1.15}
                />
                <text x={b.x + 4} y={b.y + (arcDir === 1 ? rad - 4 : -rad + 11)} fontSize={9.5} fontWeight={700} fill={c}>
                  {r}
                </text>
              </g>
            );
          })}
          {drawHandle(a.x, a.y, stroke, "fa0")}
          {drawHandle(b.x, b.y, stroke, "fa1")}
        </g>
      );
    }

    if (d.tool === "gann_box") {
      const x1 = Math.min(a.x, b.x);
      const y1 = Math.min(a.y, b.y);
      const bw = Math.max(16, Math.abs(b.x - a.x));
      const bh = Math.max(16, Math.abs(b.y - a.y));
      return (
        <g key={d.id} {...interactiveProps}>
          <rect x={x1} y={y1} width={bw / 2} height={bh / 2} fill="#38bdf8" fillOpacity={0.07} />
          <rect x={x1 + bw / 2} y={y1 + bh / 2} width={bw / 2} height={bh / 2} fill="#38bdf8" fillOpacity={0.07} />
          <rect x={x1 + bw / 2} y={y1} width={bw / 2} height={bh / 2} fill="#f59e0b" fillOpacity={0.07} />
          <rect x={x1} y={y1 + bh / 2} width={bw / 2} height={bh / 2} fill="#f59e0b" fillOpacity={0.07} />
          <rect x={x1} y={y1} width={bw} height={bh} fill="none" stroke={stroke} strokeWidth={1.4} />
          {GANN_BOX_RATIOS.map((r) => {
            const c = r === 0.5 ? "#f59e0b" : r === 0 || r === 1 ? stroke : "#94a3b8";
            return (
              <g key={r}>
                <line x1={x1} y1={y1 + bh * r} x2={x1 + bw} y2={y1 + bh * r} stroke={c} strokeWidth={r === 0.5 ? 1.2 : 0.85} strokeDasharray={r === 0 || r === 1 ? undefined : "3 3"} strokeOpacity={0.75} />
                <line x1={x1 + bw * r} y1={y1} x2={x1 + bw * r} y2={y1 + bh} stroke={c} strokeWidth={r === 0.5 ? 1.2 : 0.85} strokeDasharray={r === 0 || r === 1 ? undefined : "3 3"} strokeOpacity={0.75} />
                {r > 0 && r < 1 && (
                  <>
                    <text x={x1 - 4} y={y1 + bh * (1 - r) + 3} textAnchor="end" fontSize={8.5} fill={mutedText}>
                      {r}
                    </text>
                    <text x={x1 + bw * r} y={y1 + bh + 11} textAnchor="middle" fontSize={8.5} fill={mutedText}>
                      {r}
                    </text>
                  </>
                )}
              </g>
            );
          })}
          <line x1={x1} y1={y1 + bh} x2={x1 + bw} y2={y1} stroke="#38bdf8" strokeWidth={1.2} />
          <line x1={x1} y1={y1} x2={x1 + bw} y2={y1 + bh} stroke="#f59e0b" strokeWidth={1.2} />
          {drawHandle(a.x, a.y, stroke, "gb0")}
          {drawHandle(b.x, b.y, stroke, "gb1")}
        </g>
      );
    }

    if (d.tool === "long_position" || d.tool === "short_position") {
      const isLong = d.tool === "long_position";
      const entry = d.p1.price;
      const target = d.p2.price;
      const reward = Math.abs(target - entry);
      const stopPrice =
        typeof d.stopPrice === "number" && Number.isFinite(d.stopPrice)
          ? d.stopPrice
          : isLong
            ? entry - reward * 0.5
            : entry + reward * 0.5;
      const risk = Math.abs(entry - stopPrice);
      const stopPixel = converter.toPixel({ time: d.p1.time, price: stopPrice });
      const stopY = stopPixel ? stopPixel.y : a.y + (isLong ? 40 : -40);
      const boxLeft = Math.min(a.x, b.x);
      const boxWidth = Math.max(120, Math.abs(b.x - a.x));
      const profitTop = Math.min(a.y, b.y);
      const profitH = Math.max(8, Math.abs(b.y - a.y));
      const riskTop = Math.min(a.y, stopY);
      const riskH = Math.max(8, Math.abs(stopY - a.y));
      const rewardPct = entry > 0 ? (reward / entry) * 100 : 0;
      const riskPct = entry > 0 ? (risk / entry) * 100 : 0;
      const rr = risk > 0 ? reward / risk : 0;
      const midX = boxLeft + boxWidth / 2;

      return (
        <g key={d.id} {...interactiveProps}>
          <rect
            x={boxLeft}
            y={profitTop}
            width={boxWidth}
            height={profitH}
            fill={isEraseHover ? "#ef4444" : "#089981"}
            fillOpacity={0.2}
            stroke={isEraseHover ? "#ef4444" : "#089981"}
            strokeWidth={isSelected ? 1.8 : 1.1}
          />
          <rect
            x={boxLeft}
            y={riskTop}
            width={boxWidth}
            height={riskH}
            fill="#f23645"
            fillOpacity={0.2}
            stroke="#f23645"
            strokeWidth={isSelected ? 1.8 : 1.1}
          />
          <line
            x1={boxLeft}
            y1={a.y}
            x2={boxLeft + boxWidth}
            y2={a.y}
            stroke={neutralLine}
            strokeWidth={1.2}
            strokeDasharray="3 3"
          />
          {/* Target pill */}
          <rect
            x={midX - 78}
            y={isLong ? profitTop - 22 : profitTop + profitH + 4}
            width={156}
            height={18}
            rx={4}
            fill="#089981"
          />
          <text
            x={midX}
            y={isLong ? profitTop - 9.5 : profitTop + profitH + 16.5}
            textAnchor="middle"
            fontSize={9.5}
            fontWeight={700}
            fill="#ffffff"
          >
            Target: +{fmtPrice(reward)} (+{rewardPct.toFixed(2)}%)
          </text>
          {/* Risk/Reward center pill */}
          <rect
            x={midX - 68}
            y={a.y - 10}
            width={136}
            height={20}
            rx={4}
            fill={isDark ? "#0f172a" : "#ffffff"}
            stroke={isDark ? "#475569" : "#94a3b8"}
            strokeWidth={1}
          />
          <text
            x={midX}
            y={a.y + 3.5}
            textAnchor="middle"
            fontSize={9.5}
            fontWeight={700}
            fill={panelText}
          >
            Risk/Reward Ratio: {rr.toFixed(2)}
          </text>
          {/* Stop pill */}
          <rect
            x={midX - 74}
            y={isLong ? riskTop + riskH + 4 : riskTop - 22}
            width={148}
            height={18}
            rx={4}
            fill="#f23645"
          />
          <text
            x={midX}
            y={isLong ? riskTop + riskH + 16.5 : riskTop - 9.5}
            textAnchor="middle"
            fontSize={9.5}
            fontWeight={700}
            fill="#ffffff"
          >
            Stop: -{fmtPrice(risk)} (-{riskPct.toFixed(2)}%)
          </text>
          {drawHandle(a.x, a.y, neutralLine, "lp0")}
          {drawHandle(b.x, b.y, "#089981", "lp1")}
          {drawHandle(midX, stopY, "#f23645", "lpsl")}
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
  const selectedSlHandle = (() => {
    if (
      !selectedObj ||
      (selectedObj.tool !== "long_position" &&
        selectedObj.tool !== "short_position") ||
      !selectedObj.p2 ||
      !selectedP1 ||
      !selectedP2
    ) {
      return null;
    }
    const isLongPos = selectedObj.tool === "long_position";
    const reward = Math.abs(selectedObj.p2.price - selectedObj.p1.price);
    const slPrice =
      typeof selectedObj.stopPrice === "number" &&
      Number.isFinite(selectedObj.stopPrice)
        ? selectedObj.stopPrice
        : isLongPos
          ? selectedObj.p1.price - reward * 0.5
          : selectedObj.p1.price + reward * 0.5;
    const slPx = converter.toPixel({ time: selectedObj.p1.time, price: slPrice });
    if (!slPx) return null;
    const boxLeft = Math.min(selectedP1.x, selectedP2.x);
    const boxWidth = Math.max(120, Math.abs(selectedP2.x - selectedP1.x));
    return { x: boxLeft + boxWidth / 2, y: slPx.y };
  })();

  return (
    <div className="pointer-events-none absolute left-0 top-0 z-10 h-full w-full">
      <svg
        ref={svgRef}
        width={width}
        height={height}
        textRendering="geometricPrecision"
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onClick={handleCanvasClick}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onContextMenu={handleCancelDraft}
        className={`block ${
          isCreating
            ? "pointer-events-auto cursor-crosshair touch-none"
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

        <g filter={isDark ? "url(#cm-draw-glow)" : undefined}>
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
          {multiDraftPoints.length > 0 &&
            hoverPoint &&
            isCreating &&
            renderDrawing(
              {
                id: "draft-multi",
                tool: activeTool as CreatableDrawingTool,
                p1: multiDraftPoints[0],
                p2: hoverPoint,
                points: [...multiDraftPoints, hoverPoint],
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
                <g
                  className="pointer-events-auto cursor-move touch-none"
                  onMouseDown={(e) => startDrag(e, selectedObj, "p1")}
                  onTouchStart={(e) => startTouchDrag(e, selectedObj, "p1")}
                >
                  <circle cx={selectedP1.x} cy={selectedP1.y} r={16} fill="transparent" />
                  <circle
                    cx={selectedP1.x}
                    cy={selectedP1.y}
                    r={6.5}
                    fill="#38bdf8"
                    stroke={isDark ? "#ffffff" : "#0369a1"}
                    strokeWidth={2}
                  />
                </g>
              )}
              {selectedP2 && (
                <g
                  className="pointer-events-auto cursor-move touch-none"
                  onMouseDown={(e) => startDrag(e, selectedObj, "p2")}
                  onTouchStart={(e) => startTouchDrag(e, selectedObj, "p2")}
                >
                  <circle cx={selectedP2.x} cy={selectedP2.y} r={16} fill="transparent" />
                  <circle
                    cx={selectedP2.x}
                    cy={selectedP2.y}
                    r={6.5}
                    fill="#38bdf8"
                    stroke={isDark ? "#ffffff" : "#0369a1"}
                    strokeWidth={2}
                  />
                </g>
              )}
              {selectedSlHandle && (
                <g
                  className="pointer-events-auto cursor-ns-resize touch-none"
                  onMouseDown={(e) => startDrag(e, selectedObj, "sl")}
                  onTouchStart={(e) => startTouchDrag(e, selectedObj, "sl")}
                >
                  <circle
                    cx={selectedSlHandle.x}
                    cy={selectedSlHandle.y}
                    r={16}
                    fill="transparent"
                  />
                  <circle
                    cx={selectedSlHandle.x}
                    cy={selectedSlHandle.y}
                    r={6.5}
                    fill="#f23645"
                    stroke={isDark ? "#ffffff" : "#991b1b"}
                    strokeWidth={2}
                  />
                </g>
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
              stroke={handleFill}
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
});
