import { request } from "../apiClient";
import type { MarketCategory } from "./market";
import type { PredictionDto } from "./predictions";
import {
  NOTIFICATION_EVENT_KEYS,
  type NotificationEventKey,
} from "./preferences";

// --- Phase 9: Track Record, Post-Outcome Review & Proximity Alerts (FR-41 to FR-44, FR-24) ---

export interface PredictionOutcomeDto {
  outcome_status: "hit_tp" | "hit_sl" | "expired" | "untriggered";
  hit_stop_loss: boolean;
  highest_target_hit: number;
  closed_price: number | null;
  realized_r: number | null;
  closed_at: string;
  ai_review_text: string | null;
}

export type PredictionSourceMode = "ai" | "drawing";
export type TradeJournalState = "not_entered" | "open" | "closed";

export interface TradeJournalDto {
  entered_real_money: boolean;
  trade_state: TradeJournalState;
  invested_amount_usd: number;
  leverage: number;
  actual_entry_price: number | null;
  entered_at: string | null;
  actual_exit_price: number | null;
  closed_at: string | null;
  realized_pnl_usd: number | null;
  realized_pnl_pct: number | null;
  notes?: string | null;
  mistake_tag?: string | null;
}

export interface RealMoneyPeriodStatsDto {
  closed_trades: number;
  wins: number;
  losses: number;
  win_rate_percent: number;
  invested_usd: number;
  realized_pnl_usd: number;
  realized_pnl_pct: number;
  avg_r: number;
}

export interface EquityCurvePointDto {
  timestamp: string;
  label: string;
  symbol: string;
  trade_pnl_usd: number;
  cumulative_pnl_usd: number;
}

export interface PredictionNotificationChannelDto {
  in_app: boolean;
  email: boolean;
}

export interface PredictionNotificationSettingsDto {
  in_app_enabled: boolean;
  email_enabled: boolean;
  events: Record<NotificationEventKey, PredictionNotificationChannelDto>;
}

export const DEFAULT_PREDICTION_NOTIFICATION_SETTINGS: PredictionNotificationSettingsDto =
  {
    in_app_enabled: true,
    email_enabled: false,
    events: NOTIFICATION_EVENT_KEYS.reduce(
      (acc, key) => {
        acc[key] = { in_app: true, email: false };
        return acc;
      },
      {} as Record<NotificationEventKey, PredictionNotificationChannelDto>
    ),
  };

export interface TrackRecordEntryDto extends PredictionDto {
  outcome: PredictionOutcomeDto | null;
  source_mode?: PredictionSourceMode;
  tracking_enabled?: boolean;
  trade_journal?: TradeJournalDto;
  notification_settings?: PredictionNotificationSettingsDto;
}

export interface TrackRecordStatsDto {
  total_predictions: number;
  closed_count: number;
  active_count: number;
  pending_count?: number;
  untriggered_count?: number;
  invalidated_count?: number;
  invalidated_percent?: number;
  expired_percent?: number;
  wins: number;
  losses: number;
  expired_count: number;
  no_trade_count: number;
  win_rate_percent: number;
  avg_realized_r: number;
  ai_mode_count?: number;
  drawing_mode_count?: number;
  ai_mode_win_rate?: number;
  drawing_mode_win_rate?: number;
  real_money_open_exposure_usd?: number;
  real_money_periods?: {
    daily: RealMoneyPeriodStatsDto;
    weekly: RealMoneyPeriodStatsDto;
    monthly: RealMoneyPeriodStatsDto;
    all_time: RealMoneyPeriodStatsDto;
  };
  equity_curve?: EquityCurvePointDto[];
}

export interface TrackRecordResponseDto {
  stats: TrackRecordStatsDto;
  count: number;
  entries: TrackRecordEntryDto[];
}

export function fetchTrackRecord(
  accessToken: string,
  options?: {
    status?: string;
    symbol?: string;
    source_mode?: string;
    real_money_only?: boolean;
    limit?: number;
  }
): Promise<TrackRecordResponseDto> {
  const params = new URLSearchParams();
  if (options?.status) params.set("status", options.status);
  if (options?.symbol) params.set("symbol", options.symbol);
  if (options?.source_mode) params.set("source_mode", options.source_mode);
  if (options?.real_money_only) params.set("real_money_only", "1");
  if (options?.limit) params.set("limit", String(options.limit));
  return request<TrackRecordResponseDto>(
    `/api/v1/predictions/history?${params.toString()}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export function saveDrawingModeSetup(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    direction: "long" | "short";
    entry_price: number;
    stop_loss: number;
    target1: number;
    target2?: number | null;
    headline?: string;
    notes?: string;
    entered_real_money?: boolean;
    invested_amount_usd?: number;
    leverage?: number;
  }
): Promise<{ entry: TrackRecordEntryDto }> {
  return request("/api/v1/predictions/drawing", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

export function togglePredictionTracking(
  accessToken: string,
  predictionId: string,
  trackingEnabled: boolean
): Promise<{ entry: TrackRecordEntryDto }> {
  return request(
    `/api/v1/predictions/${encodeURIComponent(predictionId)}/tracking`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ tracking_enabled: trackingEnabled }),
    }
  );
}

export function updateTradeJournal(
  accessToken: string,
  predictionId: string,
  payload: {
    action: "enter" | "close" | "unmark";
    invested_amount_usd?: number;
    leverage?: number;
    actual_entry_price?: number;
    actual_exit_price?: number;
    notes?: string | null;
    mistake_tag?: string | null;
  }
): Promise<{ entry: TrackRecordEntryDto }> {
  return request(
    `/api/v1/predictions/${encodeURIComponent(predictionId)}/trade-journal`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    }
  );
}

export function updatePredictionNotificationSettings(
  accessToken: string,
  predictionId: string,
  payload: Partial<PredictionNotificationSettingsDto>
): Promise<{ entry: TrackRecordEntryDto }> {
  return request(
    `/api/v1/predictions/${encodeURIComponent(predictionId)}/notifications`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    }
  );
}

export function sendTestNotificationEmail(
  accessToken: string
): Promise<{
  delivered: boolean;
  mode: "brevo" | "console";
  email: string;
  error?: string;
  messageId?: string;
}> {
  return request("/api/v1/alerts/test-email", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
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
  | "price_below"
  | (string & {});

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
