import { createSupabaseAdminClient } from "../../db/supabase";
import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import {
  fetchCandlesFromExchange,
  fetchSupportedSymbolsWithTickers,
  isCryptoMarket,
  toCryptoUsdSymbol,
} from "../exchange/marketData";

/**
 * Resolves the canonical candle feed for AI prediction & technical analysis.
 * Crypto markets always use the multi-exchange Crypto USD Index (XXX/USD via `usd_index`)
 * to avoid single-exchange scam wicks and USDT stablecoin peg drift.
 */
export function resolveAnalysisCandleFeed(
  symbol: string,
  market: MarketCategory,
  preferredExchange?: string
): { candleSymbol: string; candleExchange: string | undefined } {
  if (isCryptoMarket(market)) {
    return {
      candleSymbol: toCryptoUsdSymbol(symbol),
      candleExchange: "usd_index",
    };
  }
  return {
    candleSymbol: symbol,
    candleExchange: preferredExchange,
  };
}
import { fetchAggregatedNews, type NewsArticleDto } from "../news";
import {
  analyzeMultiTimeframeAlignment,
  analyzeTechnicalSignals,
  dropFormingCandle,
  dtoToBars,
  type MultiTimeframeAlignmentReport,
  type TechnicalSignalsReport,
} from "../trend-follower";
import { fetchAssetProfile } from "../coinmarketcap";
import {
  buildLiquidationHeatmap,
  fetchCmcSupportingExtras,
  fetchDerivativesMetrics,
  fetchOrderBookSummary,
  fetchSupportingMarketData,
  type SupportingMarketDataDto,
} from "../supporting";
import {
  assessModelHealth,
  type CalibrationOutcomeSample,
  DEFAULT_ENGINE_WEIGHTS,
  ENGINE_VERSION,
} from "../flame-guard/calibration";
import {
  callGeminiStructuredPrediction,
  DEFAULT_GEMINI_MODEL,
} from "./gemini";
import {
  buildInputFingerprint,
  findFreshCachedPrediction,
  type CachedPredictionRow,
} from "../flame-guard/precheck";
import {
  buildBtcLeaderContext,
  type BtcLeaderContext,
} from "./traderContext";
import { analyzeMacroFundamentals, type MacroFundamentalReport } from "./macroFundamentals";
import { appendWriterAgentStep, buildMultiAgentBriefs } from "./multiAgentPipeline";
import { computeDeterministicVerdict } from "./deterministicVerdict";
import { buildCompactPromptPayload, SYSTEM_PROMPT } from "./prompts";
import { mapStoredPrediction, persistPrediction } from "./repository";
import {
  applyAsymmetricAiRiskReview,
  applyRiskRewardGateAndAssemble,
} from "../flame-guard/riskGate";
import type { DeterministicVerdict, PredictionDto, StoredPredictionRow } from "./types";

export const UNIFIED_CANDLE_LIMIT = 250;
export const UNIFIED_MACRO_NEWS_LIMIT = 25;
export const UNIFIED_ASSET_NEWS_LIMIT = 8;

/**
 * Single Source of Truth used by BOTH AI Analysis (`generateGroundedPrediction`)
 * and Market Screener (`screenBestCoins` / `explainWhyNotCoin`).
 * Guarantees identical coin + market + timeframe + minRiskReward = identical verdict.
 */
export function evaluateUnifiedAssetDecision(params: {
  symbol: string;
  market: MarketCategory;
  signals: TechnicalSignalsReport;
  mtf: MultiTimeframeAlignmentReport | null;
  assetNews: NewsArticleDto[];
  macroNews: NewsArticleDto[];
  supporting: SupportingMarketDataDto | null;
  minRiskReward: number;
  historicalSamples?: CalibrationOutcomeSample[];
  decisionTimeMs?: number;
  btcContext?: BtcLeaderContext | null;
}): {
  macroFundamentals: MacroFundamentalReport;
  deterministicVerdict: DeterministicVerdict;
} {
  const macroFundamentals = analyzeMacroFundamentals({
    symbol: params.symbol,
    market: params.market,
    macroNews: params.macroNews,
    supporting: params.supporting,
  });

  const deterministicVerdict = computeDeterministicVerdict({
    signals: params.signals,
    mtf: params.mtf,
    news: params.assetNews,
    supporting: params.supporting,
    macroFundamentals,
    minRiskReward: params.minRiskReward,
    historicalSamples: params.historicalSamples,
    decisionTimeMs: params.decisionTimeMs,
    btcContext: params.btcContext ?? null,
  });

  return { macroFundamentals, deterministicVerdict };
}

/**
 * Shared Full-Parity Data + Decision Resolver.
 * Fetches the EXACT per-asset order book, derivatives (OI/funding), asset-specific news,
 * and BTC leader context that AI Analysis uses, then runs `evaluateUnifiedAssetDecision`.
 * Calling this in BOTH `screenBestCoins` (for qualified finalists) and `generateGroundedPrediction`
 * guarantees the Screener can NEVER display a coin as LONG/SHORT when AI Analysis says NO TRADE.
 */
export async function evaluateAssetWithFullParity(params: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  signals: TechnicalSignalsReport;
  mtf: MultiTimeframeAlignmentReport | null;
  minRiskReward: number;
  decisionTimeMs: number;
  exchange?: string;
  env?: Env;
  sharedMacroNews?: NewsArticleDto[];
  sharedGlobalMacroSupporting?: SupportingMarketDataDto | null;
  sharedBtcContext?: BtcLeaderContext | null;
  sharedBtcMarket?: MarketCategory | null;
  historicalSamples?: CalibrationOutcomeSample[];
}): Promise<{
  assetNews: NewsArticleDto[];
  macroNews: NewsArticleDto[];
  supporting: SupportingMarketDataDto | null;
  btcContext: BtcLeaderContext | null;
  macroFundamentals: MacroFundamentalReport;
  deterministicVerdict: DeterministicVerdict;
}> {
  const {
    symbol,
    market,
    timeframe,
    signals,
    mtf,
    minRiskReward,
    decisionTimeMs,
    exchange,
    env,
    sharedMacroNews,
    sharedGlobalMacroSupporting,
    sharedBtcContext,
    sharedBtcMarket,
    historicalSamples,
  } = params;

  const isCrypto =
    market === "spot" || market === "futures" || market === "margin";
  const isAltCrypto = isCrypto && !symbol.toUpperCase().startsWith("BTC/");
  const canReuseBtcContext =
    isAltCrypto &&
    sharedBtcContext !== undefined &&
    sharedBtcMarket === market;

  const isEquityMarket = market === "stocks" || market === "etfs";

  const [assetNewsR, macroNewsR, supportingR, btcCandlesR, equityProfileR] =
    await Promise.allSettled([
      fetchAggregatedNews({ env, symbol, limit: UNIFIED_ASSET_NEWS_LIMIT }),
      sharedMacroNews !== undefined
        ? Promise.resolve({ articles: sharedMacroNews })
        : fetchAggregatedNews({ env, limit: UNIFIED_MACRO_NEWS_LIMIT }),
      sharedGlobalMacroSupporting !== undefined
        ? (async (): Promise<SupportingMarketDataDto | null> => {
            const [ownBook, ownDeriv, cmcExtras] = isCrypto
              ? await Promise.all([
                  fetchOrderBookSummary(symbol).catch(() => null),
                  fetchDerivativesMetrics(symbol).catch(() => null),
                  fetchCmcSupportingExtras(symbol, env).catch(() => ({
                    cmcLiquidations: null,
                    cmcTokenomics: null,
                  })),
                ])
              : [
                  null,
                  null,
                  { cmcLiquidations: null, cmcTokenomics: null },
                ];
            if (
              !sharedGlobalMacroSupporting &&
              !ownBook &&
              !ownDeriv &&
              !cmcExtras.cmcLiquidations &&
              !cmcExtras.cmcTokenomics
            ) {
              return null;
            }
            return {
              symbol,
              updatedAt: new Date().toISOString(),
              orderBook: ownBook,
              derivatives: ownDeriv,
              fearGreed: sharedGlobalMacroSupporting?.fearGreed ?? null,
              macro: sharedGlobalMacroSupporting?.macro ?? {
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
              cmcLiquidations: cmcExtras.cmcLiquidations,
              cmcTokenomics: cmcExtras.cmcTokenomics,
            };
          })()
        : fetchSupportingMarketData(symbol, env),
      !isAltCrypto || canReuseBtcContext
        ? Promise.resolve([])
        : fetchCandlesFromExchange(
            "BTC/USD",
            timeframe,
            UNIFIED_CANDLE_LIMIT,
            market,
            undefined,
            "usd_index"
          ),
      isEquityMarket
        ? fetchAssetProfile(symbol, market, env).catch(() => null)
        : Promise.resolve(null),
    ]);

  const assetNews =
    assetNewsR.status === "fulfilled" ? assetNewsR.value.articles : [];
  const macroNews =
    macroNewsR.status === "fulfilled" ? macroNewsR.value.articles : [];
  const baseSupporting =
    supportingR.status === "fulfilled" ? supportingR.value : null;
  const eqStats =
    equityProfileR.status === "fulfilled"
      ? equityProfileR.value?.equityStats ?? null
      : null;
  const equityFundamentals: SupportingMarketDataDto["equityFundamentals"] =
    eqStats
      ? (() => {
          const lo52 = eqStats.week52Low;
          const hi52 = eqStats.week52High;
          const lastPx = signals.indicators.lastPrice;
          const posPct =
            lo52 !== null && hi52 !== null && hi52 > lo52 && lastPx > 0
              ? Math.max(
                  0,
                  Math.min(100, Math.round(((lastPx - lo52) / (hi52 - lo52)) * 100))
                )
              : null;
          return {
            peRatio: eqStats.peRatio,
            eps: eqStats.eps,
            dividendYieldPct: eqStats.dividendYieldPct,
            week52High: hi52,
            week52Low: lo52,
            week52PositionPct: posPct,
            sector: eqStats.sector,
            exchangeName: eqStats.exchangeName,
          };
        })()
      : null;
  const supporting: SupportingMarketDataDto | null = baseSupporting
    ? equityFundamentals
      ? { ...baseSupporting, equityFundamentals }
      : baseSupporting
    : null;
  const btcContext = !isAltCrypto
    ? null
    : canReuseBtcContext
      ? (sharedBtcContext ?? null)
      : btcCandlesR.status === "fulfilled" && btcCandlesR.value.length >= 30
        ? buildBtcLeaderContext(
            dropFormingCandle(dtoToBars(btcCandlesR.value), timeframe)
              .closedBars,
            timeframe
          )
        : null;

  const { macroFundamentals, deterministicVerdict } =
    evaluateUnifiedAssetDecision({
      symbol,
      market,
      signals,
      mtf,
      assetNews,
      macroNews,
      supporting,
      minRiskReward,
      historicalSamples,
      decisionTimeMs,
      btcContext,
    });

  return {
    assetNews,
    macroNews,
    supporting,
    btcContext,
    macroFundamentals,
    deterministicVerdict,
  };
}

export async function generateGroundedPrediction(options: {
  userId: string;
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  minRiskReward?: number;
  preferredModel?: string;
  exchange?: string;
  forceRefresh?: boolean;
  env?: Env;
}): Promise<PredictionDto> {
  const {
    userId,
    symbol,
    market,
    timeframe,
    minRiskReward = 1.5,
    preferredModel,
    exchange,
    forceRefresh = false,
    env,
  } = options;

  if (!env?.GEMINI_API_KEY) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Add a free Gemini API key from Google AI Studio to enable AI predictions."
    );
    (err as Error & { code?: string }).code = "AI_NOT_CONFIGURED";
    throw err;
  }

  const activeModel =
    preferredModel?.trim() || env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

  const { candleSymbol, candleExchange } = resolveAnalysisCandleFeed(
    symbol,
    market,
    exchange
  );

  // 1a. Fetch primary candles first so any geo-blocked host is muted BEFORE
  // fanning out MTF + BTC + supporting calls (prevents blowing Cloudflare's 50-subrequest limit).
  let primaryCandles: Awaited<ReturnType<typeof fetchCandlesFromExchange>> = [];
  try {
    primaryCandles = await fetchCandlesFromExchange(
      candleSymbol,
      timeframe,
      UNIFIED_CANDLE_LIMIT,
      market,
      undefined,
      candleExchange
    );
  } catch (err) {
    console.warn(`Primary candle fetch failed for ${candleSymbol} (${timeframe}, ${market}):`, err);
    primaryCandles = [];
  }

  if (primaryCandles.length < 30) {
    const err = new Error(
      `Insufficient live market data to analyze ${symbol} (${timeframe}).`
    );
    (err as Error & { code?: string }).code = "INSUFFICIENT_DATA";
    throw err;
  }

  // Phase B: Strip live unclosed candle so indicators, SMC & patterns only evaluate closed bars
  const rawBars = dtoToBars(primaryCandles);
  const { closedBars } = dropFormingCandle(rawBars, timeframe);
  const bars = closedBars.length >= 30 ? closedBars : rawBars;
  const latestCandleTime =
    bars[bars.length - 1]?.time ?? Math.floor(Date.now() / 1000);
  const signals = analyzeTechnicalSignals(symbol, market, timeframe, bars);

  // 1b. Fetch MTF (reusing primary bars!) + historical calibration samples in parallel
  const [mtfR, historicalSamples] = await Promise.all([
    analyzeMultiTimeframeAlignment(
      candleSymbol,
      market,
      { timeframe, bars },
      candleExchange
    )
      .then((value) => ({ status: "fulfilled" as const, value }))
      .catch(() => ({ status: "rejected" as const, value: null })),
    (async (): Promise<CalibrationOutcomeSample[]> => {
      if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return [];
      try {
        const supabase = createSupabaseAdminClient(env);
        const { data: recentRows } = await supabase
          .from("predictions")
          .select("symbol, timeframe, status, confidence, signals_snapshot, prediction_outcomes(realized_r)")
          .eq("user_id", userId)
          .in("status", ["hit_tp", "hit_sl"])
          .order("created_at", { ascending: false })
          .limit(24);
        if (!Array.isArray(recentRows)) return [];
        return recentRows.map((r) => {
          const out = Array.isArray(r.prediction_outcomes)
            ? r.prediction_outcomes[0]
            : r.prediction_outcomes;
          const snap = r.signals_snapshot as
            | { technical_summary?: { regime?: string } | null }
            | null
            | undefined;
          return {
            symbol: String(r.symbol),
            timeframe: String(r.timeframe),
            regime: snap?.technical_summary?.regime ?? null,
            status: String(r.status),
            confidence: Number(r.confidence ?? 50),
            realizedR:
              out && out.realized_r !== null && out.realized_r !== undefined
                ? Number(out.realized_r)
                : null,
          };
        });
      } catch {
        // non-fatal when migration 0007 isn't applied
        return [];
      }
    })(),
  ]);

  const mtf = mtfR.status === "fulfilled" ? mtfR.value : null;
  const symbolSamples = historicalSamples.filter(
    (s) => s.symbol === symbol && s.timeframe === timeframe
  );
  const modelHealth = assessModelHealth(historicalSamples);

  // 2 & 3. Full-parity data + deterministic decision (shared verbatim with Screener!)
  const {
    assetNews: news,
    macroNews,
    supporting,
    macroFundamentals,
    deterministicVerdict,
  } = await evaluateAssetWithFullParity({
    symbol,
    market,
    timeframe,
    signals,
    mtf,
    minRiskReward,
    decisionTimeMs: latestCandleTime * 1000,
    exchange,
    env,
    historicalSamples: symbolSamples,
  });

  // 4. FR-25 Token/Cost Pre-Check: reuse fresh cached prediction when conditions haven't meaningfully changed
  const inputFingerprint = buildInputFingerprint({
    symbol,
    market,
    timeframe,
    model: activeModel,
    minRiskReward,
    latestCandleTime,
    lastPrice: signals.indicators.lastPrice,
    deterministicDirection: deterministicVerdict.direction,
    deterministicScore: deterministicVerdict.compositeScore,
    topNewsIds: [...news.slice(0, 3), ...macroNews.slice(0, 2)].map(
      (n) => n.id || n.url
    ),
  });

  if (!forceRefresh) {
    const cached = await findFreshCachedPrediction(
      userId,
      inputFingerprint,
      env,
      (row: CachedPredictionRow) =>
        mapStoredPrediction(row as StoredPredictionRow)
    );
    if (
      cached &&
      cached.direction === deterministicVerdict.direction &&
      (!cached.engine_version || cached.engine_version === ENGINE_VERSION)
    ) {
      return cached;
    }
  }

  // 5. Phase 8 Multi-Agent Pipeline (Technical, Fundamental, News, Risk Manager → Writer)
  const briefs = buildMultiAgentBriefs({
    symbol,
    market,
    timeframe,
    signals,
    mtf,
    news,
    supporting,
    macro: macroFundamentals,
    deterministic: deterministicVerdict,
    minRiskReward,
  });

  const userPrompt = `${buildCompactPromptPayload(
    signals,
    mtf,
    news,
    supporting,
    minRiskReward,
    deterministicVerdict,
    macroFundamentals
  )}\n\nSPECIALIST AGENT BRIEFS (synthesize all 4 perspectives clearly and objectively):\n${briefs.writerBriefPrompt}`;

  const { verdict, modelUsed } = await callGeminiStructuredPrediction({
    apiKey: env.GEMINI_API_KEY,
    model: activeModel,
    systemPrompt: SYSTEM_PROMPT,
    userPrompt,
  });

  // Merge FR-19 elevated risk warnings from specialist Risk Manager
  const mergedWarnings = Array.from(
    new Set([...verdict.risk_warnings, ...briefs.elevatedRiskWarnings])
  ).slice(0, 6);

  // 6. Enforce FR-15 minimum R:R gate & anchor levels to verified structural framing
  const tempId = crypto.randomUUID();
  const assembled = applyRiskRewardGateAndAssemble({
    id: tempId,
    symbol,
    market,
    timeframe,
    minRiskReward,
    modelUsed,
    verdict: {
      ...verdict,
      risk_warnings: mergedWarnings,
    },
    signals,
    mtf,
    supporting,
    news,
    macroFundamentals,
    deterministicVerdict,
    modelHealth,
    bars,
  });

  const agentSteps = appendWriterAgentStep(
    briefs.specialistSteps,
    modelUsed,
    assembled.direction,
    assembled.confidence,
    assembled.headline
  );

  const enriched: PredictionDto = {
    ...assembled,
    agent_steps: agentSteps,
    mtf_agreement: briefs.mtfAgreement,
    model_health: modelHealth,
    why_this_might_fail: modelHealth.warning
      ? [modelHealth.warning, ...(assembled.why_this_might_fail ?? [])].slice(0, 5)
      : assembled.why_this_might_fail,
    cached: false,
    precheck_reason: null,
  };

  // 7. Persist to Supabase predictions + prediction_targets
  const savedId = await persistPrediction(userId, enriched, env, inputFingerprint);
  return { ...enriched, id: savedId };
}

