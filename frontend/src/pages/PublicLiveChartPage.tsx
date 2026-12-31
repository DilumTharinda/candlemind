import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { CandleMindLogo } from "../components/CandleMindLogo";
import {
  ALL_TIMEFRAMES,
  DEFAULT_DRAWING_STYLE,
  DEFAULT_INDICATOR_SETTINGS,
  mergeChartAppearance,
  type ChartAppearance,
} from "../components/Chart/chartConstants";
import type {
  OhlcvCandle,
  OscillatorIndicatorId,
  OverlayIndicatorId,
} from "../components/Chart/indicators";
import { ChartCanvasSkeleton } from "../components/LoadingSkeletons";
import { useAuth } from "../context/AuthContext";
import {
  fetchMarketCandles,
  fetchMarketSymbols,
  type MarketCategory,
  type MarketSymbolInfo,
} from "../lib/api";
import {
  subscribeToLiveCandles,
  type LiveCandleTick,
  type WsConnectionStatus,
} from "../lib/exchangeWs";
import { TradingChart } from "./chart/TradingChart/TradingChart";

const SymbolSearchModal = lazy(() =>
  import("../components/Chart/SymbolSearchModal").then((m) => ({
    default: m.SymbolSearchModal,
  }))
);
const ChartSettingsModal = lazy(() =>
  import("../components/Chart/ChartSettingsModal").then((m) => ({
    default: m.ChartSettingsModal,
  }))
);

const PUBLIC_APPEARANCE_KEY = "candlemind_public_chart_appearance";

const NOOP = () => {};

export function PublicLiveChartPage() {
  const { user, isLoading: authLoading } = useAuth();
  const chartStageRef = useRef<HTMLElement | null>(null);
  const [market, setMarket] = useState<MarketCategory>("spot");
  const [symbol, setSymbol] = useState("BTC/USDT");
  const [exchange, setExchange] = useState<string | undefined>(undefined);
  const [timeframe, setTimeframe] = useState("15m");
  const [searchOpen, setSearchOpen] = useState(false);
  const [symbolList, setSymbolList] = useState<MarketSymbolInfo[]>([]);
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [latestTick, setLatestTick] = useState<LiveCandleTick | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>("connecting");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeOverlays, setActiveOverlays] = useState<OverlayIndicatorId[]>([
    "ema",
  ]);
  const [activeOscillators, setActiveOscillators] = useState<
    OscillatorIndicatorId[]
  >([]);
  const [mainHeight, setMainHeight] = useState(540);
  const [reloadKey, setReloadKey] = useState(0);
  const [subHeights, setSubHeights] = useState<Record<string, number>>({
    rsi: 115,
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appearance, setAppearance] = useState<ChartAppearance>(() => {
    try {
      const raw = window.localStorage.getItem(PUBLIC_APPEARANCE_KEY);
      if (raw) {
        return mergeChartAppearance(JSON.parse(raw) as Partial<ChartAppearance>);
      }
    } catch {
      // ignore storage errors
    }
    return mergeChartAppearance(null);
  });

  const handleAppearanceChange = (next: ChartAppearance) => {
    setAppearance(next);
    try {
      window.localStorage.setItem(PUBLIC_APPEARANCE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    const el = chartStageRef.current;
    if (!el) return;

    const recalcHeight = () => {
      const stageHeight = el.clientHeight;
      if (stageHeight <= 0) return;
      const oscTotal = activeOscillators.reduce(
        (sum, id) => sum + (subHeights[id] ?? 115) + 10,
        0
      );
      const availableMain = Math.max(260, Math.floor(stageHeight - oscTotal - 14));
      setMainHeight((prev) =>
        Math.abs(prev - availableMain) > 2 ? availableMain : prev
      );
    };

    recalcHeight();
    const observer = new ResizeObserver(recalcHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeOscillators, subHeights]);

  // Fetch full multi-exchange public catalog once
  useEffect(() => {
    let cancelled = false;
    fetchMarketSymbols("all")
      .then((res) => {
        if (!cancelled) setSymbolList(res.symbols ?? []);
      })
      .catch(() => {
        if (!cancelled) setSymbolList([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Keyboard shortcut (Ctrl/Cmd+K) to open symbol search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setLatestTick(null);

    const desiredLimit =
      timeframe === "1d" || timeframe === "3d"
        ? 5000
        : timeframe === "1w" ||
            timeframe === "1M" ||
            timeframe === "3M" ||
            timeframe === "6M" ||
            timeframe === "12M"
          ? 2000
          : 500;
    fetchMarketCandles(symbol, timeframe, desiredLimit, market, undefined, exchange)
      .then((res) => {
        if (cancelled) return;
        const mapped: OhlcvCandle[] = (res.candles ?? [])
          .map((c) => ({
            time: Number(c.time),
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close),
            volume: Number(c.volume),
          }))
          .filter(
            (c) =>
              Number.isFinite(c.time) &&
              Number.isFinite(c.open) &&
              Number.isFinite(c.high) &&
              Number.isFinite(c.low) &&
              Number.isFinite(c.close)
          );
        setCandles(mapped);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load live market candles."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const unsub = subscribeToLiveCandles(
      symbol,
      timeframe,
      market,
      (tick) => {
        if (!cancelled) setLatestTick(tick);
      },
      (status) => {
        if (!cancelled) setWsStatus(status);
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [symbol, timeframe, market, exchange, reloadKey]);

  const lastPrice =
    latestTick?.close ??
    (candles.length > 0 ? candles[candles.length - 1].close : null);

  function toggleOverlay(id: OverlayIndicatorId) {
    setActiveOverlays((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleOscillator(id: OscillatorIndicatorId) {
    setActiveOscillators((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function handleSelectSymbol(
    nextSymbol: string,
    nextMarket: MarketCategory,
    nextExchange?: string
  ) {
    setSymbol(nextSymbol);
    setMarket(nextMarket);
    setExchange(nextExchange);
    setSearchOpen(false);
  }

  return (
    <div className="flex h-[100dvh] min-h-[100dvh] w-full flex-col overflow-hidden bg-canvas text-ink">
      {/* Top Navbar */}
      <header className="z-30 h-14 w-full shrink-0 border-b border-subtle bg-rail/90 backdrop-blur-md">
        <div className="flex h-full w-full items-center justify-between gap-2 px-3 sm:px-5">
          <Link to="/" className="shrink-0">
            <CandleMindLogo />
          </Link>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface/80 px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/60 hover:text-brand-text sm:px-3.5 sm:py-2"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-brand-text"
              >
                <path d="m3 10 9-7 9 7" />
                <path d="M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10" />
                <path d="M9 21v-6h6v6" />
              </svg>
              <span>Home</span>
            </Link>
            {!authLoading && user ? (
              <Link
                to="/chart"
                className="cm-gold-btn rounded-lg px-3 py-1.5 text-xs font-bold sm:px-3.5 sm:py-2"
              >
                Full Chart Studio
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="hidden rounded-lg border border-subtle bg-surface/80 px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/60 hover:text-brand-text sm:inline-flex sm:px-3.5 sm:py-2"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="cm-gold-btn rounded-lg px-3 py-1.5 text-xs font-bold sm:px-3.5 sm:py-2"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Full-Width Compact Controls Bar */}
      <section className="z-20 w-full shrink-0 border-b border-subtle bg-surface/90 px-3 py-2 backdrop-blur-sm sm:px-5">
        <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
          {/* Left: Unified Multi-Exchange Symbol Search Trigger + Live Price */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-subtle bg-canvas px-3 py-1.5 text-left transition hover:border-brand/60 sm:flex-none sm:min-w-[270px]"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0 text-ink-muted"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  wsStatus === "connected"
                    ? "bg-emerald-500 dark:bg-emerald-400"
                    : "bg-amber-500"
                }`}
              />
              <span className="truncate font-mono text-xs font-bold text-ink">
                {symbol}
              </span>
              <span className="shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-ink-secondary">
                {market}
                {exchange ? ` · ${exchange}` : ""}
              </span>
              <span className="ml-auto hidden rounded border border-subtle bg-surface-muted/60 px-1.5 py-0.5 font-mono text-[9px] text-ink-muted sm:inline">
                Ctrl+K
              </span>
            </button>

            {lastPrice !== null && (
              <div className="inline-flex shrink-0 items-center rounded-xl border border-subtle bg-surface-muted/40 px-2.5 py-1.5 font-mono text-xs font-bold text-brand-text">
                ${lastPrice.toLocaleString(undefined, { maximumFractionDigits: 6 })}
              </div>
            )}
          </div>

          {/* Right: All Supported Timeframes + Optional Indicators */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-subtle bg-surface-muted/40 p-1">
              {ALL_TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`shrink-0 rounded-lg px-2 py-1 font-mono text-[11px] font-semibold transition ${
                    timeframe === tf
                      ? "bg-brand text-brand-fg"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <div className="flex shrink-0 items-center gap-1 overflow-x-auto">
              {(
                [
                  { id: "ema", label: "EMA" },
                  { id: "vwap", label: "VWAP" },
                  { id: "bb", label: "BB" },
                ] as Array<{ id: OverlayIndicatorId; label: string }>
              ).map((ind) => (
                <button
                  key={ind.id}
                  type="button"
                  onClick={() => toggleOverlay(ind.id)}
                  className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                    activeOverlays.includes(ind.id)
                      ? "border-brand/60 bg-brand/15 text-brand-text"
                      : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                  }`}
                >
                  {ind.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => toggleOscillator("rsi")}
                className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                  activeOscillators.includes("rsi")
                    ? "border-brand/60 bg-brand/15 text-brand-text"
                    : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                }`}
              >
                RSI
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                title="Chart settings"
                aria-label="Chart settings"
                className="shrink-0 rounded-lg border border-subtle bg-surface-muted/30 px-2 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/60 hover:text-ink"
              >
                ⚙
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Full-Screen Live Chart Stage (No Drawing Tools) */}
      <main
        ref={chartStageRef}
        className="relative min-h-0 w-full flex-1 overflow-hidden bg-surface p-1.5 sm:p-2"
      >
        {loading ? (
          <ChartCanvasSkeleton
            height={mainHeight}
            symbol={symbol}
            market={market}
            timeframe={timeframe}
          />
        ) : error ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/5 px-4 text-center">
            <p className="text-sm font-semibold text-rose-500">{error}</p>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand/60"
            >
              Retry
            </button>
          </div>
        ) : (
          <TradingChart
            symbol={symbol}
            timeframe={timeframe}
            market={market}
            candles={candles}
            latestTick={latestTick}
            chartType="candles"
            scaleMode="normal"
            autoScale={true}
            resetSignal={0}
            activeOverlays={activeOverlays}
            activeOscillators={activeOscillators}
            indicatorSettings={DEFAULT_INDICATOR_SETTINGS}
            appearance={appearance}
            activeTool="cursor"
            defaultDrawingStyle={DEFAULT_DRAWING_STYLE}
            magnetMode={false}
            drawings={[]}
            hideDrawings={true}
            lockDrawings={true}
            selectedDrawingId={null}
            mainHeight={mainHeight}
            subHeights={subHeights}
            onMainHeightChange={setMainHeight}
            onSubHeightChange={(oscId, h) =>
              setSubHeights((prev) => ({ ...prev, [oscId]: h }))
            }
            onSelectDrawing={NOOP}
            onAddDrawing={NOOP}
            onDeleteDrawing={NOOP}
            onToolComplete={NOOP}
            onRemoveOverlay={toggleOverlay}
            onRemoveOscillator={toggleOscillator}
          />
        )}
      </main>

      {/* Slim Bottom Bar */}
      <footer className="shrink-0 border-t border-subtle bg-rail/90 px-3 py-1.5 text-center text-[11px] text-ink-muted">
        <Link
          to="/signup"
          className="font-semibold text-brand-text underline decoration-brand/40 underline-offset-4 hover:text-brand"
        >
          Sign in for 30 drawing tools, Vector Engine, and Watcher
        </Link>
      </footer>

      {searchOpen && (
        <Suspense fallback={null}>
          <SymbolSearchModal
            open={searchOpen}
            symbols={symbolList}
            activeSymbol={symbol}
            activeMarket={market}
            activeExchange={exchange}
            onSelect={handleSelectSymbol}
            onClose={() => setSearchOpen(false)}
          />
        </Suspense>
      )}
      {settingsOpen && (
        <Suspense fallback={null}>
          <ChartSettingsModal
            open={settingsOpen}
            initialTab="symbol"
            publicViewOnly
            indicatorSettings={DEFAULT_INDICATOR_SETTINGS}
            drawingStyle={DEFAULT_DRAWING_STYLE}
            appearance={appearance}
            mainHeight={mainHeight}
            onChangeIndicatorSettings={NOOP}
            onChangeDrawingStyle={NOOP}
            onChangeAppearance={handleAppearanceChange}
            onChangeMainHeight={setMainHeight}
            onFitHeights={NOOP}
            onResetHeights={NOOP}
            onClose={() => setSettingsOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
