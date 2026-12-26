import { request } from "../apiClient";
import type { AiModelOption } from "./auth";
import type { MarketCategory } from "./market";

// --- Phase 7: AI Prediction Engine MVP (FR-11 to FR-15, FR-17 to FR-21) ---

export interface PredictionTargetDto {
  target_index: number;
  label: string;
  price: number;
  risk_reward: number;
  hit?: boolean;
  hit_at?: string | null;
}

export interface AgentStepDto {
  agent: string;
  verdict:
    | "bullish"
    | "bearish"
    | "neutral"
    | "caution"
    | "approved"
    | "rejected";
  score: number | null;
  summary: string;
  highlights: string[];
}

export interface MtfAgreementSummary {
  aligned: boolean;
  agreementLevel: "strong" | "moderate" | "conflicting";
  alignedCount: number;
  totalTimeframes: number;
  timeframes: Array<{ timeframe: string; bias: string; rating: string }>;
  warning: string | null;
}

export interface PredictionDto {
  id: string;
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  direction: "long" | "short" | "no_trade";
  entry_price: number;
  stop_loss: number | null;
  risk_reward: number | null;
  confidence: number;
  status:
    | "pending_confirmation"
    | "active"
    | "skipped_low_rr"
    | "hit_tp"
    | "hit_sl"
    | "expired"
    | "untriggered"
    | "manually_closed";
  model_used: string;
  headline: string;
  explanation: string;
  invalidation_basis: string | null;
  no_trade_reason: string | null;
  risk_warnings: string[];
  key_factors: {
    bullish: string[];
    bearish: string[];
  };
  targets: PredictionTargetDto[];
  mtf_alignment: {
    overallBias: "bullish" | "bearish" | "mixed";
    confluenceScore: number;
  } | null;
  mtf_agreement?: MtfAgreementSummary | null;
  agent_steps?: AgentStepDto[];
  engine_version?: string;
  calibrated_confidence?: number;
  scoring_mode?: "trend_following" | "mean_reversion" | "neutral_chop" | null;
  entry_zone?: {
    low: number;
    high: number;
    mode: "market" | "wait_for_retest";
    basis: string;
  } | null;
  time_horizon_hours?: number | null;
  scenario?: {
    baseCase: string;
    invalidationCase: string;
  } | null;
  why_this_might_fail?: string[];
  model_health?: {
    status: "warm" | "neutral" | "cold";
    recentSampleCount: number;
    recentWinRatePercent: number | null;
    recentAvgR: number | null;
    consecutiveLosses?: number;
    recentNetR?: number | null;
    recommendedSizeMultiplier?: number;
    warning: string | null;
  } | null;
  execution_plan?: {
    tp1AllocationPercent: number;
    tp2AllocationPercent: number;
    moveStopToBreakEvenAtTp1: boolean;
    trailMethod: string;
    entryTrigger: string;
    target1Basis: string;
    target2Basis: string;
    summary: string;
    entryConfirmation?: {
      setupStyle:
        | "support_retest"
        | "break_and_retest"
        | "trendline_break"
        | "momentum_continuation"
        | "squeeze_breakout"
        | "liquidity_sweep_reversal"
        | "mean_reversion_fade";
      label: string;
      retestLevel: number;
      confirmationPrice: number;
      postConfirmationEntryPrice?: number;
      entryActionSummary?: string;
      zoneLow?: number;
      zoneHigh?: number;
      stopLoss?: number;
      minConfirmVolumeRatio?: number;
      maxPullbackVolumeRatio?: number;
      maxConfirmationBars?: number;
      expiresAtEpochSec?: number;
      stopHuntBufferAtr?: number;
      preConfirmedStep?: {
        label: string;
        basis: string;
        time: number;
        price?: number;
      } | null;
      indicatorMetrics?: {
        adx?: number | null;
        mfi?: number | null;
        rsi?: number | null;
        stochRsi?: number | null;
        cmf?: number | null;
        supertrendAligned?: boolean | null;
        bbPosition?: "upper" | "lower" | "middle" | null;
        squeezeActive?: boolean;
        patternName?: string | null;
        patternConfidence?: number | null;
      };
      selectedIndicators?: string[];
      selectedDrawingTools?: string[];
      trendline: {
        p1: { time: number; price: number };
        p2: { time: number; price: number };
        breakoutPrice: number;
      } | null;
      rules?: Array<{
        id:
          | "zone_retest"
          | "candle_close"
          | "volume_expansion"
          | "leader_alignment"
          | "invalidation_freshness"
          | "sweep_wick"
          | "displacement_close"
          | "flow_divergence"
          | "squeeze_armed"
          | "volatility_release"
          | "trend_ribbon"
          | "range_extreme"
          | "oscillator_exhaustion";
        label: string;
        detail: string;
        required: boolean;
      }>;
      checklist: string[];
    };
  } | null;
  ai_risk_review?: {
    decision: "approve" | "downgrade" | "veto";
    confidence_adjustment: number;
    event_flags: string[];
    priced_in_assessment:
      | "unpriced_catalyst"
      | "partially_priced_in"
      | "largely_priced_in"
      | "no_major_catalyst";
    rationale: string;
    applied_confidence_delta: number;
    veto_applied: boolean;
  } | null;
  risk_management?: {
    defaultAccountEquityUsd: number;
    riskPercentPerTrade: number;
    effectiveRiskPercent: number;
    sizeMultiplier: number;
    riskAmountUsd: number;
    stopDistancePercent: number;
    positionUnits: number;
    positionNotionalUsd: number;
    suggestedMaxLeverage: number;
    dailyLossCapR: number;
    weeklyLossCapR: number;
    summary: string;
  } | null;
  trader_context?: {
    htfGate: {
      allowed: boolean;
      htfBias: "bullish" | "bearish" | "neutral";
      isCounterTrendReversal: boolean;
      confidencePenalty: number;
      reason: string | null;
    } | null;
    session: {
      session: string;
      label: string;
      liquidityQuality: "prime_killzone" | "standard" | "thin_liquidity";
      convictionThresholdDelta: number;
      note: string | null;
    };
    eventGate: {
      status: "clear" | "caution" | "blackout_guard";
      detectedEvents: string[];
      convictionThresholdDelta: number;
      warning: string | null;
    };
    crossAsset: {
      alignment: "tailwind" | "neutral" | "headwind" | "severe_headwind";
      scoreAdjustment: number;
      summary: string | null;
    };
    dealingRangeZone: "discount" | "premium" | "equilibrium" | null;
    oiPriceRegime: string | null;
    fundingExtreme: string | null;
  } | null;
  cached?: boolean;
  precheck_reason?: string | null;
  technical_summary: {
    rating: string;
    score: number;
    marketStructure: string;
    wyckoffPhase: string;
    regime: string;
  } | null;
  sources_used?: Array<{
    name: string;
    category: "market_data" | "indicators" | "news" | "fundamentals";
    detail: string;
    url?: string | null;
    dataQuality?: "measured" | "modeled";
  }>;
  chart_tools?: {
    orderBlocks: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      time?: number;
      mitigated: boolean;
    }>;
    fairValueGaps: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      time?: number;
      filled: boolean;
    }>;
    supplyDemandZones?: Array<{
      type: "demand" | "supply";
      pattern: "DBR" | "RBR" | "RBD" | "DBD";
      top: number;
      bottom: number;
      time: number;
      fresh: boolean;
      testCount: number;
      strength: "strong" | "moderate";
    }>;
    supportResistance: Array<{
      type: "support" | "resistance";
      price: number;
      strength: string;
    }>;
    fibonacci?: {
      direction: "uptrend" | "downtrend";
      swingHigh: number;
      swingLow: number;
      level50: number;
      oteTop: number;
      oteBottom: number;
      inGoldenPocket: boolean;
    } | null;
    structureEvent?: {
      type: "BOS" | "CHoCH";
      bias: "bullish" | "bearish";
      level: number;
      time: number;
    } | null;
    liquidityPools?: Array<{
      label: string;
      side: "buy_side" | "sell_side";
      price: number;
    }>;
    liquiditySweep?: {
      side: "buy_side" | "sell_side";
      level: number;
      wickExtreme: number;
      hasDisplacement: boolean;
    } | null;
    dealingRange?: {
      high: number;
      low: number;
      equilibrium: number;
      zone: "discount" | "premium" | "equilibrium";
    } | null;
    chartPattern?: {
      name: string;
      bias: "bullish" | "bearish" | "neutral";
      confidence: number;
    } | null;
    regressionChannel?: {
      startTime: number;
      endTime: number;
      midStart: number;
      midEnd: number;
      upperStart: number;
      upperEnd: number;
      lowerStart: number;
      lowerEnd: number;
      r: number;
    } | null;
    fibExtensions?: Array<{ ratio: number; price: number }> | null;
    pivots?: { p: number; r1: number; s1: number } | null;
    vpvrPoc?: number | null;
    supertrend?: { value: number; direction: "bullish" | "bearish" } | null;
    parabolicSar?: { value: number; direction: "bullish" | "bearish" } | null;
    swingWave?: Array<{ time: number; price: number; label: string }> | null;
    activeIndicatorsUsed?: string[];
    playbook?: string;
    selectedIndicators?: string[];
    selectedDrawingTools?: string[];
  } | null;
  disclaimer: string;
  created_at: string;
}

export const DEFAULT_AI_MODELS: AiModelOption[] = [
  {
    id: "gemini-4-neon",
    name: "Gemini 4 Neon",
    provider: "Google Gemini",
    tier: "Flagship",
    speed: "Balanced",
    description:
      "Frontier intelligence with efficient execution for deep multi-factor market synthesis and risk review.",
  },
  {
    id: "gemini-4-carbon",
    name: "Gemini 4 Carbon",
    provider: "Google Gemini",
    tier: "Flagship",
    speed: "Balanced",
    description:
      "Highest-tier deep reasoning model for complex institutional market structure and macro synthesis.",
  },
  {
    id: "gemini-helium",
    name: "Gemini Helium",
    provider: "Google Gemini",
    tier: "Free Tier",
    speed: "Fast",
    description:
      "Free-tier next-generation model balancing fast response times with sharp institutional market reasoning.",
  },
  {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    provider: "Google Gemini",
    tier: "Free Tier",
    speed: "Fast",
    description:
      "Free-tier Flash model delivering rapid technical, SMC, and news synthesis with high accuracy.",
  },
  {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    provider: "Google Gemini",
    tier: "Free-Tier Recommended",
    speed: "Fastest",
    description:
      "Default model. Ultra-low latency and generous free-tier quotas with structured market synthesis.",
  },
  {
    id: "gemini-3.5-flash",
    name: "Gemini 3.5 Flash",
    provider: "Google Gemini",
    tier: "Balanced",
    speed: "Balanced",
    description:
      "Balanced reasoning model kept available for compatibility and nuanced chat follow-ups.",
  },
];

export function analyzePrediction(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    minRiskReward?: number;
    model?: string;
    exchange?: string;
    forceRefresh?: boolean;
  }
): Promise<{ prediction: PredictionDto }> {
  return request<{ prediction: PredictionDto }>("/api/v1/predictions/analyze", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

export function fetchUserPredictions(
  accessToken: string,
  limit = 10
): Promise<{ count: number; predictions: PredictionDto[] }> {
  return request<{ count: number; predictions: PredictionDto[] }>(
    `/api/v1/predictions?limit=${limit}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export function deleteUserPrediction(
  accessToken: string,
  id: string
): Promise<{ deleted: boolean; id: string }> {
  return request<{ deleted: boolean; id: string }>(
    `/api/v1/predictions/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export interface ChatMessageDto {
  id: string;
  role: "user" | "assistant";
  content: string;
  revised?: boolean;
}

export function sendPredictionChat(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    message: string;
    minRiskReward?: number;
    model?: string;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
    activePrediction?: PredictionDto | null;
  }
): Promise<{
  reply: string;
  model_used: string;
  revised_prediction: PredictionDto | null;
}> {
  return request("/api/v1/predictions/chat", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

// --- Phase 8: Multi-Agent Screener, Why-Not & Persistent Chat Threads ---

export interface PersistedChatMessageDto {
  id: string;
  prediction_id: string;
  role: "user" | "assistant";
  content: string;
  model_used: string | null;
  revised_prediction_id: string | null;
  created_at: string;
}

export function fetchPredictionChatHistory(
  accessToken: string,
  predictionId: string
): Promise<{
  prediction_id: string;
  count: number;
  messages: PersistedChatMessageDto[];
}> {
  return request(`/api/v1/predictions/${encodeURIComponent(predictionId)}/chat`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function sendSavedPredictionChat(
  accessToken: string,
  predictionId: string,
  payload: { message: string; minRiskReward?: number; model?: string }
): Promise<{
  reply: string;
  model_used: string;
  revised_prediction: PredictionDto | null;
  messages: PersistedChatMessageDto[];
}> {
  return request(`/api/v1/predictions/${encodeURIComponent(predictionId)}/chat`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

export function clearSavedPredictionChat(
  accessToken: string,
  predictionId: string
): Promise<{ cleared: boolean; prediction_id: string }> {
  return request(`/api/v1/predictions/${encodeURIComponent(predictionId)}/chat`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
