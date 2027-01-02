import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { AppShell } from "../../components/AppShell";
import { ChartCanvasSkeleton } from "../../components/LoadingSkeletons";
import {
  ChartTypeDropdown,
  IndicatorsDropdown,
  TimeframesDropdown,
} from "../../components/Chart/ChartMenus";
import type { SettingsSection } from "../../components/Chart/ChartSettingsModal";
import {
  ChartContextMenu,
  type ChartContextMenuState,
  GoToDateModal,
  ObjectTreeDrawer,
  ShortcutsModal,
} from "../../components/Chart/ChartToolsModals";
import type { ChartDrawing } from "./drawing/DrawingOverlay";
import {
  ChartDrawingToolbar,
  type DrawingToolbarDock,
} from "../../components/Chart/ChartDrawingToolbar";
import { DrawingStyleBar } from "../../components/Chart/DrawingStyleBar";
import { ChartMarketIntelDock } from "../../components/Chart/ChartMarketIntelDock";

const ChartSettingsModal = lazy(() =>
  import("../../components/Chart/ChartSettingsModal").then((m) => ({
    default: m.ChartSettingsModal,
  }))
);
const DrawingSettingsModal = lazy(() =>
  import("../../components/Chart/DrawingSettingsModal").then((m) => ({
    default: m.DrawingSettingsModal,
  }))
);
const PredictionPanel = lazy(() =>
  import("../../features/vector-engine/panel/VectorPanel").then((m) => ({
    default: m.VectorPanel,
  }))
);
const SignalsDrawer = lazy(() =>
  import("../../features/trend-follower").then((m) => ({
    default: m.TrendFollowerDrawer,
  }))
);
const ChartRightDock = lazy(() =>
  import("../../features/chart-dock").then((m) => ({
    default: m.ChartRightDock,
  }))
);
import {
  ChartRightRail,
  useSymbolDetailsData,
  type RightDockTab,
} from "../../features/chart-dock";
import {
  ReplayControlBar,
  type ReplaySpeed,
  type ReplayStepMode,
  computeNextReplayIndex,
  getReplayIntervalMs,
  readStoredReplaySpeed,
} from "../../features/replay";
const SymbolSearchModal = lazy(() =>
  import("../../components/Chart/SymbolSearchModal").then((m) => ({
    default: m.SymbolSearchModal,
  }))
);
import {
  type CompareSeriesData,
  TradingChart,
} from "./TradingChart/TradingChart";
import {
  DEFAULT_DRAWING_STYLE,
  DEFAULT_INDICATOR_SETTINGS,
  mergeChartAppearance,
  type ChartAppearance,
  type ChartLayoutMode,
  type ChartTemplate,
  type ChartType,
  type DrawingStyle,
  type DrawingTool,
  type IndicatorSettings,
  type PerToolDrawingStyles,
  type PriceScaleModeKey,
  getDrawingToolMeta,
} from "../../components/Chart/chartConstants";
import { playChartTone } from "./TradingChart/chartTransforms";
import {
  OSCILLATOR_INDICATORS,
  OVERLAY_INDICATORS,
  type OhlcvCandle,
  type OscillatorIndicatorId,
  type OverlayIndicatorId,
} from "../../components/Chart/indicators";
import { useAuth } from "../../context/AuthContext";
import {
  type AlertDto,
  type ChatMessageDto,
  type MarketCategory,
  type MarketSymbolInfo,
  type MtfAlignmentDto,
  type PredictionDto,
  type TechnicalSignalsDto,
  addWatchlistSymbol,
  analyzePrediction,
  checkAlerts,
  clearSavedPredictionChat,
  createAlert,
  deleteAlert,
  deleteUserPrediction,
  fetchAlerts,
  fetchMarketCandles,
  fetchMarketSignals,
  fetchMarketSymbols,
  fetchMtfAlignment,
  fetchPredictionChatHistory,
  fetchUserPredictions,
  fetchUserPreferences,
  fetchWatchlist,
  removeWatchlistSymbol,
  saveUserPreferences,
  sendPredictionChat,
  sendSavedPredictionChat,
  updateUserPreferences,
} from "../../lib/api";
import {
  buildCandleCacheKey,
  getCachedCandles,
  mergeCandles,
  saveCachedCandles,
} from "../../lib/candleCache";
import {
  type LiveCandleTick,
  type WsConnectionStatus,
  subscribeToLiveCandles,
} from "../../lib/exchangeWs";


import {
  DEFAULT_FAV_OSCILLATORS,
  DEFAULT_FAV_OVERLAYS,
  DEFAULT_FAV_TIMEFRAMES,
  VALID_MARKETS,
  drawingsStorageKey,
  isCryptoMarket,
  readStored,
  writeStored,
} from "./chartPageHelpers";
import { TrackDrawingSetupModal } from "./TrackDrawingSetupModal";
import { convertAiOverlayToDrawings } from "../../features/vector-engine/convertAiToDrawings";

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

  // Resizable frame heights (compact default on mobile, generous chart focus on desktop)
  const [mainHeight, setMainHeight] = useState<number>(() =>
    readStored(
      "candlemind_main_height",
      typeof window !== "undefined" && window.innerWidth < 640 ? 380 : 560
    )
  );
  const [subHeights, setSubHeights] = useState<Record<string, number>>(() =>
    readStored("candlemind_sub_heights", { rsi: 115, macd: 115 })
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
  const [perToolDrawingStyles, setPerToolDrawingStyles] =
    useState<PerToolDrawingStyles>(() =>
      readStored<PerToolDrawingStyles>("candlemind_per_tool_drawing_styles", {})
    );
  const cloudSyncTimerRef = useRef<number | null>(null);
  const cloudHydratedRef = useRef(false);
  const [appearance, setAppearance] = useState<ChartAppearance>(() =>
    mergeChartAppearance(
      readStored<Partial<ChartAppearance>>("candlemind_chart_appearance", {})
    )
  );
  const [symbolAlerts, setSymbolAlerts] = useState<AlertDto[]>([]);
  const [rightDockTab, setRightDockTab] = useState<RightDockTab>(() =>
    readStored<RightDockTab>(
      "candlemind_right_dock_tab",
      typeof window !== "undefined" && window.innerWidth >= 1280
        ? "watchlist"
        : null
    )
  );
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
  const [trackSetupOpen, setTrackSetupOpen] = useState(false);
  const [trackToast, setTrackToast] = useState<string | null>(null);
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

  // Replay (TradingView-style: idle -> selecting -> active)
  const [replayActive, setReplayActive] = useState(false);
  const [replaySelecting, setReplaySelecting] = useState(false);
  const [replayIndex, setReplayIndex] = useState(100);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>(
    readStoredReplaySpeed
  );
  const [replayStepMode, setReplayStepMode] = useState<ReplayStepMode>({
    kind: "bars",
    count: 1,
  });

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
  const [showDrawingToolbar, setShowDrawingToolbar] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem(
        "candlemind_show_drawing_toolbar_v1"
      );
      if (stored !== null) return stored === "1";
      return window.innerWidth >= 768;
    } catch {
      return true;
    }
  });
  const toggleDrawingToolbar = useCallback((next?: boolean) => {
    setShowDrawingToolbar((prev) => {
      const value = typeof next === "boolean" ? next : !prev;
      try {
        window.localStorage.setItem(
          "candlemind_show_drawing_toolbar_v1",
          value ? "1" : "0"
        );
      } catch {
        // ignore storage errors
      }
      return value;
    });
  }, []);
  const [drawingToolbarDock, setDrawingToolbarDock] =
    useState<DrawingToolbarDock>(() => {
      try {
        const stored = window.localStorage.getItem(
          "candlemind_drawing_toolbar_dock_v1"
        );
        if (
          stored === "left" ||
          stored === "top" ||
          stored === "right" ||
          stored === "bottom"
        ) {
          return stored;
        }
        return "left";
      } catch {
        return "left";
      }
    });
  const [sidebarMode, setSidebarMode] = useState<"tools" | "nav">("tools");
  const handleChangeToolbarDock = useCallback((nextDock: DrawingToolbarDock) => {
    setDrawingToolbarDock(nextDock);
    setShowDrawingToolbar(true);
    try {
      window.localStorage.setItem(
        "candlemind_drawing_toolbar_dock_v1",
        nextDock
      );
      window.localStorage.setItem("candlemind_show_drawing_toolbar_v1", "1");
    } catch {
      // ignore storage errors
    }
    if (nextDock === "left") {
      setSidebarMode("tools");
    }
  }, []);
  const handleToggleToolPanelButton = useCallback(() => {
    if (drawingToolbarDock === "left" && sidebarMode === "nav") {
      setSidebarMode("tools");
      toggleDrawingToolbar(true);
      return;
    }
    toggleDrawingToolbar();
  }, [drawingToolbarDock, sidebarMode, toggleDrawingToolbar]);
  const [pinnedSymbols, setPinnedSymbols] = useState<string[]>([]);

  // Starred Favorites
  const [favTimeframes, setFavTimeframes] = useState<string[]>(() =>
    readStored("candlemind_fav_timeframes", DEFAULT_FAV_TIMEFRAMES)
  );
  const [favOverlays, setFavOverlays] = useState<OverlayIndicatorId[]>(() =>
    readStored("candlemind_fav_indicators", DEFAULT_FAV_OVERLAYS)
  );
  const [favOscillators, setFavOscillators] = useState<OscillatorIndicatorId[]>(
    () => readStored("candlemind_fav_oscillators", DEFAULT_FAV_OSCILLATORS)
  );

  const chartWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const screenshotFnRef = useRef<
    (() => Promise<string | null> | string | null) | null
  >(null);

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
      const subChrome = 42;

      if (oscCount === 0) {
        const nextMain = Math.max(320, Math.round(avail - mainChrome));
        setMainHeight(nextMain);
        if (persist) writeStored("candlemind_main_height", nextMain);
      } else {
        const usable = Math.max(320, avail - mainChrome - oscCount * subChrome);
        const subH = Math.max(
          92,
          Math.min(135, Math.floor((usable * 0.18) / oscCount))
        );
        const mainH = Math.max(320, Math.round(usable - subH * oscCount));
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
    handleMainHeightChange(560);
    const resetSubs: Record<string, number> = {};
    for (const osc of OSCILLATOR_INDICATORS) resetSubs[osc.id] = 115;
    setSubHeights(resetSubs);
    writeStored("candlemind_sub_heights", resetSubs);
  }, [handleMainHeightChange]);

  const scheduleCloudSettingsSync = useCallback(
    (payload: {
      indicatorSettings: IndicatorSettings;
      defaultDrawingStyle: DrawingStyle;
      perToolDrawingStyles: PerToolDrawingStyles;
      appearance: ChartAppearance;
    }) => {
      if (!accessToken) return;
      if (cloudSyncTimerRef.current !== null) {
        window.clearTimeout(cloudSyncTimerRef.current);
      }
      cloudSyncTimerRef.current = window.setTimeout(() => {
        cloudSyncTimerRef.current = null;
        void saveUserPreferences(accessToken, {
          dashboard_config: {
            chart_settings: payload,
          },
        }).catch(() => {});
      }, 600);
    },
    [accessToken]
  );

  // Hydrate saved chart_settings from existing user_preferences table on sign-in
  useEffect(() => {
    if (!accessToken) {
      cloudHydratedRef.current = false;
      return;
    }
    if (cloudHydratedRef.current) return;
    cloudHydratedRef.current = true;
    let cancelled = false;
    fetchUserPreferences(accessToken)
      .then((res) => {
        if (cancelled) return;
        const saved = res.preferences.dashboard_config?.chart_settings as
          | {
              indicatorSettings?: Partial<IndicatorSettings>;
              defaultDrawingStyle?: Partial<DrawingStyle>;
              perToolDrawingStyles?: PerToolDrawingStyles;
              appearance?: Partial<ChartAppearance>;
            }
          | undefined;
        if (saved?.indicatorSettings) {
          const merged = {
            ...DEFAULT_INDICATOR_SETTINGS,
            ...saved.indicatorSettings,
          };
          setIndicatorSettings(merged);
          writeStored("candlemind_indicator_settings", merged);
        }
        if (saved?.defaultDrawingStyle) {
          const merged = {
            ...DEFAULT_DRAWING_STYLE,
            ...saved.defaultDrawingStyle,
          };
          setDefaultDrawingStyle(merged);
          writeStored("candlemind_drawing_style", merged);
        }
        if (saved?.perToolDrawingStyles) {
          setPerToolDrawingStyles(saved.perToolDrawingStyles);
          writeStored(
            "candlemind_per_tool_drawing_styles",
            saved.perToolDrawingStyles
          );
        }
        if (saved?.appearance) {
          const merged = mergeChartAppearance(saved.appearance);
          setAppearance(merged);
          writeStored("candlemind_chart_appearance", merged);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  // Fetch all user alerts for on-chart lines + Alerts right dock panel
  useEffect(() => {
    if (!accessToken) {
      setSymbolAlerts([]);
      return;
    }
    let cancelled = false;
    fetchAlerts(accessToken)
      .then((res) => {
        if (cancelled) return;
        setSymbolAlerts(res.alerts ?? []);
      })
      .catch(() => {
        if (!cancelled) setSymbolAlerts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, activeSymbol]);

  const detailsData = useSymbolDetailsData(
    activeSymbol,
    activeMarket,
    timeframe,
    activeExchange,
    rightDockTab === "watchlist" || signalsOpen || appearance.showLatestNews
  );

  // Price scale keyboard shortcuts (Alt+R, Alt+I, Alt+L, Alt+P)
  useEffect(() => {
    const onAltKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "r") {
        e.preventDefault();
        setResetSignal((n) => n + 1);
      } else if (key === "i") {
        e.preventDefault();
        handleUpdateAppearance({
          ...appearance,
          invertScale: !appearance.invertScale,
        });
      } else if (key === "l") {
        e.preventDefault();
        setScaleMode((prev) => (prev === "log" ? "normal" : "log"));
      } else if (key === "p") {
        e.preventDefault();
        setScaleMode((prev) => (prev === "percent" ? "normal" : "percent"));
      }
    };
    window.addEventListener("keydown", onAltKey);
    return () => window.removeEventListener("keydown", onAltKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appearance]);

  const showToastWithPref = useCallback(
    (msg: string, ms = 5000) => {
      setTrackToast(msg);
      if (appearance.autoHideToasts) {
        window.setTimeout(() => setTrackToast(null), ms);
      }
    },
    [appearance.autoHideToasts]
  );

  const handleToggleRightDockTab = (tab: Exclude<RightDockTab, null>) => {
    setSignalsOpen(false);
    setRightDockTab((prev) => {
      const next = prev === tab ? null : tab;
      writeStored("candlemind_right_dock_tab", next);
      return next;
    });
  };

  const handleCreateDockAlert = useCallback(
    async (payload: {
      symbol: string;
      market: MarketCategory;
      condition: "price_above" | "price_below";
      target_price: number;
    }) => {
      if (!accessToken) return;
      const res = await createAlert(accessToken, payload);
      if (res?.alert) {
        setSymbolAlerts((prev) => [res.alert, ...prev]);
      }
      if (appearance.alertVolumeEnabled) {
        playChartTone(appearance.alertVolume, appearance.tradeSoundPreset);
      }
      showToastWithPref(
        `Alert set ${payload.condition === "price_above" ? "above" : "below"} ${payload.target_price}`
      );
    },
    [
      accessToken,
      appearance.alertVolumeEnabled,
      appearance.alertVolume,
      appearance.tradeSoundPreset,
      showToastWithPref,
    ]
  );

  const handleDeleteDockAlert = useCallback(
    async (id: string) => {
      if (!accessToken) return;
      await deleteAlert(accessToken, id);
      setSymbolAlerts((prev) => prev.filter((a) => a.id !== id));
    },
    [accessToken]
  );

  const handleCheckDockAlerts = useCallback(async () => {
    if (!accessToken) return;
    const res = await checkAlerts(accessToken);
    if (res?.alerts) {
      setSymbolAlerts(res.alerts);
    }
    if (res.triggered > 0 && appearance.alertVolumeEnabled) {
      playChartTone(appearance.alertVolume, appearance.tradeSoundPreset);
    }
    showToastWithPref(
      res.triggered > 0
        ? `${res.triggered} alert(s) triggered!`
        : "All alerts checked — none triggered yet."
    );
  }, [
    accessToken,
    appearance.alertVolumeEnabled,
    appearance.alertVolume,
    appearance.tradeSoundPreset,
    showToastWithPref,
  ]);

  const activeSymbolName = useMemo(() => {
    const found = symbols.find(
      (s) => s.symbol.toUpperCase() === activeSymbol.toUpperCase()
    );
    return found?.name;
  }, [symbols, activeSymbol]);

  const chartAlertsMapped = useMemo(
    () =>
      symbolAlerts
        .filter((a) => a.symbol.toUpperCase() === activeSymbol.toUpperCase())
        .map((a) => ({
          id: a.id,
          target_price: a.target_price,
          condition: a.condition,
          is_active: !a.is_triggered,
          note: a.message,
        })),
    [symbolAlerts, activeSymbol]
  );

  const handleUpdateIndicatorSettings = (next: IndicatorSettings) => {
    setIndicatorSettings(next);
    writeStored("candlemind_indicator_settings", next);
    scheduleCloudSettingsSync({
      indicatorSettings: next,
      defaultDrawingStyle,
      perToolDrawingStyles,
      appearance,
    });
  };

  const handleUpdateDefaultDrawingStyle = (next: DrawingStyle) => {
    setDefaultDrawingStyle(next);
    writeStored("candlemind_drawing_style", next);
    scheduleCloudSettingsSync({
      indicatorSettings,
      defaultDrawingStyle: next,
      perToolDrawingStyles,
      appearance,
    });
  };

  const handleUpdatePerToolStyles = (next: PerToolDrawingStyles) => {
    setPerToolDrawingStyles(next);
    writeStored("candlemind_per_tool_drawing_styles", next);
    scheduleCloudSettingsSync({
      indicatorSettings,
      defaultDrawingStyle,
      perToolDrawingStyles: next,
      appearance,
    });
  };

  const handleUpdateAppearance = (next: ChartAppearance) => {
    setAppearance(next);
    writeStored("candlemind_chart_appearance", next);
    scheduleCloudSettingsSync({
      indicatorSettings,
      defaultDrawingStyle,
      perToolDrawingStyles,
      appearance: next,
    });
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
  }, [computeAutoFitHeights, isFullscreen, chartMode, activeOscillators.length]);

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

  // Auto-sync chart indicators to the AI playbook's selectedIndicators (with keyword fallback for legacy cached predictions)
  useEffect(() => {
    if (chartMode === "ai" && activePrediction) {
      if (!manualIndicatorsRef.current) {
        manualIndicatorsRef.current = {
          overlays: activeOverlays,
          oscillators: activeOscillators,
        };
      }
      const selected = (
        activePrediction.chart_tools?.selectedIndicators ??
        activePrediction.execution_plan?.entryConfirmation?.selectedIndicators ??
        []
      ).map((s) => s.toLowerCase());

      let nextOverlays: OverlayIndicatorId[];
      let nextOscillators: OscillatorIndicatorId[];

      if (selected.length > 0) {
        const overlays: OverlayIndicatorId[] = ["volume"];
        const pushOverlay = (id: OverlayIndicatorId) => {
          if (!overlays.includes(id)) overlays.push(id);
        };
        const oscillators: OscillatorIndicatorId[] = [];
        const pushOsc = (id: OscillatorIndicatorId) => {
          if (!oscillators.includes(id)) oscillators.push(id);
        };

        for (const label of selected) {
          if (label.includes("ema")) pushOverlay("ema");
          if (label.includes("supertrend")) pushOverlay("supertrend");
          if (label.includes("bollinger") || label === "bb" || label.startsWith("bb ")) pushOverlay("bb");
          if (label.includes("keltner")) pushOverlay("keltner");
          if (label.includes("donchian")) pushOverlay("donchian");
          if (label.includes("vwap")) pushOverlay("vwap");
          if (label.includes("vpvr") || label.includes("poc")) pushOverlay("vpvr");
          if (label.includes("parabolic") || label.includes("psar") || label === "sar") pushOverlay("psar");
          if (label.includes("ichimoku")) pushOverlay("ichimoku");

          if (label.includes("adx")) pushOsc("adx");
          if (label.includes("mfi")) pushOsc("mfi");
          if (label.includes("obv")) pushOsc("obv");
          if (label.includes("cmf")) pushOsc("cmf");
          if (label.includes("a/d") || label.includes("ad_line")) pushOsc("ad_line");
          if (label.includes("stochrsi") || label.includes("stoch_rsi")) pushOsc("stoch_rsi");
          if (label.includes("tsi")) pushOsc("tsi");
          if (label.includes("macd")) pushOsc("macd");
          if (label.includes("rsi") && !label.includes("stoch")) pushOsc("rsi");
          if (label.includes("atr")) pushOsc("atr");
        }

        const hasTrendOverlay = overlays.some((id) => id !== "volume");
        if (!hasTrendOverlay) pushOverlay("ema");

        nextOverlays = overlays.slice(0, 4);
        nextOscillators = oscillators.length > 0 ? oscillators.slice(0, 2) : ["rsi"];
      } else {
        const corpus = `${activePrediction.headline} ${activePrediction.explanation} ${activePrediction.risk_warnings.join(" ")}`.toLowerCase();
        nextOverlays = ["ema", "volume"];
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
        nextOscillators = [];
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

      // 2. Fetch full inception history on macro timeframes (1d/3d -> 5000 bars; 1w/1M/3M/6M/12M -> 2000 bars)
      const isFullHistoryTf =
        timeframe === "1d" ||
        timeframe === "3d" ||
        timeframe === "1w" ||
        timeframe === "1M" ||
        timeframe === "3M" ||
        timeframe === "6M" ||
        timeframe === "12M";
      const desiredLimit =
        timeframe === "1d" || timeframe === "3d"
          ? 5000
          : isFullHistoryTf
            ? 2000
            : 1000;
      const fetchWithRetry = async () => {
        try {
          return await fetchMarketCandles(
            activeSymbol,
            timeframe,
            desiredLimit,
            activeMarket,
            undefined,
            activeExchange
          );
        } catch {
          await new Promise((r) => setTimeout(r, 700));
          return await fetchMarketCandles(
            activeSymbol,
            timeframe,
            Math.min(desiredLimit, 500),
            activeMarket,
            undefined,
            activeExchange
          );
        }
      };

      try {
        const res = await fetchWithRetry();
        if (!active) return;
        const incoming: OhlcvCandle[] = res.candles
          .map((c) => ({
            time: c.time,
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close),
            volume: Number(c.volume),
          }))
          .sort((a, b) => a.time - b.time);
        // For macro/full-history timeframes, replace stale IndexedDB cache completely so misaligned
        // historical buckets or phantom WS candles never linger on the chart.
        const merged = isFullHistoryTf
          ? incoming
          : mergeCandles(cached?.candles ?? [], incoming);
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
      candles.length >= 10000 ||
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

  // Replay interval timer (supports 0.1x–10x speeds and bars / session-close steps)
  useEffect(() => {
    if (!replayActive || replaySelecting || !replayPlaying) return;
    const ms = getReplayIntervalMs(replaySpeed);
    const id = setInterval(() => {
      setReplayIndex((idx) => {
        if (idx >= candles.length) {
          setReplayPlaying(false);
          return candles.length;
        }
        const nextIdx = computeNextReplayIndex(candles, idx, replayStepMode);
        if (nextIdx >= candles.length) {
          setReplayPlaying(false);
        }
        return nextIdx;
      });
    }, ms);
    return () => clearInterval(id);
  }, [replayActive, replaySelecting, replayPlaying, replaySpeed, replayStepMode, candles]);

  // Replay keyboard shortcuts (Shift+Space = play/pause, Shift+ArrowRight = step forward)
  useEffect(() => {
    if (!replayActive || replaySelecting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.shiftKey && e.code === "Space") {
        e.preventDefault();
        setReplayPlaying((p) => !p);
      } else if (e.shiftKey && e.key === "ArrowRight") {
        e.preventDefault();
        setReplayPlaying(false);
        setReplayIndex((idx) =>
          computeNextReplayIndex(candles, idx, replayStepMode)
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [replayActive, replaySelecting, replayStepMode, candles]);

  const displayedCandles = useMemo(() => {
    if (!replayActive || replaySelecting) return candles;
    return candles.slice(0, Math.max(10, Math.min(replayIndex, candles.length)));
  }, [candles, replayActive, replaySelecting, replayIndex]);

  const handleQuickCreateAlert = useCallback(
    async (price: number) => {
      if (!accessToken || !Number.isFinite(price) || price <= 0) return;
      const last =
        displayedCandles.length > 0
          ? displayedCandles[displayedCandles.length - 1].close
          : price;
      const condition: "price_above" | "price_below" =
        price >= last ? "price_above" : "price_below";
      try {
        const res = await createAlert(accessToken, {
          symbol: activeSymbol,
          market: activeMarket,
          condition,
          target_price: Number(price.toFixed(price < 1 ? 6 : 2)),
        });
        if (res?.alert) {
          setSymbolAlerts((prev) => [res.alert, ...prev]);
        }
        if (appearance.alertVolumeEnabled) {
          playChartTone(appearance.alertVolume, appearance.tradeSoundPreset);
        }
        showToastWithPref(
          `Alert set ${condition === "price_above" ? "above" : "below"} ${price.toFixed(price < 1 ? 4 : 2)}`
        );
      } catch {
        showToastWithPref("Could not create alert.");
      }
    },
    [
      accessToken,
      activeSymbol,
      activeMarket,
      displayedCandles,
      appearance.alertVolumeEnabled,
      appearance.alertVolume,
      appearance.tradeSoundPreset,
      showToastWithPref,
    ]
  );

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
    handleUpdateAppearance(mergeChartAppearance(tpl.appearance));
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

  async function handleSnapshot() {
    const dataUrl = await screenshotFnRef.current?.();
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

  const [chartMoreOpen, setChartMoreOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState("");
  const chartMoreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!chartMoreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (
        chartMoreRef.current &&
        !chartMoreRef.current.contains(e.target as Node)
      ) {
        setChartMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setChartMoreOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [chartMoreOpen]);

  const activeToolMeta = getDrawingToolMeta(activeTool);

  const toolbarVisible =
    showDrawingToolbar &&
    (drawingToolbarDock !== "left" || sidebarMode === "tools");

  const renderDrawingToolbar = (
    dockOverride: DrawingToolbarDock,
    inMainSidebar: boolean
  ) => (
    <ChartDrawingToolbar
      activeTool={activeTool}
      onSelectTool={(tool) => {
        setActiveTool(tool);
        if (tool !== "cursor") setChartMode("manual");
      }}
      magnetMode={magnetMode}
      onToggleMagnet={() => setMagnetMode((v) => !v)}
      drawingsLocked={lockDrawings}
      onToggleLock={() => setLockDrawings((v) => !v)}
      drawingsHidden={hideDrawings}
      onToggleHidden={() => setHideDrawings((v) => !v)}
      onClearAll={() => {
        if (drawings.length > 0) saveDrawings([]);
      }}
      onHidePanel={() => {
        if (inMainSidebar) {
          setSidebarMode("nav");
        } else {
          toggleDrawingToolbar(false);
        }
      }}
      autoFibActive={activeOverlays.includes("fibonacci")}
      onToggleAutoFib={() => toggleOverlay("fibonacci")}
      drawingCount={drawings.length}
      dock={dockOverride}
      onChangeDock={handleChangeToolbarDock}
      inMainSidebar={inMainSidebar}
      onBackToSidebar={
        inMainSidebar ? () => setSidebarMode("nav") : undefined
      }
      canUndo={undoStack.length > 0 && !lockDrawings}
      canRedo={redoStack.length > 0 && !lockDrawings}
      onUndo={handleUndo}
      onRedo={handleRedo}
    />
  );

  const leftSidebarOverride =
    toolbarVisible && drawingToolbarDock === "left"
      ? renderDrawingToolbar("left", true)
      : undefined;

  const chartHeaderContent = (
    <>
      {/* ─── Mobile Unified Single Top Bar (< lg) ─── */}
      <div className="flex w-full items-center justify-between gap-1.5 lg:hidden">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSearchModalMode("primary")}
            className="inline-flex min-w-0 items-center gap-1 rounded-lg border border-subtle bg-surface-muted px-2 py-1 text-xs font-bold text-ink"
          >
            <span className="truncate max-w-[130px] sm:max-w-[180px]">
              {activeSymbol}
            </span>
            <span className="hidden rounded bg-brand/15 px-1 py-0.5 text-[9px] font-bold uppercase text-brand-text sm:inline">
              {activeMarket}
            </span>
          </button>

          {livePrice !== null && (
            <span className="hidden items-center gap-1 rounded-lg border border-subtle bg-surface-muted/70 px-1.5 py-1 font-mono text-[11px] font-bold text-ink sm:inline-flex">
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
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <TimeframesDropdown
            value={timeframe}
            favorites={favTimeframes}
            onSelect={setTimeframe}
            onToggleFavorite={toggleFavoriteTimeframe}
          />
          <IndicatorsDropdown
            compactOnMobile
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
            onClick={() => setMobileMoreOpen(true)}
            aria-label="More chart tools"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle bg-surface-muted/80 text-sm font-bold text-ink"
          >
            ⋯
          </button>
        </div>
      </div>

      {/* ─── Desktop Unified Single Top Bar (lg+) ─── */}
      <div className="hidden w-full items-center justify-between gap-2 lg:flex">
        {/* Left/Center Primary Controls + Starred Tabs */}
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSearchModalMode("primary")}
            title="Search all 9 market categories (shortcut: /)"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted px-2.5 py-1 text-xs font-bold text-ink transition hover:border-brand/60"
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
            <span className="rounded bg-brand/15 px-1 py-0.5 text-[9px] font-bold uppercase text-brand-text">
              {activeMarket}
            </span>
            <span className="text-[10px] text-ink-muted">▾</span>
          </button>

          {livePrice !== null && (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted/70 px-2 py-1 font-mono text-xs font-bold text-ink">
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

          <div className="mx-0.5 h-5 w-px shrink-0 bg-subtle" />

          {/* Starred Timeframe Tabs + Timeframe Dropdown */}
          <div className="flex shrink-0 items-center gap-0.5">
            {favTimeframes.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`rounded-md px-1.5 py-1 text-xs font-semibold transition ${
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

          <ChartTypeDropdown value={chartType} onSelect={setChartType} />

          {/* Starred Indicator Tabs (xl+) + Indicators Dropdown */}
          <div className="hidden items-center gap-1 xl:flex">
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
                  className={`shrink-0 rounded-lg border px-2 py-1 text-xs font-semibold transition ${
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
                  className={`shrink-0 rounded-lg border px-2 py-1 text-xs font-semibold transition ${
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

          <IndicatorsDropdown
            compactOnMobile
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
              setChartMode("manual");
              setSignalsOpen((o) => !o);
            }}
            title="Open TrendFollower (Technical Signals, Patterns, MTF & SMC Engine)"
            className={`shrink-0 rounded-lg border px-2 py-1 text-xs font-semibold transition ${
              signalsOpen
                ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-500"
                : "border-subtle bg-surface-muted/70 text-ink-secondary hover:border-brand/50 hover:text-ink"
            }`}
          >
            Signals
          </button>

          <button
            type="button"
            onClick={() => {
              if (!replayActive) {
                setReplayPlaying(false);
                setReplaySelecting(true);
                setReplayActive(true);
              } else {
                setReplayPlaying(false);
                setReplaySelecting(false);
                setReplayActive(false);
              }
            }}
            title="Replay historical price action"
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
              replayActive
                ? "border-ink bg-ink text-canvas"
                : "border-subtle bg-surface-muted/70 text-ink-secondary hover:border-brand/50 hover:text-ink"
            }`}
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="11 19 2 12 11 5 11 19" />
              <polygon points="22 19 13 12 22 5 22 19" />
            </svg>
            <span>Replay</span>
          </button>
        </div>

        {/* Right Compact Controls: More Dropdown + Icon Actions */}
        <div className="flex shrink-0 items-center gap-1">
          <div ref={chartMoreRef} className="relative">
            <button
              type="button"
              onClick={() => setChartMoreOpen((o) => !o)}
              aria-expanded={chartMoreOpen}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                chartMoreOpen || compareData || objectTreeOpen
                  ? "border-brand/60 bg-brand/15 text-brand-text"
                  : "border-subtle bg-surface-muted/70 text-ink-secondary hover:border-brand/50 hover:text-ink"
              }`}
            >
              <span>More</span>
              <span className="text-[10px]">▾</span>
            </button>

            {chartMoreOpen && (
              <div className="absolute right-0 top-full z-[70] mt-1.5 w-72 max-h-[80vh] overflow-y-auto rounded-xl border border-subtle bg-surface p-2.5 text-xs shadow-2xl">
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Tools &amp; Views
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setChartMoreOpen(false);
                      setSearchModalMode("compare");
                    }}
                    className={`rounded-lg border px-2 py-1.5 text-left font-semibold transition ${
                      compareData
                        ? "border-sky-500/60 bg-sky-500/15 text-sky-400"
                        : "border-subtle bg-surface-muted/60 text-ink-secondary hover:text-ink"
                    }`}
                  >
                    + Compare
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChartMoreOpen(false);
                      setObjectTreeOpen((o) => !o);
                    }}
                    className={`rounded-lg border px-2 py-1.5 text-left font-semibold transition ${
                      objectTreeOpen
                        ? "border-brand/60 bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink-secondary hover:text-ink"
                    }`}
                  >
                    Layers
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChartMoreOpen(false);
                      setGoToDateOpen(true);
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 px-2 py-1.5 text-left font-semibold text-ink-secondary hover:text-ink"
                  >
                    Go to Date
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChartMoreOpen(false);
                      handleFitHeightsToScreen();
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 px-2 py-1.5 text-left font-semibold text-ink-secondary hover:text-ink"
                  >
                    Fit Heights
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChartMoreOpen(false);
                      handleToggleToolPanelButton();
                    }}
                    className={`rounded-lg border px-2 py-1.5 text-left font-semibold transition ${
                      toolbarVisible
                        ? "border-brand/50 bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {toolbarVisible ? "Hide Tools" : "Show Tools"}
                  </button>
                </div>

                {/* Layout Selector */}
                <div className="mt-3 border-t border-subtle pt-2.5">
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Layout
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { id: "single", label: "1" },
                        { id: "split_h", label: "Split H" },
                        { id: "split_v", label: "Split V" },
                        { id: "grid_4", label: "4 Grid" },
                      ] as { id: ChartLayoutMode; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setLayoutMode(opt.id);
                          setChartMoreOpen(false);
                        }}
                        className={`rounded-md border py-1 text-[11px] font-semibold transition ${
                          layoutMode === opt.id
                            ? "border-brand bg-brand/15 text-brand-text"
                            : "border-subtle bg-surface-muted/50 text-ink-secondary hover:text-ink"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Scale Controls */}
                <div className="mt-3 border-t border-subtle pt-2.5">
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Scale
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    <button
                      type="button"
                      onClick={() => setAutoScale((a) => !a)}
                      className={`rounded-md border py-1 text-[11px] font-semibold transition ${
                        autoScale
                          ? "border-brand bg-brand/15 text-brand-text"
                          : "border-subtle bg-surface-muted/50 text-ink-secondary hover:text-ink"
                      }`}
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setScaleMode((m) => (m === "log" ? "normal" : "log"))
                      }
                      className={`rounded-md border py-1 text-[11px] font-semibold transition ${
                        scaleMode === "log"
                          ? "border-brand bg-brand/15 text-brand-text"
                          : "border-subtle bg-surface-muted/50 text-ink-secondary hover:text-ink"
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
                      className={`rounded-md border py-1 text-[11px] font-semibold transition ${
                        scaleMode === "percent"
                          ? "border-brand bg-brand/15 text-brand-text"
                          : "border-subtle bg-surface-muted/50 text-ink-secondary hover:text-ink"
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
                      className="rounded-md border border-subtle bg-surface-muted/50 py-1 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                {/* Templates */}
                <div className="mt-3 border-t border-subtle pt-2.5">
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Templates
                  </div>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={newTemplateName}
                      onChange={(e) => setNewTemplateName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newTemplateName.trim()) {
                          handleSaveTemplate(newTemplateName.trim());
                          setNewTemplateName("");
                        }
                      }}
                      placeholder="Template name..."
                      className="min-w-0 flex-1 rounded-md border border-subtle bg-surface-muted/60 px-2 py-1 text-[11px] text-ink focus:border-brand focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!newTemplateName.trim()}
                      onClick={() => {
                        if (newTemplateName.trim()) {
                          handleSaveTemplate(newTemplateName.trim());
                          setNewTemplateName("");
                        }
                      }}
                      className="rounded-md bg-brand px-2.5 py-1 text-[11px] font-semibold text-canvas disabled:opacity-40"
                    >
                      Save
                    </button>
                  </div>
                  {templates.length > 0 && (
                    <div className="mt-1.5 max-h-32 space-y-1 overflow-y-auto">
                      {templates.map((tpl) => (
                        <div
                          key={tpl.id}
                          className="flex items-center justify-between gap-1 rounded-md border border-subtle/70 bg-surface-muted/40 px-2 py-1"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              handleApplyTemplate(tpl);
                              setChartMoreOpen(false);
                            }}
                            className="min-w-0 flex-1 truncate text-left text-[11px] font-medium text-ink hover:text-brand-text"
                          >
                            {tpl.name}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${tpl.name}`}
                            onClick={() => handleDeleteTemplate(tpl.id)}
                            className="text-[11px] text-ink-muted hover:text-rose-400"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setFocusIndicator(null);
              setSettingsInitialTab("symbol");
              setSettingsModalOpen(true);
            }}
            title="Chart, Indicator & Drawing Settings"
            aria-label="Chart settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle bg-surface-muted/70 text-ink-secondary transition hover:border-brand/50 hover:text-ink"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => void handleSnapshot()}
            title="Download PNG Snapshot"
            aria-label="Download PNG Snapshot"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle bg-surface-muted/70 text-ink-secondary transition hover:border-brand/50 hover:text-ink"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Chart"}
            aria-label={isFullscreen ? "Exit Fullscreen" : "Fullscreen Chart"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle bg-surface-muted/70 text-ink-secondary transition hover:border-brand/50 hover:text-ink"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {isFullscreen ? (
                <>
                  <path d="M8 3v3a2 2 0 0 1-2 2H3" />
                  <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
                  <path d="M3 16h3a2 2 0 0 1 2 2v3" />
                  <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
                </>
              ) : (
                <>
                  <path d="M15 3h6v6" />
                  <path d="M9 21H3v-6" />
                  <path d="M21 3l-7 7" />
                  <path d="M3 21l7-7" />
                </>
              )}
            </svg>
          </button>
        </div>
      </div>
    </>
  );

  return (
    <AppShell
      title={`Chart · ${activeSymbol}`}
      fullWidth
      compactLogo
      headerContent={chartHeaderContent}
      leftSidebarOverride={leftSidebarOverride}
    >
      <div
        ref={chartWorkspaceRef}
        className={`flex flex-col gap-2 ${
          isFullscreen ? "h-screen overflow-y-auto bg-canvas p-3" : ""
        }`}
      >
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

        {/* ─── Main Workspace (Chart Grid + Optional Docked Toolbar + Optional Object Tree Drawer) ─── */}
        <div
          ref={workspaceRowRef}
          className="flex flex-1 flex-col gap-2 lg:flex-row lg:items-start"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {/* Mobile fallback when docked to desktop left sidebar */}
            {toolbarVisible && drawingToolbarDock === "left" && (
              <div className="md:hidden">
                {renderDrawingToolbar("top", false)}
              </div>
            )}

            {/* Top docked toolbar */}
            {toolbarVisible && drawingToolbarDock === "top" && (
              <div>{renderDrawingToolbar("top", false)}</div>
            )}

            <div className="flex min-w-0 flex-1 items-start gap-2">
              <div
                className={`min-w-0 flex-1 ${
                  layoutMode === "split_h" || layoutMode === "grid_4"
                    ? "grid grid-cols-1 gap-2 lg:grid-cols-2"
                    : "flex flex-col gap-2"
                }`}
              >
            {/* Primary Chart */}
            <div
              className="relative"
              onMouseDownCapture={() => {
                if (drawingToolbarDock === "left" && sidebarMode === "nav") {
                  setSidebarMode("tools");
                  toggleDrawingToolbar(true);
                }
              }}
            >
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
                      Drawing Mode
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

                  {chartMode === "manual" && appearance.showQuickTrackButton !== false && (
                    <button
                      type="button"
                      onClick={() => setTrackSetupOpen(true)}
                      title="Save drawing setup to Watcher"
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-500 shadow-md backdrop-blur-sm transition hover:bg-emerald-500/25 sm:px-2.5 sm:text-xs"
                    >
                      + <span className="hidden sm:inline">Track Setup</span>
                    </button>
                  )}
                </div>
              )}

              {trackToast && (
                <div className="absolute right-2 top-12 z-30 flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-surface/95 px-3 py-1.5 text-[11px] text-emerald-500 shadow-lg backdrop-blur sm:right-16">
                  <span>{trackToast}</span>
                  <button
                    type="button"
                    onClick={() => navigate("/watcher")}
                    className="font-bold underline hover:text-emerald-400"
                  >
                    View →
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrackToast(null)}
                    className="ml-1 text-ink-muted hover:text-ink"
                    aria-label="Dismiss"
                  >
                    ✕
                  </button>
                </div>
              )}

              <div className="relative">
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
                  symbolName={activeSymbolName}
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
                  perToolStyles={perToolDrawingStyles}
                  magnetMode={magnetMode}
                  drawings={drawings}
                  hideDrawings={hideDrawings || chartMode === "ai"}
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
                  symbolAlerts={chartAlertsMapped}
                  symbolPredictions={predictionHistory.filter(
                    (p) => p.symbol.toUpperCase() === activeSymbol.toUpperCase()
                  )}
                  symbolNews={detailsData.news}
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
                  onQuickCreateAlert={
                    accessToken
                      ? (p) => {
                          void handleQuickCreateAlert(p);
                        }
                      : undefined
                  }
                  onToggleScaleMode={setScaleMode}
                  onToggleAutoScale={() => setAutoScale((v) => !v)}
                  onResetView={() => setResetSignal((n) => n + 1)}
                  onChangeAppearance={handleUpdateAppearance}
                  onOpenSettingsTab={(tab) => {
                    setSettingsInitialTab(tab);
                    setSettingsModalOpen(true);
                  }}
                  onContextMenuPrice={setContextMenu}
                  onRegisterScreenshot={(fn) => {
                    screenshotFnRef.current = fn;
                  }}
                  onVisibleRangeChange={handleChartVisibleRangeChange}
                  replayMode={
                    replayActive
                      ? replaySelecting
                        ? "selecting"
                        : "active"
                      : "off"
                  }
                  onSelectReplayBar={(barIndex) => {
                    setReplayIndex(Math.min(candles.length, barIndex));
                    setReplaySelecting(false);
                    setReplayPlaying(false);
                  }}
                  onCancelReplaySelect={() => {
                    setReplaySelecting(false);
                    if (replayIndex >= candles.length) {
                      setReplayActive(false);
                    }
                  }}
                />
              )}

              {/* TradingView-style Bottom Replay Control Bar */}
              {replayActive && (
                <ReplayControlBar
                  timeframe={timeframe}
                  displayedCount={displayedCandles.length}
                  totalCount={candles.length}
                  selectingBar={replaySelecting}
                  playing={replayPlaying}
                  speed={replaySpeed}
                  stepMode={replayStepMode}
                  onStartSelectBar={() => {
                    setReplayPlaying(false);
                    setReplaySelecting(true);
                  }}
                  onJumpToDate={(dateStr) => {
                    const ts = Math.floor(new Date(dateStr).getTime() / 1000);
                    if (!Number.isFinite(ts) || candles.length === 0) return;
                    let target = candles.findIndex((c) => c.time >= ts);
                    if (target < 0) target = candles.length - 1;
                    setReplayIndex(
                      Math.max(Math.min(10, candles.length), target + 1)
                    );
                    setReplaySelecting(false);
                    setReplayPlaying(false);
                  }}
                  onStartFromFirst={() => {
                    setReplayIndex(Math.min(20, candles.length));
                    setReplaySelecting(false);
                    setReplayPlaying(false);
                  }}
                  onRandomBar={() => {
                    if (candles.length <= 25) return;
                    const minStart = 20;
                    const maxStart = Math.max(minStart + 1, candles.length - 20);
                    const rand =
                      minStart +
                      Math.floor(Math.random() * (maxStart - minStart));
                    setReplayIndex(rand);
                    setReplaySelecting(false);
                    setReplayPlaying(false);
                  }}
                  onTogglePlay={() => setReplayPlaying((p) => !p)}
                  onSpeedChange={setReplaySpeed}
                  onStepModeChange={setReplayStepMode}
                  onStepForward={() => {
                    setReplayPlaying(false);
                    setReplayIndex((idx) =>
                      computeNextReplayIndex(candles, idx, replayStepMode)
                    );
                  }}
                  onJumpToRealtime={() => {
                    setReplayPlaying(false);
                    setReplaySelecting(false);
                    setReplayActive(false);
                    setReplayIndex(candles.length);
                  }}
                  onExit={() => {
                    setReplayPlaying(false);
                    setReplaySelecting(false);
                    setReplayActive(false);
                  }}
                />
              )}
              </div>

              {/* Liquidation Heat Map & Market Intel / On-Chain Dock (below main chart & indicators) */}
              {!isFullscreen && (
                <ChartMarketIntelDock
                  symbol={activeSymbol}
                  market={activeMarket}
                  timeframe={timeframe}
                  candles={displayedCandles}
                  currentPrice={
                    latestTick?.close ??
                    (displayedCandles.length > 0
                      ? displayedCandles[displayedCandles.length - 1].close
                      : null)
                  }
                  onSelectMarket={(sym, mkt, exch) => {
                    void handleModalSelect(sym, mkt, exch);
                  }}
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

              {/* Right docked toolbar */}
              {toolbarVisible && drawingToolbarDock === "right" && (
                <div className="hidden md:block">
                  {renderDrawingToolbar("right", false)}
                </div>
              )}
            </div>

            {/* Right docked mobile fallback */}
            {toolbarVisible && drawingToolbarDock === "right" && (
              <div className="md:hidden">
                {renderDrawingToolbar("bottom", false)}
              </div>
            )}

            {/* Bottom docked toolbar (renders as fixed floating viewport dock via portal) */}
            {toolbarVisible &&
              drawingToolbarDock === "bottom" &&
              renderDrawingToolbar("bottom", false)}
          </div>

          {/* AI Mode Assistant Drawer (Prediction + AI Chat Panel) */}
          {predictionOpen && (
          <Suspense fallback={null}>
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
            onCopyToDrawing={() => {
              if (!activePrediction || activePrediction.direction === "no_trade") {
                return;
              }
              const overlayObj = {
                id: activePrediction.id,
                direction: activePrediction.direction,
                entry: activePrediction.entry_price,
                stopLoss: activePrediction.stop_loss,
                targets: activePrediction.targets,
                createdAt: activePrediction.created_at,
                timeframe: activePrediction.timeframe,
                timeHorizonHours: activePrediction.time_horizon_hours ?? null,
                entryZone: activePrediction.entry_zone ?? null,
                executionPlan: activePrediction.execution_plan ?? null,
                chartTools: activePrediction.chart_tools ?? null,
              };
              const { drawings: copied, primaryPositionId } =
                convertAiOverlayToDrawings({
                  overlay: overlayObj,
                  candles,
                  timeframe,
                });
              if (copied.length === 0) return;
              saveDrawings([...drawings, ...copied]);
              setChartMode("manual");
              setActiveTool("cursor");
              if (primaryPositionId) setSelectedDrawingId(primaryPositionId);
              setTrackToast(
                `Copied ${copied.length} AI drawings to Drawing Mode — drag handles to edit (Ctrl+Z to undo).`
              );
              window.setTimeout(() => setTrackToast(null), 5000);
            }}
            onToggleOverlay={() => setShowPredictionOverlay((v) => !v)}
            onClose={() => setChartMode("manual")}
          />
          </Suspense>
          )}

          {/* Technical Signals Drawer (Phase 5 Deterministic Engine) */}
          {signalsOpen && (
          <Suspense fallback={null}>
          <SignalsDrawer
            open={signalsOpen}
            symbol={activeSymbol}
            timeframe={timeframe}
            loading={signalsLoading}
            error={signalsError}
            signals={signalsData}
            mtf={mtfData}
            dailyCandles={detailsData.dailyCandles}
            currentPrice={
              latestTick?.close ??
              (displayedCandles.length > 0
                ? displayedCandles[displayedCandles.length - 1].close
                : null)
            }
            showSmcOverlay={showSmcOverlay}
            onToggleSmcOverlay={() => setShowSmcOverlay((v) => !v)}
            onRefresh={loadSignals}
            onClose={() => setSignalsOpen(false)}
          />
          </Suspense>
          )}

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

          {/* TradingView Right Dock (Watchlist & Symbol Details / Alerts & Log / Object Tree) */}
          {rightDockTab && !predictionOpen && !signalsOpen && (
            <Suspense fallback={null}>
              <ChartRightDock
                activeTab={rightDockTab}
                activeSymbol={activeSymbol}
                symbolName={activeSymbolName}
                activeMarket={activeMarket}
                currentPrice={
                  latestTick?.close ??
                  (displayedCandles.length > 0
                    ? displayedCandles[displayedCandles.length - 1].close
                    : null)
                }
                changePct24h={(() => {
                  const found = symbols.find(
                    (s) =>
                      s.symbol.toUpperCase() === activeSymbol.toUpperCase() &&
                      s.market === activeMarket
                  );
                  const catalogChg =
                    found?.change_24h_percent !== null &&
                    found?.change_24h_percent !== undefined
                      ? Number(found.change_24h_percent)
                      : NaN;
                  if (Number.isFinite(catalogChg)) return catalogChg;
                  const dc = detailsData.dailyCandles;
                  if (dc.length >= 2) {
                    const prev = dc[dc.length - 2].close;
                    const curr = latestTick?.close ?? dc[dc.length - 1].close;
                    if (prev > 0) return ((curr - prev) / prev) * 100;
                  }
                  return null;
                })()}
                volume24h={
                  displayedCandles.length > 0
                    ? displayedCandles[displayedCandles.length - 1].volume
                    : null
                }
                timezone={appearance.timezone}
                pinnedSymbols={pinnedSymbols}
                symbolCatalog={symbols}
                detailsData={detailsData}
                alerts={symbolAlerts}
                drawings={drawings}
                selectedDrawingId={selectedDrawingId}
                onClose={() => {
                  setRightDockTab(null);
                  writeStored("candlemind_right_dock_tab", null);
                }}
                onSelectSymbol={(sym, mkt, exch) => {
                  void handleModalSelect(sym, mkt, exch);
                }}
                onAddSymbolClick={() => setSearchModalMode("primary")}
                onRemoveSymbol={(sym, mkt, exch) => {
                  void handleToggleWatchlist(sym, mkt, exch);
                }}
                onCreateAlert={handleCreateDockAlert}
                onDeleteAlert={handleDeleteDockAlert}
                onCheckAlerts={handleCheckDockAlerts}
                onSelectDrawing={setSelectedDrawingId}
                onDeleteDrawing={handleDeleteDrawing}
              />
            </Suspense>
          )}

          {/* Slim TradingView Vertical Right Icon Rail */}
          <ChartRightRail
            activeTab={predictionOpen || signalsOpen ? null : rightDockTab}
            triggeredAlertsCount={
              symbolAlerts.filter((a) => a.is_triggered).length
            }
            aiModeActive={predictionOpen}
            signalsOpen={signalsOpen}
            onSelectTab={(tab) => {
              if (predictionOpen) {
                setChartMode("manual");
              }
              handleToggleRightDockTab(tab);
            }}
            onToggleAiMode={() => {
              setSignalsOpen(false);
              setChartMode((m) => (m === "ai" ? "manual" : "ai"));
            }}
            onOpenSignals={() => {
              setChartMode("manual");
              setRightDockTab(null);
              writeStored("candlemind_right_dock_tab", null);
              setSignalsOpen((v) => !v);
            }}
            onOpenCandleRadar={() => navigate("/candle-radar")}
            onOpenSettings={() => {
              setSettingsInitialTab("symbol");
              setSettingsModalOpen(true);
            }}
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
      {searchModalMode !== null && (
      <Suspense fallback={null}>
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
      </Suspense>
      )}

      {/* TradingView Left-Sidebar Chart & Indicator Settings Modal */}
      {settingsModalOpen && (
      <Suspense fallback={null}>
      <ChartSettingsModal
        open={settingsModalOpen}
        initialTab={settingsInitialTab}
        focusIndicator={focusIndicator}
        indicatorSettings={indicatorSettings}
        drawingStyle={defaultDrawingStyle}
        perToolStyles={perToolDrawingStyles}
        appearance={appearance}
        mainHeight={mainHeight}
        templates={templates}
        onSaveTemplate={handleSaveTemplate}
        onApplyTemplate={handleApplyTemplate}
        onDeleteTemplate={handleDeleteTemplate}
        onChangeIndicatorSettings={handleUpdateIndicatorSettings}
        onChangeDrawingStyle={handleUpdateDefaultDrawingStyle}
        onChangePerToolStyles={handleUpdatePerToolStyles}
        onChangeAppearance={handleUpdateAppearance}
        onChangeMainHeight={handleMainHeightChange}
        onFitHeights={handleFitHeightsToScreen}
        onResetHeights={handleResetHeights}
        onClose={() => setSettingsModalOpen(false)}
      />
      </Suspense>
      )}

      {/* TradingView 4-Tab Per-Drawing Object Settings Modal (Style / Text / Coordinates / Visibility) */}
      {editingDrawing && (
      <Suspense fallback={null}>
      <DrawingSettingsModal
        drawing={editingDrawing}
        onUpdate={handleUpdateDrawing}
        onDelete={handleDeleteDrawing}
        onClose={() => setEditingDrawingId(null)}
      />
      </Suspense>
      )}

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
                  Panels &amp; Dock
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      if (predictionOpen) {
                        setChartMode("manual");
                      }
                      handleToggleRightDockTab("watchlist");
                    }}
                    className={`rounded-lg border px-2.5 py-2 font-semibold ${
                      !predictionOpen && !signalsOpen && rightDockTab === "watchlist"
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    Watchlist
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      if (predictionOpen) {
                        setChartMode("manual");
                      }
                      handleToggleRightDockTab("alerts");
                    }}
                    className={`relative rounded-lg border px-2.5 py-2 font-semibold ${
                      !predictionOpen && !signalsOpen && rightDockTab === "alerts"
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    <span>Alerts</span>
                    {symbolAlerts.filter((a) => a.is_triggered).length > 0 && (
                      <span className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                        {symbolAlerts.filter((a) => a.is_triggered).length > 9
                          ? "9+"
                          : symbolAlerts.filter((a) => a.is_triggered).length}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      if (predictionOpen) {
                        setChartMode("manual");
                      }
                      handleToggleRightDockTab("objects");
                    }}
                    className={`rounded-lg border px-2.5 py-2 font-semibold ${
                      !predictionOpen && !signalsOpen && rightDockTab === "objects"
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    Object Tree
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setSignalsOpen(false);
                      setChartMode((m) => (m === "ai" ? "manual" : "ai"));
                    }}
                    className={`rounded-lg border px-2.5 py-2 font-semibold ${
                      predictionOpen
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    Vector AI
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setChartMode("manual");
                      setRightDockTab(null);
                      writeStored("candlemind_right_dock_tab", null);
                      setSignalsOpen((v) => !v);
                    }}
                    className={`rounded-lg border px-2.5 py-2 font-semibold ${
                      signalsOpen
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-500"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    TrendFollower
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      navigate("/candle-radar");
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-2 font-semibold text-ink"
                  >
                    CandleRadar
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Chart Style &amp; Toolbar
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <ChartTypeDropdown value={chartType} onSelect={setChartType} />
                  <button
                    type="button"
                    onClick={() => {
                      handleToggleToolPanelButton();
                      setMobileMoreOpen(false);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 font-semibold ${
                      toolbarVisible
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    {toolbarVisible ? "Hide Tools" : "Show Tools"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setFocusIndicator(null);
                      setSettingsInitialTab("symbol");
                      setSettingsModalOpen(true);
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1.5 font-semibold text-ink"
                  >
                    Settings
                  </button>
                </div>
              </div>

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
                        setReplayPlaying(false);
                        setReplaySelecting(true);
                        setReplayActive(true);
                      } else {
                        setReplayPlaying(false);
                        setReplaySelecting(false);
                        setReplayActive(false);
                      }
                    }}
                    className={`rounded-lg border px-2.5 py-2 font-semibold ${
                      replayActive
                        ? "border-ink bg-ink text-canvas"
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
                      void handleSnapshot();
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

      {trackSetupOpen && (() => {
        const lastClose =
          candles.length > 0 ? Number(candles[candles.length - 1].close) : 100;
        const posDrawing =
          selectedDrawing &&
          (selectedDrawing.tool === "long_position" ||
            selectedDrawing.tool === "short_position")
            ? selectedDrawing
            : [...drawings]
                .reverse()
                .find(
                  (d) =>
                    d.tool === "long_position" || d.tool === "short_position"
                ) ?? null;

        let defaultDirection: "long" | "short" = "long";
        let defaultEntry = lastClose;
        let defaultStopLoss = lastClose * 0.99;
        let defaultTarget1 = lastClose * 1.02;

        if (posDrawing && posDrawing.p2) {
          defaultDirection =
            posDrawing.tool === "short_position" ? "short" : "long";
          defaultEntry = posDrawing.p1.price;
          defaultTarget1 = posDrawing.p2.price;
          const reward = Math.abs(defaultTarget1 - defaultEntry);
          const risk = reward * 0.5;
          defaultStopLoss =
            typeof posDrawing.stopPrice === "number" &&
            Number.isFinite(posDrawing.stopPrice)
              ? posDrawing.stopPrice
              : defaultDirection === "long"
                ? defaultEntry - risk
                : defaultEntry + risk;
        }

        return (
          <TrackDrawingSetupModal
            open={trackSetupOpen}
            accessToken={accessToken}
            symbol={activeSymbol}
            market={activeMarket}
            timeframe={timeframe}
            defaultDirection={defaultDirection}
            defaultEntry={defaultEntry}
            defaultStopLoss={defaultStopLoss}
            defaultTarget1={defaultTarget1}
            onClose={() => setTrackSetupOpen(false)}
            onSaved={(sym) => {
              setTrackToast(`Saved ${sym} setup to Watcher.`);
              window.setTimeout(() => setTrackToast(null), 6000);
            }}
          />
        );
      })()}
      </div>
    </AppShell>
  );
}
