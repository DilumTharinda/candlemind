import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { createPortal } from "react-dom";

import { getDrawingToolMeta, type DrawingTool } from "./chartConstants";

export type DrawingToolbarDock = "left" | "top" | "right" | "bottom";

interface ToolSlot {
  id: string;
  label: string;
  tools: DrawingTool[];
  includeAutoFibShortcut?: boolean;
}

const TOOLBAR_SLOTS: ToolSlot[] = [
  {
    id: "cursor",
    label: "Crosshair / Select",
    tools: ["cursor"],
  },
  {
    id: "lines",
    label: "Trend & Line Tools",
    tools: [
      "trendline",
      "horizontal",
      "horizontal_ray",
      "vertical",
      "ray",
      "extended_line",
      "info_line",
      "trend_angle",
      "channel",
      "regression_trend",
      "disjoint_channel",
    ],
  },
  {
    id: "fibonacci",
    label: "Fibonacci, Pitchforks & Gann",
    tools: [
      "fibonacci",
      "fib_ext_basic",
      "fib_extension",
      "fib_fan",
      "fib_channel",
      "fib_time_zones",
      "fib_arc",
      "pitchfork",
      "schiff_pitchfork",
      "gann",
      "gann_box",
    ],
    includeAutoFibShortcut: true,
  },
  {
    id: "patterns",
    label: "Patterns & Elliott Waves",
    tools: [
      "elliott_impulse",
      "elliott_correction",
      "xabcd",
      "head_shoulders",
    ],
  },
  {
    id: "positions",
    label: "Long / Short & Measure",
    tools: ["long_position", "short_position", "measure"],
  },
  {
    id: "shapes",
    label: "Supply/Demand & Shapes",
    tools: ["rectangle", "ellipse", "triangle", "brush", "arrow"],
  },
  {
    id: "notes",
    label: "Text & Annotations",
    tools: ["text", "callout", "price_label"],
  },
];

const DOCK_LABELS: Record<DrawingToolbarDock, string> = {
  left: "Left (Sidebar)",
  top: "Top Bar",
  right: "Right Rail",
  bottom: "Bottom Bar",
};

function SlotIcon({ slotId, size = 22 }: { slotId: string; size?: number }) {
  switch (slotId) {
    case "cursor":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <line x1="12" y1="3" x2="12" y2="8.5" />
          <line x1="12" y1="15.5" x2="12" y2="21" />
          <line x1="3" y1="12" x2="8.5" y2="12" />
          <line x1="15.5" y1="12" x2="21" y2="12" />
        </svg>
      );
    case "lines":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <line x1="5" y1="19" x2="19" y2="5" />
          <circle cx="5" cy="19" r="2.1" fill="var(--color-surface, #0f1623)" />
          <circle cx="19" cy="5" r="2.1" fill="var(--color-surface, #0f1623)" />
        </svg>
      );
    case "fibonacci":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <line x1="4" y1="5.5" x2="20" y2="5.5" />
          <line x1="4" y1="10" x2="20" y2="10" />
          <line x1="4" y1="14.5" x2="20" y2="14.5" />
          <line x1="4" y1="19" x2="20" y2="19" />
          <circle cx="15.5" cy="10" r="2" fill="var(--color-surface, #0f1623)" />
          <circle cx="8.5" cy="14.5" r="2" fill="var(--color-surface, #0f1623)" />
        </svg>
      );
    case "patterns":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="3.5 17.5 7.5 7 12 14.5 16.5 6 20.5 17" />
          <circle cx="7.5" cy="7" r="1.9" fill="var(--color-surface, #0f1623)" />
          <circle cx="12" cy="14.5" r="1.9" fill="var(--color-surface, #0f1623)" />
          <circle cx="16.5" cy="6" r="1.9" fill="var(--color-surface, #0f1623)" />
        </svg>
      );
    case "positions":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="4" y="4" width="16" height="8" rx="1.5" />
          <rect x="4" y="12" width="16" height="8" rx="1.5" strokeDasharray="3 2" />
          <line x1="4" y1="12" x2="20" y2="12" />
        </svg>
      );
    case "shapes":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="4" y="6" width="16" height="12" rx="2" />
        </svg>
      );
    default:
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 7V4h16v3" />
          <path d="M9 20h6" />
          <path d="M12 4v16" />
        </svg>
      );
  }
}

function ToolItemIcon({ tool }: { tool: DrawingTool | "auto_fib" }) {
  const cls = "h-4 w-4 shrink-0 opacity-85";
  const base = {
    className: cls,
    viewBox: "0 0 20 20",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  switch (tool) {
    case "trendline":
      return (
        <svg {...base}>
          <line x1="4" y1="16" x2="16" y2="4" />
          <circle cx="4" cy="16" r="1.6" fill="currentColor" />
          <circle cx="16" cy="4" r="1.6" fill="currentColor" />
        </svg>
      );
    case "horizontal":
      return (
        <svg {...base}>
          <line x1="2.5" y1="10" x2="17.5" y2="10" />
          <circle cx="10" cy="10" r="1.6" fill="currentColor" />
        </svg>
      );
    case "horizontal_ray":
      return (
        <svg {...base}>
          <circle cx="4.5" cy="10" r="1.6" fill="currentColor" />
          <line x1="6" y1="10" x2="17.5" y2="10" />
        </svg>
      );
    case "vertical":
      return (
        <svg {...base}>
          <line x1="10" y1="2.5" x2="10" y2="17.5" />
          <circle cx="10" cy="10" r="1.6" fill="currentColor" />
        </svg>
      );
    case "ray":
      return (
        <svg {...base}>
          <circle cx="4" cy="15.5" r="1.6" fill="currentColor" />
          <line x1="5.2" y1="14.3" x2="17" y2="3" />
          <polyline points="12.5 3 17 3 17 7.5" />
        </svg>
      );
    case "extended_line":
      return (
        <svg {...base}>
          <line x1="2" y1="17" x2="18" y2="3" />
          <circle cx="7" cy="12.6" r="1.4" fill="currentColor" />
          <circle cx="13" cy="7.4" r="1.4" fill="currentColor" />
        </svg>
      );
    case "info_line":
      return (
        <svg {...base}>
          <line x1="4" y1="15.5" x2="16" y2="6.5" />
          <rect x="6" y="2.5" width="8" height="4.5" rx="1" />
          <circle cx="4" cy="15.5" r="1.4" fill="currentColor" />
          <circle cx="16" cy="6.5" r="1.4" fill="currentColor" />
        </svg>
      );
    case "trend_angle":
      return (
        <svg {...base}>
          <line x1="3.5" y1="15" x2="17" y2="15" strokeDasharray="2 2" />
          <line x1="3.5" y1="15" x2="15.5" y2="4.5" />
          <path d="M9.5 15a6 6 0 0 0-2-4.4" />
        </svg>
      );
    case "channel":
      return (
        <svg {...base}>
          <line x1="3" y1="12" x2="15" y2="4.5" />
          <line x1="5" y1="16" x2="17" y2="8.5" />
          <line x1="4" y1="14" x2="16" y2="6.5" strokeDasharray="2 2" />
        </svg>
      );
    case "regression_trend":
      return (
        <svg {...base}>
          <line x1="3" y1="11" x2="17" y2="4" />
          <line x1="3" y1="14" x2="17" y2="7" strokeDasharray="2 2" />
          <line x1="3" y1="17" x2="17" y2="10" />
        </svg>
      );
    case "disjoint_channel":
      return (
        <svg {...base}>
          <line x1="3" y1="10" x2="17" y2="4" />
          <line x1="3" y1="14.5" x2="17" y2="16" />
          <line x1="3" y1="12.2" x2="17" y2="10" strokeDasharray="2 2" />
        </svg>
      );
    case "fibonacci":
    case "auto_fib":
      return (
        <svg {...base}>
          <line x1="3" y1="4" x2="17" y2="4" />
          <line x1="3" y1="8" x2="17" y2="8" />
          <line x1="3" y1="12" x2="17" y2="12" />
          <line x1="3" y1="16" x2="17" y2="16" />
        </svg>
      );
    case "fib_ext_basic":
    case "fib_extension":
      return (
        <svg {...base}>
          <polyline points="3 15 8.5 5 13.5 11.5" strokeDasharray="2 1.5" />
          <line x1="8" y1="3.5" x2="17.5" y2="3.5" />
          <line x1="8" y1="11.5" x2="17.5" y2="11.5" />
          <line x1="8" y1="16.5" x2="17.5" y2="16.5" />
        </svg>
      );
    case "fib_fan":
      return (
        <svg {...base}>
          <line x1="3.5" y1="16.5" x2="16.5" y2="4" />
          <line x1="3.5" y1="16.5" x2="17" y2="9" />
          <line x1="3.5" y1="16.5" x2="17" y2="14" />
        </svg>
      );
    case "fib_channel":
      return (
        <svg {...base}>
          <line x1="3" y1="9" x2="15" y2="3" />
          <line x1="4" y1="13" x2="16" y2="7" />
          <line x1="5" y1="17" x2="17" y2="11" />
        </svg>
      );
    case "fib_time_zones":
      return (
        <svg {...base}>
          <line x1="3.5" y1="3" x2="3.5" y2="17" />
          <line x1="6.5" y1="3" x2="6.5" y2="17" />
          <line x1="11" y1="3" x2="11" y2="17" />
          <line x1="17" y1="3" x2="17" y2="17" />
        </svg>
      );
    case "fib_arc":
      return (
        <svg {...base}>
          <path d="M4 15a6 6 0 0 1 12 0" />
          <path d="M6.5 15a3.5 3.5 0 0 1 7 0" />
          <circle cx="10" cy="15" r="1.2" fill="currentColor" />
        </svg>
      );
    case "pitchfork":
    case "schiff_pitchfork":
      return (
        <svg {...base}>
          <line x1="3.5" y1="16.5" x2="16.5" y2="3.5" />
          <line x1="6" y1="7" x2="13" y2="14" strokeDasharray="2 1.5" />
          <line x1="6" y1="7" x2="12.5" y2="2.5" />
          <line x1="13" y1="14" x2="17.5" y2="7.5" />
        </svg>
      );
    case "gann":
      return (
        <svg {...base}>
          <line x1="3.5" y1="16.5" x2="10" y2="3" />
          <line x1="3.5" y1="16.5" x2="16.5" y2="3.5" />
          <line x1="3.5" y1="16.5" x2="17" y2="10" />
        </svg>
      );
    case "gann_box":
      return (
        <svg {...base}>
          <rect x="3.5" y="3.5" width="13" height="13" rx="1" />
          <line x1="3.5" y1="10" x2="16.5" y2="10" strokeDasharray="2 2" />
          <line x1="10" y1="3.5" x2="10" y2="16.5" strokeDasharray="2 2" />
          <line x1="3.5" y1="16.5" x2="16.5" y2="3.5" />
        </svg>
      );
    case "elliott_impulse":
      return (
        <svg {...base}>
          <polyline points="2.5 16 5.5 8 8 12.5 11.5 3.5 14 9.5 17.5 4.5" />
        </svg>
      );
    case "elliott_correction":
      return (
        <svg {...base}>
          <polyline points="3 6 7.5 15 12 8.5 17 16" />
        </svg>
      );
    case "xabcd":
      return (
        <svg {...base}>
          <polyline points="2.5 15 6 5 10 12 14 4.5 17.5 14" />
          <line x1="2.5" y1="15" x2="10" y2="12" strokeDasharray="1.8 1.8" />
          <line x1="10" y1="12" x2="17.5" y2="14" strokeDasharray="1.8 1.8" />
        </svg>
      );
    case "head_shoulders":
      return (
        <svg {...base}>
          <polyline points="2.5 14 5.5 9 8 13.5 10 4 12 13.5 14.5 9 17.5 14" />
          <line x1="2.5" y1="14" x2="17.5" y2="14" strokeDasharray="2 1.5" />
        </svg>
      );
    case "long_position":
      return (
        <svg {...base}>
          <rect x="3.5" y="3.5" width="13" height="6.5" fill="#10b981" fillOpacity="0.3" stroke="#10b981" />
          <rect x="3.5" y="10" width="13" height="6.5" fill="#f43f5e" fillOpacity="0.3" stroke="#f43f5e" />
        </svg>
      );
    case "short_position":
      return (
        <svg {...base}>
          <rect x="3.5" y="3.5" width="13" height="6.5" fill="#f43f5e" fillOpacity="0.3" stroke="#f43f5e" />
          <rect x="3.5" y="10" width="13" height="6.5" fill="#10b981" fillOpacity="0.3" stroke="#10b981" />
        </svg>
      );
    case "measure":
      return (
        <svg {...base}>
          <rect x="4" y="4" width="12" height="12" strokeDasharray="2.5 2" />
          <line x1="7" y1="13" x2="13" y2="7" />
        </svg>
      );
    case "rectangle":
      return (
        <svg {...base}>
          <rect x="3.5" y="5.5" width="13" height="9" rx="1" />
        </svg>
      );
    case "ellipse":
      return (
        <svg {...base}>
          <ellipse cx="10" cy="10" rx="6.5" ry="5" />
        </svg>
      );
    case "triangle":
      return (
        <svg {...base}>
          <polygon points="10 3.5 17 15.5 3 15.5" />
        </svg>
      );
    case "brush":
      return (
        <svg {...base}>
          <path d="M4 15c2-4 4 1 6-3s4-6 6-4" />
        </svg>
      );
    case "arrow":
      return (
        <svg {...base}>
          <line x1="4" y1="16" x2="16" y2="4" />
          <polyline points="10.5 4 16 4 16 9.5" />
        </svg>
      );
    case "text":
      return (
        <svg {...base}>
          <path d="M4 5.5V4h12v1.5" />
          <line x1="10" y1="4" x2="10" y2="16" />
          <line x1="7.5" y1="16" x2="12.5" y2="16" />
        </svg>
      );
    case "callout":
      return (
        <svg {...base}>
          <path d="M3.5 4.5h13v8.5H9l-3.5 3v-3h-2z" />
        </svg>
      );
    case "price_label":
      return (
        <svg {...base}>
          <path d="M3.5 10l3.5-4h9.5v8H7z" />
          <circle cx="8" cy="10" r="1" fill="currentColor" />
        </svg>
      );
    default:
      return (
        <svg {...base}>
          <circle cx="10" cy="10" r="3" />
        </svg>
      );
  }
}

function computePopoverStyle(
  anchor: HTMLElement | null,
  dock: DrawingToolbarDock,
  popoverWidth: number,
  popoverMaxHeight: number
): CSSProperties {
  if (!anchor) return { position: "fixed", left: 8, top: 80, zIndex: 9999 };
  const rect = anchor.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 8;
  const effW = Math.min(popoverWidth, vw - gap * 2);

  if (dock === "left") {
    const left = Math.max(gap, Math.min(vw - effW - gap, rect.right + gap));
    const top = Math.max(
      gap,
      Math.min(vh - Math.min(popoverMaxHeight, 360) - gap, rect.top)
    );
    return { position: "fixed", left, top, zIndex: 9999 };
  }
  if (dock === "right") {
    const right = Math.max(gap, vw - rect.left + gap);
    const top = Math.max(
      gap,
      Math.min(vh - Math.min(popoverMaxHeight, 360) - gap, rect.top)
    );
    return { position: "fixed", right, top, zIndex: 9999 };
  }
  if (dock === "top") {
    const left = Math.max(gap, Math.min(vw - effW - gap, rect.left));
    const top = Math.min(vh - 120, rect.bottom + gap);
    return { position: "fixed", left, top, zIndex: 9999 };
  }
  // bottom
  const left = Math.max(gap, Math.min(vw - effW - gap, rect.left));
  const bottom = Math.max(gap, vh - rect.top + gap);
  return { position: "fixed", left, bottom, zIndex: 9999 };
}

function detectDockZone(clientX: number, clientY: number): DrawingToolbarDock {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (clientX < Math.max(150, vw * 0.18)) return "left";
  if (clientX > Math.min(vw - 150, vw * 0.82)) return "right";
  if (clientY < vh * 0.42) return "top";
  return "bottom";
}

export interface ChartDrawingToolbarProps {
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  magnetMode: boolean;
  onToggleMagnet: () => void;
  drawingsLocked: boolean;
  onToggleLock: () => void;
  drawingsHidden: boolean;
  onToggleHidden: () => void;
  onClearAll: () => void;
  onHidePanel: () => void;
  autoFibActive: boolean;
  onToggleAutoFib: () => void;
  drawingCount: number;
  dock: DrawingToolbarDock;
  onChangeDock: (dock: DrawingToolbarDock) => void;
  inMainSidebar?: boolean;
  onBackToSidebar?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}

export const ChartDrawingToolbar = memo(function ChartDrawingToolbar({
  activeTool,
  onSelectTool,
  magnetMode,
  onToggleMagnet,
  drawingsLocked,
  onToggleLock,
  drawingsHidden,
  onToggleHidden,
  onClearAll,
  onHidePanel,
  autoFibActive,
  onToggleAutoFib,
  drawingCount,
  dock,
  onChangeDock,
  inMainSidebar = false,
  onBackToSidebar,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
}: ChartDrawingToolbarProps) {
  const [openMenu, setOpenMenu] = useState<{
    id: string;
    style: CSSProperties;
  } | null>(null);
  const [slotLastTool, setSlotLastTool] = useState<Record<string, DrawingTool>>({
    lines: "trendline",
    fibonacci: "fibonacci",
    patterns: "elliott_impulse",
    positions: "long_position",
    shapes: "rectangle",
    notes: "text",
  });
  const [dragState, setDragState] = useState<{
    x: number;
    y: number;
    targetDock: DrawingToolbarDock;
  } | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1280,
    h: typeof window !== "undefined" ? window.innerHeight : 800,
  }));

  const containerRef = useRef<HTMLElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const openAnchorRef = useRef<HTMLElement | null>(null);

  const isHorizontal = dock === "top" || dock === "bottom";
  const isFloatingBottom = dock === "bottom";

  // Auto-adjust button & icon size to fit current screen width/height without overflow
  const undoRedoCount = (onUndo ? 1 : 0) + (onRedo ? 1 : 0);
  const estimatedSlots = isHorizontal
    ? TOOLBAR_SLOTS.length + 5 + undoRedoCount + 1 + 1.5
    : TOOLBAR_SLOTS.length +
      (inMainSidebar ? 1 : 0) +
      5 +
      undoRedoCount +
      (inMainSidebar ? 0 : 1) +
      1.5;
  const btnPx = isHorizontal
    ? Math.max(30, Math.min(44, Math.floor((viewport.w - 64) / estimatedSlots)))
    : Math.max(30, Math.min(44, Math.floor((viewport.h - 104) / estimatedSlots)));
  const iconPx = Math.max(15, Math.min(22, Math.round(btnPx * 0.52)));
  const btnSizeStyle: CSSProperties = { width: btnPx, height: btnPx };

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    const onScrollOrResize = () => {
      setOpenMenu(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, []);

  // Drag-and-drop toolbar docking listeners
  const startToolbarDrag = useCallback(
    (e: ReactMouseEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      setOpenMenu(null);

      let latestDock = detectDockZone(e.clientX, e.clientY);
      setDragState({ x: e.clientX, y: e.clientY, targetDock: latestDock });

      const onMove = (ev: MouseEvent) => {
        latestDock = detectDockZone(ev.clientX, ev.clientY);
        setDragState({ x: ev.clientX, y: ev.clientY, targetDock: latestDock });
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        setDragState(null);
        onChangeDock(latestDock);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [onChangeDock]
  );

  const startToolbarTouchDrag = useCallback(
    (e: ReactTouchEvent<HTMLButtonElement>) => {
      if (e.touches.length !== 1) return;
      e.stopPropagation();
      setOpenMenu(null);

      const t0 = e.touches[0];
      let latestDock = detectDockZone(t0.clientX, t0.clientY);
      setDragState({ x: t0.clientX, y: t0.clientY, targetDock: latestDock });

      const onMove = (ev: TouchEvent) => {
        if (ev.touches.length !== 1) return;
        ev.preventDefault();
        const t = ev.touches[0];
        latestDock = detectDockZone(t.clientX, t.clientY);
        setDragState({ x: t.clientX, y: t.clientY, targetDock: latestDock });
      };

      const onEnd = () => {
        window.removeEventListener("touchmove", onMove);
        window.removeEventListener("touchend", onEnd);
        setDragState(null);
        onChangeDock(latestDock);
      };

      window.addEventListener("touchmove", onMove, { passive: false });
      window.addEventListener("touchend", onEnd);
    },
    [onChangeDock]
  );

  const openMenuId = openMenu?.id ?? null;

  // Re-measure flyout anchor after layout shifts (e.g. DrawingStyleBar mounting on mobile)
  useEffect(() => {
    if (!openMenuId || !openAnchorRef.current) return;
    let rafId = 0;
    rafId = requestAnimationFrame(() => {
      if (!openAnchorRef.current) return;
      const nextStyle = computePopoverStyle(
        openAnchorRef.current,
        dock,
        264,
        420
      );
      setOpenMenu((prev) =>
        prev && prev.id === openMenuId ? { id: prev.id, style: nextStyle } : prev
      );
    });
    return () => cancelAnimationFrame(rafId);
  }, [openMenuId, activeTool, dock]);

  const togglePopover = useCallback(
    (id: string, anchor: HTMLElement | null, width = 264, maxH = 420) => {
      setOpenMenu((prev) => {
        if (prev?.id === id) {
          openAnchorRef.current = null;
          return null;
        }
        openAnchorRef.current = anchor;
        return { id, style: computePopoverStyle(anchor, dock, width, maxH) };
      });
    },
    [dock]
  );

  const handleChooseFromSlot = (slotId: string, tool: DrawingTool) => {
    setSlotLastTool((prev) => ({ ...prev, [slotId]: tool }));
    onSelectTool(tool);
    setOpenMenu(null);
  };

  const openSlot = openMenu
    ? TOOLBAR_SLOTS.find((s) => s.id === openMenu.id) ?? null
    : null;

  const wrapperClass = isFloatingBottom
    ? "no-scrollbar fixed bottom-3 left-1/2 z-[60] flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-nowrap items-center justify-start gap-1 overflow-x-auto rounded-2xl border border-subtle/90 bg-rail/95 px-2.5 py-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.55)] backdrop-blur-md select-none"
    : isHorizontal
      ? "no-scrollbar relative z-30 flex w-full flex-nowrap items-center justify-start gap-1 overflow-x-auto rounded-xl border border-subtle bg-surface px-2 py-1.5 shadow-sm select-none"
      : inMainSidebar
        ? "relative z-30 flex w-full flex-col items-center justify-start gap-1 select-none"
        : "relative z-30 flex w-14 shrink-0 flex-col items-center justify-start gap-1 rounded-xl border border-subtle bg-surface py-1.5 shadow-sm select-none";

  const groupClass = isHorizontal
    ? "flex flex-nowrap items-center gap-1"
    : "flex flex-col items-center gap-1";

  const dividerClass = isHorizontal
    ? "mx-1 h-7 w-px shrink-0 bg-subtle/70"
    : "my-1 h-px w-8 shrink-0 bg-subtle/70";

  const iconBtnBase =
    "relative flex shrink-0 items-center justify-center rounded-xl transition";

  const toolbarElement = (
    <aside
      ref={containerRef}
      aria-label="Chart drawing tools"
      className={wrapperClass}
    >
      <div className={groupClass}>
        {/* Single Back to Main Sidebar button (distinct App Grid icon) when replacing main sidebar */}
        {inMainSidebar && onBackToSidebar && (
          <>
            <button
              type="button"
              style={btnSizeStyle}
              title="Back to Main Sidebar"
              aria-label="Back to Main Sidebar"
              onClick={() => {
                setOpenMenu(null);
                onBackToSidebar();
              }}
              className={`${iconBtnBase} border border-subtle/80 bg-surface-muted/80 text-ink hover:border-brand/60 hover:bg-brand/15 hover:text-brand-text`}
            >
              <svg
                width={iconPx}
                height={iconPx}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
                <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
                <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
                <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
              </svg>
            </button>
            <div className={dividerClass} />
          </>
        )}

        {/* 6-dot Drag Handle to move toolbar to Left / Top / Right / Bottom */}
        <button
          type="button"
          onMouseDown={startToolbarDrag}
          onTouchStart={startToolbarTouchDrag}
          title="Drag to move toolbar (Left, Top, Right, Bottom)"
          aria-label="Drag to move toolbar"
          className={`flex shrink-0 touch-none items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-muted hover:text-ink cursor-grab active:cursor-grabbing ${
            isHorizontal ? "h-8 w-5" : "h-5 w-9"
          }`}
        >
          <svg
            width={isHorizontal ? "12" : "18"}
            height={isHorizontal ? "18" : "12"}
            viewBox={isHorizontal ? "0 0 12 18" : "0 0 18 12"}
            fill="currentColor"
          >
            {isHorizontal ? (
              <>
                <circle cx="3.5" cy="3.5" r="1.4" />
                <circle cx="8.5" cy="3.5" r="1.4" />
                <circle cx="3.5" cy="9" r="1.4" />
                <circle cx="8.5" cy="9" r="1.4" />
                <circle cx="3.5" cy="14.5" r="1.4" />
                <circle cx="8.5" cy="14.5" r="1.4" />
              </>
            ) : (
              <>
                <circle cx="3.5" cy="3.5" r="1.4" />
                <circle cx="9" cy="3.5" r="1.4" />
                <circle cx="14.5" cy="3.5" r="1.4" />
                <circle cx="3.5" cy="8.5" r="1.4" />
                <circle cx="9" cy="8.5" r="1.4" />
                <circle cx="14.5" cy="8.5" r="1.4" />
              </>
            )}
          </svg>
        </button>

        {TOOLBAR_SLOTS.map((slot) => {
          const isSlotActive = slot.tools.includes(activeTool);
          const hasFlyout = slot.tools.length > 1 || slot.includeAutoFibShortcut;
          const isOpen = openMenu?.id === slot.id;
          const primaryTool = slotLastTool[slot.id] ?? slot.tools[0];

          return (
            <button
              key={slot.id}
              type="button"
              style={btnSizeStyle}
              title={`${slot.label}${hasFlyout ? " (click to open tools)" : ""}`}
              aria-label={slot.label}
              aria-expanded={hasFlyout ? isOpen : undefined}
              onClick={(e) => {
                if (slot.tools.length === 1) {
                  onSelectTool(slot.tools[0]);
                  setOpenMenu(null);
                } else if (isSlotActive) {
                  togglePopover(slot.id, e.currentTarget);
                } else {
                  onSelectTool(primaryTool);
                  togglePopover(slot.id, e.currentTarget);
                }
              }}
              className={`${iconBtnBase} ${
                isSlotActive || isOpen
                  ? "bg-brand/15 text-brand-text ring-1 ring-brand/45"
                  : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
              }`}
            >
              <SlotIcon slotId={slot.id} size={iconPx} />
              {hasFlyout && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 right-1 h-0 w-0 border-b-[4px] border-l-[4px] border-b-current border-l-transparent opacity-65"
                />
              )}
              {isFloatingBottom && isSlotActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-brand"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className={dividerClass} />

      {/* Utility Controls (Magnet, Lock, Hide Drawings, Eraser, Clear, and Hide Panel only when NOT in main sidebar) */}
      <div
        className={
          isHorizontal
            ? "flex flex-nowrap items-center gap-1"
            : "flex flex-col items-center gap-1"
        }
      >
        <button
          type="button"
          style={btnSizeStyle}
          title={
            magnetMode ? "Magnet Mode: ON (Snap to OHLC)" : "Magnet Mode: OFF"
          }
          aria-label="Toggle Magnet Mode"
          onClick={onToggleMagnet}
          className={`${iconBtnBase} ${
            magnetMode
              ? "bg-brand/15 text-brand-text ring-1 ring-brand/45"
              : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
          }`}
        >
          <svg
            width={iconPx}
            height={iconPx}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15" />
          </svg>
        </button>

        <button
          type="button"
          style={btnSizeStyle}
          title={drawingsLocked ? "Unlock All Drawings" : "Lock All Drawings"}
          aria-label="Toggle Lock All Drawings"
          onClick={onToggleLock}
          className={`${iconBtnBase} ${
            drawingsLocked
              ? "bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/40"
              : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
          }`}
        >
          <svg
            width={iconPx}
            height={iconPx}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="5" y="11" width="14" height="10" rx="2" />
            {drawingsLocked ? (
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            ) : (
              <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
            )}
          </svg>
        </button>

        <button
          type="button"
          style={btnSizeStyle}
          title={drawingsHidden ? "Show All Drawings" : "Hide All Drawings"}
          aria-label="Toggle Hide All Drawings"
          onClick={onToggleHidden}
          className={`${iconBtnBase} ${
            drawingsHidden
              ? "bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/40"
              : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
          }`}
        >
          <svg
            width={iconPx}
            height={iconPx}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
            <circle cx="12" cy="12" r="3" />
            {drawingsHidden && <line x1="3" y1="3" x2="21" y2="21" />}
          </svg>
        </button>

        <button
          type="button"
          style={btnSizeStyle}
          title="Eraser (Click a drawing to delete)"
          aria-label="Eraser Tool"
          onClick={() =>
            onSelectTool(activeTool === "eraser" ? "cursor" : "eraser")
          }
          className={`${iconBtnBase} ${
            activeTool === "eraser"
              ? "bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/45"
              : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
          }`}
        >
          <svg
            width={iconPx}
            height={iconPx}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
            <path d="M22 21H7" />
          </svg>
        </button>

        {onUndo && (
          <button
            type="button"
            style={btnSizeStyle}
            title="Undo (Ctrl+Z)"
            aria-label="Undo drawing"
            disabled={!canUndo}
            onClick={onUndo}
            className={`${iconBtnBase} text-ink-secondary hover:bg-surface-muted hover:text-ink disabled:opacity-35`}
          >
            <svg
              width={iconPx}
              height={iconPx}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
            </svg>
          </button>
        )}

        {onRedo && (
          <button
            type="button"
            style={btnSizeStyle}
            title="Redo (Ctrl+Y)"
            aria-label="Redo drawing"
            disabled={!canRedo}
            onClick={onRedo}
            className={`${iconBtnBase} text-ink-secondary hover:bg-surface-muted hover:text-ink disabled:opacity-35`}
          >
            <svg
              width={iconPx}
              height={iconPx}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 14 5-5-5-5" />
              <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
            </svg>
          </button>
        )}

        <button
          type="button"
          style={btnSizeStyle}
          title={`Remove all drawings (${drawingCount})`}
          aria-label="Remove all drawings"
          disabled={drawingCount === 0}
          onClick={onClearAll}
          className={`${iconBtnBase} text-ink-secondary hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-35`}
        >
          <svg
            width={iconPx}
            height={iconPx}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 6h18" />
            <path d="M8 6V4h8v2" />
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
          </svg>
        </button>

        {/* Only show Hide Panel button when NOT in main sidebar (avoids duplicate back button) */}
        {!inMainSidebar && (
          <button
            type="button"
            style={btnSizeStyle}
            title="Hide Drawing Tool Panel"
            aria-label="Hide Drawing Tool Panel"
            onClick={() => {
              setOpenMenu(null);
              onHidePanel();
            }}
            className={`${iconBtnBase} border border-subtle/60 text-ink-muted hover:border-brand/50 hover:text-ink`}
          >
            <svg
              width={Math.max(14, iconPx - 2)}
              height={Math.max(14, iconPx - 2)}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {dock === "right" ? (
                <>
                  <path d="m13 17 5-5-5-5" />
                  <path d="m6 17 5-5-5-5" />
                </>
              ) : dock === "top" ? (
                <>
                  <path d="m17 11-5-5-5 5" />
                  <path d="m17 18-5-5-5 5" />
                </>
              ) : (
                <>
                  <path d="m7 6 5 5 5-5" />
                  <path d="m7 13 5 5 5-5" />
                </>
              )}
            </svg>
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <>
      {isFloatingBottom && typeof document !== "undefined"
        ? createPortal(toolbarElement, document.body)
        : toolbarElement}

      {/* Portal-rendered Sub-Tool Flyout (always above chart window & sticky rail) */}
      {openSlot &&
        openMenu &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            style={openMenu.style}
            className="w-64 max-w-[calc(100vw-16px)] max-h-[72vh] overflow-y-auto rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl"
          >
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              {openSlot.label}
            </div>
            <div className="space-y-0.5">
              {openSlot.tools.map((toolId) => {
                const meta = getDrawingToolMeta(toolId);
                const selected = activeTool === toolId;
                return (
                  <button
                    key={toolId}
                    type="button"
                    onClick={() => handleChooseFromSlot(openSlot.id, toolId)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      selected
                        ? "bg-brand/15 font-semibold text-brand-text"
                        : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <ToolItemIcon tool={toolId} />
                      <span className="truncate">{meta.label}</span>
                    </span>
                    {selected && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                    )}
                  </button>
                );
              })}
              {openSlot.includeAutoFibShortcut && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleAutoFib();
                    setOpenMenu(null);
                  }}
                  className={`mt-1 flex w-full items-center justify-between gap-2 border-t border-subtle/70 px-2.5 pt-2 pb-1.5 text-left text-xs transition ${
                    autoFibActive
                      ? "font-semibold text-emerald-400"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <ToolItemIcon tool="auto_fib" />
                    <span className="truncate">Auto Fibonacci Retracement</span>
                  </span>
                  <span className="font-mono text-[10px]">
                    {autoFibActive ? "ON" : "OFF"}
                  </span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Drag & Drop Dock Zone Overlay */}
      {dragState &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="pointer-events-none fixed inset-0 z-[9998]">
            {/* Left drop zone */}
            <div
              className={`fixed bottom-4 left-2 top-16 w-20 rounded-2xl border-2 border-dashed transition-all ${
                dragState.targetDock === "left"
                  ? "border-brand bg-brand/25 shadow-lg shadow-brand/20"
                  : "border-subtle/70 bg-surface/20"
              }`}
            >
              <span className="flex h-full items-center justify-center text-[10px] font-bold uppercase tracking-wider text-ink [writing-mode:vertical-rl]">
                Left Sidebar
              </span>
            </div>

            {/* Right drop zone */}
            <div
              className={`fixed bottom-4 right-2 top-16 w-20 rounded-2xl border-2 border-dashed transition-all ${
                dragState.targetDock === "right"
                  ? "border-brand bg-brand/25 shadow-lg shadow-brand/20"
                  : "border-subtle/70 bg-surface/20"
              }`}
            >
              <span className="flex h-full items-center justify-center text-[10px] font-bold uppercase tracking-wider text-ink [writing-mode:vertical-rl]">
                Right Rail
              </span>
            </div>

            {/* Top drop zone */}
            <div
              className={`fixed left-28 right-28 top-16 h-16 rounded-2xl border-2 border-dashed transition-all ${
                dragState.targetDock === "top"
                  ? "border-brand bg-brand/25 shadow-lg shadow-brand/20"
                  : "border-subtle/70 bg-surface/20"
              }`}
            >
              <span className="flex h-full items-center justify-center text-xs font-bold uppercase tracking-wider text-ink">
                Top Bar
              </span>
            </div>

            {/* Bottom drop zone */}
            <div
              className={`fixed bottom-4 left-28 right-28 h-16 rounded-2xl border-2 border-dashed transition-all ${
                dragState.targetDock === "bottom"
                  ? "border-brand bg-brand/25 shadow-lg shadow-brand/20"
                  : "border-subtle/70 bg-surface/20"
              }`}
            >
              <span className="flex h-full items-center justify-center text-xs font-bold uppercase tracking-wider text-ink">
                Bottom Bar
              </span>
            </div>

            {/* Floating badge following cursor */}
            <div
              style={{
                left: Math.min(window.innerWidth - 170, dragState.x + 14),
                top: Math.max(12, dragState.y - 16),
              }}
              className="fixed rounded-lg border border-brand bg-surface px-3 py-1.5 text-xs font-bold text-brand-text shadow-2xl"
            >
              Dock: {DOCK_LABELS[dragState.targetDock]}
            </div>
          </div>,
          document.body
        )}
    </>
  );
});
