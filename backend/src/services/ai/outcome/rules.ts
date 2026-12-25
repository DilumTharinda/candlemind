import type { Timeframe } from "../../../schemas/market";
import type { OhlcvBar } from "../../indicators";
import { getConfirmationHorizonBars } from "../../signals";
import type { PredictionDto, PredictionTargetDto } from "../predictionEngine";

export const DISCLAIMER =
  "Not financial advice — historical evaluation is for educational tracking only.";

export interface PredictionOutcomeDto {
  outcome_status: "hit_tp" | "hit_sl" | "expired";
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

export interface TrackRecordEntryDto extends Omit<PredictionDto, "targets"> {
  targets: TrackRecordTargetDto[];
  outcome: PredictionOutcomeDto | null;
}

export interface TrackRecordStatsDto {
  total_predictions: number;
  closed_count: number;
  active_count: number;
  pending_count?: number;
  untriggered_count?: number;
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
  confirmationPrice: number;
  created_at: string;
  candles: OhlcvBar[];
  minConfirmVolumeRatio?: number;
  maxConfirmationBars?: number;
}): PendingConfirmationEvaluation {
  const {
    direction,
    stop_loss,
    target1 = null,
    confirmationPrice,
    created_at,
    candles,
    minConfirmVolumeRatio = 1.35,
    maxConfirmationBars = 18,
  } = params;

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

    // 2. Dual-path real-market confirmation:
    //    Path A: 1-bar directional expansion close beyond confirmationPrice
    //    Path B: 2-bar sustained acceptance holding beyond confirmationPrice
    const isDirectional = isLong ? bar.close >= bar.open : bar.close <= bar.open;
    const range = Math.max(1e-9, bar.high - bar.low);
    const closePos = (bar.close - bar.low) / range;
    const healthyBody = isDirectional && (isLong ? closePos >= 0.55 : closePos <= 0.45);
    const priceConfirmed = isLong
      ? bar.close >= confirmationPrice
      : bar.close <= confirmationPrice;
    const volRatio = avgVol > 0 ? Number(bar.volume) / avgVol : minConfirmVolumeRatio;

    if (priceConfirmed && healthyBody && volRatio >= effectiveMinVol) {
      return {
        state: "confirmed",
        confirmedAtIso: new Date(bar.time * 1000).toISOString(),
        confirmedPrice: bar.close,
        reason: null,
      };
    }

    if (priceConfirmed) {
      consecutiveAcceptedBars += 1;
      if (
        consecutiveAcceptedBars >= 2 &&
        isDirectional &&
        Math.max(volRatio, prevAcceptedVolRatio) >= 0.9
      ) {
        return {
          state: "confirmed",
          confirmedAtIso: new Date(bar.time * 1000).toISOString(),
          confirmedPrice: bar.close,
          reason: null,
        };
      }
      prevAcceptedVolRatio = volRatio;
    } else {
      consecutiveAcceptedBars = 0;
      prevAcceptedVolRatio = 0;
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

