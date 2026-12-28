import { request } from "../apiClient";
import type { MarketCategory } from "./market";
import type { AgentStepDto, MtfAgreementSummary } from "./predictions";


export interface ScreenerCandidateDto {
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  selected: boolean;
  tier?: "top_pick" | "watchlist" | "avoid";
  direction: "long" | "short" | "no_trade";
  price: number;
  composite_score: number;
  setup_quality?: number;
  confidence: number;
  technical_score: number;
  technical_rating: string;
  scoring_mode?: "trend_following" | "mean_reversion" | "neutral_chop";
  market_structure: string;
  wyckoff_phase: string;
  regime: string;
  relative_strength_pct?: number | null;
  volume_ratio?: number;
  trend_efficiency?: number;
  entry_price: number;
  entry_zone?: {
    low: number;
    high: number;
    mode: "market" | "wait_for_retest";
    basis: string;
  } | null;
  time_horizon_hours?: number | null;
  stop_loss: number | null;
  target1: number | null;
  target2: number | null;
  risk_reward_1: number | null;
  risk_reward_2: number | null;
  expected_r?: number | null;
  correlation_with_leader?: {
    symbol: string;
    correlation: number;
    is_high_correlation_clone: boolean;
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
      setupStyle: "support_retest" | "break_and_retest" | "trendline_break";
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
          | "invalidation_freshness";
        label: string;
        detail: string;
        required: boolean;
      }>;
      checklist: string[];
    };
  } | null;
  oi_price_regime?: string | null;
  trigger_condition?: string | null;
  mtf_agreement: MtfAgreementSummary | null;
  risk_warnings: string[];
  why_not_reasons: string[];
}

export interface ScreenerResponseDto {
  market: MarketCategory;
  timeframe: string;
  min_risk_reward: number;
  benchmark_symbol?: string | null;
  scanned_at: string;
  scanned_count: number;
  cached?: boolean;
  macro_summary: {
    score: number;
    war_geopolitical_risk: "high" | "moderate" | "low";
    oil_impact: "bullish" | "bearish" | "neutral";
    finance_policy_bias: "bullish" | "bearish" | "neutral";
    stock_market_bias: "bullish" | "bearish" | "neutral";
  };
  top_picks: ScreenerCandidateDto[];
  watchlist?: ScreenerCandidateDto[];
  not_selected: ScreenerCandidateDto[];
  disclaimer: string;
}

export interface WhyNotResponseDto {
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  min_risk_reward: number;
  selected: boolean;
  direction: "long" | "short" | "no_trade";
  price: number;
  composite_score: number;
  confidence: number;
  why_not_reasons: string[];
  plain_english_summary: string;
  mtf_agreement: MtfAgreementSummary | null;
  agent_steps: AgentStepDto[];
  model_used: string;
  disclaimer: string;
}

export function fetchBestCoinsScreener(
  accessToken: string,
  options: {
    market: MarketCategory | "watchlist" | "all";
    timeframe: string;
    minRiskReward?: number;
    exchange?: string;
    forceRefresh?: boolean;
  }
): Promise<ScreenerResponseDto> {
  const params = new URLSearchParams({
    market: options.market,
    timeframe: options.timeframe,
  });
  if (options.minRiskReward) {
    params.set("minRiskReward", String(options.minRiskReward));
  }
  if (options.exchange && options.exchange !== "auto" && options.exchange !== "all") {
    params.set("exchange", options.exchange);
  }
  if (options.forceRefresh) {
    params.set("forceRefresh", "1");
  }
  return request<ScreenerResponseDto>(
    `/api/v1/predictions/best-coins?${params.toString()}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export function fetchWhyNotExplanation(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    minRiskReward?: number;
    exchange?: string;
  }
): Promise<WhyNotResponseDto> {
  return request<WhyNotResponseDto>("/api/v1/predictions/why-not", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

