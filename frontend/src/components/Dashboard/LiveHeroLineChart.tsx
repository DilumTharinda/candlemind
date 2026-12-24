import {
  AreaSeries,
  ColorType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { useTheme } from "../../context/ThemeContext";
import {
  fetchMarketCandles,
  type DashboardAssetItemDto,
} from "../../lib/api";
import { subscribeToLiveCandles } from "../../lib/exchangeWs";

const HERO_TIMEFRAMES = ["15m", "1h", "4h", "1d"] as const;

function fmtHeroPrice(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1000) {
    return n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (Math.abs(n) >= 1) return n.toFixed(2);
  return n.toFixed(4);
}

interface CategoryLiveSectionProps {
  title: string;
  badge: string;
  items: DashboardAssetItemDto[];
  loadingItems?: boolean;
  showChart?: boolean;
}

export function LiveHeroLineChart({
  title,
  badge,
  items,
  loadingItems = false,
  showChart = true,
}: CategoryLiveSectionProps) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area"> | null>(null);

  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [timeframe, setTimeframe] = useState<string>("1h");
  const [chartLoading, setChartLoading] = useState(false);
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [changePct, setChangePct] = useState<number | null>(null);

  const selectedAsset =
    items.find((i) => i.symbol === selectedSymbol) ?? items[0] ?? null;

  const isUp = (changePct ?? selectedAsset?.change_24h_percent ?? 0) >= 0;

  // Create/resize lightweight-charts AreaSeries instance
  useEffect(() => {
    if (!showChart) return;
    const el = containerRef.current;
    if (!el) return;

    const isDark = theme !== "light";
    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight || 270,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: isDark ? "#94a3b8" : "#475569",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: {
          color: isDark ? "rgba(148,163,184,0.08)" : "rgba(15,23,42,0.06)",
        },
        horzLines: {
          color: isDark ? "rgba(148,163,184,0.08)" : "rgba(15,23,42,0.06)",
        },
      },
      rightPriceScale: {
        borderVisible: false,
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: { mouseWheel: false, pressedMouseMove: true },
      handleScale: { mouseWheel: false, pinch: true },
    });

    const accent = isUp ? "#10b981" : "#f43f5e";
    const areaSeries = chart.addSeries(AreaSeries, {
      lineColor: accent,
      topColor: isUp ? "rgba(16,185,129,0.28)" : "rgba(244,63,94,0.28)",
      bottomColor: isUp ? "rgba(16,185,129,0.01)" : "rgba(244,63,94,0.01)",
      lineWidth: 2,
      crosshairMarkerRadius: 4,
    });

    chartRef.current = chart;
    seriesRef.current = areaSeries;

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        chart.applyOptions({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [theme, isUp, showChart]);

  // Load candles for the selected category asset + subscribe to live crypto ticks
  useEffect(() => {
    if (!showChart || !selectedAsset) return;
    let cancelled = false;
    setChartLoading(true);
    setLivePrice(selectedAsset.price);
    setChangePct(selectedAsset.change_24h_percent);

    fetchMarketCandles(selectedAsset.symbol, timeframe, 100, selectedAsset.market)
      .then((res) => {
        if (cancelled || !seriesRef.current) return;
        const pts = res.candles
          .map((c) => ({
            time: c.time as UTCTimestamp,
            value: Number(c.close),
          }))
          .filter((p) => Number.isFinite(p.value));

        if (pts.length > 0) {
          seriesRef.current.setData(pts);
          chartRef.current?.timeScale().fitContent();
          const last = pts[pts.length - 1].value;
          const first = pts[0].value;
          setLivePrice(last);
          if (selectedAsset.change_24h_percent === null && first > 0) {
            setChangePct(Number((((last - first) / first) * 100).toFixed(2)));
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setChartLoading(false);
      });

    let unsub: (() => void) | null = null;
    if (
      selectedAsset.market === "spot" ||
      selectedAsset.market === "futures" ||
      selectedAsset.market === "margin"
    ) {
      unsub = subscribeToLiveCandles(
        selectedAsset.symbol,
        timeframe,
        selectedAsset.market,
        (tick) => {
          if (cancelled || !seriesRef.current) return;
          const close = Number(tick.close);
          if (!Number.isFinite(close)) return;
          setLivePrice(close);
          seriesRef.current.update({
            time: tick.time as UTCTimestamp,
            value: close,
          });
        },
        () => {}
      );
    }

    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
  }, [selectedAsset, timeframe, showChart]);

  const displayPrice = livePrice ?? selectedAsset?.price ?? null;
  const displayPct = changePct ?? selectedAsset?.change_24h_percent ?? null;
  const chartSlug = selectedAsset
    ? encodeURIComponent(selectedAsset.symbol.replace("/", "-"))
    : "BTC-USDT";
  const chartMarket = selectedAsset?.market ?? "spot";

  return (
    <section className="w-full overflow-hidden rounded-2xl border border-subtle bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
      {/* Category Header + Controls */}
      <div className="flex flex-col gap-3 border-b border-subtle px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
          <h2 className="text-sm font-bold text-ink sm:text-base">{title}</h2>
          <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
            {badge}
          </span>
          {selectedAsset && (
            <span className="hidden items-center gap-2 border-l border-subtle pl-2.5 font-mono text-xs sm:inline-flex">
              <strong className="text-ink">{selectedAsset.symbol}</strong>
              <span className="text-ink-secondary">
                ${fmtHeroPrice(displayPrice)}
              </span>
              {displayPct !== null && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                    displayPct >= 0
                      ? "bg-emerald-500/15 text-emerald-500"
                      : "bg-rose-500/15 text-rose-500"
                  }`}
                >
                  {displayPct >= 0 ? "+" : ""}
                  {displayPct.toFixed(2)}%
                </span>
              )}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          {showChart && (
            <div className="flex items-center gap-1 rounded-lg border border-subtle bg-surface-muted/40 p-0.5">
              {HERO_TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition ${
                    timeframe === tf
                      ? "bg-brand/20 text-brand-text"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <Link
              to={`/chart/${chartSlug}?market=${encodeURIComponent(chartMarket)}&tf=${encodeURIComponent(timeframe)}`}
              className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1.5 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink"
            >
              Full Chart →
            </Link>
            <Link
              to={`/chart/${chartSlug}?market=${encodeURIComponent(chartMarket)}&tf=${encodeURIComponent(timeframe)}&ai=1`}
              className="rounded-lg bg-brand px-2.5 py-1.5 text-[11px] font-bold text-brand-fg transition hover:bg-brand-hover"
            >
              ✦ AI Mode
            </Link>
          </div>
        </div>
      </div>

      {/* Category Asset Selector Cards (Full-Width Horizontal Grid) */}
      <div className="border-b border-subtle/70 bg-surface-muted/15 px-3 py-2.5 sm:px-5">
        {loadingItems && items.length === 0 ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="screener-shimmer h-14 rounded-xl" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {items.map((item) => {
              const active = selectedAsset?.symbol === item.symbol;
              const up = (item.change_24h_percent ?? 0) >= 0;
              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(item.symbol)}
                  className={`flex flex-col justify-between rounded-xl border px-3 py-2 text-left transition ${
                    active
                      ? "border-brand bg-brand/12 ring-1 ring-brand/35"
                      : "border-subtle/80 bg-surface hover:border-brand/40 hover:bg-surface-muted/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-mono text-xs font-bold text-ink">
                      {item.symbol}
                    </span>
                    {item.change_24h_percent !== null && (
                      <span
                        className={`shrink-0 font-mono text-[10px] font-bold ${
                          up ? "text-emerald-500" : "text-rose-500"
                        }`}
                      >
                        {up ? "+" : ""}
                        {item.change_24h_percent.toFixed(2)}%
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-1">
                    <span className="truncate text-[10px] text-ink-muted">
                      {item.name}
                    </span>
                    <span className="shrink-0 font-mono text-xs font-semibold text-ink">
                      ${fmtHeroPrice(item.price)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Width Interactive Live Area/Line Chart */}
      {showChart && (
        <div className="relative h-[220px] w-full px-2 py-2.5 sm:h-[270px] sm:px-3">
          {chartLoading && (
            <div className="pointer-events-none absolute inset-x-4 top-2 z-10">
              <div className="screener-scan-bar h-1 w-full rounded-full" />
            </div>
          )}
          <div ref={containerRef} className="h-full w-full" />
        </div>
      )}
    </section>
  );
}
