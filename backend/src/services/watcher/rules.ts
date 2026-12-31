import type { Timeframe } from "../../schemas/market";
import type { OhlcvBar } from "../indicators";
import { getConfirmationHorizonBars } from "../trend-follower";
import {
  NOTIFICATION_EVENT_KEYS,
  type NotificationEventKey,
} from "../users/preferences";
import type { PredictionDto, PredictionTargetDto } from "../vector-engine";

export const DISCLAIMER =
  "Not financial advice — historical evaluation is for educational tracking only.";

export interface PredictionOutcomeDto {
  outcome_status: "hit_tp" | "hit_sl" | "expired" | "untriggered";
  hit_stop_loss: boolean;
  highest_target_hit: number;
  closed_price: number | null;
  realized_r: number | null;
  closed_at: string;
  ai_review_text: string | null;
}

export interface TrackRecordTargetDto extends PredictionTargetDto {
  hit: boolean;
  hit_at: string | null;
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

export function buildDefaultPredictionNotificationSettings(): PredictionNotificationSettingsDto {
  const events = {} as Record<
    NotificationEventKey,
    PredictionNotificationChannelDto
  >;
  for (const key of NOTIFICATION_EVENT_KEYS) {
    events[key] = { in_app: true, email: false };
  }
  return {
    in_app_enabled: true,
    email_enabled: false,
    events,
  };
}

export function normalizePredictionNotificationSettings(
  raw?: Partial<{
    in_app_enabled?: boolean;
    email_enabled?: boolean;
    events?: Partial<
      Record<NotificationEventKey, Partial<PredictionNotificationChannelDto>>
    >;
  }> | null
): PredictionNotificationSettingsDto {
  const base = buildDefaultPredictionNotificationSettings();
  if (!raw || typeof raw !== "object") return base;
  const events = { ...base.events };
  if (raw.events && typeof raw.events === "object") {
    for (const key of NOTIFICATION_EVENT_KEYS) {
      const ev = raw.events[key];
      if (ev && typeof ev === "object") {
        events[key] = {
          in_app:
            typeof ev.in_app === "boolean" ? ev.in_app : base.events[key].in_app,
          email:
            typeof ev.email === "boolean" ? ev.email : base.events[key].email,
        };
      }
    }
  }
  return {
    in_app_enabled:
      typeof raw.in_app_enabled === "boolean"
        ? raw.in_app_enabled
        : base.in_app_enabled,
    email_enabled:
      typeof raw.email_enabled === "boolean"
        ? raw.email_enabled
        : base.email_enabled,
    events,
  };
}

export interface TrackRecordEntryDto extends Omit<PredictionDto, "targets"> {
  targets: TrackRecordTargetDto[];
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

export function buildDefaultTradeJournal(): TradeJournalDto {
  return {
    entered_real_money: false,
    trade_state: "not_entered",
    invested_amount_usd: 0,
    leverage: 1,
    actual_entry_price: null,
    entered_at: null,
    actual_exit_price: null,
    closed_at: null,
    realized_pnl_usd: null,
    realized_pnl_pct: null,
    notes: null,
    mistake_tag: null,
  };
}

/**
 * Pure PnL calculator for a real-money trade entry.
 * Long: ((exit - entry) / entry) * 100 * leverage
 * Short: ((entry - exit) / entry) * 100 * leverage
 */
export function computeRealMoneyTradePnl(params: {
  direction: "long" | "short" | "no_trade";
  investedAmountUsd: number;
  leverage?: number;
  entryPrice: number;
  exitPrice: number;
}): { realized_pnl_usd: number; realized_pnl_pct: number } {
  const { direction, investedAmountUsd, entryPrice, exitPrice } = params;
  const leverage =
    typeof params.leverage === "number" && Number.isFinite(params.leverage) && params.leverage > 0
      ? params.leverage
      : 1;
  if (
    direction === "no_trade" ||
    !Number.isFinite(investedAmountUsd) ||
    investedAmountUsd <= 0 ||
    !Number.isFinite(entryPrice) ||
    entryPrice <= 0 ||
    !Number.isFinite(exitPrice) ||
    exitPrice <= 0
  ) {
    return { realized_pnl_usd: 0, realized_pnl_pct: 0 };
  }
  const rawPct =
    direction === "long"
      ? ((exitPrice - entryPrice) / entryPrice) * 100
      : ((entryPrice - exitPrice) / entryPrice) * 100;
  const pnlPct = rawPct * leverage;
  const pnlUsd = investedAmountUsd * (pnlPct / 100);
  return {
    realized_pnl_usd: Number(pnlUsd.toFixed(2)),
    realized_pnl_pct: Number(pnlPct.toFixed(2)),
  };
}

function summarizeRealMoneyBucket(
  trades: TrackRecordEntryDto[]
): RealMoneyPeriodStatsDto {
  const closedTrades = trades.length;
  if (closedTrades === 0) {
    return {
      closed_trades: 0,
      wins: 0,
      losses: 0,
      win_rate_percent: 0,
      invested_usd: 0,
      realized_pnl_usd: 0,
      realized_pnl_pct: 0,
      avg_r: 0,
    };
  }
  const wins = trades.filter(
    (t) => (t.trade_journal?.realized_pnl_usd ?? 0) > 0
  ).length;
  const losses = trades.filter(
    (t) => (t.trade_journal?.realized_pnl_usd ?? 0) < 0
  ).length;
  const investedUsd = trades.reduce(
    (sum, t) => sum + Math.max(0, Number(t.trade_journal?.invested_amount_usd ?? 0)),
    0
  );
  const realizedPnlUsd = trades.reduce(
    (sum, t) => sum + Number(t.trade_journal?.realized_pnl_usd ?? 0),
    0
  );
  const realizedPnlPct =
    investedUsd > 0 ? (realizedPnlUsd / investedUsd) * 100 : 0;
  const rVals = trades
    .map((t) => {
      if (typeof t.outcome?.realized_r === "number" && Number.isFinite(t.outcome.realized_r)) {
        return t.outcome.realized_r;
      }
      const entry = t.trade_journal?.actual_entry_price ?? t.entry_price;
      const exit = t.trade_journal?.actual_exit_price;
      if (t.stop_loss !== null && exit !== null && exit !== undefined) {
        const risk = Math.abs(entry - t.stop_loss);
        if (risk > 0) {
          const move = t.direction === "long" ? exit - entry : entry - exit;
          return move / risk;
        }
      }
      return null;
    })
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const avgR =
    rVals.length > 0
      ? Number((rVals.reduce((s, v) => s + v, 0) / rVals.length).toFixed(2))
      : 0;
  const decided = wins + losses;
  return {
    closed_trades: closedTrades,
    wins,
    losses,
    win_rate_percent: decided > 0 ? Math.round((wins / decided) * 100) : 0,
    invested_usd: Number(investedUsd.toFixed(2)),
    realized_pnl_usd: Number(realizedPnlUsd.toFixed(2)),
    realized_pnl_pct: Number(realizedPnlPct.toFixed(2)),
    avg_r: avgR,
  };
}

/**
 * Computes Daily (24h), Weekly (7d), Monthly (30d), and All-Time real-money PnL stats
 * STRICTLY from analyses where `trade_journal.entered_real_money === true && trade_state === "closed"`.
 */
export function computeRealMoneyPeriodStats(
  entries: TrackRecordEntryDto[],
  nowMs: number = Date.now()
): {
  real_money_open_exposure_usd: number;
  real_money_periods: {
    daily: RealMoneyPeriodStatsDto;
    weekly: RealMoneyPeriodStatsDto;
    monthly: RealMoneyPeriodStatsDto;
    all_time: RealMoneyPeriodStatsDto;
  };
  equity_curve: EquityCurvePointDto[];
} {
  const realMoneyEntries = entries.filter(
    (e) => e.trade_journal?.entered_real_money === true
  );
  const openExposure = realMoneyEntries
    .filter((e) => e.trade_journal?.trade_state === "open")
    .reduce(
      (sum, e) => sum + Math.max(0, Number(e.trade_journal?.invested_amount_usd ?? 0)),
      0
    );

  const closedRealMoney = realMoneyEntries.filter(
    (e) => e.trade_journal?.trade_state === "closed"
  );

  const getClosedMs = (e: TrackRecordEntryDto): number => {
    const iso =
      e.trade_journal?.closed_at ?? e.outcome?.closed_at ?? e.created_at;
    const ms = new Date(iso).getTime();
    return Number.isFinite(ms) ? ms : 0;
  };

  const dayCutoff = nowMs - 24 * 3600_000;
  const weekCutoff = nowMs - 7 * 24 * 3600_000;
  const monthCutoff = nowMs - 30 * 24 * 3600_000;

  const daily = closedRealMoney.filter((e) => getClosedMs(e) >= dayCutoff);
  const weekly = closedRealMoney.filter((e) => getClosedMs(e) >= weekCutoff);
  const monthly = closedRealMoney.filter((e) => getClosedMs(e) >= monthCutoff);

  const sortedClosed = [...closedRealMoney].sort(
    (a, b) => getClosedMs(a) - getClosedMs(b)
  );
  let cumulative = 0;
  const equity_curve: EquityCurvePointDto[] = sortedClosed.map((e) => {
    const pnl = Number(e.trade_journal?.realized_pnl_usd ?? 0);
    cumulative = Number((cumulative + pnl).toFixed(2));
    const ts =
      e.trade_journal?.closed_at ?? e.outcome?.closed_at ?? e.created_at;
    const d = new Date(ts);
    const label = Number.isNaN(d.getTime())
      ? ""
      : `${d.getMonth() + 1}/${d.getDate()}`;
    return {
      timestamp: ts,
      label,
      symbol: e.symbol,
      trade_pnl_usd: Number(pnl.toFixed(2)),
      cumulative_pnl_usd: cumulative,
    };
  });

  return {
    real_money_open_exposure_usd: Number(openExposure.toFixed(2)),
    real_money_periods: {
      daily: summarizeRealMoneyBucket(daily),
      weekly: summarizeRealMoneyBucket(weekly),
      monthly: summarizeRealMoneyBucket(monthly),
      all_time: summarizeRealMoneyBucket(closedRealMoney),
    },
    equity_curve,
  };
}

export interface TrackRecordResponseDto {
  stats: TrackRecordStatsDto;
  count: number;
  entries: TrackRecordEntryDto[];
}

export function getHorizonSeconds(timeframe: string): number {
  switch (timeframe) {
    case "1m":
      return 2 * 3600;
    case "3m":
      return 6 * 3600;
    case "5m":
      return 12 * 3600;
    case "15m":
      return 24 * 3600;
    case "30m":
      return 48 * 3600;
    case "1h":
      return 72 * 3600;
    case "2h":
      return 5 * 24 * 3600;
    case "4h":
      return 7 * 24 * 3600;
    case "6h":
      return 10 * 24 * 3600;
    case "8h":
      return 12 * 24 * 3600;
    case "12h":
      return 14 * 24 * 3600;
    case "1d":
      return 30 * 24 * 3600;
    case "3d":
      return 60 * 24 * 3600;
    case "1w":
      return 90 * 24 * 3600;
    case "1M":
      return 180 * 24 * 3600;
    case "3M":
      return 540 * 24 * 3600;
    case "6M":
      return 720 * 24 * 3600;
    case "12M":
      return 1095 * 24 * 3600;
    default:
      return 72 * 3600;
  }
}

export interface PendingConfirmationEvaluation {
  state: "pending" | "confirmed" | "untriggered";
  confirmedAtIso: string | null;
  confirmedPrice: number | null;
  reason: string | null;
}

/**
 * Evaluates a `pending_confirmation` prediction against chronological closed candles.
 * Transitions to `confirmed` once a closed candle closes beyond `confirmationPrice` with
 * strong body commitment and expansion volume (>= minConfirmVolumeRatio).
 * Transitions to `untriggered` if SL is breached first or `maxConfirmationBars` elapse.
 */
export function evaluatePendingConfirmation(params: {
  direction: "long" | "short";
  stop_loss: number | null;
  target1?: number | null;
  target2?: number | null;
  confirmationPrice: number;
  created_at: string;
  candles: OhlcvBar[];
  minConfirmVolumeRatio?: number;
  maxConfirmationBars?: number;
  setupStyle?: string;
}): PendingConfirmationEvaluation {
  const {
    direction,
    stop_loss,
    target1 = null,
    target2 = null,
    confirmationPrice,
    created_at,
    candles,
    minConfirmVolumeRatio = 1.35,
    maxConfirmationBars = 18,
    setupStyle = "support_retest",
  } = params;
  const isContinuationOrSweep =
    setupStyle === "momentum_continuation" ||
    setupStyle === "liquidity_sweep_reversal" ||
    setupStyle === "mean_reversion_fade";

  const createdMs = new Date(created_at).getTime();
  const createdSec = Number.isFinite(createdMs)
    ? Math.floor(createdMs / 1000)
    : 0;

  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const preBars = sorted.filter((c) => c.time <= createdSec).slice(-20);
  const avgVol =
    preBars.length > 0
      ? preBars.reduce((sum, b) => sum + Math.max(0, Number(b.volume)), 0) /
        preBars.length
      : 0;

  const subsequent = sorted.filter((c) => c.time > createdSec);
  const isLong = direction === "long";
  // Real-market volume tolerance (~85% of headline ratio so 1.25x-1.29x breakouts aren't falsely skipped)
  const effectiveMinVol = Math.min(
    minConfirmVolumeRatio,
    Number((minConfirmVolumeRatio * 0.85).toFixed(2))
  );
  let consecutiveAcceptedBars = 0;
  let prevAcceptedVolRatio = 0;
  let prevAcceptedClose: number | null = null;

  // Never confirm a climax candle whose remaining Risk:Reward to TP1/TP2 collapsed
  const passesRealizedRrFloor = (closePx: number): boolean => {
    if (stop_loss === null || target1 === null) return true;
    const risk = isLong ? closePx - stop_loss : stop_loss - closePx;
    if (risk <= 0) return false;
    const reward1 = isLong ? target1 - closePx : closePx - target1;
    const rr1 = reward1 / risk;
    if (rr1 < 0.85) return false;
    if (target2 !== null) {
      const reward2 = isLong ? target2 - closePx : closePx - target2;
      const rr2 = reward2 / risk;
      if (rr2 < 1.15) return false;
    }
    return true;
  };

  for (let i = 0; i < subsequent.length; i++) {
    const bar = subsequent[i];

    // 1. Stop-loss breached before confirmation -> untriggered (avoided bad trade!)
    if (stop_loss !== null) {
      if ((isLong && bar.low <= stop_loss) || (!isLong && bar.high >= stop_loss)) {
        return {
          state: "untriggered",
          confirmedAtIso: null,
          confirmedPrice: null,
          reason: "Invalidated: Stop-Loss breached before entry confirmation fired.",
        };
      }
    }

    // 2. Dual-path real-market confirmation (with post-confirmation R:R floor):
    //    Path A: 1-bar directional expansion close beyond confirmationPrice
    //    Path B: 2-bar sustained acceptance making further directional progress
    const isDirectional = isLong ? bar.close >= bar.open : bar.close <= bar.open;
    const range = Math.max(1e-9, bar.high - bar.low);
    const bodyRatio = Math.abs(bar.close - bar.open) / range;
    const closePos = (bar.close - bar.low) / range;
    const healthyBody = isDirectional && (isLong ? closePos >= 0.55 : closePos <= 0.45);
    const priceConfirmed = isLong
      ? bar.close >= confirmationPrice
      : bar.close <= confirmationPrice;
    const volRatio = avgVol > 0 ? Number(bar.volume) / avgVol : minConfirmVolumeRatio;
    const rrOk = passesRealizedRrFloor(bar.close);

    if (priceConfirmed && healthyBody && volRatio >= effectiveMinVol && rrOk) {
      return {
        state: "confirmed",
        confirmedAtIso: new Date(bar.time * 1000).toISOString(),
        confirmedPrice: bar.close,
        reason: null,
      };
    }

    // Playbook-aware path: post-retest continuation, sweep reversals & range fades already
    // completed pre-analysis, so steady follow-through confirms directly if R:R holds.
    if (
      isContinuationOrSweep &&
      priceConfirmed &&
      isDirectional &&
      (isLong ? closePos >= 0.5 : closePos <= 0.5) &&
      volRatio >= 0.9 &&
      rrOk
    ) {
      return {
        state: "confirmed",
        confirmedAtIso: new Date(bar.time * 1000).toISOString(),
        confirmedPrice: bar.close,
        reason: null,
      };
    }

    if (priceConfirmed) {
      consecutiveAcceptedBars += 1;
      const madeProgress =
        prevAcceptedClose === null
          ? false
          : isLong
            ? bar.close > prevAcceptedClose
            : bar.close < prevAcceptedClose;
      if (
        consecutiveAcceptedBars >= 2 &&
        isDirectional &&
        madeProgress &&
        bodyRatio >= 0.3 &&
        Math.max(volRatio, prevAcceptedVolRatio) >= 0.95 &&
        rrOk
      ) {
        return {
          state: "confirmed",
          confirmedAtIso: new Date(bar.time * 1000).toISOString(),
          confirmedPrice: bar.close,
          reason: null,
        };
      }
      prevAcceptedVolRatio = volRatio;
      prevAcceptedClose = bar.close;
    } else {
      consecutiveAcceptedBars = 0;
      prevAcceptedVolRatio = 0;
      prevAcceptedClose = null;
    }

    // 3. TP1 already reached without confirmation -> missed move (do not chase)
    if (target1 !== null) {
      if ((isLong && bar.high >= target1) || (!isLong && bar.low <= target1)) {
        return {
          state: "untriggered",
          confirmedAtIso: null,
          confirmedPrice: null,
          reason: "Missed Move: TP1 was already reached before entry confirmation fired.",
        };
      }
    }

    // 4. Full structural horizon expired without confirmation
    if (i + 1 >= maxConfirmationBars) {
      return {
        state: "untriggered",
        confirmedAtIso: null,
        confirmedPrice: null,
        reason: `Confirmation window expired after ${maxConfirmationBars} closed bars without trigger.`,
      };
    }
  }

  return {
    state: "pending",
    confirmedAtIso: null,
    confirmedPrice: null,
    reason: null,
  };
}

export interface CandleEvaluationResult {
  status: "active" | "hit_tp" | "hit_sl" | "expired";
  hitStopLoss: boolean;
  highestTargetHit: number;
  closedPrice: number | null;
  realizedR: number | null;
  closedAtIso: string | null;
  hitTargets: Array<{ target_index: number; hit_at: string }>;
}

/**
 * Pure chronological outcome evaluator (FR-42).
 * Uses conservative tie-breaking: if both SL and a TP trigger inside the same bar,
 * SL is treated as hit first to avoid inflating track-record win rates.
 */
export function evaluateCandlesAgainstPrediction(params: {
  direction: "long" | "short" | "no_trade";
  entry_price: number;
  stop_loss: number | null;
  targets: Array<{ target_index: number; price: number; risk_reward: number }>;
  created_at: string;
  timeframe: string;
  candles: OhlcvBar[];
  nowMs?: number;
  moveStopToBreakEvenAtTp1?: boolean;
}): CandleEvaluationResult {
  const {
    direction,
    entry_price,
    stop_loss,
    targets,
    created_at,
    timeframe,
    candles,
    nowMs = Date.now(),
    moveStopToBreakEvenAtTp1 = false,
  } = params;

  if (direction === "no_trade" || stop_loss === null || targets.length === 0) {
    return {
      status: "active",
      hitStopLoss: false,
      highestTargetHit: 0,
      closedPrice: null,
      realizedR: null,
      closedAtIso: null,
      hitTargets: [],
    };
  }

  const createdMs = new Date(created_at).getTime();
  const createdSec = Number.isFinite(createdMs)
    ? Math.floor(createdMs / 1000)
    : 0;

  const sortedTargets = [...targets].sort(
    (a, b) => a.target_index - b.target_index
  );
  const highestTargetIndex =
    sortedTargets[sortedTargets.length - 1]?.target_index ?? 1;

  // Consider bars opened at or after prediction creation.
  // Skip flat zero-volume dead-feed candles (e.g. illiquid mirror glitch) when real volume exists.
  const hasRealVolume = candles.some((c) => Number(c.volume) > 0);
  const subsequent = candles
    .filter((c) => {
      if (c.time < createdSec) return false;
      if (
        hasRealVolume &&
        Number(c.volume) === 0 &&
        c.open === c.high &&
        c.high === c.low &&
        c.low === c.close
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.time - b.time);

  const hitMap = new Map<number, string>();
  let highestHit = 0;
  let tp1HitReward: number | null = null;

  for (const bar of subsequent) {
    const barIso = new Date(bar.time * 1000).toISOString();
    const activeStop =
      moveStopToBreakEvenAtTp1 && tp1HitReward !== null
        ? entry_price
        : stop_loss;
    const slHit =
      direction === "long" ? bar.low <= activeStop : bar.high >= activeStop;

    if (slHit) {
      if (moveStopToBreakEvenAtTp1 && tp1HitReward !== null) {
        // 50% already scaled out at TP1 + remaining 50% closed at 0R break-even
        return {
          status: "hit_tp",
          hitStopLoss: false,
          highestTargetHit: highestHit,
          closedPrice: entry_price,
          realizedR: Number((0.5 * tp1HitReward).toFixed(2)),
          closedAtIso: barIso,
          hitTargets: Array.from(hitMap.entries()).map(
            ([target_index, hit_at]) => ({ target_index, hit_at })
          ),
        };
      }

      // Partial realized R if TP1 was already hit in an earlier bar (50% taken at TP1, 50% stopped)
      const realizedR =
        tp1HitReward !== null
          ? Number((0.5 * tp1HitReward - 0.5).toFixed(2))
          : -1.0;

      return {
        status: "hit_sl",
        hitStopLoss: true,
        highestTargetHit: highestHit,
        closedPrice: stop_loss,
        realizedR,
        closedAtIso: barIso,
        hitTargets: Array.from(hitMap.entries()).map(
          ([target_index, hit_at]) => ({ target_index, hit_at })
        ),
      };
    }

    for (const target of sortedTargets) {
      if (hitMap.has(target.target_index)) continue;
      const reached =
        direction === "long"
          ? bar.high >= target.price
          : bar.low <= target.price;
      if (reached) {
        hitMap.set(target.target_index, barIso);
        if (target.target_index > highestHit) {
          highestHit = target.target_index;
        }
        if (target.target_index === sortedTargets[0]?.target_index) {
          tp1HitReward = target.risk_reward;
        }
      }
    }

    if (highestHit >= highestTargetIndex) {
      const topTarget = sortedTargets[sortedTargets.length - 1];
      return {
        status: "hit_tp",
        hitStopLoss: false,
        highestTargetHit: highestHit,
        closedPrice: topTarget.price,
        realizedR: Number(topTarget.risk_reward.toFixed(2)),
        closedAtIso: barIso,
        hitTargets: Array.from(hitMap.entries()).map(
          ([target_index, hit_at]) => ({ target_index, hit_at })
        ),
      };
    }
  }

  // Check if timeframe horizon has expired without hitting SL or final TP
  const horizonSec = getHorizonSeconds(timeframe);
  const ageSec = Math.floor(nowMs / 1000) - createdSec;
  if (createdSec > 0 && ageSec >= horizonSec) {
    const lastBar = subsequent[subsequent.length - 1] ?? candles[candles.length - 1];
    const lastClose = lastBar?.close ?? entry_price;

    if (highestHit > 0) {
      const matchedTarget = sortedTargets.find(
        (t) => t.target_index === highestHit
      );
      return {
        status: "hit_tp",
        hitStopLoss: false,
        highestTargetHit: highestHit,
        closedPrice: matchedTarget?.price ?? lastClose,
        realizedR: matchedTarget
          ? Number(matchedTarget.risk_reward.toFixed(2))
          : 0,
        closedAtIso: new Date(nowMs).toISOString(),
        hitTargets: Array.from(hitMap.entries()).map(
          ([target_index, hit_at]) => ({ target_index, hit_at })
        ),
      };
    }

    const risk = Math.abs(entry_price - stop_loss);
    const move =
      direction === "long" ? lastClose - entry_price : entry_price - lastClose;
    const realizedR = risk > 0 ? Number((move / risk).toFixed(2)) : 0;

    return {
      status: "expired",
      hitStopLoss: false,
      highestTargetHit: 0,
      closedPrice: lastClose,
      realizedR,
      closedAtIso: new Date(nowMs).toISOString(),
      hitTargets: [],
    };
  }

  return {
    status: "active",
    hitStopLoss: false,
    highestTargetHit: highestHit,
    closedPrice: null,
    realizedR: null,
    closedAtIso: null,
    hitTargets: Array.from(hitMap.entries()).map(([target_index, hit_at]) => ({
      target_index,
      hit_at,
    })),
  };
}

