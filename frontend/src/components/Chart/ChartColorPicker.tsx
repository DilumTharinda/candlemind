import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { ChartLineStyleKey } from "./chartConstants";
import { parseColorToRgba, rgbaToCss } from "./chartColorUtils";

const CUSTOM_COLORS_KEY = "candlemind_custom_colors";

// 10×7 TradingView-style palette: row 1 grayscale, row 2 vivid, rows 3–7 tint → shade
const PALETTE_ROWS: string[][] = [
  [
    "#ffffff", "#d1d4dc", "#b2b5be", "#9598a1", "#787b86",
    "#5d606b", "#434651", "#2a2e39", "#131722", "#000000",
  ],
  [
    "#f23645", "#ff9800", "#ffeb3b", "#4caf50", "#089981",
    "#00bcd4", "#2962ff", "#673ab7", "#9c27b0", "#e91e63",
  ],
  [
    "#fccbcd", "#ffe0b2", "#fff9c4", "#c8e6c9", "#ace5dc",
    "#b2ebf2", "#bbd9fb", "#d1c4e9", "#e1bee7", "#f8bbd0",
  ],
  [
    "#faa1a4", "#ffcc80", "#fff59d", "#a5d6a7", "#70ccbd",
    "#80deea", "#90bff9", "#b39ddb", "#ce93d8", "#f48fb1",
  ],
  [
    "#f77c80", "#ffb74d", "#fff176", "#81c784", "#42bda8",
    "#4dd0e1", "#5b9cf6", "#9575cd", "#ba68c8", "#f06292",
  ],
  [
    "#f7525f", "#ffa726", "#ffee58", "#66bb6a", "#22ab94",
    "#26c6da", "#3179f5", "#7e57c2", "#ab47bc", "#ec407a",
  ],
  [
    "#b22833", "#f57c00", "#fbc02d", "#388e3c", "#06806b",
    "#0097a7", "#1848cc", "#512da8", "#7b1fa2", "#c2185b",
  ],
  [
    "#801922", "#e65100", "#f57f17", "#1b5e20", "#056656",
    "#006064", "#0c3299", "#311b92", "#4a148c", "#880e4f",
  ],
];

const CHECKERBOARD_BG =
  "repeating-conic-gradient(#525866 0% 25%, #2b303a 0% 50%) 50% / 8px 8px";

function readCustomColors(): string[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_COLORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((c): c is string => typeof c === "string").slice(0, 16)
      : [];
  } catch {
    return [];
  }
}

function saveCustomColors(colors: string[]) {
  try {
    window.localStorage.setItem(
      CUSTOM_COLORS_KEY,
      JSON.stringify(colors.slice(0, 16))
    );
  } catch {
    // ignore storage errors
  }
}

function LinePreviewSvg({
  style,
  color,
  width = 24,
}: {
  style: ChartLineStyleKey;
  color: string;
  width?: number;
}) {
  const dash =
    style === "dashed" ? "4 3" : style === "dotted" ? "1.5 2.5" : undefined;
  return (
    <svg width={width} height={10} viewBox={`0 0 ${width} 10`} className="shrink-0">
      <line
        x1={1}
        y1={5}
        x2={width - 1}
        y2={5}
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeDasharray={dash}
      />
    </svg>
  );
}

interface ChartColorPickerProps {
  value: string;
  fallback?: string;
  onChange: (nextColor: string) => void;
  title?: string;
  lineStyle?: ChartLineStyleKey;
  onChangeLineStyle?: (nextStyle: ChartLineStyleKey) => void;
  size?: "sm" | "md";
}

export function ChartColorPicker({
  value,
  fallback = "#64748b",
  onChange,
  title,
  lineStyle,
  onChangeLineStyle,
  size = "md",
}: ChartColorPickerProps) {
  const [open, setOpen] = useState(false);
  const [customColors, setCustomColors] = useState<string[]>(() =>
    readCustomColors()
  );
  const [pos, setPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const nativeColorRef = useRef<HTMLInputElement | null>(null);

  const parsed = parseColorToRgba(value, fallback);
  const displayCss =
    value && value.trim().length > 0 ? value : fallback;
  const hasLineStyle =
    lineStyle !== undefined && typeof onChangeLineStyle === "function";

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popW = 248;
    const popH = hasLineStyle ? 344 : 292;
    let left = rect.left;
    if (left + popW > window.innerWidth - 12) {
      left = Math.max(12, rect.right - popW);
    }
    if (left < 12) left = 12;

    let top = rect.bottom + 6;
    if (top + popH > window.innerHeight - 12) {
      top = Math.max(12, rect.top - popH - 6);
    }
    setPos({ top, left });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hasLineStyle]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onScrollOrResize = () => updatePosition();

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const selectHex = (hex: string) => {
    onChange(rgbaToCss(hex, parsed.opacityPct));
  };

  const handleOpacityChange = (nextPct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
    onChange(rgbaToCss(parsed.hex, clamped));
  };

  const handleAddCustomColor = (hex: string) => {
    const normalized = parseColorToRgba(hex).hex;
    setCustomColors((prev) => {
      const deduped = [
        normalized,
        ...prev.filter((c) => c.toLowerCase() !== normalized.toLowerCase()),
      ].slice(0, 16);
      saveCustomColors(deduped);
      return deduped;
    });
    selectHex(normalized);
  };

  const swatchBoxCls = size === "sm" ? "h-4 w-5" : "h-5 w-6";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        title={title || "Select color & opacity"}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 rounded-md border bg-surface px-1 py-1 transition ${
          open
            ? "border-brand ring-1 ring-brand/50"
            : "border-subtle hover:border-ink-muted"
        }`}
      >
        <span
          className={`relative block ${swatchBoxCls} overflow-hidden rounded-[3px] border border-white/10`}
          style={{ background: CHECKERBOARD_BG }}
        >
          <span
            className="absolute inset-0 block"
            style={{ backgroundColor: displayCss }}
          />
        </span>
        {hasLineStyle && lineStyle && (
          <span className="border-l border-subtle/80 pl-1.5 pr-1">
            <LinePreviewSvg style={lineStyle} color="currentColor" width={22} />
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: pos.top, left: pos.left, width: 248 }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[90] rounded-xl border border-subtle bg-surface p-3 shadow-2xl"
          >
            {/* 10×8 TradingView Palette Grid */}
            <div className="space-y-1">
              {PALETTE_ROWS.map((row, rowIdx) => (
                <div key={rowIdx} className="grid grid-cols-10 gap-1">
                  {row.map((hex) => {
                    const isSelected =
                      parsed.hex.toLowerCase() === hex.toLowerCase();
                    return (
                      <button
                        key={hex}
                        type="button"
                        title={hex.toUpperCase()}
                        onClick={() => selectHex(hex)}
                        style={{ backgroundColor: hex }}
                        className={`h-[18px] w-[18px] rounded-[3px] border transition hover:scale-110 ${
                          isSelected
                            ? "border-white ring-1 ring-brand"
                            : "border-white/10"
                        }`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Custom Colors + Native Picker Trigger */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-subtle/70 pt-2">
              {customColors.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex.toUpperCase()}
                  onClick={() => selectHex(hex)}
                  style={{ backgroundColor: hex }}
                  className={`h-[18px] w-[18px] rounded-[3px] border transition hover:scale-110 ${
                    parsed.hex.toLowerCase() === hex.toLowerCase()
                      ? "border-white ring-1 ring-brand"
                      : "border-white/15"
                  }`}
                />
              ))}
              <button
                type="button"
                title="Add custom color"
                onClick={() => nativeColorRef.current?.click()}
                className="flex h-[20px] w-[20px] items-center justify-center rounded-[4px] border border-subtle bg-surface-muted/70 text-xs font-semibold text-ink-secondary transition hover:border-brand/60 hover:text-ink"
              >
                +
              </button>
              <input
                ref={nativeColorRef}
                type="color"
                value={parsed.hex}
                onChange={(e) => handleAddCustomColor(e.target.value)}
                className="sr-only"
                tabIndex={-1}
              />
            </div>

            {/* Opacity Slider + Numeric Input */}
            <div className="mt-2.5 space-y-1.5 border-t border-subtle/70 pt-2">
              <div className="text-[11px] font-medium text-ink-muted">
                Opacity
              </div>
              <div className="flex items-center gap-2">
                <div
                  className="relative flex h-4 flex-1 items-center overflow-hidden rounded-full border border-subtle"
                  style={{ background: CHECKERBOARD_BG }}
                >
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: `linear-gradient(to right, rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, 0), rgb(${parsed.r}, ${parsed.g}, ${parsed.b}))`,
                    }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={parsed.opacityPct}
                    onChange={(e) => handleOpacityChange(Number(e.target.value))}
                    className="relative z-10 h-4 w-full cursor-pointer appearance-none bg-transparent accent-white"
                  />
                </div>
                <div className="flex h-6 w-14 items-center rounded-md border border-subtle bg-canvas px-1.5">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={parsed.opacityPct}
                    onChange={(e) =>
                      handleOpacityChange(Number(e.target.value) || 0)
                    }
                    className="w-full bg-transparent text-right font-mono text-[11px] text-ink focus:outline-none"
                  />
                  <span className="ml-0.5 text-[10px] text-ink-muted">%</span>
                </div>
              </div>
            </div>

            {/* Optional Line Style Segmented Control */}
            {hasLineStyle && lineStyle && onChangeLineStyle && (
              <div className="mt-2.5 space-y-1.5 border-t border-subtle/70 pt-2">
                <div className="text-[11px] font-medium text-ink-muted">
                  Line style
                </div>
                <div className="grid grid-cols-3 overflow-hidden rounded-lg border border-subtle bg-surface-muted/40">
                  {(["solid", "dashed", "dotted"] as ChartLineStyleKey[]).map(
                    (st, idx) => {
                      const active = lineStyle === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          title={st.charAt(0).toUpperCase() + st.slice(1)}
                          onClick={() => onChangeLineStyle(st)}
                          className={`flex h-7 items-center justify-center transition ${
                            idx > 0 ? "border-l border-subtle" : ""
                          } ${
                            active
                              ? "bg-ink text-canvas"
                              : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                          }`}
                        >
                          <LinePreviewSvg
                            style={st}
                            color="currentColor"
                            width={30}
                          />
                        </button>
                      );
                    }
                  )}
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
