import { useEffect, useState } from "react";

import {
  DEFAULT_CHART_APPEARANCE,
  DEFAULT_DRAWING_STYLE,
  DEFAULT_INDICATOR_SETTINGS,
  DRAWING_COLOR_PRESETS,
  type ChartAppearance,
  type DrawingLineStyle,
  type DrawingStyle,
  type IndicatorSettings,
} from "./chartConstants";

export type SettingsSection =
  | "indicators"
  | "drawing"
  | "symbol"
  | "canvas"
  | "heights";

interface ChartSettingsModalProps {
  open: boolean;
  initialTab?: SettingsSection;
  focusIndicator?: string | null;
  indicatorSettings: IndicatorSettings;
  drawingStyle: DrawingStyle;
  appearance: ChartAppearance;
  mainHeight: number;
  onChangeIndicatorSettings: (next: IndicatorSettings) => void;
  onChangeDrawingStyle: (next: DrawingStyle) => void;
  onChangeAppearance: (next: ChartAppearance) => void;
  onChangeMainHeight: (height: number) => void;
  onFitHeights: () => void;
  onResetHeights: () => void;
  onClose: () => void;
}

const SIDEBAR_SECTIONS: Array<{ id: SettingsSection; label: string }> = [
  { id: "indicators", label: "Indicators (Inputs & Style)" },
  { id: "drawing", label: "Drawing Defaults" },
  { id: "symbol", label: "Symbol & Candles" },
  { id: "canvas", label: "Scales & Canvas" },
  { id: "heights", label: "Frame Heights" },
];

export function ChartSettingsModal({
  open,
  initialTab = "indicators",
  focusIndicator = null,
  indicatorSettings,
  drawingStyle,
  appearance,
  mainHeight,
  onChangeIndicatorSettings,
  onChangeDrawingStyle,
  onChangeAppearance,
  onChangeMainHeight,
  onFitHeights,
  onResetHeights,
  onClose,
}: ChartSettingsModalProps) {
  const [section, setSection] = useState<SettingsSection>(initialTab);

  useEffect(() => {
    if (open) setSection(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const updateInd = <K extends keyof IndicatorSettings>(
    key: K,
    val: IndicatorSettings[K]
  ) => {
    onChangeIndicatorSettings({ ...indicatorSettings, [key]: val });
  };

  const highlightCard = (id: string) =>
    focusIndicator === id
      ? "border-brand ring-1 ring-brand bg-brand/5"
      : "border-subtle bg-surface-muted/40";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-[82vh] max-h-[680px] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
          <h2 className="text-sm font-bold text-ink">Chart Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            ✕
          </button>
        </div>

        {/* TradingView Left-Sidebar + Right-Content Layout */}
        <div className="flex flex-1 flex-col overflow-hidden sm:flex-row">
          <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-subtle bg-surface-muted/30 p-2 sm:w-52 sm:flex-col sm:border-b-0 sm:border-r">
            {SIDEBAR_SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSection(s.id)}
                className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                  section === s.id
                    ? "bg-brand/15 text-brand-text"
                    : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                }`}
              >
                {s.label}
              </button>
            ))}
          </nav>

          <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
            {section === "indicators" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">
                    Indicator Inputs &amp; Style
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeIndicatorSettings({
                        ...DEFAULT_INDICATOR_SETTINGS,
                      })
                    }
                    className="rounded-md border border-subtle px-2.5 py-1 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                  >
                    Reset Defaults
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {/* EMA */}
                  <div className={`rounded-xl border p-3 ${highlightCard("ema")}`}>
                    <div className="mb-2 font-semibold text-ink">
                      EMA (Fast / Slow)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Fast Length
                        <input
                          type="number"
                          min={2}
                          max={200}
                          value={indicatorSettings.emaFast}
                          onChange={(e) =>
                            updateInd("emaFast", Math.max(2, Number(e.target.value) || 20))
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Slow Length
                        <input
                          type="number"
                          min={2}
                          max={500}
                          value={indicatorSettings.emaSlow}
                          onChange={(e) =>
                            updateInd("emaSlow", Math.max(2, Number(e.target.value) || 50))
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex items-center justify-between text-ink-muted">
                        Fast Color
                        <input
                          type="color"
                          value={indicatorSettings.emaFastColor}
                          onChange={(e) => updateInd("emaFastColor", e.target.value)}
                          className="h-6 w-8 cursor-pointer rounded border border-subtle bg-transparent"
                        />
                      </label>
                      <label className="flex items-center justify-between text-ink-muted">
                        Slow Color
                        <input
                          type="color"
                          value={indicatorSettings.emaSlowColor}
                          onChange={(e) => updateInd("emaSlowColor", e.target.value)}
                          className="h-6 w-8 cursor-pointer rounded border border-subtle bg-transparent"
                        />
                      </label>
                    </div>
                  </div>

                  {/* SMA */}
                  <div className={`rounded-xl border p-3 ${highlightCard("sma")}`}>
                    <div className="mb-2 font-semibold text-ink">SMA</div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Length
                        <input
                          type="number"
                          min={2}
                          max={500}
                          value={indicatorSettings.smaPeriod}
                          onChange={(e) =>
                            updateInd("smaPeriod", Math.max(2, Number(e.target.value) || 200))
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Color
                        <input
                          type="color"
                          value={indicatorSettings.smaColor}
                          onChange={(e) => updateInd("smaColor", e.target.value)}
                          className="h-7 w-10 cursor-pointer rounded border border-subtle bg-transparent"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Bollinger Bands */}
                  <div className={`rounded-xl border p-3 ${highlightCard("bb")}`}>
                    <div className="mb-2 font-semibold text-ink">
                      Bollinger Bands
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Length
                        <input
                          type="number"
                          min={5}
                          max={200}
                          value={indicatorSettings.bbPeriod}
                          onChange={(e) =>
                            updateInd("bbPeriod", Math.max(5, Number(e.target.value) || 20))
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-ink-muted">
                        StdDev
                        <input
                          type="number"
                          step={0.5}
                          min={0.5}
                          max={5}
                          value={indicatorSettings.bbMult}
                          onChange={(e) =>
                            updateInd("bbMult", Math.max(0.5, Number(e.target.value) || 2))
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Color
                        <input
                          type="color"
                          value={indicatorSettings.bbColor}
                          onChange={(e) => updateInd("bbColor", e.target.value)}
                          className="h-7 w-10 cursor-pointer rounded border border-subtle bg-transparent"
                        />
                      </label>
                    </div>
                  </div>

                  {/* RSI */}
                  <div className={`rounded-xl border p-3 ${highlightCard("rsi")}`}>
                    <div className="mb-2 font-semibold text-ink">RSI</div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Length
                        <input
                          type="number"
                          min={2}
                          max={100}
                          value={indicatorSettings.rsiPeriod}
                          onChange={(e) =>
                            updateInd("rsiPeriod", Math.max(2, Number(e.target.value) || 14))
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Color
                        <input
                          type="color"
                          value={indicatorSettings.rsiColor}
                          onChange={(e) => updateInd("rsiColor", e.target.value)}
                          className="h-7 w-10 cursor-pointer rounded border border-subtle bg-transparent"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Upper Band
                        <input
                          type="number"
                          min={50}
                          max={95}
                          value={indicatorSettings.rsiOverbought}
                          onChange={(e) =>
                            updateInd("rsiOverbought", Number(e.target.value) || 70)
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Lower Band
                        <input
                          type="number"
                          min={5}
                          max={50}
                          value={indicatorSettings.rsiOversold}
                          onChange={(e) =>
                            updateInd("rsiOversold", Number(e.target.value) || 30)
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                    </div>
                  </div>

                  {/* MACD */}
                  <div className={`rounded-xl border p-3 ${highlightCard("macd")}`}>
                    <div className="mb-2 font-semibold text-ink">MACD</div>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Fast
                        <input
                          type="number"
                          min={2}
                          max={100}
                          value={indicatorSettings.macdFast}
                          onChange={(e) =>
                            updateInd("macdFast", Math.max(2, Number(e.target.value) || 12))
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Slow
                        <input
                          type="number"
                          min={3}
                          max={200}
                          value={indicatorSettings.macdSlow}
                          onChange={(e) =>
                            updateInd("macdSlow", Math.max(3, Number(e.target.value) || 26))
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-ink-muted">
                        Signal
                        <input
                          type="number"
                          min={2}
                          max={50}
                          value={indicatorSettings.macdSignal}
                          onChange={(e) =>
                            updateInd("macdSignal", Math.max(2, Number(e.target.value) || 9))
                          }
                          className="rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                    </div>
                    <div className="mt-2 flex items-center gap-4">
                      <label className="flex items-center gap-2 text-ink-muted">
                        MACD
                        <input
                          type="color"
                          value={indicatorSettings.macdColor}
                          onChange={(e) => updateInd("macdColor", e.target.value)}
                          className="h-6 w-8 cursor-pointer rounded border border-subtle bg-transparent"
                        />
                      </label>
                      <label className="flex items-center gap-2 text-ink-muted">
                        Signal
                        <input
                          type="color"
                          value={indicatorSettings.macdSignalColor}
                          onChange={(e) =>
                            updateInd("macdSignalColor", e.target.value)
                          }
                          className="h-6 w-8 cursor-pointer rounded border border-subtle bg-transparent"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Additional Indicators */}
                  <div className="rounded-xl border border-subtle bg-surface-muted/40 p-3">
                    <div className="mb-2 font-semibold text-ink">
                      Stoch, ATR, CCI &amp; VWAP
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex items-center justify-between text-ink-muted">
                        Stoch
                        <input
                          type="number"
                          min={2}
                          max={100}
                          value={indicatorSettings.stochPeriod}
                          onChange={(e) =>
                            updateInd("stochPeriod", Number(e.target.value) || 14)
                          }
                          className="w-16 rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex items-center justify-between text-ink-muted">
                        ATR
                        <input
                          type="number"
                          min={2}
                          max={100}
                          value={indicatorSettings.atrPeriod}
                          onChange={(e) =>
                            updateInd("atrPeriod", Number(e.target.value) || 14)
                          }
                          className="w-16 rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex items-center justify-between text-ink-muted">
                        CCI
                        <input
                          type="number"
                          min={2}
                          max={100}
                          value={indicatorSettings.cciPeriod}
                          onChange={(e) =>
                            updateInd("cciPeriod", Number(e.target.value) || 20)
                          }
                          className="w-16 rounded border border-subtle bg-surface px-2 py-1 text-ink"
                        />
                      </label>
                      <label className="flex items-center justify-between text-ink-muted">
                        VWAP
                        <input
                          type="color"
                          value={indicatorSettings.vwapColor}
                          onChange={(e) => updateInd("vwapColor", e.target.value)}
                          className="h-6 w-8 cursor-pointer rounded border border-subtle bg-transparent"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {section === "drawing" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">
                    Default New Drawing Style
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeDrawingStyle({ ...DEFAULT_DRAWING_STYLE })
                    }
                    className="rounded-md border border-subtle px-2.5 py-1 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                  >
                    Reset Defaults
                  </button>
                </div>

                <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/40 p-4">
                  <div>
                    <div className="mb-1.5 font-semibold text-ink">Stroke Color</div>
                    <div className="flex flex-wrap items-center gap-2">
                      {DRAWING_COLOR_PRESETS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() =>
                            onChangeDrawingStyle({ ...drawingStyle, color: c })
                          }
                          style={{ backgroundColor: c }}
                          className={`h-6 w-6 rounded-full border-2 transition ${
                            drawingStyle.color === c
                              ? "scale-110 border-white ring-2 ring-brand"
                              : "border-transparent"
                          }`}
                        />
                      ))}
                      <input
                        type="color"
                        value={drawingStyle.color}
                        onChange={(e) =>
                          onChangeDrawingStyle({
                            ...drawingStyle,
                            color: e.target.value,
                          })
                        }
                        className="h-7 w-10 cursor-pointer rounded border border-subtle bg-transparent"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="mb-1 font-semibold text-ink">Thickness</div>
                      <div className="flex gap-1">
                        {[1, 2, 3, 4].map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() =>
                              onChangeDrawingStyle({
                                ...drawingStyle,
                                lineWidth: w,
                              })
                            }
                            className={`rounded-md border px-2.5 py-1 font-semibold ${
                              drawingStyle.lineWidth === w
                                ? "border-brand bg-brand/15 text-brand-text"
                                : "border-subtle text-ink-secondary"
                            }`}
                          >
                            {w}px
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 font-semibold text-ink">Line Style</div>
                      <div className="flex gap-1">
                        {(["solid", "dashed", "dotted"] as DrawingLineStyle[]).map(
                          (st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() =>
                                onChangeDrawingStyle({
                                  ...drawingStyle,
                                  lineStyle: st,
                                })
                              }
                              className={`rounded-md border px-2 py-1 capitalize ${
                                drawingStyle.lineStyle === st
                                  ? "border-brand bg-brand/15 text-brand-text"
                                  : "border-subtle text-ink-secondary"
                              }`}
                            >
                              {st}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 font-semibold text-ink">
                      Fill Opacity ({Math.round(drawingStyle.fillOpacity * 100)}%)
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.5}
                      step={0.02}
                      value={drawingStyle.fillOpacity}
                      onChange={(e) =>
                        onChangeDrawingStyle({
                          ...drawingStyle,
                          fillOpacity: Number(e.target.value),
                        })
                      }
                      className="w-full accent-brand"
                    />
                  </div>
                </div>
              </div>
            )}

            {section === "symbol" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">
                    Candle &amp; Bar Colors
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeAppearance({ ...DEFAULT_CHART_APPEARANCE })
                    }
                    className="rounded-md border border-subtle px-2.5 py-1 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                  >
                    Reset Defaults
                  </button>
                </div>

                <div className="grid gap-3 rounded-xl border border-subtle bg-surface-muted/40 p-4 sm:grid-cols-2">
                  <label className="flex items-center justify-between font-medium text-ink">
                    Bullish (Up) Body &amp; Wick
                    <input
                      type="color"
                      value={appearance.upColor}
                      onChange={(e) =>
                        onChangeAppearance({
                          ...appearance,
                          upColor: e.target.value,
                        })
                      }
                      className="h-7 w-10 cursor-pointer rounded border border-subtle bg-transparent"
                    />
                  </label>

                  <label className="flex items-center justify-between font-medium text-ink">
                    Bearish (Down) Body &amp; Wick
                    <input
                      type="color"
                      value={appearance.downColor}
                      onChange={(e) =>
                        onChangeAppearance({
                          ...appearance,
                          downColor: e.target.value,
                        })
                      }
                      className="h-7 w-10 cursor-pointer rounded border border-subtle bg-transparent"
                    />
                  </label>
                </div>
              </div>
            )}

            {section === "canvas" && (
              <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/40 p-4">
                <label className="flex items-center justify-between font-medium text-ink">
                  Show Vertical &amp; Horizontal Grid Lines
                  <input
                    type="checkbox"
                    checked={appearance.showGrid}
                    onChange={(e) =>
                      onChangeAppearance({
                        ...appearance,
                        showGrid: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-brand"
                  />
                </label>

                <label className="flex items-center justify-between font-medium text-ink">
                  Crosshair Magnet (Snap to Candle OHLC)
                  <input
                    type="checkbox"
                    checked={appearance.crosshairMagnet}
                    onChange={(e) =>
                      onChangeAppearance({
                        ...appearance,
                        crosshairMagnet: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-brand"
                  />
                </label>

                <div className="flex items-center justify-between font-medium text-ink">
                  <span>Price Scale Position</span>
                  <div className="flex gap-1">
                    {(["left", "right"] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() =>
                          onChangeAppearance({
                            ...appearance,
                            priceScalePosition: side,
                          })
                        }
                        className={`rounded-md border px-3 py-1 capitalize ${
                          appearance.priceScalePosition === side
                            ? "border-brand bg-brand/15 text-brand-text"
                            : "border-subtle text-ink-secondary"
                        }`}
                      >
                        {side}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {section === "heights" && (
              <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/40 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">
                    Main Chart Height: {mainHeight}px
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={onFitHeights}
                      className="rounded-md border border-brand/50 bg-brand/15 px-2.5 py-1 text-[11px] font-semibold text-brand-text"
                    >
                      Fit to Screen
                    </button>
                    <button
                      type="button"
                      onClick={onResetHeights}
                      className="rounded-md border border-subtle px-2.5 py-1 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                    >
                      Reset Heights
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={240}
                  max={1050}
                  step={10}
                  value={mainHeight}
                  onChange={(e) => onChangeMainHeight(Number(e.target.value))}
                  className="w-full accent-brand"
                />
                <p className="text-[11px] text-ink-muted">
                  You can also drag the grip divider under any pane or click the
                  − / + buttons on each chart frame.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-subtle px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-brand px-4 py-1.5 text-xs font-semibold text-canvas hover:opacity-95"
          >
            Ok
          </button>
        </div>
      </div>
    </div>
  );
}
