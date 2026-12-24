import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { AppShell } from "../components/AppShell";
import { ChartCanvasSkeleton } from "../components/LoadingSkeletons";
import {
  ChartTypeDropdown,
  DrawingToolsDropdown,
  IndicatorsDropdown,
  LayoutDropdown,
  TemplatesDropdown,
  TimeframesDropdown,
} from "../components/Chart/ChartMenus";
import {
  ChartSettingsModal,
  type SettingsSection,
} from "../components/Chart/ChartSettingsModal";
import {
  ChartContextMenu,
  type ChartContextMenuState,
  GoToDateModal,
  ObjectTreeDrawer,
  ShortcutsModal,
} from "../components/Chart/ChartToolsModals";
import type { ChartDrawing } from "../components/Chart/DrawingOverlay";
import { DrawingSettingsModal } from "../components/Chart/DrawingSettingsModal";
import { DrawingStyleBar } from "../components/Chart/DrawingStyleBar";
import { ChartMarketIntelDock } from "../components/Chart/ChartMarketIntelDock";
import { PredictionPanel } from "../components/Chart/PredictionPanel";
import { SignalsDrawer } from "../components/Chart/SignalsDrawer";
import { SymbolSearchModal } from "../components/Chart/SymbolSearchModal";
import {
  type CompareSeriesData,
  TradingChart,
} from "../components/Chart/TradingChart";
import {
  DEFAULT_CHART_APPEARANCE,
  DEFAULT_DRAWING_STYLE,
  DEFAULT_INDICATOR_SETTINGS,
  type ChartAppearance,
  type ChartLayoutMode,
  type ChartTemplate,
  type ChartType,
  type DrawingStyle,
  type DrawingTool,
  type IndicatorSettings,
  type PriceScaleModeKey,
  getDrawingToolMeta,
} from "../components/Chart/chartConstants";
import {
  OSCILLATOR_INDICATORS,
  OVERLAY_INDICATORS,
  type OhlcvCandle,
  type OscillatorIndicatorId,
  type OverlayIndicatorId,
} from "../components/Chart/indicators";
import { useAuth } from "../context/AuthContext";
import {
  type ChatMessageDto,
  type MarketCategory,
  type MarketSymbolInfo,
  type MtfAlignmentDto,
  type PredictionDto,
  type TechnicalSignalsDto,
  addWatchlistSymbol,
  analyzePrediction,
  clearSavedPredictionChat,
  createAlert,
  deleteUserPrediction,
  fetchMarketCandles,
  fetchMarketSignals,
  fetchMarketSymbols,
  fetchMtfAlignment,
  fetchPredictionChatHistory,
  fetchUserPredictions,
  fetchWatchlist,
  removeWatchlistSymbol,
  sendPredictionChat,
  sendSavedPredictionChat,
  updateUserPreferences,
} from "../lib/api";
import {
  buildCandleCacheKey,
  getCachedCandles,
  mergeCandles,
  saveCachedCandles,
} from "../lib/candleCache";
import {
  type LiveCandleTick,
  type WsConnectionStatus,
  subscribeToLiveCandles,
} from "../lib/exchangeWs";

const VALID_MARKETS = new Set<MarketCategory>([
  "spot",
  "futures",
  "margin",
  "stocks",
  "indices",
  "forex",
  "commodities",
  "etfs",
  "bonds",
]);

const DEFAULT_FAV_TIMEFRAMES = ["5m", "15m", "1h", "4h", "1d"];
const DEFAULT_FAV_TOOLS: DrawingTool[] = [
  "trendline",
  "horizontal",
  "fibonacci",
  "rectangle",
  "long_position",
];
const DEFAULT_FAV_OVERLAYS: OverlayIndicatorId[] = ["ema", "bb", "vpvr", "volume"];
const DEFAULT_FAV_OSCILLATORS: OscillatorIndicatorId[] = ["rsi", "macd"];

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function drawingsStorageKey(symbol: string, market: MarketCategory) {
  return `candlemind_drawings_${market}_${symbol}`;
}

function isCryptoMarket(market: MarketCategory): boolean {
  return market === "spot" || market === "futures" || market === "margin";
}

export function ChartPage() {
  const { symbol: symbolParam } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { accessToken, user, setUserProfile } = useAuth();
  const normalizeModel = (m?: string | null) =>
    m === "gemini-neon"
      ? "gemini-4-neon"
      : m === "gemini-carbon"
        ? "gemini-4-carbon"
        : m || "gemini-3.5-flash-lite";
  const [selectedAiModel, setSelectedAiModel] = useState<string>(() =>
    normalizeModel(user?.preferred_ai_model)
  );
  const [modelSaving, setModelSaving] = useState(false);

  useEffect(() => {
    if (user?.preferred_ai_model) {
      setSelectedAiModel(normalizeModel(user.preferred_ai_model));
    }
  }, [user?.preferred_ai_model]);

  async function handleSelectAiModel(modelId: string) {
    setSelectedAiModel(modelId);
    if (!accessToken) return;
    setModelSaving(true);
    try {
      const updated = await updateUserPreferences(accessToken, {
        preferred_ai_model: modelId,
      });
      setUserProfile(updated);
    } catch {
      // Keep local selection active for immediate requests even if profile save fails
    } finally {
      setModelSaving(false);
    }
  }

  const activeMarket: MarketCategory = useMemo(() => {
    const raw = (searchParams.get("market") ?? "spot").toLowerCase();
    return VALID_MARKETS.has(raw as MarketCategory)
      ? (raw as MarketCategory)
      : "spot";
  }, [searchParams]);

  const activeExchange = useMemo(() => {
    const ex = searchParams.get("exchange")?.trim().toLowerCase();
    return ex && ex !== "auto" ? ex : undefined;
  }, [searchParams]);

  const activeSymbol = useMemo(() => {
    if (!symbolParam) return "BTC/USDT";
    const decoded = decodeURIComponent(symbolParam).toUpperCase();
    if (isCryptoMarket(activeMarket) || activeMarket === "forex") {
      return decoded.replace("-", "/");
    }
    return decoded;
  }, [symbolParam, activeMarket]);

  const [searchModalMode, setSearchModalMode] = useState<
    null | "primary" | "compare" | "secondary"
  >(null);
  const [symbols, setSymbols] = useState<MarketSymbolInfo[]>([]);

  const [timeframe, setTimeframe] = useState(
    () => searchParams.get("tf") || "1h"
  );
  const [chartType, setChartType] = useState<ChartType>("candles");
  const [scaleMode, setScaleMode] = useState<PriceScaleModeKey>("normal");
  const [autoScale, setAutoScale] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Resizable frame heights (compact default on mobile, generous on desktop)
  const [mainHeight, setMainHeight] = useState<number>(() =>
    readStored(
      "candlemind_main_height",
      typeof window !== "undefined" && window.innerWidth < 640 ? 360 : 500
    )
  );
  const [subHeights, setSubHeights] = useState<Record<string, number>>(() =>
    readStored("candlemind_sub_heights", { rsi: 150, macd: 150 })
  );

  // Indicators (multi-overlay AND multi-oscillator)
  const [activeOverlays, setActiveOverlays] = useState<OverlayIndicatorId[]>([
    "ema",
    "volume",
  ]);
  const [activeOscillators, setActiveOscillators] = useState<
    OscillatorIndicatorId[]
  >(["rsi"]);

  // Customizable settings & appearance
  const [indicatorSettings, setIndicatorSettings] = useState<IndicatorSettings>(
    () => ({
      ...DEFAULT_INDICATOR_SETTINGS,
      ...readStored<Partial<IndicatorSettings>>(
        "candlemind_indicator_settings",
        {}
      ),
    })
  );
  const [defaultDrawingStyle, setDefaultDrawingStyle] = useState<DrawingStyle>(
    () => ({
      ...DEFAULT_DRAWING_STYLE,
      ...readStored<Partial<DrawingStyle>>("candlemind_drawing_style", {}),
    })
  );
  const [appearance, setAppearance] = useState<ChartAppearance>(() => ({
    ...DEFAULT_CHART_APPEARANCE,
    ...readStored<Partial<ChartAppearance>>("candlemind_chart_appearance", {}),
  }));
  const [templates, setTemplates] = useState<ChartTemplate[]>(() =>
    readStored("candlemind_chart_templates", [])
  );

  // Modals & Drawers
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] =
    useState<SettingsSection>("indicators");
  const [focusIndicator, setFocusIndicator] = useState<string | null>(null);
  const [editingDrawingId, setEditingDrawingId] = useState<string | null>(null);
  const [objectTreeOpen, setObjectTreeOpen] = useState(false);
  const [signalsOpen, setSignalsOpen] = useState(false);
  const [signalsData, setSignalsData] = useState<TechnicalSignalsDto | null>(null);
  const [mtfData, setMtfData] = useState<MtfAlignmentDto | null>(null);
  const [signalsLoading, setSignalsLoading] = useState(false);
  const [signalsError, setSignalsError] = useState<string | null>(null);
  const [showSmcOverlay, setShowSmcOverlay] = useState(false);

  // Phase 7/8: Chart Mode (Manual | AI Mode) + AI Prediction & Persistent AI Chat Panel
  const [chartMode, setChartMode] = useState<"manual" | "ai">(() =>
    searchParams.get("mode") === "ai" || searchParams.get("ai") === "1"
      ? "ai"
      : "manual"
  );
  const [aiPanelTab, setAiPanelTab] = useState<"prediction" | "chat">(
    "prediction"
  );
  const predictionOpen = chartMode === "ai";
  const [minRiskReward, setMinRiskReward] = useState(() => {
    const rrParam = Number(searchParams.get("rr"));
    if (Number.isFinite(rrParam) && rrParam >= 1 && rrParam <= 5) {
      return rrParam;
    }
    return user?.default_min_rr ?? 1.5;
  });
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [predictionError, setPredictionError] = useState<string | null>(null);
  const [activePrediction, setActivePrediction] =
    useState<PredictionDto | null>(null);
  const [predictionHistory, setPredictionHistory] = useState<PredictionDto[]>(
    []
  );
  const [showPredictionOverlay, setShowPredictionOverlay] = useState(true);
  const [chatMessages, setChatMessages] = useState<ChatMessageDto[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const manualIndicatorsRef = useRef<{
    overlays: OverlayIndicatorId[];
    oscillators: OscillatorIndicatorId[];
  } | null>(null);
  const prevSymbolRef = useRef(activeSymbol);
  const pendingHistoryPredictionRef = useRef<PredictionDto | null>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [goToDateOpen, setGoToDateOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [jumpToTime, setJumpToTime] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<ChartContextMenuState | null>(
    null
  );

  // Multi-Chart Layout, Compare, Bar Replay, Magnet Mode
  const [layoutMode, setLayoutMode] = useState<ChartLayoutMode>("single");
  const [secondarySymbol, setSecondarySymbol] = useState("ETH/USDT");
  const [secondaryMarket, setSecondaryMarket] =
    useState<MarketCategory>("spot");
  const [secondaryTimeframe, setSecondaryTimeframe] = useState("1h");
  const [secondaryCandles, setSecondaryCandles] = useState<OhlcvCandle[]>([]);

  const [compareData, setCompareData] = useState<CompareSeriesData | null>(null);
  const [magnetMode, setMagnetMode] = useState(false);

  // Bar Replay
  const [replayActive, setReplayActive] = useState(false);
  const [replayIndex, setReplayIndex] = useState(100);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 5>(1);

  // Primary market data + deep history scroll-back tracking
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  // Lightweight pub/sub ref for chart visible range so panning/zooming NEVER re-renders ChartPage
  const visibleRangeListenersRef = useRef<
    Set<(range: { from: number; to: number } | null) => void>
  >(new Set());
  const latestVisibleRangeRef = useRef<{ from: number; to: number } | null>(null);
  const handleChartVisibleRangeChange = useCallback(
    (range: { from: number; to: number } | null) => {
      latestVisibleRangeRef.current = range;
      for (const listener of visibleRangeListenersRef.current) {
        listener(range);
      }
    },
    []
  );
  const subscribeVisibleRange = useCallback(
    (listener: (range: { from: number; to: number } | null) => void) => {
      visibleRangeListenersRef.current.add(listener);
      if (latestVisibleRangeRef.current) {
        listener(latestVisibleRangeRef.current);
      }
      return () => {
        visibleRangeListenersRef.current.delete(listener);
      };
    },
    []
  );
  const [latestTick, setLatestTick] = useState<LiveCandleTick | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>("connecting");
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastHistoryFetchRef = useRef<number>(0);

  // Drawings with full Undo / Redo stack
  const [activeTool, setActiveTool] = useState<DrawingTool>("cursor");
  const [drawings, setDrawings] = useState<ChartDrawing[]>([]);
  const [undoStack, setUndoStack] = useState<ChartDrawing[][]>([]);
  const [redoStack, setRedoStack] = useState<ChartDrawing[][]>([]);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(
    null
  );
  const [hideDrawings, setHideDrawings] = useState(false);
  const [lockDrawings, setLockDrawings] = useState(false);
  const [pinnedSymbols, setPinnedSymbols] = useState<string[]>([]);

  // Starred Favorites
  const [favTimeframes, setFavTimeframes] = useState<string[]>(() =>
    readStored("candlemind_fav_timeframes", DEFAULT_FAV_TIMEFRAMES)
  );
  const [favTools, setFavTools] = useState<DrawingTool[]>(() =>
    readStored("candlemind_fav_tools", DEFAULT_FAV_TOOLS)
  );
  const [favOverlays, setFavOverlays] = useState<OverlayIndicatorId[]>(() =>
    readStored("candlemind_fav_indicators", DEFAULT_FAV_OVERLAYS)
  );
  const [favOscillators, setFavOscillators] = useState<OscillatorIndicatorId[]>(
    () => readStored("candlemind_fav_oscillators", DEFAULT_FAV_OSCILLATORS)
  );

  const chartWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const screenshotFnRef = useRef<(() => string | null) | null>(null);

  const handleMainHeightChange = useCallback((h: number) => {
    setMainHeight(h);
    writeStored("candlemind_main_height", h);
  }, []);

  const handleSubHeightChange = useCallback(
    (oscId: OscillatorIndicatorId, h: number) => {
      setSubHeights((prev) => {
        const next = { ...prev, [oscId]: h };
        writeStored("candlemind_sub_heights", next);
        return next;
      });
    },
    []
  );

  const computeAutoFitHeights = useCallback(
    (persist = true) => {
      const vh = window.innerHeight || 860;
      const measuredTop = workspaceRowRef.current?.getBoundingClientRect().top;
      const topOffset =
        measuredTop && measuredTop > 0 && measuredTop < vh * 0.5
          ? Math.round(measuredTop)
          : isFullscreen
            ? 68
            : 148;
      // Reserve bottom padding + footer line (~36px in fullscreen, ~40px normal)
      const bottomReserve = isFullscreen ? 36 : 40;
      const avail = Math.max(360, vh - topOffset - bottomReserve);
      const oscCount = activeOscillators.length;
      const mainChrome = 18;
      const subChrome = 50;

      if (oscCount === 0) {
        const nextMain = Math.max(320, Math.round(avail - mainChrome));
        setMainHeight(nextMain);
        if (persist) writeStored("candlemind_main_height", nextMain);
      } else {
        const usable = Math.max(300, avail - mainChrome - oscCount * subChrome);
        const subH = Math.max(
          110,
          Math.min(220, Math.floor((usable * 0.28) / oscCount))
        );
        const mainH = Math.max(260, Math.round(usable - subH * oscCount));
        setMainHeight(mainH);
        if (persist) writeStored("candlemind_main_height", mainH);
        setSubHeights((prev) => {
          const nextSubs: Record<string, number> = { ...prev };
          for (const osc of activeOscillators) nextSubs[osc] = subH;
          if (persist) writeStored("candlemind_sub_heights", nextSubs);
          return nextSubs;
        });
      }
    },
    [activeOscillators, isFullscreen]
  );

  const handleFitHeightsToScreen = useCallback(() => {
    computeAutoFitHeights(true);
  }, [computeAutoFitHeights]);

  const handleResetHeights = useCallback(() => {
    handleMainHeightChange(500);
    const resetSubs: Record<string, number> = {};
    for (const osc of OSCILLATOR_INDICATORS) resetSubs[osc.id] = 150;
    setSubHeights(resetSubs);
    writeStored("candlemind_sub_heights", resetSubs);
  }, [handleMainHeightChange]);

  const handleUpdateIndicatorSettings = (next: IndicatorSettings) => {
    setIndicatorSettings(next);
    writeStored("candlemind_indicator_settings", next);
  };

  const handleUpdateDefaultDrawingStyle = (next: DrawingStyle) => {
    setDefaultDrawingStyle(next);
    writeStored("candlemind_drawing_style", next);
  };

  const handleUpdateAppearance = (next: ChartAppearance) => {
    setAppearance(next);
    writeStored("candlemind_chart_appearance", next);
  };

  // Load backend Technical Signals & MTF Alignment when Signals Drawer is open
  const loadSignals = useCallback(() => {
    setSignalsLoading(true);
    setSignalsError(null);
    Promise.all([
      fetchMarketSignals(activeSymbol, timeframe, activeMarket, activeExchange),
      fetchMtfAlignment(activeSymbol, activeMarket, activeExchange),
    ])
      .then(([sig, mtf]) => {
        setSignalsData(sig);
        setMtfData(mtf);
      })
      .catch((err) => {
        setSignalsError(
          err instanceof Error ? err.message : "Failed to load signals."
        );
      })
      .finally(() => setSignalsLoading(false));
  }, [activeSymbol, timeframe, activeMarket, activeExchange]);

  useEffect(() => {
    if (signalsOpen || showSmcOverlay) {
      loadSignals();
    }
  }, [signalsOpen, showSmcOverlay, loadSignals]);

  // Load multi-market symbol catalog
  useEffect(() => {
    fetchMarketSymbols()
      .then((res) => setSymbols(res.symbols))
      .catch(() => {});
  }, []);

  // Load user's watchlist
  useEffect(() => {
    if (!accessToken) return;
    fetchWatchlist(accessToken)
      .then((res) => setPinnedSymbols(res.items.map((i) => i.symbol)))
      .catch(() => {});
  }, [accessToken]);

  // Load saved drawings for activeSymbol + activeMarket
  useEffect(() => {
    setDrawings(
      readStored<ChartDrawing[]>(
        drawingsStorageKey(activeSymbol, activeMarket),
        []
      )
    );
    setUndoStack([]);
    setRedoStack([]);
    setSelectedDrawingId(null);
    setEditingDrawingId(null);
  }, [activeSymbol, activeMarket]);

  const saveDrawings = useCallback(
    (next: ChartDrawing[], pushUndo = true) => {
      if (pushUndo) {
        setUndoStack((prev) => [...prev.slice(-39), drawings]);
        setRedoStack([]);
      }
      setDrawings(next);
      writeStored(drawingsStorageKey(activeSymbol, activeMarket), next);
    },
    [activeSymbol, activeMarket, drawings]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, drawings]);
    setDrawings(prev);
    writeStored(drawingsStorageKey(activeSymbol, activeMarket), prev);
  }, [undoStack, drawings, activeSymbol, activeMarket]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, drawings]);
    setDrawings(next);
    writeStored(drawingsStorageKey(activeSymbol, activeMarket), next);
  }, [redoStack, drawings, activeSymbol, activeMarket]);

  const handleDeleteDrawing = useCallback(
    (id: string) => {
      saveDrawings(drawings.filter((d) => d.id !== id));
      setSelectedDrawingId((prev) => (prev === id ? null : prev));
      setEditingDrawingId((prev) => (prev === id ? null : prev));
    },
    [drawings, saveDrawings]
  );

  const handleUpdateDrawing = useCallback(
    (updated: ChartDrawing) => {
      saveDrawings(
        drawings.map((d) => (d.id === updated.id ? updated : d))
      );
    },
    [drawings, saveDrawings]
  );

  // Keyboard shortcuts (/, ?, Ctrl+Z, Ctrl+Y, Delete, Escape)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");
      if (inInput) return;

      if (e.key === "/") {
        e.preventDefault();
        setSearchModalMode("primary");
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedDrawingId &&
        !lockDrawings
      ) {
        e.preventDefault();
        handleDeleteDrawing(selectedDrawingId);
      } else if (e.key === "Escape") {
        setActiveTool("cursor");
        setSelectedDrawingId(null);
        setContextMenu(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedDrawingId, lockDrawings, handleDeleteDrawing, handleUndo, handleRedo]);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Auto-fit chart & oscillator heights to screen height on fullscreen toggle, window resize, and mode/oscillator changes
  useEffect(() => {
    if (typeof window === "undefined" || window.innerWidth < 1024) return;
    let rafId = requestAnimationFrame(() => {
      computeAutoFitHeights(false);
    });
    const onResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        computeAutoFitHeights(false);
      });
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
    };
  }, [computeAutoFitHeights, isFullscreen, chartMode, activeOscillators.length, replayActive]);

  // Load user's saved AI predictions when prediction drawer opens (and auto-select ?predictionId=...)
  useEffect(() => {
    if (!predictionOpen || !accessToken) return;
    const requestedPredId = searchParams.get("predictionId");
    fetchUserPredictions(accessToken, 20)
      .then((res) => {
        setPredictionHistory(res.predictions);
        if (requestedPredId) {
          const match = res.predictions.find((p) => p.id === requestedPredId);
          if (match) {
            setActivePrediction((prev) =>
              prev?.id === requestedPredId ? prev : match
            );
            setShowPredictionOverlay(true);
            if (match.timeframe) setTimeframe(match.timeframe);
          }
        }
      })
      .catch(() => {});
  }, [predictionOpen, accessToken, searchParams]);

  // Phase 8 (FR-23): Load persisted chat thread whenever a saved prediction is active
  useEffect(() => {
    if (!predictionOpen || !accessToken || !activePrediction?.id) return;
    let cancelled = false;
    fetchPredictionChatHistory(accessToken, activePrediction.id)
      .then((res) => {
        if (cancelled) return;
        if (res.messages.length > 0) {
          setChatMessages(
            res.messages.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              revised: Boolean(m.revised_prediction_id),
            }))
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [predictionOpen, accessToken, activePrediction?.id]);

  // When switching to a different symbol (e.g. BTC/USDT -> ETH/USDT), exit AI prediction view and restore default Manual mode + indicators
  // UNLESS the navigation was triggered by clicking a saved prediction in Your Recent Predictions
  useEffect(() => {
    if (prevSymbolRef.current !== activeSymbol) {
      prevSymbolRef.current = activeSymbol;
      const pending = pendingHistoryPredictionRef.current;
      if (pending && pending.symbol === activeSymbol) {
        pendingHistoryPredictionRef.current = null;
        setActivePrediction(pending);
        setTimeframe(pending.timeframe || "1h");
        setChartMode("ai");
        setShowPredictionOverlay(true);
        setPredictionError(null);
        setChatMessages([]);
        setChatError(null);
        return;
      }

      setActivePrediction(null);
      setPredictionError(null);
      setChatMessages([]);
      setChatError(null);
      const keepAiOpen =
        searchParams.get("mode") === "ai" || searchParams.get("ai") === "1";
      setChartMode(keepAiOpen ? "ai" : "manual");
      if (keepAiOpen) {
        const tfParam = searchParams.get("tf");
        if (tfParam) setTimeframe(tfParam);
        const rrParam = Number(searchParams.get("rr"));
        if (Number.isFinite(rrParam) && rrParam >= 1 && rrParam <= 5) {
          setMinRiskReward(rrParam);
        }
      }
      setSignalsOpen(false);
      setShowSmcOverlay(false);
      setActiveTool("cursor");
      if (manualIndicatorsRef.current) {
        setActiveOverlays(manualIndicatorsRef.current.overlays);
        setActiveOscillators(manualIndicatorsRef.current.oscillators);
        manualIndicatorsRef.current = null;
      } else {
        setActiveOverlays(["ema", "volume"]);
        setActiveOscillators(["rsi"]);
      }
    }
  }, [activeSymbol, searchParams]);

  // Clear stale errors when switching timeframe on the same symbol
  useEffect(() => {
    setPredictionError(null);
    setChatError(null);
  }, [timeframe]);

  // Auto-sync chart indicators to ONLY what's relevant in AI Mode, and restore user's manual setup on exit
  useEffect(() => {
    if (chartMode === "ai" && activePrediction) {
      if (!manualIndicatorsRef.current) {
        manualIndicatorsRef.current = {
          overlays: activeOverlays,
          oscillators: activeOscillators,
        };
      }
      const corpus = `${activePrediction.headline} ${activePrediction.explanation} ${activePrediction.risk_warnings.join(" ")}`.toLowerCase();
      const nextOverlays: OverlayIndicatorId[] = ["ema", "volume"];
      if (
        corpus.includes("bollinger") ||
        corpus.includes("squeeze") ||
        corpus.includes("volatility")
      ) {
        nextOverlays.push("bb");
      }
      if (corpus.includes("vwap")) {
        nextOverlays.push("vwap");
      }
      const nextOscillators: OscillatorIndicatorId[] = [];
      if (
        corpus.includes("rsi") ||
        corpus.includes("overbought") ||
        corpus.includes("oversold")
      ) {
        nextOscillators.push("rsi");
      }
      if (corpus.includes("macd")) {
        nextOscillators.push("macd");
      }
      if (nextOscillators.length === 0) {
        nextOscillators.push("rsi");
      }
      setActiveOverlays(nextOverlays);
      setActiveOscillators(nextOscillators);
      setActiveTool("cursor");
      setShowSmcOverlay(false);
    } else if (chartMode === "manual" && manualIndicatorsRef.current) {
      setActiveOverlays(manualIndicatorsRef.current.overlays);
      setActiveOscillators(manualIndicatorsRef.current.oscillators);
      manualIndicatorsRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartMode, activePrediction?.id]);

  // Load 1,000-candle Deep History with IndexedDB Cache (Zero DB Bloat, Zero Rate-Limit Pressure)
  useEffect(() => {
    let active = true;
    const cacheKey = buildCandleCacheKey(activeMarket, activeSymbol, timeframe);

    const loadInitial = async () => {
      setLoading(true);
      setError(null);
      setLatestTick(null);

      // 1. Instant load from browser IndexedDB cache if available
      const cached = await getCachedCandles(cacheKey);
      if (active && cached && cached.candles.length > 0) {
        setCandles(cached.candles);
        setLoading(false);
      }

      // 2. Fetch fresh 1,000 candles (with 1 automatic retry on transient 502/429) and merge into IndexedDB
      const fetchWithRetry = async () => {
        try {
          return await fetchMarketCandles(
            activeSymbol,
            timeframe,
            1000,
            activeMarket,
            undefined,
            activeExchange
          );
        } catch {
          await new Promise((r) => setTimeout(r, 700));
          return await fetchMarketCandles(
            activeSymbol,
            timeframe,
            500,
            activeMarket,
            undefined,
            activeExchange
          );
        }
      };

      try {
        const res = await fetchWithRetry();
        if (!active) return;
        const incoming: OhlcvCandle[] = res.candles.map((c) => ({
          time: c.time,
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close),
          volume: Number(c.volume),
        }));
        const merged = mergeCandles(cached?.candles ?? [], incoming);
        setCandles(merged);
        setError(null);
        void saveCachedCandles(cacheKey, merged);
      } catch (err) {
        if (!active) return;
        if (!cached || cached.candles.length === 0) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load candles right now."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadInitial();

    let pollId: ReturnType<typeof setInterval> | null = null;
    if (!isCryptoMarket(activeMarket)) {
      pollId = setInterval(() => {
        fetchMarketCandles(activeSymbol, timeframe, 50, activeMarket)
          .then((res) => {
            if (!active) return;
            const incoming: OhlcvCandle[] = res.candles.map((c) => ({
              time: c.time,
              open: Number(c.open),
              high: Number(c.high),
              low: Number(c.low),
              close: Number(c.close),
              volume: Number(c.volume),
            }));
            setCandles((prev) => {
              const merged = mergeCandles(prev, incoming);
              void saveCachedCandles(cacheKey, merged);
              return merged;
            });
          })
          .catch(() => {});
      }, 15_000);
    }

    return () => {
      active = false;
      if (pollId) clearInterval(pollId);
    };
  }, [activeSymbol, timeframe, activeMarket, activeExchange]);

  // Infinite Scroll-Back: automatically fetch older 1,000-candle chunk when user scrolls left
  const handleLoadMoreHistory = useCallback(() => {
    const now = Date.now();
    if (
      loadingOlder ||
      candles.length === 0 ||
      candles.length >= 4500 ||
      now - lastHistoryFetchRef.current < 2500
    ) {
      return;
    }
    lastHistoryFetchRef.current = now;
    const earliestTime = candles[0].time;
    const cacheKey = buildCandleCacheKey(activeMarket, activeSymbol, timeframe);
    setLoadingOlder(true);

    fetchMarketCandles(
      activeSymbol,
      timeframe,
      1000,
      activeMarket,
      earliestTime - 1
    )
      .then((res) => {
        if (res.candles.length === 0) return;
        const older: OhlcvCandle[] = res.candles.map((c) => ({
          time: c.time,
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close),
          volume: Number(c.volume),
        }));
        setCandles((prev) => {
          const merged = mergeCandles(older, prev);
          void saveCachedCandles(cacheKey, merged);
          return merged;
        });
      })
      .catch(() => {})
      .finally(() => setLoadingOlder(false));
  }, [loadingOlder, candles, activeMarket, activeSymbol, timeframe]);

  // Load secondary split-screen chart candles
  useEffect(() => {
    if (layoutMode === "single") return;
    let active = true;
    fetchMarketCandles(secondarySymbol, secondaryTimeframe, 500, secondaryMarket)
      .then((res) => {
        if (!active) return;
        setSecondaryCandles(
          res.candles.map((c) => ({
            time: c.time,
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close),
            volume: Number(c.volume),
          }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [layoutMode, secondarySymbol, secondaryTimeframe, secondaryMarket]);

  // Live WebSocket subscription
  useEffect(() => {
    if (replayActive) return;
    const unsubscribe = subscribeToLiveCandles(
      activeSymbol,
      timeframe,
      activeMarket,
      (tick) => setLatestTick(tick),
      (status) => setWsStatus(status)
    );
    return unsubscribe;
  }, [activeSymbol, timeframe, activeMarket, replayActive]);

  // Bar Replay interval timer
  useEffect(() => {
    if (!replayActive || !replayPlaying) return;
    const ms = Math.round(900 / replaySpeed);
    const id = setInterval(() => {
      setReplayIndex((idx) => {
        if (idx >= candles.length) {
          setReplayPlaying(false);
          return candles.length;
        }
        return idx + 1;
      });
    }, ms);
    return () => clearInterval(id);
  }, [replayActive, replayPlaying, replaySpeed, candles.length]);

  const displayedCandles = useMemo(() => {
    if (!replayActive) return candles;
    return candles.slice(0, Math.max(10, Math.min(replayIndex, candles.length)));
  }, [candles, replayActive, replayIndex]);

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

  function toggleFavoriteTimeframe(tf: string) {
    setFavTimeframes((prev) => {
      const next = prev.includes(tf)
        ? prev.filter((t) => t !== tf)
        : [...prev, tf];
      writeStored("candlemind_fav_timeframes", next);
      return next;
    });
  }

  function toggleFavoriteTool(tool: DrawingTool) {
    setFavTools((prev) => {
      const next = prev.includes(tool)
        ? prev.filter((t) => t !== tool)
        : [...prev, tool];
      writeStored("candlemind_fav_tools", next);
      return next;
    });
  }

  function toggleFavoriteOverlay(id: OverlayIndicatorId) {
    setFavOverlays((prev) => {
      const next = prev.includes(id)
        ? prev.filter((o) => o !== id)
        : [...prev, id];
      writeStored("candlemind_fav_indicators", next);
      return next;
    });
  }

  function toggleFavoriteOscillator(id: OscillatorIndicatorId) {
    setFavOscillators((prev) => {
      const next = prev.includes(id)
        ? prev.filter((o) => o !== id)
        : [...prev, id];
      writeStored("candlemind_fav_oscillators", next);
      return next;
    });
  }

  function handleSaveTemplate(name: string) {
    const tpl: ChartTemplate = {
      id: crypto.randomUUID(),
      name,
      chartType,
      overlays: activeOverlays,
      oscillators: activeOscillators,
      indicatorSettings,
      appearance,
    };
    const next = [tpl, ...templates];
    setTemplates(next);
    writeStored("candlemind_chart_templates", next);
  }

  function handleApplyTemplate(tpl: ChartTemplate) {
    setChartType(tpl.chartType);
    setActiveOverlays(tpl.overlays as OverlayIndicatorId[]);
    setActiveOscillators(tpl.oscillators as OscillatorIndicatorId[]);
    handleUpdateIndicatorSettings(tpl.indicatorSettings);
    handleUpdateAppearance(tpl.appearance);
  }

  function handleDeleteTemplate(id: string) {
    const next = templates.filter((t) => t.id !== id);
    setTemplates(next);
    writeStored("candlemind_chart_templates", next);
  }

  async function handleModalSelect(
    sym: string,
    market: MarketCategory,
    exchange?: string
  ) {
    if (searchModalMode === "compare") {
      try {
        const res = await fetchMarketCandles(
          sym,
          timeframe,
          500,
          market,
          undefined,
          exchange
        );
        setCompareData({
          symbol: sym,
          candles: res.candles.map((c) => ({
            time: c.time,
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close),
            volume: Number(c.volume),
          })),
        });
      } catch {
        // ignore failed compare load
      }
      return;
    }
    if (searchModalMode === "secondary") {
      setSecondarySymbol(sym);
      setSecondaryMarket(market);
      return;
    }
    const slug = encodeURIComponent(sym.replace("/", "-"));
    const exParam =
      exchange && exchange !== "auto"
        ? `&exchange=${encodeURIComponent(exchange)}`
        : "";
    navigate(`/chart/${slug}?market=${market}${exParam}`);
  }

  function handleSnapshot() {
    const dataUrl = screenshotFnRef.current?.();
    if (!dataUrl) return;
    const link = document.createElement("a");
    link.download = `candlemind-${activeSymbol.replace("/", "-")}-${activeMarket}-${timeframe}.png`;
    link.href = dataUrl;
    link.click();
  }

  async function handleToggleFullscreen() {
    if (!chartWorkspaceRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await chartWorkspaceRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore unsupported fullscreen
    }
  }

  async function handleToggleWatchlist(
    targetSymbol: string,
    targetMarket: MarketCategory,
    targetExchange?: string
  ) {
    if (!accessToken) return;
    const symUpper = targetSymbol.toUpperCase();
    const mktUpper = targetMarket.toUpperCase();
    const exUpper =
      isCryptoMarket(targetMarket) && targetExchange
        ? targetExchange.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "")
        : "";
    const scopedKey = exUpper
      ? `${symUpper}:${mktUpper}:${exUpper}`
      : `${symUpper}:${mktUpper}`;
    const legacyTwoPart = `${symUpper}:${mktUpper}`;
    const isDefaultLegacyMarket =
      (symUpper.includes("/") && mktUpper === "SPOT") ||
      (!symUpper.includes("/") && mktUpper === "STOCKS");

    const matchingStored = pinnedSymbols.find((s) => {
      const up = s.toUpperCase();
      if (up === scopedKey) return true;
      // Match legacy 2-part or bare keys only for default exchange (KuCoin) or non-crypto
      if (
        (!exUpper || exUpper === "KUCOIN") &&
        (up === legacyTwoPart || (isDefaultLegacyMarket && up === symUpper))
      ) {
        return true;
      }
      return false;
    });

    try {
      if (matchingStored) {
        await removeWatchlistSymbol(accessToken, matchingStored);
        setPinnedSymbols((prev) =>
          prev.filter(
            (s) => s.toUpperCase() !== matchingStored.toUpperCase()
          )
        );
      } else {
        await addWatchlistSymbol(accessToken, scopedKey);
        setPinnedSymbols((prev) => [...prev, scopedKey]);
      }
    } catch {
      // ignore toggle error
    }
  }

  const livePrice =
    (!replayActive ? latestTick?.close : null) ??
    (displayedCandles.length > 0
      ? displayedCandles[displayedCandles.length - 1].close
      : null);

  const selectedDrawing = useMemo(
    () => drawings.find((d) => d.id === selectedDrawingId) ?? null,
    [drawings, selectedDrawingId]
  );

  const editingDrawing = useMemo(
    () => drawings.find((d) => d.id === editingDrawingId) ?? null,
    [drawings, editingDrawingId]
  );

  const activeToolMeta = getDrawingToolMeta(activeTool);

  return (
    <AppShell title={`Chart · ${activeSymbol}`} fullWidth>
      <div
        ref={chartWorkspaceRef}
        className={`flex flex-col gap-2 ${
          isFullscreen ? "h-screen overflow-y-auto bg-canvas p-3" : ""
        }`}
      >
        {/* ─── Modern Compact Mobile Toolbar (< lg: 2 clean rows + More Bottom Sheet) ─── */}
        <div className="flex flex-col gap-2 rounded-xl border border-subtle bg-surface p-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:hidden dark:shadow-none">
          {/* Mobile Row 1: Symbol + Live Price + Watchlist + More */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSearchModalMode("primary")}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted px-2.5 py-1.5 text-xs font-bold text-ink"
            >
              <svg
                className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <span className="truncate">{activeSymbol}</span>
              <span className="rounded bg-brand/15 px-1 py-0.5 text-[9px] font-bold uppercase text-brand-text">
                {activeMarket}
              </span>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              {livePrice !== null && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface-muted/70 px-2 py-1.5 font-mono text-xs font-bold text-ink">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      replayActive
                        ? "bg-purple-400"
                        : !isCryptoMarket(activeMarket)
                          ? "bg-sky-400"
                          : wsStatus === "connected"
                            ? "bg-emerald-500"
                            : "bg-amber-400"
                    }`}
                  />
                  {livePrice.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: livePrice < 1 ? 4 : 2,
                  })}
                </span>
              )}
              <button
                type="button"
                onClick={() => setMobileMoreOpen(true)}
                aria-label="More chart tools"
                className="rounded-lg border border-subtle bg-surface-muted/80 px-2.5 py-1.5 text-xs font-bold text-ink"
              >
                ⋯
              </button>
            </div>
          </div>

          {/* Mobile Row 2: Essential Dropdowns (Timeframe, Style, Tools, Indicators, Settings) */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <TimeframesDropdown
                value={timeframe}
                favorites={favTimeframes}
                onSelect={setTimeframe}
                onToggleFavorite={toggleFavoriteTimeframe}
              />
              <ChartTypeDropdown value={chartType} onSelect={setChartType} />
              <DrawingToolsDropdown
                activeTool={activeTool}
                favorites={favTools}
                onSelect={setActiveTool}
                onToggleFavorite={toggleFavoriteTool}
              />
              <IndicatorsDropdown
                activeOverlays={activeOverlays}
                activeOscillators={activeOscillators}
                favoriteOverlays={favOverlays}
                favoriteOscillators={favOscillators}
                onToggleOverlay={toggleOverlay}
                onToggleOscillator={toggleOscillator}
                onToggleFavoriteOverlay={toggleFavoriteOverlay}
                onToggleFavoriteOscillator={toggleFavoriteOscillator}
                onOpenSettings={(focusId) => {
                  setFocusIndicator(focusId ?? null);
                  setSettingsInitialTab("indicators");
                  setSettingsModalOpen(true);
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setFocusIndicator(null);
                setSettingsInitialTab("symbol");
                setSettingsModalOpen(true);
              }}
              aria-label="Chart settings"
              className="shrink-0 rounded-lg border border-subtle bg-surface-muted/70 px-2 py-1.5 text-xs text-ink-secondary"
            >
              ⚙
            </button>
          </div>
        </div>

        {/* ─── Top TradingView Free + Pro Desktop Toolbar (lg+) ─── */}
        <div className="hidden flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:flex dark:shadow-none">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSearchModalMode("primary")}
              title="Search all 9 market categories (shortcut: /)"
              className="inline-flex items-center gap-2 rounded-lg border border-subtle bg-surface-muted px-2.5 py-1.5 text-sm font-bold text-ink transition hover:border-brand/60"
            >
              <svg
                className="h-3.5 w-3.5 text-ink-muted"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <span>{activeSymbol}</span>
              <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-brand-text">
                {activeMarket}
              </span>
              <span className="text-[10px] text-ink-muted">▾</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchModalMode("compare")}
              title="Compare with another symbol (% overlay)"
              className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
                compareData
                  ? "border-sky-500/60 bg-sky-500/15 text-sky-400"
                  : "border-subtle bg-surface-muted/70 text-ink-secondary hover:border-brand/50 hover:text-ink"
              }`}
            >
              + Compare
            </button>

            {livePrice !== null && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted/70 px-2.5 py-1.5 font-mono text-xs font-bold text-ink">
                <span
                  className={`h-2 w-2 rounded-full ${
                    replayActive
                      ? "bg-purple-400"
                      : !isCryptoMarket(activeMarket)
                        ? "bg-sky-400"
                        : wsStatus === "connected"
                          ? "bg-emerald-500"
                          : wsStatus === "connecting"
                            ? "bg-amber-400"
                            : "bg-rose-500"
                  }`}
                />
                {livePrice.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: livePrice < 1 ? 5 : 2,
                })}
              </span>
            )}

            <div className="hidden h-5 w-px bg-subtle sm:block" />

            <div className="flex flex-wrap items-center gap-0.5">
              {favTimeframes.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`rounded-md px-2 py-1 text-xs font-semibold transition ${
                    timeframe === tf
                      ? "border border-brand/50 bg-brand/15 text-brand-text"
                      : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  }`}
                >
                  {tf}
                </button>
              ))}
              <TimeframesDropdown
                value={timeframe}
                favorites={favTimeframes}
                onSelect={setTimeframe}
                onToggleFavorite={toggleFavoriteTimeframe}
              />
            </div>

            <div className="hidden h-5 w-px bg-subtle md:block" />

            <ChartTypeDropdown value={chartType} onSelect={setChartType} />
            <DrawingToolsDropdown
              activeTool={activeTool}
              favorites={favTools}
              onSelect={setActiveTool}
              onToggleFavorite={toggleFavoriteTool}
            />
            <IndicatorsDropdown
              activeOverlays={activeOverlays}
              activeOscillators={activeOscillators}
              favoriteOverlays={favOverlays}
              favoriteOscillators={favOscillators}
              onToggleOverlay={toggleOverlay}
              onToggleOscillator={toggleOscillator}
              onToggleFavoriteOverlay={toggleFavoriteOverlay}
              onToggleFavoriteOscillator={toggleFavoriteOscillator}
              onOpenSettings={(focusId) => {
                setFocusIndicator(focusId ?? null);
                setSettingsInitialTab("indicators");
                setSettingsModalOpen(true);
              }}
            />

            <button
              type="button"
              onClick={() => {
                if (!replayActive) {
                  setReplayIndex(Math.max(20, Math.floor(candles.length * 0.5)));
                  setReplayPlaying(false);
                  setReplayActive(true);
                } else {
                  setReplayPlaying(false);
                  setReplayActive(false);
                }
              }}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                replayActive
                  ? "border-purple-500/60 bg-purple-500/15 text-purple-400"
                  : "border-subtle bg-surface-muted/70 text-ink-secondary hover:border-brand/50 hover:text-ink"
              }`}
            >
              Replay
            </button>
          </div>

          {/* Right Toolbar */}
          <div className="flex flex-wrap items-center gap-1.5">
            <TemplatesDropdown
              templates={templates}
              onSaveTemplate={handleSaveTemplate}
              onApplyTemplate={handleApplyTemplate}
              onDeleteTemplate={handleDeleteTemplate}
            />
            <LayoutDropdown value={layoutMode} onSelect={setLayoutMode} />

            <button
              type="button"
              onClick={() => {
                setChartMode("manual");
                setSignalsOpen((o) => !o);
              }}
              title="Open Technical Signals, Patterns, MTF & SMC Engine"
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                signalsOpen
                  ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-500"
                  : "border-subtle bg-surface-muted/70 text-ink-secondary hover:border-brand/50 hover:text-ink"
              }`}
            >
              Signals
            </button>

            <button
              type="button"
              onClick={() => setObjectTreeOpen((o) => !o)}
              title="Object Tree (Layers & Drawings)"
              className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
                objectTreeOpen
                  ? "border-brand/60 bg-brand/15 text-brand-text"
                  : "border-subtle bg-surface-muted/70 text-ink-secondary hover:border-brand/50 hover:text-ink"
              }`}
            >
              Layers
            </button>

            <button
              type="button"
              onClick={() => setGoToDateOpen(true)}
              title="Go to Date"
              className="rounded-lg border border-subtle bg-surface-muted/70 px-2 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              Date
            </button>

            <div className="inline-flex items-center rounded-lg border border-subtle bg-surface-muted/60 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setAutoScale((a) => !a)}
                className={`rounded-md px-1.5 py-1 transition ${
                  autoScale
                    ? "bg-brand/15 text-brand-text"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() =>
                  setScaleMode((m) => (m === "log" ? "normal" : "log"))
                }
                className={`rounded-md px-1.5 py-1 transition ${
                  scaleMode === "log"
                    ? "bg-brand/15 text-brand-text"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                Log
              </button>
              <button
                type="button"
                onClick={() =>
                  setScaleMode((m) => (m === "percent" ? "normal" : "percent"))
                }
                className={`rounded-md px-1.5 py-1 transition ${
                  scaleMode === "percent"
                    ? "bg-brand/15 text-brand-text"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                %
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoScale(true);
                  setResetSignal((n) => n + 1);
                }}
                className="rounded-md px-1.5 py-1 text-ink-secondary transition hover:text-ink"
              >
                Reset
              </button>
            </div>

            <button
              type="button"
              onClick={handleFitHeightsToScreen}
              title="Fit all chart & indicator frame heights to screen"
              className="rounded-lg border border-subtle bg-surface-muted/70 px-2 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              Fit
            </button>

            <button
              type="button"
              onClick={() => {
                setFocusIndicator(null);
                setSettingsInitialTab("symbol");
                setSettingsModalOpen(true);
              }}
              title="Chart, Indicator & Drawing Settings"
              className="rounded-lg border border-subtle bg-surface-muted/70 px-2 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              ⚙
            </button>

            <button
              type="button"
              onClick={handleSnapshot}
              title="Download PNG Snapshot"
              className="rounded-lg border border-subtle bg-surface-muted/70 px-2 py-1.5 text-xs font-medium text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              PNG
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Chart"}
              className="rounded-lg border border-subtle bg-surface-muted/70 px-2 py-1.5 text-xs font-medium text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              {isFullscreen ? "Exit" : "⛶"}
            </button>
          </div>
        </div>

        {/* ─── Bar Replay Bar ─── */}
        {replayActive && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-500/40 bg-purple-500/10 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-purple-400">
                Bar Replay ({displayedCandles.length} / {candles.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  setReplayPlaying(false);
                  setReplayIndex(Math.min(20, candles.length));
                }}
                className="rounded-md border border-subtle bg-surface px-2 py-1 font-semibold text-ink"
              >
                ⏮ Reset
              </button>
              <button
                type="button"
                onClick={() => setReplayPlaying((p) => !p)}
                className="rounded-md bg-brand px-2.5 py-1 font-semibold text-canvas"
              >
                {replayPlaying ? "⏸ Pause" : "▶ Play"}
              </button>
              <button
                type="button"
                onClick={() =>
                  setReplayIndex((i) => Math.min(candles.length, i + 1))
                }
                className="rounded-md border border-subtle bg-surface px-2 py-1 font-semibold text-ink"
              >
                ⏭ Step
              </button>
              <div className="inline-flex rounded-md border border-subtle bg-surface p-0.5">
                {([1, 2, 5] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setReplaySpeed(sp)}
                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                      replaySpeed === sp
                        ? "bg-brand/20 text-brand-text"
                        : "text-ink-secondary"
                    }`}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-1 items-center gap-2 sm:max-w-xs">
              <input
                type="range"
                min={10}
                max={Math.max(10, candles.length)}
                value={replayIndex}
                onChange={(e) => setReplayIndex(Number(e.target.value))}
                className="w-full accent-purple-500"
              />
              <button
                type="button"
                onClick={() => {
                  setReplayPlaying(false);
                  setReplayActive(false);
                }}
                className="rounded-md border border-rose-500/40 px-2 py-1 text-[11px] font-semibold text-rose-400 hover:bg-rose-500/15"
              >
                Exit
              </button>
            </div>
          </div>
        )}

        {/* ─── Favorites Bar (Manual Mode only — hidden in AI Mode to remove clutter) ─── */}
        {chartMode === "manual" && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-2.5 py-1.5 text-xs lg:flex-wrap lg:px-3">
          <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto lg:flex-wrap lg:overflow-visible">
            <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-brand">
              ★
              <span className="hidden sm:inline"> Favorites:</span>
            </span>

            {favTools.map((toolId) => {
              const meta = getDrawingToolMeta(toolId);
              const isActive = activeTool === toolId;
              return (
                <button
                  key={toolId}
                  type="button"
                  title={meta.label}
                  onClick={() => setActiveTool(isActive ? "cursor" : toolId)}
                  className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                    isActive
                      ? "border-brand bg-brand/15 text-brand-text"
                      : "border-subtle bg-surface-muted/60 text-ink-secondary hover:border-brand/40 hover:text-ink"
                  }`}
                >
                  {meta.short}
                </button>
              );
            })}

            {favTools.length > 0 &&
              (favOverlays.length > 0 || favOscillators.length > 0) && (
                <span className="mx-0.5 h-4 w-px shrink-0 bg-subtle" />
              )}

            {favOverlays.map((indId) => {
              const meta = OVERLAY_INDICATORS.find((o) => o.id === indId);
              if (!meta) return null;
              const isOn = activeOverlays.includes(indId);
              return (
                <button
                  key={indId}
                  type="button"
                  title={`Toggle ${meta.label}`}
                  onClick={() => toggleOverlay(indId)}
                  className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                    isOn
                      ? "border-brand bg-brand/15 text-brand-text"
                      : "border-subtle bg-surface-muted/40 text-ink-secondary hover:border-brand/40 hover:text-ink"
                  }`}
                >
                  {meta.short}
                </button>
              );
            })}

            {favOscillators.map((oscId) => {
              const meta = OSCILLATOR_INDICATORS.find((o) => o.id === oscId);
              if (!meta) return null;
              const isOn = activeOscillators.includes(oscId);
              return (
                <button
                  key={oscId}
                  type="button"
                  title={`Toggle ${meta.label} pane`}
                  onClick={() => toggleOscillator(oscId)}
                  className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                    isOn
                      ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-500"
                      : "border-subtle bg-surface-muted/40 text-ink-secondary hover:border-brand/40 hover:text-ink"
                  }`}
                >
                  {meta.short}
                </button>
              );
            })}
          </div>

          <div className="hidden flex-wrap items-center gap-1.5 lg:flex">
            {loadingOlder && (
              <span className="text-[11px] text-brand-text">
                Loading older history...
              </span>
            )}
            {activeTool !== "cursor" && !loadingOlder && (
              <span className="hidden text-[11px] text-brand-text md:inline">
                {activeToolMeta.hint}
              </span>
            )}

            <button
              type="button"
              onClick={() => setMagnetMode((m) => !m)}
              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                magnetMode
                  ? "border-brand bg-brand/15 text-brand-text"
                  : "border-subtle bg-surface-muted/60 text-ink-secondary hover:text-ink"
              }`}
            >
              🧲 Magnet
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveTool((t) => (t === "eraser" ? "cursor" : "eraser"))
              }
              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                activeTool === "eraser"
                  ? "border-rose-500 bg-rose-500/15 text-rose-500"
                  : "border-subtle bg-surface-muted/60 text-ink-secondary hover:border-rose-500/50 hover:text-rose-500"
              }`}
            >
              Eraser
            </button>

            <button
              type="button"
              onClick={() => setHideDrawings((h) => !h)}
              className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                hideDrawings
                  ? "border-brand/60 bg-brand/15 text-brand-text"
                  : "border-subtle text-ink-secondary hover:text-ink"
              }`}
            >
              {hideDrawings ? "Hidden" : "Hide"}
            </button>

            <button
              type="button"
              onClick={() => setLockDrawings((l) => !l)}
              className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                lockDrawings
                  ? "border-brand/60 bg-brand/15 text-brand-text"
                  : "border-subtle text-ink-secondary hover:text-ink"
              }`}
            >
              {lockDrawings ? "Locked" : "Lock"}
            </button>

            <button
              type="button"
              disabled={undoStack.length === 0 || lockDrawings}
              onClick={handleUndo}
              title="Undo (Ctrl+Z)"
              className="rounded-md border border-subtle px-2 py-0.5 text-[11px] text-ink-secondary transition hover:text-ink disabled:opacity-40"
            >
              Undo
            </button>

            <button
              type="button"
              disabled={redoStack.length === 0 || lockDrawings}
              onClick={handleRedo}
              title="Redo (Ctrl+Y)"
              className="rounded-md border border-subtle px-2 py-0.5 text-[11px] text-ink-secondary transition hover:text-ink disabled:opacity-40"
            >
              Redo
            </button>

            <button
              type="button"
              disabled={drawings.length === 0 || lockDrawings}
              onClick={() => {
                saveDrawings([]);
                setSelectedDrawingId(null);
              }}
              className="rounded-md border border-rose-500/30 px-2 py-0.5 text-[11px] text-rose-500 transition hover:bg-rose-500/10 disabled:opacity-40"
            >
              Clear ({drawings.length})
            </button>
          </div>
        </div>
        )}

        {/* ─── Contextual Drawing Style Bar (Manual Mode only) ─── */}
        {chartMode === "manual" && selectedDrawing && !lockDrawings ? (
          <DrawingStyleBar
            label={`Selected ${getDrawingToolMeta(selectedDrawing.tool).short}`}
            style={selectedDrawing.style ?? defaultDrawingStyle}
            onChange={(style) =>
              handleUpdateDrawing({ ...selectedDrawing, style })
            }
            onOpenSettings={() => setEditingDrawingId(selectedDrawing.id)}
            onDelete={() => handleDeleteDrawing(selectedDrawing.id)}
          />
        ) : chartMode === "manual" && activeTool !== "cursor" && activeTool !== "eraser" ? (
          <DrawingStyleBar
            label={`${activeToolMeta.short} Style`}
            style={defaultDrawingStyle}
            onChange={handleUpdateDefaultDrawingStyle}
          />
        ) : null}

        {/* ─── Main Workspace (Chart Grid + Optional Object Tree Drawer) ─── */}
        <div
          ref={workspaceRowRef}
          className="flex flex-1 flex-col gap-2 lg:flex-row lg:items-start"
        >
          <div
            className={`min-w-0 flex-1 ${
              layoutMode === "split_h" || layoutMode === "grid_4"
                ? "grid grid-cols-1 gap-2 lg:grid-cols-2"
                : "flex flex-col gap-2"
            }`}
          >
            {/* Primary Chart */}
            <div className="relative">
              {/* Top-Right Corner Chart Screen Mode Switcher (Manual | AI Mode + AI Chat) */}
              {!error && !(loading && candles.length === 0) && (
                <div className="absolute right-2 top-2 z-30 flex items-center gap-1.5 sm:right-16">
                  <div
                    role="group"
                    aria-label="Chart mode switcher"
                    className="inline-flex items-center rounded-lg border border-subtle bg-surface/90 p-0.5 text-[11px] font-semibold shadow-md backdrop-blur-sm sm:text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setChartMode("manual")}
                      className={`rounded-md px-2 py-1 transition sm:px-2.5 ${
                        chartMode === "manual"
                          ? "bg-surface-muted text-ink shadow-sm"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      Manual
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSignalsOpen(false);
                        setAiPanelTab("prediction");
                        setChartMode("ai");
                      }}
                      className={`rounded-md px-2 py-1 transition sm:px-2.5 ${
                        chartMode === "ai"
                          ? "bg-brand text-brand-fg shadow-sm"
                          : "text-brand-text hover:bg-brand/10"
                      }`}
                    >
                      ✦ AI Mode
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSignalsOpen(false);
                      setAiPanelTab("chat");
                      setChartMode("ai");
                    }}
                    title="Open AI Chat Panel"
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold shadow-md backdrop-blur-sm transition sm:px-2.5 sm:text-xs ${
                      chartMode === "ai" && aiPanelTab === "chat"
                        ? "border-brand bg-brand/20 text-brand-text"
                        : "border-subtle bg-surface/90 text-ink-secondary hover:border-brand/50 hover:text-ink"
                    }`}
                  >
                    💬 <span className="hidden sm:inline">Chat</span>
                  </button>
                </div>
              )}

              {error ? (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-500 dark:text-rose-200">
                  {error}
                </div>
              ) : loading && candles.length === 0 ? (
                <ChartCanvasSkeleton
                  height={mainHeight}
                  symbol={activeSymbol}
                  market={activeMarket}
                  timeframe={timeframe}
                />
              ) : (
                <TradingChart
                  symbol={activeSymbol}
                  timeframe={timeframe}
                  market={activeMarket}
                  candles={displayedCandles}
                  latestTick={replayActive ? null : latestTick}
                  chartType={chartType}
                  scaleMode={scaleMode}
                  autoScale={autoScale}
                  resetSignal={resetSignal}
                  activeOverlays={activeOverlays}
                  activeOscillators={activeOscillators}
                  indicatorSettings={indicatorSettings}
                  appearance={appearance}
                  activeTool={activeTool}
                  defaultDrawingStyle={defaultDrawingStyle}
                  magnetMode={magnetMode}
                  drawings={drawings}
                  hideDrawings={hideDrawings}
                  lockDrawings={lockDrawings}
                  selectedDrawingId={selectedDrawingId}
                  mainHeight={
                    layoutMode === "grid_4"
                      ? Math.min(mainHeight, 360)
                      : mainHeight
                  }
                  subHeights={subHeights}
                  compareData={compareData}
                  smcOverlay={
                    showSmcOverlay && signalsData
                      ? {
                          orderBlocks: signalsData.smc.orderBlocks,
                          fairValueGaps: signalsData.smc.fairValueGaps,
                        }
                      : null
                  }
                  predictionOverlay={
                    chartMode === "ai" &&
                    showPredictionOverlay &&
                    activePrediction &&
                    activePrediction.symbol === activeSymbol &&
                    activePrediction.timeframe === timeframe &&
                    activePrediction.direction !== "no_trade"
                      ? {
                          id: activePrediction.id,
                          direction: activePrediction.direction,
                          entry: activePrediction.entry_price,
                          stopLoss: activePrediction.stop_loss,
                          targets: activePrediction.targets,
                          createdAt: activePrediction.created_at,
                          timeframe: activePrediction.timeframe,
                          timeHorizonHours:
                            activePrediction.time_horizon_hours ?? null,
                          entryZone: activePrediction.entry_zone ?? null,
                          executionPlan: activePrediction.execution_plan ?? null,
                          compareMode: searchParams.get("compare") === "1",
                          chartTools: activePrediction.chart_tools ?? null,
                        }
                      : null
                  }
                  jumpToTime={jumpToTime}
                  onMainHeightChange={handleMainHeightChange}
                  onSubHeightChange={handleSubHeightChange}
                  onSelectDrawing={setSelectedDrawingId}
                  onEditDrawing={setEditingDrawingId}
                  onAddDrawing={(d) => saveDrawings([...drawings, d])}
                  onUpdateDrawing={handleUpdateDrawing}
                  onDeleteDrawing={handleDeleteDrawing}
                  onToolComplete={() => setActiveTool("cursor")}
                  onRemoveOverlay={toggleOverlay}
                  onRemoveOscillator={toggleOscillator}
                  onOpenIndicatorSettings={(focusId) => {
                    setFocusIndicator(focusId ?? null);
                    setSettingsInitialTab("indicators");
                    setSettingsModalOpen(true);
                  }}
                  onClearCompare={() => setCompareData(null)}
                  onLoadMoreHistory={handleLoadMoreHistory}
                  onContextMenuPrice={setContextMenu}
                  onRegisterScreenshot={(fn) => {
                    screenshotFnRef.current = fn;
                  }}
                  onVisibleRangeChange={handleChartVisibleRangeChange}
                />
              )}

              {/* Liquidation Heat Map & Market Intel / On-Chain Dock (below main chart & indicators) */}
              {!isFullscreen && (
                <ChartMarketIntelDock
                  symbol={activeSymbol}
                  market={activeMarket}
                  timeframe={timeframe}
                  candles={displayedCandles}
                  subscribeVisibleRange={subscribeVisibleRange}
                />
              )}
            </div>

            {/* Secondary Chart (2-Split or 4-Grid) */}
            {layoutMode !== "single" && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-1.5 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSearchModalMode("secondary")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted px-2.5 py-1 font-bold text-ink hover:border-brand/60"
                    >
                      <span>{secondarySymbol}</span>
                      <span className="rounded bg-brand/15 px-1 text-[10px] uppercase text-brand-text">
                        {secondaryMarket}
                      </span>
                      <span className="text-[10px] text-ink-muted">▾</span>
                    </button>
                    <select
                      aria-label="Secondary chart timeframe"
                      value={secondaryTimeframe}
                      onChange={(e) => setSecondaryTimeframe(e.target.value)}
                      className="rounded-md border border-subtle bg-surface-muted px-2 py-1 text-xs font-semibold text-ink"
                    >
                      {["1m", "5m", "15m", "1h", "4h", "1d", "1w"].map((tf) => (
                        <option key={tf} value={tf}>
                          {tf}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLayoutMode("single")}
                    className="text-xs text-ink-muted hover:text-rose-500"
                  >
                    Close Split ✕
                  </button>
                </div>

                <TradingChart
                  symbol={secondarySymbol}
                  timeframe={secondaryTimeframe}
                  market={secondaryMarket}
                  candles={secondaryCandles}
                  latestTick={null}
                  chartType={chartType}
                  scaleMode={scaleMode}
                  autoScale={true}
                  resetSignal={resetSignal}
                  activeOverlays={["ema", "volume"]}
                  activeOscillators={[]}
                  indicatorSettings={indicatorSettings}
                  appearance={appearance}
                  activeTool="cursor"
                  defaultDrawingStyle={defaultDrawingStyle}
                  magnetMode={false}
                  drawings={[]}
                  hideDrawings={false}
                  lockDrawings={true}
                  selectedDrawingId={null}
                  mainHeight={layoutMode === "grid_4" ? 360 : Math.min(mainHeight, 440)}
                  subHeights={{}}
                  onMainHeightChange={handleMainHeightChange}
                  onSubHeightChange={() => {}}
                  onSelectDrawing={() => {}}
                  onAddDrawing={() => {}}
                  onDeleteDrawing={() => {}}
                  onToolComplete={() => {}}
                />
              </div>
            )}

            {/* 3rd & 4th Higher-Timeframe Overview Charts in 4-Grid (2×2 Pro Mode) */}
            {layoutMode === "grid_4" && (
              <>
                <TradingChart
                  symbol={activeSymbol}
                  timeframe="4h"
                  market={activeMarket}
                  candles={displayedCandles}
                  latestTick={null}
                  chartType={chartType}
                  scaleMode={scaleMode}
                  autoScale={true}
                  resetSignal={resetSignal}
                  activeOverlays={["ema", "bb"]}
                  activeOscillators={[]}
                  indicatorSettings={indicatorSettings}
                  appearance={appearance}
                  activeTool="cursor"
                  defaultDrawingStyle={defaultDrawingStyle}
                  magnetMode={false}
                  drawings={[]}
                  hideDrawings={false}
                  lockDrawings={true}
                  selectedDrawingId={null}
                  mainHeight={340}
                  subHeights={{}}
                  onMainHeightChange={() => {}}
                  onSubHeightChange={() => {}}
                  onSelectDrawing={() => {}}
                  onAddDrawing={() => {}}
                  onDeleteDrawing={() => {}}
                  onToolComplete={() => {}}
                />
                <TradingChart
                  symbol={secondarySymbol}
                  timeframe="1d"
                  market={secondaryMarket}
                  candles={secondaryCandles}
                  latestTick={null}
                  chartType={chartType}
                  scaleMode={scaleMode}
                  autoScale={true}
                  resetSignal={resetSignal}
                  activeOverlays={["ema", "volume"]}
                  activeOscillators={[]}
                  indicatorSettings={indicatorSettings}
                  appearance={appearance}
                  activeTool="cursor"
                  defaultDrawingStyle={defaultDrawingStyle}
                  magnetMode={false}
                  drawings={[]}
                  hideDrawings={false}
                  lockDrawings={true}
                  selectedDrawingId={null}
                  mainHeight={340}
                  subHeights={{}}
                  onMainHeightChange={() => {}}
                  onSubHeightChange={() => {}}
                  onSelectDrawing={() => {}}
                  onAddDrawing={() => {}}
                  onDeleteDrawing={() => {}}
                  onToolComplete={() => {}}
                />
              </>
            )}
          </div>

          {/* AI Mode Assistant Drawer (Prediction + AI Chat Panel) */}
          <PredictionPanel
            open={predictionOpen}
            initialTab={aiPanelTab}
            symbol={activeSymbol}
            market={activeMarket}
            timeframe={timeframe}
            minRiskReward={minRiskReward}
            activeModel={selectedAiModel}
            availableModels={user?.available_models}
            modelSaving={modelSaving}
            onModelChange={(modelId) => void handleSelectAiModel(modelId)}
            loading={predictionLoading}
            error={predictionError}
            prediction={activePrediction}
            history={predictionHistory}
            showOverlay={showPredictionOverlay}
            isFullscreen={isFullscreen}
            chatMessages={chatMessages}
            chatLoading={chatLoading}
            chatError={chatError}
            onMinRiskRewardChange={setMinRiskReward}
            onAnalyze={(forceRefresh?: boolean) => {
              if (!accessToken) {
                setPredictionError("Please sign in to run AI predictions.");
                return;
              }
              setPredictionLoading(true);
              setPredictionError(null);
              analyzePrediction(accessToken, {
                symbol: activeSymbol,
                market: activeMarket,
                timeframe,
                minRiskReward,
                model: selectedAiModel,
                exchange: activeExchange,
                forceRefresh: Boolean(forceRefresh),
              })
                .then((res) => {
                  setActivePrediction(res.prediction);
                  setShowPredictionOverlay(true);
                  setPredictionHistory((prev) => [
                    res.prediction,
                    ...prev.filter((p) => p.id !== res.prediction.id),
                  ]);
                })
                .catch((err: unknown) => {
                  setPredictionError(
                    err instanceof Error
                      ? err.message
                      : "Failed to generate AI prediction."
                  );
                })
                .finally(() => setPredictionLoading(false));
            }}
            onSendChat={(message) => {
              if (!accessToken) {
                setChatError("Please sign in to chat with CandleMind AI.");
                return;
              }
              const userMsg: ChatMessageDto = {
                id: `u-${Date.now()}`,
                role: "user",
                content: message,
              };
              const nextHistory = [...chatMessages, userMsg];
              setChatMessages(nextHistory);
              setChatLoading(true);
              setChatError(null);

              const chatPromise = activePrediction?.id
                ? sendSavedPredictionChat(accessToken, activePrediction.id, {
                    message,
                    minRiskReward,
                    model: selectedAiModel,
                  }).then((res) => ({
                    reply: res.reply,
                    revised_prediction: res.revised_prediction,
                    persistedMessages: res.messages,
                  }))
                : sendPredictionChat(accessToken, {
                    symbol: activeSymbol,
                    market: activeMarket,
                    timeframe,
                    message,
                    minRiskReward,
                    model: selectedAiModel,
                    history: chatMessages.map((m) => ({
                      role: m.role,
                      content: m.content,
                    })),
                    activePrediction,
                  }).then((res) => ({
                    reply: res.reply,
                    revised_prediction: res.revised_prediction,
                    persistedMessages: null,
                  }));

              chatPromise
                .then((res) => {
                  if (res.persistedMessages && res.persistedMessages.length > 0) {
                    setChatMessages(
                      res.persistedMessages.map((m) => ({
                        id: m.id,
                        role: m.role,
                        content: m.content,
                        revised: Boolean(m.revised_prediction_id),
                      }))
                    );
                  } else {
                    const aiMsg: ChatMessageDto = {
                      id: `a-${Date.now()}`,
                      role: "assistant",
                      content: res.reply,
                      revised: Boolean(res.revised_prediction),
                    };
                    setChatMessages((prev) => [...prev, aiMsg]);
                  }
                  if (res.revised_prediction) {
                    setActivePrediction(res.revised_prediction);
                    setShowPredictionOverlay(true);
                    setPredictionHistory((prev) => [
                      res.revised_prediction!,
                      ...prev.filter((p) => p.id !== res.revised_prediction!.id),
                    ]);
                  }
                })
                .catch((err: unknown) => {
                  setChatError(
                    err instanceof Error
                      ? err.message
                      : "Unable to get AI reply right now."
                  );
                })
                .finally(() => setChatLoading(false));
            }}
            onDeleteChatMessage={(messageId) => {
              setChatMessages((prev) => prev.filter((m) => m.id !== messageId));
            }}
            onClearChat={() => {
              setChatMessages([]);
              setChatError(null);
              if (accessToken && activePrediction?.id) {
                void clearSavedPredictionChat(
                  accessToken,
                  activePrediction.id
                ).catch(() => {});
              }
            }}
            onSelectHistory={(pred) => {
              if (
                pred.symbol !== activeSymbol ||
                pred.market !== activeMarket
              ) {
                pendingHistoryPredictionRef.current = pred;
                const slug = encodeURIComponent(pred.symbol.replace("/", "-"));
                navigate(`/chart/${slug}?market=${pred.market}&mode=ai`);
                return;
              }
              if (pred.timeframe && pred.timeframe !== timeframe) {
                setTimeframe(pred.timeframe);
              }
              setActivePrediction(pred);
              setShowPredictionOverlay(true);
            }}
            onDeletePrediction={(predictionId) => {
              setPredictionHistory((prev) =>
                prev.filter((p) => p.id !== predictionId)
              );
              setActivePrediction((prev) =>
                prev?.id === predictionId ? null : prev
              );
              if (accessToken) {
                deleteUserPrediction(accessToken, predictionId).catch(() => {});
              }
            }}
            onQuickWatchAlerts={async (pred) => {
              if (!accessToken) return;
              try {
                if (pred.stop_loss !== null) {
                  await createAlert(accessToken, {
                    symbol: pred.symbol,
                    market: pred.market,
                    condition: "price_near_sl",
                    target_price: pred.stop_loss,
                    proximity_percent: 1.0,
                    prediction_id: pred.id,
                  });
                }
                const tp1 = pred.targets[0];
                if (tp1) {
                  await createAlert(accessToken, {
                    symbol: pred.symbol,
                    market: pred.market,
                    condition: "price_near_target",
                    target_price: tp1.price,
                    proximity_percent: 1.0,
                    prediction_id: pred.id,
                  });
                }
              } catch {
                // non-fatal
              }
            }}
            onToggleOverlay={() => setShowPredictionOverlay((v) => !v)}
            onClose={() => setChartMode("manual")}
          />

          {/* Technical Signals Drawer (Phase 5 Deterministic Engine) */}
          <SignalsDrawer
            open={signalsOpen}
            loading={signalsLoading}
            error={signalsError}
            signals={signalsData}
            mtf={mtfData}
            showSmcOverlay={showSmcOverlay}
            onToggleSmcOverlay={() => setShowSmcOverlay((v) => !v)}
            onRefresh={loadSignals}
            onClose={() => setSignalsOpen(false)}
          />

          {/* TradingView Object Tree Drawer */}
          <ObjectTreeDrawer
            open={objectTreeOpen}
            activeOverlays={activeOverlays}
            activeOscillators={activeOscillators}
            drawings={drawings}
            selectedDrawingId={selectedDrawingId}
            onSelectDrawing={setSelectedDrawingId}
            onEditDrawing={setEditingDrawingId}
            onToggleDrawingHidden={(id) => {
              const target = drawings.find((d) => d.id === id);
              if (target)
                handleUpdateDrawing({ ...target, hidden: !target.hidden });
            }}
            onToggleDrawingLocked={(id) => {
              const target = drawings.find((d) => d.id === id);
              if (target)
                handleUpdateDrawing({ ...target, locked: !target.locked });
            }}
            onDeleteDrawing={handleDeleteDrawing}
            onRemoveOverlay={toggleOverlay}
            onRemoveOscillator={toggleOscillator}
            onOpenIndicatorSettings={(id) => {
              setFocusIndicator(id);
              setSettingsInitialTab("indicators");
              setSettingsModalOpen(true);
            }}
            onClose={() => setObjectTreeOpen(false)}
          />
        </div>

        {/* Footer Disclaimer (NFR-7) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-ink-muted">
          <span>
            {candles.length} bars loaded (cached locally in IndexedDB) · Scroll
            left for older history · Right-click chart for menu · Press{" "}
            <kbd className="rounded border border-subtle px-1 py-0.5 font-mono text-[10px]">
              ?
            </kbd>{" "}
            for shortcuts
          </span>
          <span>Not financial advice — decision support only</span>
        </div>

      {/* Modals & overlays kept inside chartWorkspaceRef so they stay visible in Fullscreen Top Layer */}
      {/* Multi-Market Symbol Search Modal */}
      <SymbolSearchModal
        open={searchModalMode !== null}
        symbols={symbols}
        activeSymbol={
          searchModalMode === "secondary" ? secondarySymbol : activeSymbol
        }
        activeMarket={
          searchModalMode === "secondary" ? secondaryMarket : activeMarket
        }
        activeExchange={activeExchange}
        favoriteSymbols={pinnedSymbols}
        onToggleFavorite={(sym, mkt, exch) => {
          void handleToggleWatchlist(sym, mkt, exch);
        }}
        onClose={() => setSearchModalMode(null)}
        onSelect={(sym, mkt, exch) => {
          void handleModalSelect(sym, mkt, exch);
        }}
      />

      {/* TradingView Left-Sidebar Chart & Indicator Settings Modal */}
      <ChartSettingsModal
        open={settingsModalOpen}
        initialTab={settingsInitialTab}
        focusIndicator={focusIndicator}
        indicatorSettings={indicatorSettings}
        drawingStyle={defaultDrawingStyle}
        appearance={appearance}
        mainHeight={mainHeight}
        onChangeIndicatorSettings={handleUpdateIndicatorSettings}
        onChangeDrawingStyle={handleUpdateDefaultDrawingStyle}
        onChangeAppearance={handleUpdateAppearance}
        onChangeMainHeight={handleMainHeightChange}
        onFitHeights={handleFitHeightsToScreen}
        onResetHeights={handleResetHeights}
        onClose={() => setSettingsModalOpen(false)}
      />

      {/* TradingView 4-Tab Per-Drawing Object Settings Modal (Style / Text / Coordinates / Visibility) */}
      <DrawingSettingsModal
        drawing={editingDrawing}
        onUpdate={handleUpdateDrawing}
        onDelete={handleDeleteDrawing}
        onClose={() => setEditingDrawingId(null)}
      />

      {/* Right-Click Context Menu */}
      <ChartContextMenu
        menu={contextMenu}
        onCopyPrice={(p) => {
          void navigator.clipboard?.writeText(p.toFixed(2));
        }}
        onAddHLine={(price) => {
          const t =
            displayedCandles.length > 0
              ? displayedCandles[displayedCandles.length - 1].time
              : Math.floor(Date.now() / 1000);
          saveDrawings([
            ...drawings,
            {
              id: crypto.randomUUID(),
              tool: "horizontal",
              p1: { time: t, price },
              style: { ...defaultDrawingStyle },
            },
          ]);
        }}
        onResetView={() => {
          setAutoScale(true);
          setResetSignal((n) => n + 1);
        }}
        onGoToDate={() => setGoToDateOpen(true)}
        onOpenSettings={() => {
          setFocusIndicator(null);
          setSettingsInitialTab("symbol");
          setSettingsModalOpen(true);
        }}
        onClose={() => setContextMenu(null)}
      />

      <GoToDateModal
        open={goToDateOpen}
        onJump={(ts) => setJumpToTime(ts)}
        onClose={() => setGoToDateOpen(false)}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      {/* Modern Mobile "More Tools" Bottom Sheet (< lg) */}
      {mobileMoreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-t-2xl border-t border-subtle bg-surface p-4 pb-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-subtle" />
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-bold text-ink">Chart Controls</span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-ink-muted"
              >
                Done
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Pro Tools
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setSearchModalMode("compare");
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-2 font-semibold text-ink"
                  >
                    + Compare
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      if (!replayActive) {
                        setReplayIndex(Math.max(20, Math.floor(candles.length * 0.5)));
                        setReplayPlaying(false);
                        setReplayActive(true);
                      } else {
                        setReplayPlaying(false);
                        setReplayActive(false);
                      }
                    }}
                    className={`rounded-lg border px-2.5 py-2 font-semibold ${
                      replayActive
                        ? "border-purple-500/60 bg-purple-500/15 text-purple-400"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    Replay
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setSignalsOpen(false);
                      setAiPanelTab("chat");
                      setChartMode("ai");
                    }}
                    className={`rounded-lg border px-2.5 py-2 font-semibold ${
                      chartMode === "ai" && aiPanelTab === "chat"
                        ? "border-brand bg-brand/20 text-brand-text"
                        : "border-brand/40 bg-brand/10 text-brand-text"
                    }`}
                  >
                    💬 AI Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setChartMode("manual");
                      setSignalsOpen((o) => !o);
                    }}
                    className={`rounded-lg border px-2.5 py-2 font-semibold ${
                      signalsOpen
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-500"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    Signals
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setObjectTreeOpen((o) => !o);
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-2 font-semibold text-ink"
                  >
                    Layers
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setGoToDateOpen(true);
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-2 font-semibold text-ink"
                  >
                    Go to Date
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      handleSnapshot();
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-2 font-semibold text-ink"
                  >
                    PNG Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      void handleToggleFullscreen();
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-2 font-semibold text-ink"
                  >
                    {isFullscreen ? "Exit Full" : "Fullscreen"}
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Scale &amp; Height
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAutoScale((a) => !a)}
                    className={`rounded-lg border py-2 font-semibold ${
                      autoScale
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink-secondary"
                    }`}
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setScaleMode((m) => (m === "log" ? "normal" : "log"))
                    }
                    className={`rounded-lg border py-2 font-semibold ${
                      scaleMode === "log"
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink-secondary"
                    }`}
                  >
                    Log
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setScaleMode((m) =>
                        m === "percent" ? "normal" : "percent"
                      )
                    }
                    className={`rounded-lg border py-2 font-semibold ${
                      scaleMode === "percent"
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink-secondary"
                    }`}
                  >
                    %
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoScale(true);
                      setResetSignal((n) => n + 1);
                      setMobileMoreOpen(false);
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 py-2 font-semibold text-ink"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleFitHeightsToScreen();
                      setMobileMoreOpen(false);
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 py-2 font-semibold text-ink"
                  >
                    Fit
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Drawing Actions ({drawings.length})
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool((t) =>
                        t === "eraser" ? "cursor" : "eraser"
                      );
                      setMobileMoreOpen(false);
                    }}
                    className={`rounded-lg border py-2 font-semibold ${
                      activeTool === "eraser"
                        ? "border-rose-500 bg-rose-500/15 text-rose-500"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    Eraser
                  </button>
                  <button
                    type="button"
                    onClick={() => setMagnetMode((m) => !m)}
                    className={`rounded-lg border py-2 font-semibold ${
                      magnetMode
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    🧲 Magnet
                  </button>
                  <button
                    type="button"
                    onClick={() => setHideDrawings((h) => !h)}
                    className={`rounded-lg border py-2 font-semibold ${
                      hideDrawings
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    {hideDrawings ? "Show All" : "Hide All"}
                  </button>
                  <button
                    type="button"
                    disabled={undoStack.length === 0 || lockDrawings}
                    onClick={handleUndo}
                    className="rounded-lg border border-subtle bg-surface-muted/60 py-2 font-semibold text-ink disabled:opacity-40"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    disabled={redoStack.length === 0 || lockDrawings}
                    onClick={handleRedo}
                    className="rounded-lg border border-subtle bg-surface-muted/60 py-2 font-semibold text-ink disabled:opacity-40"
                  >
                    Redo
                  </button>
                  <button
                    type="button"
                    disabled={drawings.length === 0 || lockDrawings}
                    onClick={() => {
                      saveDrawings([]);
                      setSelectedDrawingId(null);
                      setMobileMoreOpen(false);
                    }}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 py-2 font-semibold text-rose-500 disabled:opacity-40"
                  >
                    Clear All
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </AppShell>
  );
}
