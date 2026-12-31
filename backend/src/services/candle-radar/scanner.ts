import { createSupabaseAdminClient } from "../../db/supabase";
import { TtlCache } from "../../lib/ttlCache";
import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import {
  fetchCandlesFromExchange,
  fetchSupportedSymbolsWithTickers,
  isCryptoMarket,
  toCryptoUsdSymbol,
} from "../exchange/marketData";
import type { OhlcvBar } from "../indicators";
import { fetchAggregatedNews } from "../news";
import {
  analyzeMultiTimeframeAlignment,
  analyzeTechnicalSignals,
  dropFormingCandle,
  dtoToBars,
  type EntryZone,
  type MultiTimeframeAlignmentReport,
  type TradeExecutionPlan,
} from "../trend-follower";
import {
  fetchSupportingMarketData,
  type SupportingMarketDataDto,
} from "../supporting";
import { DEFAULT_ENGINE_WEIGHTS } from "../flame-guard/calibration";
import { callGeminiAnalystChat, DEFAULT_GEMINI_MODEL } from "../vector-engine/gemini";
import {
  buildMultiAgentBriefs,
  evaluateMtfAgreement,
  type AgentStepDto,
  type MtfAgreementSummary,
} from "../vector-engine/multiAgentPipeline";
import {
  analyzeMacroFundamentals,
  evaluateAssetWithFullParity,
  evaluateUnifiedAssetDecision,
  UNIFIED_ASSET_NEWS_LIMIT,
  UNIFIED_CANDLE_LIMIT,
  UNIFIED_MACRO_NEWS_LIMIT,
} from "../vector-engine";
import {
  buildBtcLeaderContext,
  computeReturnCorrelation,
} from "../vector-engine/traderContext";


import {
  DISCLAIMER,
  SCREENER_CACHE_TTL_MS,
  screenerCache,
  applyCorrelationDiversification,
  calcRecentReturnPct,
  classifyCandidateTier,
  computeHorizonWeightedMtf,
  computeSetupQuality,
  computeTrendEfficiency,
  estimateCandidateExpectancyR,
  getBenchmarkSymbol,
  getCrossMarketAllUniverse,
  getDefaultUniverseForMarket,
  toGlobalMacroOnlySupporting,
  type ScreenerCandidateDto,
  type ScreenerResponseDto,
  type ScreenerTier,
} from "./universes";
import {
  VALID_MARKET_SET,
  collectWhyNotReasons,
  type UniverseEntry,
} from "./whyNot";
function parseWatchlistEntry(raw: string): UniverseEntry | null {
  const parts = raw.trim().toUpperCase().split(":");
  const sym = parts[0];
  if (!sym) return null;
  const rawMkt = parts[1]?.toLowerCase() as MarketCategory | undefined;
  const mkt: MarketCategory =
    rawMkt && VALID_MARKET_SET.has(rawMkt)
      ? rawMkt
      : sym.includes("/")
        ? "spot"
        : "stocks";
  const exch = parts[2]?.toLowerCase() || undefined;
  return { symbol: sym, market: mkt, exchange: exch };
}

export async function screenBestCoins(options: {
  market: MarketCategory | "watchlist" | "all";
  timeframe: Timeframe;
  minRiskReward?: number;
  exchange?: string;
  userId?: string;
  forceRefresh?: boolean;
  env?: Env;
}): Promise<ScreenerResponseDto> {
  const {
    market: requestedMarket,
    timeframe,
    minRiskReward = 1.5,
    exchange,
    userId,
    forceRefresh = false,
    env,
  } = options;

  const isWatchlistMode = requestedMarket === "watchlist";
  const isAllMarketsMode = requestedMarket === "all";
  const effectiveMarket: MarketCategory =
    isWatchlistMode || isAllMarketsMode ? "spot" : requestedMarket;
  const cacheKey = isWatchlistMode
    ? `watchlist|${userId ?? "anon"}|${timeframe}|${minRiskReward.toFixed(2)}`
    : isAllMarketsMode
      ? `all|${exchange ?? "auto"}|${timeframe}|${minRiskReward.toFixed(2)}`
      : `${effectiveMarket}|${exchange ?? "auto"}|${timeframe}|${minRiskReward.toFixed(2)}`;
  if (!forceRefresh) {
    const hit = screenerCache.get(cacheKey);
    if (hit) {
      return { ...hit, cached: true };
    }
  }

  // Build universe entries (either user's ★ Favorites watchlist across any market/exchange, or top liquid universe)
  let universeEntries: UniverseEntry[] = [];

  if (isWatchlistMode) {
    if (userId && env?.SUPABASE_URL && env?.SUPABASE_SECRET_KEY) {
      try {
        const supabase = createSupabaseAdminClient(env);
        const { data } = await supabase
          .from("watchlist")
          .select("symbol")
          .eq("user_id", userId)
          .order("added_at", { ascending: false })
          .limit(14);
        universeEntries = (data ?? [])
          .map((r: { symbol: string }) => parseWatchlistEntry(r.symbol))
          .filter((e): e is UniverseEntry => e !== null);
      } catch {
        // fallback below
      }
    }
    if (universeEntries.length === 0) {
      universeEntries = [
        { symbol: "BTC/USD", market: "spot", exchange: "usd_index" },
        { symbol: "ETH/USD", market: "spot", exchange: "usd_index" },
        { symbol: "SOL/USD", market: "spot", exchange: "usd_index" },
        { symbol: "AAPL", market: "stocks" },
        { symbol: "NVDA", market: "stocks" },
        { symbol: "EUR/USD", market: "forex" },
        { symbol: "GC=F", market: "commodities" },
      ];
    }
  } else if (isAllMarketsMode) {
    universeEntries = getCrossMarketAllUniverse("usd_index");
  } else {
    let symbols = getDefaultUniverseForMarket(effectiveMarket).slice(0, 14);
    const isCryptoEff = isCryptoMarket(effectiveMarket);
    if (isCryptoEff) {
      try {
        const liveTickers = await fetchSupportedSymbolsWithTickers(
          effectiveMarket,
          undefined,
          exchange
        );
        if (liveTickers.length >= 6) {
          const sorted = liveTickers
            .filter(
              (t) =>
                Number(t.volume_24h ?? 0) > 0 && !t.symbol.startsWith("USDC/")
            )
            .sort((a, b) => Number(b.volume_24h ?? 0) - Number(a.volume_24h ?? 0))
            .slice(0, 14)
            .map((t) => toCryptoUsdSymbol(t.symbol));
          if (sorted.length >= 6) {
            symbols = Array.from(
              new Set(["BTC/USD", "ETH/USD", "SOL/USD", ...sorted])
            ).slice(0, 14);
          }
        }
      } catch {
        // Keep default universe cleanly
      }
    }
    universeEntries = symbols.map((s) => ({
      symbol: isCryptoEff ? toCryptoUsdSymbol(s) : s,
      market: effectiveMarket,
      exchange: isCryptoEff ? "usd_index" : exchange,
    }));
  }

  const benchmarkSymbol = getBenchmarkSymbol(effectiveMarket);
  const globalAnchor = benchmarkSymbol ?? universeEntries[0]?.symbol ?? "BTC/USD";

  // Fetch global macro news & macro supporting data ONCE (same 25-article limit as AI Analysis!)
  const [macroNewsR, globalSupR, benchCandlesR] = await Promise.allSettled([
    fetchAggregatedNews({ env, limit: UNIFIED_MACRO_NEWS_LIMIT }),
    fetchSupportingMarketData(globalAnchor, env),
    benchmarkSymbol
      ? fetchCandlesFromExchange(
          benchmarkSymbol,
          timeframe,
          UNIFIED_CANDLE_LIMIT,
          effectiveMarket,
          undefined,
          isCryptoMarket(effectiveMarket) ? "usd_index" : exchange
        )
      : Promise.resolve([]),
  ]);

  const macroNews =
    macroNewsR.status === "fulfilled" ? macroNewsR.value.articles : [];
  const rawAnchorSupporting =
    globalSupR.status === "fulfilled" ? globalSupR.value : null;
  const globalMacroOnlySupporting = toGlobalMacroOnlySupporting(rawAnchorSupporting);

  const benchRawBars =
    benchCandlesR.status === "fulfilled" ? dtoToBars(benchCandlesR.value) : [];
  const benchClosedBars = dropFormingCandle(benchRawBars, timeframe).closedBars;
  const benchmarkReturnPct = calcRecentReturnPct(benchClosedBars, 20);
  const btcLeaderContext =
    benchmarkSymbol === "BTC/USD"
      ? buildBtcLeaderContext(benchClosedBars, timeframe)
      : null;

  const macroFundamentals = analyzeMacroFundamentals({
    symbol: globalAnchor,
    market: effectiveMarket,
    macroNews,
    supporting: globalMacroOnlySupporting,
  });

  // ── STAGE 1: Fast primary closed-candle scan across the entire universe ──
  const stage1Results = await Promise.all(
    universeEntries.map(async (entry) => {
      const { symbol, market: itemMarket, exchange: itemExchange } = entry;
      try {
        const rawCandles =
          symbol === benchmarkSymbol &&
          itemMarket === effectiveMarket &&
          benchRawBars.length >= 30
            ? benchRawBars
            : dtoToBars(
                await fetchCandlesFromExchange(
                  symbol,
                  timeframe,
                  UNIFIED_CANDLE_LIMIT,
                  itemMarket,
                  undefined,
                  itemExchange ?? exchange
                )
              );
        if (rawCandles.length < 30) return null;

        const { closedBars } = dropFormingCandle(rawCandles, timeframe);
        const bars = closedBars.length >= 30 ? closedBars : rawCandles;
        const signals = analyzeTechnicalSignals(symbol, itemMarket, timeframe, bars);
        const trendEfficiency = computeTrendEfficiency(bars, 20);
        const assetReturnPct = calcRecentReturnPct(bars, 20);
        const relativeStrengthPct =
          assetReturnPct !== null && benchmarkReturnPct !== null && symbol !== benchmarkSymbol
            ? Number((assetReturnPct - benchmarkReturnPct).toFixed(2))
            : symbol === benchmarkSymbol
              ? 0
              : null;

        const absStretch = Math.abs(signals.indicators.rating.ema20StretchAtr ?? 0);
        const stage1RankScore =
          Math.abs(signals.summary.score) - (absStretch > 1.3 ? (absStretch - 1.3) * 18 : 0);

        return {
          symbol,
          itemMarket,
          itemExchange: itemExchange ?? exchange,
          bars,
          signals,
          trendEfficiency,
          relativeStrengthPct,
          absScore: Math.abs(signals.summary.score),
          stage1RankScore,
        };
      } catch {
        return null;
      }
    })
  );

  const validStage1 = stage1Results
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.stage1RankScore - a.stage1RankScore);

  const barsBySymbol = new Map<string, OhlcvBar[]>();
  for (const item of validStage1) {
    barsBySymbol.set(item.symbol, item.bars);
  }

  // Cap Stage 2 finalists to top 4 pullback-ranked assets (4 × 4 MTF = 16 subrequests)
  // so total Screener subrequests stay safely below Cloudflare Workers' 50-subrequest limit on cold isolates.
  const topFinalists = validStage1.slice(0, 4).map((c) => `${c.symbol}:${c.itemMarket}`);
  const finalistSet = new Set(topFinalists);

  // ── STAGE 2: Full evaluation (MTF reusing Stage 1 bars + global macro/supporting context) ──
  const evaluated = await Promise.all(
    validStage1.map(async (item): Promise<ScreenerCandidateDto> => {
      const {
        symbol,
        itemMarket,
        itemExchange,
        bars,
        signals,
        trendEfficiency,
        relativeStrengthPct,
      } = item;
      const isFinalist = finalistSet.has(`${symbol}:${itemMarket}`);

      const mtf = isFinalist
        ? await analyzeMultiTimeframeAlignment(
            symbol,
            itemMarket,
            {
              timeframe,
              bars,
            },
            itemExchange
          ).catch(() => null)
        : null;
      const market = itemMarket;
      const ownBook =
        symbol === globalAnchor ? (rawAnchorSupporting?.orderBook ?? null) : null;
      const ownDeriv =
        symbol === globalAnchor
          ? (rawAnchorSupporting?.derivatives ?? null)
          : null;
      const dedicatedAssetNews = null;

      // Merge per-asset orderBook & derivatives onto global macro context (identical to fetchSupportingMarketData!)
      const supportingForAsset: SupportingMarketDataDto | null =
        symbol === globalAnchor
          ? rawAnchorSupporting
          : globalMacroOnlySupporting
            ? {
                ...globalMacroOnlySupporting,
                symbol,
                orderBook: ownBook,
                derivatives: ownDeriv,
              }
            : ownBook || ownDeriv
              ? {
                  symbol,
                  updatedAt: new Date().toISOString(),
                  orderBook: ownBook,
                  derivatives: ownDeriv,
                  fearGreed: null,
                  macro: {
                    btcDominance: null,
                    ethDominance: null,
                    totalMarketCapUsd: null,
                    marketCapChange24h: null,
                    dxy: null,
                    sp500: null,
                    oil: null,
                    onChainBtc: {
                      source: "Mempool.space",
                      mempoolTxCount: null,
                      fastestFeeSatVb: null,
                      blockHeight: null,
                    },
                  },
                }
              : null;

      const assetNews =
        dedicatedAssetNews ??
        macroNews
          .filter((n) =>
            n.related_symbols.some(
              (rs) => rs.toUpperCase() === symbol.split("/")[0].toUpperCase()
            )
          )
          .slice(0, UNIFIED_ASSET_NEWS_LIMIT);

      const latestCandleTime =
        bars[bars.length - 1]?.time ?? Math.floor(Date.now() / 1000);

      // Preliminary unified decision using shared macro context
      let finalSupporting: SupportingMarketDataDto | null = supportingForAsset;
      let finalAssetNews = assetNews;
      let { macroFundamentals: assetMacro, deterministicVerdict: verdict } =
        evaluateUnifiedAssetDecision({
          symbol,
          market,
          signals,
          mtf,
          assetNews: finalAssetNews,
          macroNews,
          supporting: finalSupporting,
          minRiskReward,
          decisionTimeMs: latestCandleTime * 1000,
          btcContext:
            market === effectiveMarket ? btcLeaderContext : null,
        });

      // STRICT PARITY GATE: Before ANY finalist can be promoted as a qualified LONG/SHORT
      // top pick, re-evaluate it through `evaluateAssetWithFullParity` with its REAL per-asset
      // order book, derivatives (OI/funding), asset-specific news, and exact-market BTC leader
      // context — identical to `generateGroundedPrediction` (AI Analysis).
      if (isFinalist && mtf !== null && verdict.direction !== "no_trade") {
        const parity = await evaluateAssetWithFullParity({
          symbol,
          market,
          timeframe,
          signals,
          mtf,
          minRiskReward,
          decisionTimeMs: latestCandleTime * 1000,
          exchange: itemExchange,
          env,
          sharedMacroNews: macroNews,
          sharedGlobalMacroSupporting: globalMacroOnlySupporting,
          sharedBtcContext: btcLeaderContext,
          sharedBtcMarket:
            benchmarkSymbol === "BTC/USD" ? effectiveMarket : null,
        });
        finalSupporting = parity.supporting;
        finalAssetNews = parity.assetNews;
        assetMacro = parity.macroFundamentals;
        verdict = parity.deterministicVerdict;
      }

      // Keep horizon-weighted MTF strictly as a secondary ranking / watchlist tie-breaker
      const horizonMtf = computeHorizonWeightedMtf(mtf, timeframe);

      const mtfAgreement = evaluateMtfAgreement(mtf, verdict.direction);
      const briefs = buildMultiAgentBriefs({
        symbol,
        market,
        timeframe,
        signals,
        mtf,
        news: finalAssetNews,
        supporting: finalSupporting,
        macro: assetMacro,
        deterministic: verdict,
        minRiskReward,
      });

      const setup =
        verdict.direction === "short"
          ? signals.tradeFraming.short
          : signals.tradeFraming.long;

      // Strict parity: ONLY finalists with verified MTF data can qualify as top_pick
      const selected =
        isFinalist && mtf !== null && verdict.direction !== "no_trade";
      const effectiveDirection = selected ? verdict.direction : "no_trade";
      const bestRR = Math.max(setup.riskReward1, setup.riskReward2);

      const { tier, triggerCondition } = isFinalist
        ? classifyCandidateTier({
            selected,
            compositeScore: verdict.compositeScore,
            warRisk: assetMacro.warGeopoliticalRisk,
            alignedRatio: horizonMtf.alignedRatio,
            squeeze: signals.indicators.regime.squeeze,
            volumeRatio: signals.indicators.rating.volumeRatio,
            bestRR,
            minRiskReward,
            highPrice: Math.max(...bars.slice(-14).map((b) => b.high)),
            lowPrice: Math.min(...bars.slice(-14).map((b) => b.low)),
            ema20: signals.indicators.ema.ema20,
          })
        : { tier: "avoid" as ScreenerTier, triggerCondition: null };

      const expectedR =
        selected || tier === "watchlist"
          ? estimateCandidateExpectancyR({
              confidence: verdict.confidence,
              riskReward1: setup.riskReward1,
              riskReward2: setup.riskReward2,
              market,
            })
          : null;

      const setupQuality = computeSetupQuality({
        compositeScore: verdict.compositeScore,
        confidence: verdict.confidence,
        alignedRatio: horizonMtf.alignedRatio,
        relativeStrengthPct,
        direction: verdict.direction,
        volumeRatio: signals.indicators.rating.volumeRatio,
        trendEfficiency,
        bestRR,
        expectedR,
        ema20StretchAtr: signals.indicators.rating.ema20StretchAtr,
        orderFlowConflict: Boolean(
          verdict.traderContext?.orderFlowConflictWarning
        ),
      });

      const whyNotReasons = collectWhyNotReasons({
        compositeScore: verdict.compositeScore,
        direction: verdict.direction,
        warRisk: assetMacro.warGeopoliticalRisk,
        mtfAgreement,
        longRR1: signals.tradeFraming.long.riskReward1,
        longRR2: signals.tradeFraming.long.riskReward2,
        shortRR1: signals.tradeFraming.short.riskReward1,
        shortRR2: signals.tradeFraming.short.riskReward2,
        minRiskReward,
        highVolWarning: signals.indicators.regime.highVolatilityWarning,
        squeeze: signals.indicators.regime.squeeze,
        volumeRatio: signals.indicators.rating.volumeRatio,
        noTradeReason: verdict.noTradeReason,
      });

      return {
        symbol,
        market,
        timeframe,
        selected,
        tier,
        direction: effectiveDirection,
        price: signals.indicators.lastPrice,
        composite_score: verdict.compositeScore,
        setup_quality: setupQuality,
        confidence: verdict.confidence,
        technical_score: signals.summary.score,
        technical_rating: signals.summary.rating,
        scoring_mode: signals.indicators.rating.scoringMode,
        market_structure: signals.smc.marketStructure,
        wyckoff_phase: signals.smc.wyckoffPhase,
        regime: signals.indicators.regime.regime,
        relative_strength_pct: relativeStrengthPct,
        volume_ratio: signals.indicators.rating.volumeRatio,
        trend_efficiency: trendEfficiency,
        entry_price: selected ? setup.entry : signals.indicators.lastPrice,
        entry_zone: selected ? setup.entryZone : null,
        time_horizon_hours: selected ? setup.timeHorizonHours : null,
        stop_loss: selected ? setup.stopLoss : null,
        target1: selected ? setup.target1 : null,
        target2: selected ? setup.target2 : null,
        risk_reward_1: setup.riskReward1,
        risk_reward_2: setup.riskReward2,
        expected_r: expectedR,
        correlation_with_leader: null,
        execution_plan: selected ? setup.executionPlan : null,
        oi_price_regime: finalSupporting?.derivatives?.oiPriceRegime ?? null,
        trigger_condition: triggerCondition,
        mtf_agreement: mtfAgreement,
        risk_warnings: briefs.elevatedRiskWarnings.slice(0, 3),
        why_not_reasons: whyNotReasons,
      };
    })
  );

  const byQuality = (a: ScreenerCandidateDto, b: ScreenerCandidateDto) =>
    b.setup_quality - a.setup_quality ||
    (b.expected_r ?? -9) - (a.expected_r ?? -9) ||
    Math.abs(b.composite_score) - Math.abs(a.composite_score);

  const rawTopPicks = evaluated.filter((c) => c.tier === "top_pick").sort(byQuality);
  const diversified = applyCorrelationDiversification(rawTopPicks, barsBySymbol);
  const topPicks = diversified.filter((c) => c.tier === "top_pick");
  const demotedClones = diversified.filter((c) => c.tier !== "top_pick");
  const watchlist = [
    ...demotedClones,
    ...evaluated.filter((c) => c.tier === "watchlist"),
  ].sort(byQuality);
  const notSelected = evaluated.filter((c) => c.tier === "avoid").sort(byQuality);

  const response: ScreenerResponseDto = {
    market: effectiveMarket,
    timeframe,
    min_risk_reward: minRiskReward,
    benchmark_symbol: benchmarkSymbol,
    scanned_at: new Date().toISOString(),
    scanned_count: evaluated.length,
    cached: false,
    macro_summary: {
      score: macroFundamentals.score,
      war_geopolitical_risk: macroFundamentals.warGeopoliticalRisk,
      oil_impact: macroFundamentals.oilImpact,
      finance_policy_bias: macroFundamentals.financePolicyBias,
      stock_market_bias: macroFundamentals.stockMarketBias,
    },
    top_picks: topPicks,
    watchlist,
    not_selected: notSelected,
    disclaimer: DISCLAIMER,
  };

  if (evaluated.length > 0) {
    screenerCache.set(cacheKey, response, SCREENER_CACHE_TTL_MS);
  }

  return response;
}

/**
 * Explains in plain English why a specific coin/asset was not selected (FR-17).
 * Uses finalized closed candles & DEFAULT_ENGINE_WEIGHTS thresholds.
 */
