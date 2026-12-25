import { request } from "../apiClient";
import type { MarketCategory } from "./market";
import type { PredictionDto } from "./predictions";

// --- Phase 9: Track Record, Post-Outcome Review & Proximity Alerts (FR-41 to FR-44, FR-24) ---

export interface PredictionOutcomeDto {
  outcome_status: "hit_tp" | "hit_sl" | "expired";
  hit_stop_loss: boolean;
  highest_target_hit: number;
  closed_price: number | null;
  realized_r: number | null;
  closed_at: string;
  ai_review_text: string | null;
}

export interface TrackRecordEntryDto extends PredictionDto {
  outcome: PredictionOutcomeDto | null;
}

export interface TrackRecordStatsDto {
  total_predictions: number;
  closed_count: number;
  active_count: number;
  wins: number;
  losses: number;
  expired_count: number;
  no_trade_count: number;
  win_rate_percent: number;
  avg_realized_r: number;
}

export interface TrackRecordResponseDto {
  stats: TrackRecordStatsDto;
  count: number;
  entries: TrackRecordEntryDto[];
}

export function fetchTrackRecord(
  accessToken: string,
  options?: { status?: string; symbol?: string; limit?: number }
): Promise<TrackRecordResponseDto> {
  const params = new URLSearchParams();
  if (options?.status) params.set("status", options.status);
  if (options?.symbol) params.set("symbol", options.symbol);
  if (options?.limit) params.set("limit", String(options.limit));
  return request<TrackRecordResponseDto>(
    `/api/v1/predictions/history?${params.toString()}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export function evaluatePredictions(
  accessToken: string
): Promise<{ evaluated: number; closed: number; updated_ids: string[] }> {
  return request("/api/v1/predictions/evaluate", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function requestPredictionReview(
  accessToken: string,
  predictionId: string
): Promise<{ ai_review_text: string }> {
  return request(
    `/api/v1/predictions/${encodeURIComponent(predictionId)}/review`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export type AlertCondition =
  | "price_near_sl"
  | "price_near_target"
  | "price_above"
  | "price_below";

export interface AlertDto {
  id: string;
  prediction_id: string | null;
  symbol: string;
  market: MarketCategory;
  condition: AlertCondition;
  target_price: number;
  proximity_percent: number;
  is_triggered: boolean;
  triggered_at: string | null;
  message: string | null;
  created_at: string;
}

export function fetchAlerts(
  accessToken: string
): Promise<{ count: number; triggered_count: number; alerts: AlertDto[] }> {
  return request("/api/v1/alerts", {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function createAlert(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    condition: AlertCondition;
    target_price: number;
    proximity_percent?: number;
    prediction_id?: string | null;
  }
): Promise<{ alert: AlertDto }> {
  return request("/api/v1/alerts", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

export function deleteAlert(
  accessToken: string,
  id: string
): Promise<{ deleted: boolean; id: string }> {
  return request(`/api/v1/alerts/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function checkAlerts(accessToken: string): Promise<{
  checked: number;
  triggered: number;
  triggered_ids: string[];
  alerts: AlertDto[];
}> {
  return request("/api/v1/alerts/check", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

// --- Phase A Accuracy Lab: Historical Replay Backtest & Calibration ---

export interface BacktestStatsBucket {
  label: string;
  trades: number;
  wins: number;
  losses: number;
  expired: number;
  winRatePercent: number;
  avgRealizedR: number;
  expectancyR: number;
  grossExpectancyR?: number;
}

export interface BacktestReportDto {
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  barsTested: number;
  signalsEvaluated: number;
  skippedNoTrade: number;
  costAssumptions?: {
    enabled: boolean;
    feeBpsPerSide: number;
    slippageBpsPerSide: number;
    fundingBpsPer8h: number;
    avgCostDragR: number;
  };
  overall: {
    trades: number;
    wins: number;
    losses: number;
    expired: number;
    winRatePercent: number;
    avgRealizedR: number;
    expectancyR: number;
    grossExpectancyR?: number;
    profitFactor: number;
    maxDrawdownR: number;
  };
  walkForward?: {
    splitRatio: string;
    inSample: BacktestStatsBucket;
    outOfSample: BacktestStatsBucket;
    baselineOutOfSampleExpectancyR: number;
    beatsBaselineOutOfSample: boolean;
    overfitWarning: boolean;
  };
  baselineEmaTrend: {
    trades: number;
    winRatePercent: number;
    avgRealizedR: number;
    expectancyR: number;
  };
  byRegime: BacktestStatsBucket[];
  bySetupType?: BacktestStatsBucket[];
  calibrationBands: Array<{
    band: string;
    trades: number;
    avgPredictedConfidence: number;
    actualWinRatePercent: number;
    calibrationGap: number;
  }>;
  disclaimer: string;
}

export function fetchBacktestReport(
  accessToken: string,
  options: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    minRiskReward?: number;
  }
): Promise<BacktestReportDto> {
  const params = new URLSearchParams({
    symbol: options.symbol,
    market: options.market,
    timeframe: options.timeframe,
    minRiskReward: String(options.minRiskReward ?? 1.5),
  });
  return request<BacktestReportDto>(
    `/api/v1/predictions/backtest?${params.toString()}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}
