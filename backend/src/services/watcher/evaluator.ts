import { createSupabaseAdminClient } from "../../db/supabase";
import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import {
  fetchCandlesFromExchange,
  isCryptoMarket,
  isUsdQuotedCryptoSymbol,
} from "../exchange/marketData";
import type { OhlcvBar } from "../indicators";
import { dtoToBars, getConfirmationHorizonBars } from "../trend-follower";
import { callGeminiAnalystChat, DEFAULT_GEMINI_MODEL } from "../vector-engine/gemini";
import type { PredictionDto, PredictionTargetDto } from "../vector-engine";
import { dispatchTradeEventNotification } from "../notifications/dispatcher";
import {
  buildDefaultTradeJournal,
  computeRealMoneyPeriodStats,
  computeRealMoneyTradePnl,
  DISCLAIMER,
  normalizePredictionNotificationSettings,
  type PredictionNotificationSettingsDto,
  evaluateCandlesAgainstPrediction,
  evaluatePendingConfirmation,
  getHorizonSeconds,
  type PredictionOutcomeDto,
  type PredictionSourceMode,
  type TrackRecordEntryDto,
  type TrackRecordResponseDto,
  type TrackRecordStatsDto,
  type TrackRecordTargetDto,
  type TradeJournalDto,
} from "./rules";

function buildDeterministicPostOutcomeReview(params: {
  symbol: string;
  direction: string;
  entryPrice: number;
  stopLoss: number | null;
  closedPrice: number | null;
  timeframe: string;
  highestTargetHit: number;
  postHigh: number | null;
  postLow: number | null;
  riskWarnings: string[];
  outcomeStatus?: "hit_sl" | "untriggered" | "expired";
  invalidationReason?: string | null;
}): string {
  const dirLabel = params.direction.toUpperCase();
  const status = params.outcomeStatus ?? "hit_sl";

  if (status === "untriggered") {
    const reasonText =
      params.invalidationReason?.trim() ||
      "Price invalidated the setup or ran past TP1 before entry confirmation fired.";
    const rangeNote =
      params.postHigh !== null && params.postLow !== null
        ? ` Between setup creation and now, ${params.symbol} traded from ${params.postLow} to ${params.postHigh}.`
        : "";
    const warningNote =
      params.riskWarnings.length > 0
        ? ` Prior risk flags: ${params.riskWarnings.slice(0, 2).join(" ")}`
        : " Skipping unconfirmed setups protects capital from premature entries.";
    return `${dirLabel} setup stayed untriggered: ${reasonText}${rangeNote}\n\nWaiting for entry confirmation kept you disciplined and avoided a low-probability fill.${warningNote}`;
  }

  if (status === "expired") {
    const rangeNote =
      params.postHigh !== null && params.postLow !== null
        ? `Over the ${params.timeframe} horizon, ${params.symbol} traded between ${params.postLow} and ${params.postHigh}, ending near ${params.closedPrice ?? params.entryPrice} without reaching stop-loss (${params.stopLoss ?? "N/A"}) or final target.`
        : `The ${dirLabel} setup reached the end of its ${params.timeframe} horizon near ${params.closedPrice ?? params.entryPrice} without hitting stop-loss or final target.`;
    const warningNote =
      params.riskWarnings.length > 0
        ? `Prior risk flags noted before entry: ${params.riskWarnings.slice(0, 2).join(" ")}`
        : `When momentum stalls through the planned window, closing or re-evaluating frees capital for stronger setups.`;
    return `${rangeNote}\n\n${warningNote}`;
  }

  const moveNote =
    params.postHigh !== null && params.postLow !== null
      ? `After entry near ${params.entryPrice}, price traded between ${params.postLow} and ${params.postHigh} before reaching the invalidation stop-loss at ${params.stopLoss ?? "N/A"}.`
      : `Price reversed against the ${dirLabel} setup and hit the stop-loss level at ${params.stopLoss ?? "N/A"}.`;

  const partialNote =
    params.highestTargetHit > 0
      ? `Notably, TP${params.highestTargetHit} was reached before the reversal — locking partial profit or trailing stops to breakeven would have reduced the downside.`
      : `The setup never gained enough momentum to reach TP1 before sellers/buyers took control and broke structure.`;

  const warningNote =
    params.riskWarnings.length > 0
      ? `Prior risk flags noted before entry: ${params.riskWarnings.slice(0, 2).join(" ")}`
      : `Always keep position sizing disciplined because even high-confluence ${params.timeframe} setups experience normal invalidations.`;

  return `${moveNote}\n\n${partialNote} ${warningNote}`;
}

/**
 * Generates a plain-English FR-24 AI post-outcome review for SL hit, invalidated, or expired setups.
 * Falls back cleanly to a deterministic explanation when Gemini isn't configured or errors.
 */
export async function generatePostOutcomeAiReview(params: {
  symbol: string;
  market: string;
  timeframe: string;
  direction: string;
  entryPrice: number;
  stopLoss: number | null;
  closedPrice: number | null;
  headline: string;
  riskWarnings: string[];
  highestTargetHit: number;
  candlesSinceCreation: OhlcvBar[];
  outcomeStatus?: "hit_sl" | "untriggered" | "expired";
  invalidationReason?: string | null;
  preferredModel?: string;
  env?: Env;
}): Promise<string> {
  const highs = params.candlesSinceCreation.map((c) => c.high);
  const lows = params.candlesSinceCreation.map((c) => c.low);
  const postHigh = highs.length > 0 ? Math.max(...highs) : null;
  const postLow = lows.length > 0 ? Math.min(...lows) : null;
  const outcomeStatus = params.outcomeStatus ?? "hit_sl";

  const fallback = buildDeterministicPostOutcomeReview({
    symbol: params.symbol,
    direction: params.direction,
    entryPrice: params.entryPrice,
    stopLoss: params.stopLoss,
    closedPrice: params.closedPrice,
    timeframe: params.timeframe,
    highestTargetHit: params.highestTargetHit,
    postHigh,
    postLow,
    riskWarnings: params.riskWarnings,
    outcomeStatus,
    invalidationReason: params.invalidationReason,
  });

  if (!params.env?.GEMINI_API_KEY) {
    return fallback;
  }

  const outcomeDesc =
    outcomeStatus === "untriggered"
      ? "was invalidated or missed before entry confirmation fired (no trade entered)"
      : outcomeStatus === "expired"
        ? "expired without hitting stop-loss or final target"
        : "hit its stop-loss";

  try {
    const model =
      params.preferredModel?.trim() ||
      params.env.GEMINI_MODEL ||
      DEFAULT_GEMINI_MODEL;

    const { chat } = await callGeminiAnalystChat({
      apiKey: params.env.GEMINI_API_KEY,
      model,
      systemPrompt: `You are CandleMind's Post-Trade Review Analyst. A prediction ${outcomeDesc}. Write a concise, objective post-trade review (2 short paragraphs) explaining what actually happened in price action versus the original prediction, and one practical risk-management takeaway. Cite ONLY the numbers provided. Return ONLY valid JSON: { "reply": string }`,
      history: [],
      userMessage: JSON.stringify({
        symbol: params.symbol,
        market: params.market,
        timeframe: params.timeframe,
        predictedDirection: params.direction,
        outcomeStatus,
        invalidationReason: params.invalidationReason ?? null,
        originalHeadline: params.headline,
        entryPrice: params.entryPrice,
        stopLoss: params.stopLoss,
        closedPrice: params.closedPrice,
        highestTargetHitBeforeOutcome: params.highestTargetHit,
        subsequentHigh: postHigh,
        subsequentLow: postLow,
        barsChecked: params.candlesSinceCreation.length,
        priorRiskWarnings: params.riskWarnings.slice(0, 3),
      }),
    });

    return chat.reply?.trim() || fallback;
  } catch {
    return fallback;
  }
}

interface JoinedPredictionRow {
  id: string;
  user_id: string;
  symbol: string;
  market: string;
  timeframe: string;
  direction: string;
  entry_price: string | number;
  stop_loss: string | number | null;
  risk_reward: string | number | null;
  confidence: number;
  status: string;
  model_used: string;
  headline: string;
  explanation: string;
  invalidation_basis: string | null;
  no_trade_reason: string | null;
  risk_warnings: string[] | null;
  key_factors: { bullish?: string[]; bearish?: string[] } | null;
  signals_snapshot: {
    exchange?: string | null;
    source_mode?: PredictionSourceMode;
    tracking_enabled?: boolean;
    trade_journal?: Partial<TradeJournalDto>;
    notification_settings?: Partial<PredictionNotificationSettingsDto>;
    notified_events?: string[];
    execution_plan?: {
      entryConfirmation?: {
        confirmationPrice?: number;
        minConfirmVolumeRatio?: number;
        maxConfirmationBars?: number;
        setupStyle?: string;
      };
    } | null;
    mtf_alignment?: PredictionDto["mtf_alignment"];
    mtf_agreement?: PredictionDto["mtf_agreement"];
    technical_summary?: PredictionDto["technical_summary"];
    chart_tools?: PredictionDto["chart_tools"];
    sources_used?: PredictionDto["sources_used"];
    agent_steps?: PredictionDto["agent_steps"];
    targets?: PredictionTargetDto[];
  } | null;
  agent_steps?: PredictionDto["agent_steps"] | null;
  created_at: string;
  prediction_targets?: Array<{
    id?: string;
    target_index: number;
    label: string;
    price: string | number;
    risk_reward: string | number;
    hit?: boolean;
    hit_at?: string | null;
  }>;
  prediction_outcomes?:
    | Array<{
        outcome_status: string;
        hit_stop_loss: boolean;
        highest_target_hit: number;
        closed_price: string | number | null;
        realized_r: string | number | null;
        closed_at: string;
        ai_review_text: string | null;
      }>
    | {
        outcome_status: string;
        hit_stop_loss: boolean;
        highest_target_hit: number;
        closed_price: string | number | null;
        realized_r: string | number | null;
        closed_at: string;
        ai_review_text: string | null;
      }
    | null;
}


function parseTradeJournal(
  raw?: Partial<TradeJournalDto> | null
): TradeJournalDto {
  const base = buildDefaultTradeJournal();
  if (!raw || typeof raw !== "object") return base;
  const entered = Boolean(raw.entered_real_money);
  const tradeState =
    raw.trade_state === "open" || raw.trade_state === "closed"
      ? raw.trade_state
      : entered
        ? "open"
        : "not_entered";
  return {
    entered_real_money: entered,
    trade_state: tradeState,
    invested_amount_usd: Number.isFinite(Number(raw.invested_amount_usd))
      ? Math.max(0, Number(raw.invested_amount_usd))
      : 0,
    leverage:
      Number.isFinite(Number(raw.leverage)) && Number(raw.leverage) > 0
        ? Number(raw.leverage)
        : 1,
    actual_entry_price:
      raw.actual_entry_price !== null && raw.actual_entry_price !== undefined
        ? Number(raw.actual_entry_price)
        : null,
    entered_at: raw.entered_at ?? null,
    actual_exit_price:
      raw.actual_exit_price !== null && raw.actual_exit_price !== undefined
        ? Number(raw.actual_exit_price)
        : null,
    closed_at: raw.closed_at ?? null,
    realized_pnl_usd:
      raw.realized_pnl_usd !== null && raw.realized_pnl_usd !== undefined
        ? Number(raw.realized_pnl_usd)
        : null,
    realized_pnl_pct:
      raw.realized_pnl_pct !== null && raw.realized_pnl_pct !== undefined
        ? Number(raw.realized_pnl_pct)
        : null,
    notes: raw.notes ?? null,
    mistake_tag: raw.mistake_tag ?? null,
  };
}

function mapToTrackRecordEntry(row: JoinedPredictionRow): TrackRecordEntryDto {
  const entryPrice = Number(row.entry_price);
  const stopLoss = row.stop_loss !== null ? Number(row.stop_loss) : null;
  const riskReward = row.risk_reward !== null ? Number(row.risk_reward) : null;
  const direction = (row.direction as PredictionDto["direction"]) || "no_trade";

  let targets: TrackRecordTargetDto[] = (row.prediction_targets ?? [])
    .slice()
    .sort((a, b) => a.target_index - b.target_index)
    .map((t) => ({
      target_index: t.target_index,
      label: t.label,
      price: Number(t.price),
      risk_reward: Number(t.risk_reward),
      hit: Boolean(t.hit),
      hit_at: t.hit_at ?? null,
    }))
    .filter((t) => Number.isFinite(t.price) && t.price > 0);

  if (targets.length === 0 && Array.isArray(row.signals_snapshot?.targets)) {
    targets = row.signals_snapshot.targets
      .slice()
      .sort((a, b) => a.target_index - b.target_index)
      .map((t) => ({
        target_index: t.target_index,
        label: t.label,
        price: Number(t.price),
        risk_reward: Number(t.risk_reward),
        hit: false,
        hit_at: null,
      }))
      .filter((t) => Number.isFinite(t.price) && t.price > 0);
  }

  if (
    targets.length === 0 &&
    (direction === "long" || direction === "short") &&
    Number.isFinite(entryPrice) &&
    stopLoss !== null &&
    Number.isFinite(stopLoss)
  ) {
    const risk = Math.abs(entryPrice - stopLoss);
    if (risk > 0) {
      const rr1 = riskReward !== null && riskReward > 0 ? riskReward : 2;
      const rr2 = Math.max(3, Number((rr1 + 1).toFixed(2)));
      const dir = direction === "long" ? 1 : -1;
      const p1 = Math.max(0.000001, Number((entryPrice + dir * risk * rr1).toFixed(6)));
      const p2 = Math.max(0.000001, Number((entryPrice + dir * risk * rr2).toFixed(6)));
      targets = [
        { target_index: 1, label: "TP1 (Conservative)", price: p1, risk_reward: Number(rr1.toFixed(2)), hit: false, hit_at: null },
        { target_index: 2, label: "TP2 (Extended)", price: p2, risk_reward: rr2, hit: false, hit_at: null },
      ];
    }
  }

  const rawOutcome = Array.isArray(row.prediction_outcomes)
    ? (row.prediction_outcomes[0] ?? null)
    : (row.prediction_outcomes ?? null);

  const outcome: PredictionOutcomeDto | null = rawOutcome
    ? {
        outcome_status: rawOutcome.outcome_status as PredictionOutcomeDto["outcome_status"],
        hit_stop_loss: Boolean(rawOutcome.hit_stop_loss),
        highest_target_hit: Number(rawOutcome.highest_target_hit ?? 0),
        closed_price:
          rawOutcome.closed_price !== null
            ? Number(rawOutcome.closed_price)
            : null,
        realized_r:
          rawOutcome.realized_r !== null ? Number(rawOutcome.realized_r) : null,
        closed_at: rawOutcome.closed_at,
        ai_review_text: rawOutcome.ai_review_text ?? null,
      }
    : null;

  return {
    id: row.id,
    symbol: row.symbol,
    market: (row.market as MarketCategory) || "spot",
    timeframe: (row.timeframe as Timeframe) || "1h",
    direction: (row.direction as PredictionDto["direction"]) || "no_trade",
    entry_price: Number(row.entry_price),
    stop_loss: row.stop_loss !== null ? Number(row.stop_loss) : null,
    risk_reward: row.risk_reward !== null ? Number(row.risk_reward) : null,
    confidence: row.confidence,
    status: (row.status as PredictionDto["status"]) || "active",
    model_used: row.model_used,
    headline: row.headline,
    explanation: row.explanation,
    invalidation_basis: row.invalidation_basis,
    no_trade_reason: row.no_trade_reason,
    risk_warnings: Array.isArray(row.risk_warnings) ? row.risk_warnings : [],
    key_factors: {
      bullish: Array.isArray(row.key_factors?.bullish)
        ? row.key_factors.bullish
        : [],
      bearish: Array.isArray(row.key_factors?.bearish)
        ? row.key_factors.bearish
        : [],
    },
    targets,
    mtf_alignment: row.signals_snapshot?.mtf_alignment ?? null,
    mtf_agreement: row.signals_snapshot?.mtf_agreement ?? null,
    technical_summary: row.signals_snapshot?.technical_summary ?? null,
    sources_used: row.signals_snapshot?.sources_used ?? [],
    chart_tools: row.signals_snapshot?.chart_tools ?? null,
    agent_steps:
      Array.isArray(row.agent_steps) && row.agent_steps.length > 0
        ? row.agent_steps
        : Array.isArray(row.signals_snapshot?.agent_steps)
          ? row.signals_snapshot.agent_steps
          : [],
    outcome,
    source_mode:
      row.signals_snapshot?.source_mode === "drawing" ? "drawing" : "ai",
    tracking_enabled: row.signals_snapshot?.tracking_enabled !== false,
    trade_journal: parseTradeJournal(row.signals_snapshot?.trade_journal),
    notification_settings: normalizePredictionNotificationSettings(
      row.signals_snapshot?.notification_settings
    ),
    disclaimer: DISCLAIMER,
    created_at: row.created_at,
  };
}

/**
 * Evaluates open predictions against live OHLCV candles, updates target hit flags,
 * records closed outcomes in prediction_outcomes, and triggers FR-24 AI review on misses.
 */
export async function evaluateOpenPredictions(options: {
  userId?: string;
  limit?: number;
  preferredModel?: string;
  env?: Env;
}): Promise<{
  evaluated: number;
  closed: number;
  updated_ids: string[];
}> {
  const { userId, limit = 15, preferredModel, env } = options;
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return { evaluated: 0, closed: 0, updated_ids: [] };
  }

  const supabase = createSupabaseAdminClient(env);
  let query = supabase
    .from("predictions")
    .select("*, prediction_targets(*)")
    .in("status", ["pending_confirmation", "active"])
    .in("direction", ["long", "short"])
    .order("created_at", { ascending: true })
    .limit(limit);

  if (userId) {
    query = query.eq("user_id", userId);
  }

  const { data, error } = await query;
  if (error || !data || data.length === 0) {
    return { evaluated: 0, closed: 0, updated_ids: [] };
  }

  let evaluated = 0;
  let closed = 0;
  const updatedIds: string[] = [];

  for (const row of data as JoinedPredictionRow[]) {
    if (row.signals_snapshot?.tracking_enabled === false) {
      continue;
    }
    evaluated += 1;
    try {
      const rowMarket = (row.market as MarketCategory) || "spot";
      const rowExchange =
        isCryptoMarket(rowMarket) && isUsdQuotedCryptoSymbol(row.symbol)
          ? "usd_index"
          : row.signals_snapshot?.exchange ?? undefined;
      const rawCandles = await fetchCandlesFromExchange(
        row.symbol,
        (row.timeframe as Timeframe) || "1h",
        200,
        rowMarket,
        undefined,
        rowExchange
      );
      if (rawCandles.length === 0) continue;
      const candles = dtoToBars(rawCandles);

      const nextSnap: Record<string, unknown> = {
        ...(row.signals_snapshot ?? {}),
      };
      const notifiedEvents = Array.isArray(row.signals_snapshot?.notified_events)
        ? [...row.signals_snapshot.notified_events]
        : [];
      const journal = parseTradeJournal(row.signals_snapshot?.trade_journal);
      const isRealMoney = journal.entered_real_money;
      const predictionNotificationSettings =
        normalizePredictionNotificationSettings(
          row.signals_snapshot?.notification_settings
        );
      const dir = row.direction as "long" | "short";
      let snapDirty = false;

      let evalStartIso = row.created_at;
      let effectiveEntryPrice = Number(row.entry_price);
      if (row.status === "pending_confirmation") {
        const ec = row.signals_snapshot?.execution_plan?.entryConfirmation;
        const confirmPrice =
          typeof ec?.confirmationPrice === "number" && ec.confirmationPrice > 0
            ? ec.confirmationPrice
            : Number(row.entry_price);
        const tp1Row = (row.prediction_targets ?? [])
          .slice()
          .sort((a, b) => a.target_index - b.target_index)[0];
        const tp1Price = tp1Row ? Number(tp1Row.price) : null;
        const horizonBars = Math.max(
          ec?.maxConfirmationBars ?? 0,
          getConfirmationHorizonBars(row.timeframe)
        );
        const pendingRes = evaluatePendingConfirmation({
          direction: dir,
          stop_loss: row.stop_loss !== null ? Number(row.stop_loss) : null,
          target1: tp1Price !== null && Number.isFinite(tp1Price) ? tp1Price : null,
          confirmationPrice: confirmPrice,
          created_at: row.created_at,
          candles,
          minConfirmVolumeRatio: ec?.minConfirmVolumeRatio ?? 1.35,
          maxConfirmationBars: horizonBars,
          setupStyle: ec?.setupStyle,
        });

        if (pendingRes.state === "pending") {
          continue;
        }
        if (pendingRes.state === "untriggered") {
          closed += 1;
          updatedIds.push(row.id);
          await dispatchTradeEventNotification({
            userId: row.user_id,
            predictionId: row.id,
            symbol: row.symbol,
            market: (row.market as MarketCategory) || "spot",
            direction: dir,
            event: "invalidated",
            price: confirmPrice,
            headline: row.headline,
            details:
              pendingRes.reason ||
              "Setup invalidated before confirmation fired.",
            isRealMoney,
            existingNotifiedEvents: notifiedEvents,
            predictionNotificationSettings,
            env,
          });
          if (!notifiedEvents.includes("invalidated")) {
            notifiedEvents.push("invalidated");
          }
          nextSnap.notified_events = notifiedEvents;
          await supabase
            .from("predictions")
            .update({ status: "untriggered", signals_snapshot: nextSnap })
            .eq("id", row.id);
          continue;
        }
        // Confirmed -> promote to active, anchor entry to confirmed candle close, and evaluate TP/SL onward
        updatedIds.push(row.id);
        if (pendingRes.confirmedPrice !== null) {
          effectiveEntryPrice = pendingRes.confirmedPrice;
        }
        await dispatchTradeEventNotification({
          userId: row.user_id,
          predictionId: row.id,
          symbol: row.symbol,
          market: (row.market as MarketCategory) || "spot",
          direction: dir,
          event: "entry_confirmed",
          price: effectiveEntryPrice,
          headline: row.headline,
          details: `Entry confirmation fired at $${effectiveEntryPrice}. Setup is now active.`,
          isRealMoney,
          existingNotifiedEvents: notifiedEvents,
          predictionNotificationSettings,
          env,
        });
        if (!notifiedEvents.includes("entry_confirmed")) {
          notifiedEvents.push("entry_confirmed");
        }
        nextSnap.notified_events = notifiedEvents;
        snapDirty = true;
        await supabase
          .from("predictions")
          .update({
            status: "active",
            entry_price: String(effectiveEntryPrice),
            signals_snapshot: nextSnap,
          })
          .eq("id", row.id);
        if (pendingRes.confirmedAtIso) {
          evalStartIso = pendingRes.confirmedAtIso;
        }
      }

      const evalRes = evaluateCandlesAgainstPrediction({
        direction: row.direction as "long" | "short" | "no_trade",
        entry_price: effectiveEntryPrice,
        stop_loss: row.stop_loss !== null ? Number(row.stop_loss) : null,
        targets: (row.prediction_targets ?? []).map((t) => ({
          target_index: t.target_index,
          price: Number(t.price),
          risk_reward: Number(t.risk_reward),
        })),
        created_at: evalStartIso,
        timeframe: row.timeframe,
        candles,
        moveStopToBreakEvenAtTp1: true,
      });

      // Mark any newly hit targets (gracefully skip if migration 0007 columns aren't applied yet)
      for (const ht of evalRes.hitTargets) {
        const { error: tErr } = await supabase
          .from("prediction_targets")
          .update({ hit: true, hit_at: ht.hit_at })
          .eq("prediction_id", row.id)
          .eq("target_index", ht.target_index);
        if (tErr && !tErr.message?.includes("hit")) {
          console.warn("Target hit update warning:", tErr.message);
        }
        if (ht.target_index === 1 && !notifiedEvents.includes("tp1_hit")) {
          const tp1Row = (row.prediction_targets ?? []).find(
            (t) => t.target_index === 1
          );
          const tp1Px = tp1Row ? Number(tp1Row.price) : effectiveEntryPrice;
          await dispatchTradeEventNotification({
            userId: row.user_id,
            predictionId: row.id,
            symbol: row.symbol,
            market: (row.market as MarketCategory) || "spot",
            direction: dir,
            event: "tp1_hit",
            price: tp1Px,
            headline: row.headline,
            details: `Take-Profit 1 reached near $${tp1Px}. Consider trailing stop to break-even.`,
            isRealMoney,
            existingNotifiedEvents: notifiedEvents,
            predictionNotificationSettings,
            env,
          });
          notifiedEvents.push("tp1_hit");
          nextSnap.notified_events = notifiedEvents;
          snapDirty = true;
        }
      }

      if (evalRes.status !== "active") {
        closed += 1;
        updatedIds.push(row.id);

        const terminalEvent =
          evalRes.status === "hit_tp"
            ? evalRes.highestTargetHit >= 2
              ? "tp2_hit"
              : "tp1_hit"
            : evalRes.status === "hit_sl"
              ? "sl_hit"
              : "expired";
        const eventPrice = evalRes.closedPrice ?? effectiveEntryPrice;

        await dispatchTradeEventNotification({
          userId: row.user_id,
          predictionId: row.id,
          symbol: row.symbol,
          market: (row.market as MarketCategory) || "spot",
          direction: dir,
          event: terminalEvent,
          price: eventPrice,
          headline: row.headline,
          details:
            evalRes.status === "hit_tp"
              ? `Target hit near $${eventPrice} (realized ${evalRes.realizedR ?? 0}R).`
              : evalRes.status === "hit_sl"
                ? `Stop-loss triggered near $${eventPrice} (realized ${evalRes.realizedR ?? -1}R).`
                : `Trade horizon expired near $${eventPrice}.`,
          isRealMoney,
          existingNotifiedEvents: notifiedEvents,
          predictionNotificationSettings,
          env,
        });
        if (!notifiedEvents.includes(terminalEvent)) {
          notifiedEvents.push(terminalEvent);
        }
        nextSnap.notified_events = notifiedEvents;

        // Auto-close open real-money journal when TP or SL hits
        if (
          journal.entered_real_money &&
          journal.trade_state === "open" &&
          (evalRes.status === "hit_tp" || evalRes.status === "hit_sl")
        ) {
          const entryPx = journal.actual_entry_price ?? effectiveEntryPrice;
          const exitPx = evalRes.closedPrice ?? effectiveEntryPrice;
          const pnl = computeRealMoneyTradePnl({
            direction: dir,
            investedAmountUsd: journal.invested_amount_usd,
            leverage: journal.leverage,
            entryPrice: entryPx,
            exitPrice: exitPx,
          });
          nextSnap.trade_journal = {
            ...journal,
            trade_state: "closed",
            actual_exit_price: exitPx,
            closed_at: evalRes.closedAtIso ?? new Date().toISOString(),
            realized_pnl_usd: pnl.realized_pnl_usd,
            realized_pnl_pct: pnl.realized_pnl_pct,
          };
        }

        await supabase
          .from("predictions")
          .update({ status: evalRes.status, signals_snapshot: nextSnap })
          .eq("id", row.id);

        let aiReviewText: string | null = null;
        if (evalRes.status === "hit_sl") {
          const createdSec = Math.floor(new Date(row.created_at).getTime() / 1000);
          const since = candles.filter((c) => c.time >= createdSec);
          aiReviewText = await generatePostOutcomeAiReview({
            symbol: row.symbol,
            market: row.market,
            timeframe: row.timeframe,
            direction: row.direction,
            entryPrice: Number(row.entry_price),
            stopLoss: row.stop_loss !== null ? Number(row.stop_loss) : null,
            closedPrice: evalRes.closedPrice,
            headline: row.headline,
            riskWarnings: Array.isArray(row.risk_warnings)
              ? row.risk_warnings
              : [],
            highestTargetHit: evalRes.highestTargetHit,
            candlesSinceCreation: since,
            preferredModel,
            env,
          });
        }

        const { error: outErr } = await supabase
          .from("prediction_outcomes")
          .upsert(
            {
              prediction_id: row.id,
              outcome_status: evalRes.status,
              hit_stop_loss: evalRes.hitStopLoss,
              highest_target_hit: evalRes.highestTargetHit,
              closed_price:
                evalRes.closedPrice !== null
                  ? String(evalRes.closedPrice)
                  : null,
              realized_r:
                evalRes.realizedR !== null ? String(evalRes.realizedR) : null,
              closed_at: evalRes.closedAtIso ?? new Date().toISOString(),
              ai_review_text: aiReviewText,
            },
            { onConflict: "prediction_id" }
          );

        if (outErr && !outErr.message?.includes("prediction_outcomes")) {
          console.warn("Outcome upsert warning:", outErr.message);
        }
      } else if (snapDirty) {
        await supabase
          .from("predictions")
          .update({ signals_snapshot: nextSnap })
          .eq("id", row.id);
      }
    } catch (err) {
      console.warn(`Failed to evaluate prediction ${row.id}:`, err);
    }
  }

  return { evaluated, closed, updated_ids: updatedIds };
}

export async function getTrackRecordHistory(options: {
  userId: string;
  status?: string;
  symbol?: string;
  source_mode?: string;
  real_money_only?: boolean;
  limit?: number;
  env?: Env;
}): Promise<TrackRecordResponseDto> {
  const {
    userId,
    status,
    symbol,
    source_mode,
    real_money_only,
    limit = 50,
    env,
  } = options;

  const emptyStats: TrackRecordStatsDto = {
    total_predictions: 0,
    closed_count: 0,
    active_count: 0,
    invalidated_count: 0,
    invalidated_percent: 0,
    expired_percent: 0,
    wins: 0,
    losses: 0,
    expired_count: 0,
    no_trade_count: 0,
    win_rate_percent: 0,
    avg_realized_r: 0,
    ai_mode_count: 0,
    drawing_mode_count: 0,
    ai_mode_win_rate: 0,
    drawing_mode_win_rate: 0,
    ...computeRealMoneyPeriodStats([]),
  };

  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return { stats: emptyStats, count: 0, entries: [] };
  }

  const supabase = createSupabaseAdminClient(env);
  let { data, error } = await supabase
    .from("predictions")
    .select("*, prediction_targets(*), prediction_outcomes(*)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);

  // Graceful fallback if migration 0007 table prediction_outcomes hasn't been pushed yet
  if (error) {
    const retry = await supabase
      .from("predictions")
      .select("*, prediction_targets(*)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit);
    data = retry.data as typeof data;
    error = retry.error;
  }

  if (error || !data) {
    return { stats: emptyStats, count: 0, entries: [] };
  }

  const allEntries = (data as JoinedPredictionRow[]).map(mapToTrackRecordEntry);

  const wins = allEntries.filter(
    (e) => e.status === "hit_tp" || e.outcome?.outcome_status === "hit_tp"
  ).length;
  const losses = allEntries.filter(
    (e) => e.status === "hit_sl" || e.outcome?.outcome_status === "hit_sl"
  ).length;
  const expiredCount = allEntries.filter(
    (e) => e.status === "expired" || e.outcome?.outcome_status === "expired"
  ).length;
  const noTradeCount = allEntries.filter(
    (e) => e.direction === "no_trade" || e.status === "skipped_low_rr"
  ).length;
  const activeCount = allEntries.filter(
    (e) =>
      (e.status === "active" || e.status === "pending_confirmation") &&
      e.direction !== "no_trade"
  ).length;
  const pendingCount = allEntries.filter(
    (e) => e.status === "pending_confirmation" && e.direction !== "no_trade"
  ).length;
  const untriggeredCount = allEntries.filter(
    (e) => e.status === "untriggered"
  ).length;
  const totalDenominator = allEntries.length;
  const invalidatedPercent =
    totalDenominator > 0
      ? Number(((untriggeredCount / totalDenominator) * 100).toFixed(1))
      : 0;
  const expiredPercent =
    totalDenominator > 0
      ? Number(((expiredCount / totalDenominator) * 100).toFixed(1))
      : 0;

  const aiEntries = allEntries.filter((e) => e.source_mode !== "drawing");
  const drawingEntries = allEntries.filter((e) => e.source_mode === "drawing");
  const computeModeWinRate = (list: TrackRecordEntryDto[]): number => {
    const w = list.filter(
      (e) => e.status === "hit_tp" || e.outcome?.outcome_status === "hit_tp"
    ).length;
    const l = list.filter(
      (e) => e.status === "hit_sl" || e.outcome?.outcome_status === "hit_sl"
    ).length;
    return w + l > 0 ? Math.round((w / (w + l)) * 100) : 0;
  };

  const realMoneyStats = computeRealMoneyPeriodStats(allEntries);

  const closedCount = wins + losses + expiredCount;
  const decided = wins + losses;
  const winRatePercent = decided > 0 ? Math.round((wins / decided) * 100) : 0;

  const rValues = allEntries
    .map((e) => e.outcome?.realized_r)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const avgRealizedR =
    rValues.length > 0
      ? Number(
          (rValues.reduce((sum, r) => sum + r, 0) / rValues.length).toFixed(2)
        )
      : 0;

  let filtered = allEntries;
  if (symbol && symbol.trim()) {
    const q = symbol.trim().toUpperCase();
    filtered = filtered.filter((e) => e.symbol.toUpperCase().includes(q));
  }
  if (source_mode === "ai" || source_mode === "drawing") {
    filtered = filtered.filter((e) => (e.source_mode ?? "ai") === source_mode);
  }
  if (real_money_only) {
    filtered = filtered.filter(
      (e) => e.trade_journal?.entered_real_money === true
    );
  }
  if (status && status !== "all") {
    if (status === "wins") {
      filtered = filtered.filter(
        (e) => e.status === "hit_tp" || e.outcome?.outcome_status === "hit_tp"
      );
    } else if (status === "losses") {
      filtered = filtered.filter(
        (e) => e.status === "hit_sl" || e.outcome?.outcome_status === "hit_sl"
      );
    } else if (status === "active") {
      filtered = filtered.filter(
        (e) =>
          (e.status === "active" || e.status === "pending_confirmation") &&
          e.direction !== "no_trade"
      );
    } else if (status === "untriggered") {
      filtered = filtered.filter((e) => e.status === "untriggered");
    } else if (status === "no_trade") {
      filtered = filtered.filter(
        (e) => e.direction === "no_trade" || e.status === "skipped_low_rr"
      );
    } else {
      filtered = filtered.filter((e) => e.status === status);
    }
  }

  return {
    stats: {
      total_predictions: allEntries.length,
      closed_count: closedCount,
      active_count: activeCount,
      pending_count: pendingCount,
      untriggered_count: untriggeredCount,
      invalidated_count: untriggeredCount,
      invalidated_percent: invalidatedPercent,
      expired_percent: expiredPercent,
      wins,
      losses,
      expired_count: expiredCount,
      no_trade_count: noTradeCount,
      win_rate_percent: winRatePercent,
      avg_realized_r: avgRealizedR,
      ai_mode_count: aiEntries.length,
      drawing_mode_count: drawingEntries.length,
      ai_mode_win_rate: computeModeWinRate(aiEntries),
      drawing_mode_win_rate: computeModeWinRate(drawingEntries),
      ...realMoneyStats,
    },
    count: filtered.length,
    entries: filtered,
  };
}

export async function createDrawingModeTrackEntry(options: {
  userId: string;
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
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
  env?: Env;
}): Promise<TrackRecordEntryDto> {
  const {
    userId,
    symbol,
    market,
    timeframe,
    direction,
    entry_price,
    stop_loss,
    target1,
    target2,
    headline,
    notes,
    entered_real_money = false,
    invested_amount_usd = 0,
    leverage = 1,
    env,
  } = options;

  const risk = Math.abs(entry_price - stop_loss);
  const rr1 =
    risk > 0 ? Number((Math.abs(target1 - entry_price) / risk).toFixed(2)) : 0;
  const targets: TrackRecordTargetDto[] = [
    {
      target_index: 1,
      label: "TP1",
      price: target1,
      risk_reward: rr1,
      hit: false,
      hit_at: null,
    },
  ];
  if (typeof target2 === "number" && Number.isFinite(target2) && target2 > 0) {
    const rr2 =
      risk > 0 ? Number((Math.abs(target2 - entry_price) / risk).toFixed(2)) : 0;
    targets.push({
      target_index: 2,
      label: "TP2",
      price: target2,
      risk_reward: rr2,
      hit: false,
      hit_at: null,
    });
  }

  const nowIso = new Date().toISOString();
  const tradeJournal: TradeJournalDto = entered_real_money
    ? {
        entered_real_money: true,
        trade_state: "open",
        invested_amount_usd: Math.max(0, Number(invested_amount_usd)),
        leverage: Math.max(1, Number(leverage)),
        actual_entry_price: entry_price,
        entered_at: nowIso,
        actual_exit_price: null,
        closed_at: null,
        realized_pnl_usd: null,
        realized_pnl_pct: null,
        notes: notes ?? null,
        mistake_tag: null,
      }
    : {
        ...buildDefaultTradeJournal(),
        notes: notes ?? null,
      };

  const title =
    headline?.trim() ||
    `${symbol.toUpperCase()} ${direction.toUpperCase()} Drawing Setup`;

  const snapshot = {
    source_mode: "drawing" as const,
    tracking_enabled: true,
    trade_journal: tradeJournal,
    notified_events: [] as string[],
    targets: targets.map(({ target_index, label, price, risk_reward }) => ({
      target_index,
      label,
      price,
      risk_reward,
    })),
  };

  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return {
      id: crypto.randomUUID(),
      symbol: symbol.toUpperCase(),
      market,
      timeframe,
      direction,
      entry_price,
      stop_loss,
      risk_reward: rr1,
      confidence: 100,
      status: "active",
      model_used: "manual-drawing",
      headline: title,
      explanation:
        notes?.trim() ||
        `Manual chart drawing setup tracked for ${symbol.toUpperCase()} (${timeframe}).`,
      invalidation_basis: `Stop-loss at $${stop_loss}`,
      no_trade_reason: null,
      risk_warnings: [],
      key_factors: { bullish: [], bearish: [] },
      targets,
      mtf_alignment: null,
      technical_summary: null,
      outcome: null,
      source_mode: "drawing",
      tracking_enabled: true,
      trade_journal: tradeJournal,
      disclaimer: DISCLAIMER,
      created_at: nowIso,
    };
  }

  const supabase = createSupabaseAdminClient(env);
  const { data: inserted, error } = await supabase
    .from("predictions")
    .insert({
      user_id: userId,
      symbol: symbol.toUpperCase(),
      market,
      timeframe,
      direction,
      entry_price: String(entry_price),
      stop_loss: String(stop_loss),
      risk_reward: String(rr1),
      confidence: 100,
      status: "active",
      model_used: "manual-drawing",
      headline: title,
      explanation:
        notes?.trim() ||
        `Manual chart drawing setup tracked for ${symbol.toUpperCase()} (${timeframe}).`,
      invalidation_basis: `Stop-loss at $${stop_loss}`,
      no_trade_reason: null,
      risk_warnings: [],
      key_factors: { bullish: [], bearish: [] },
      signals_snapshot: snapshot,
      agent_steps: [],
      created_at: nowIso,
    })
    .select("*")
    .single();

  if (error || !inserted) {
    throw new Error(error?.message || "Failed to save drawing setup.");
  }

  const predictionId = (inserted as { id: string }).id;
  await supabase.from("prediction_targets").insert(
    targets.map((t) => ({
      prediction_id: predictionId,
      target_index: t.target_index,
      label: t.label,
      price: String(t.price),
      risk_reward: String(t.risk_reward),
      hit: false,
    }))
  );

  return mapToTrackRecordEntry({
    ...(inserted as JoinedPredictionRow),
    prediction_targets: targets.map((t) => ({
      target_index: t.target_index,
      label: t.label,
      price: t.price,
      risk_reward: t.risk_reward,
      hit: false,
      hit_at: null,
    })),
    prediction_outcomes: null,
  });
}

export async function setPredictionTrackingEnabled(options: {
  userId: string;
  predictionId: string;
  trackingEnabled: boolean;
  env?: Env;
}): Promise<TrackRecordEntryDto | null> {
  const { userId, predictionId, trackingEnabled, env } = options;
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return null;

  const supabase = createSupabaseAdminClient(env);
  const { data, error } = await supabase
    .from("predictions")
    .select("*, prediction_targets(*), prediction_outcomes(*)")
    .eq("user_id", userId)
    .eq("id", predictionId)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as JoinedPredictionRow;
  const nextSnap = {
    ...(row.signals_snapshot ?? {}),
    tracking_enabled: trackingEnabled,
  };

  const { error: updErr } = await supabase
    .from("predictions")
    .update({ signals_snapshot: nextSnap })
    .eq("id", predictionId)
    .eq("user_id", userId);

  if (updErr) {
    throw new Error(updErr.message);
  }

  return mapToTrackRecordEntry({ ...row, signals_snapshot: nextSnap });
}

export async function updatePredictionNotificationSettings(options: {
  userId: string;
  predictionId: string;
  settings: Partial<PredictionNotificationSettingsDto>;
  env?: Env;
}): Promise<TrackRecordEntryDto | null> {
  const { userId, predictionId, settings, env } = options;
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return null;

  const supabase = createSupabaseAdminClient(env);
  const { data, error } = await supabase
    .from("predictions")
    .select("*, prediction_targets(*), prediction_outcomes(*)")
    .eq("user_id", userId)
    .eq("id", predictionId)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as JoinedPredictionRow;
  const current = normalizePredictionNotificationSettings(
    row.signals_snapshot?.notification_settings
  );
  const merged = normalizePredictionNotificationSettings({
    in_app_enabled:
      typeof settings.in_app_enabled === "boolean"
        ? settings.in_app_enabled
        : current.in_app_enabled,
    email_enabled:
      typeof settings.email_enabled === "boolean"
        ? settings.email_enabled
        : current.email_enabled,
    events: {
      ...current.events,
      ...(settings.events ?? {}),
    },
  });
  const nextSnap = {
    ...(row.signals_snapshot ?? {}),
    notification_settings: merged,
  };

  const { error: updErr } = await supabase
    .from("predictions")
    .update({ signals_snapshot: nextSnap })
    .eq("id", predictionId)
    .eq("user_id", userId);

  if (updErr) {
    throw new Error(updErr.message);
  }

  return mapToTrackRecordEntry({ ...row, signals_snapshot: nextSnap });
}

export async function updatePredictionTradeJournal(options: {
  userId: string;
  predictionId: string;
  action: "enter" | "close" | "unmark";
  invested_amount_usd?: number;
  leverage?: number;
  actual_entry_price?: number;
  actual_exit_price?: number;
  notes?: string | null;
  mistake_tag?: string | null;
  env?: Env;
}): Promise<TrackRecordEntryDto | null> {
  const {
    userId,
    predictionId,
    action,
    invested_amount_usd,
    leverage,
    actual_entry_price,
    actual_exit_price,
    notes,
    mistake_tag,
    env,
  } = options;
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return null;

  const supabase = createSupabaseAdminClient(env);
  const { data, error } = await supabase
    .from("predictions")
    .select("*, prediction_targets(*), prediction_outcomes(*)")
    .eq("user_id", userId)
    .eq("id", predictionId)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as JoinedPredictionRow;
  const currentJournal = parseTradeJournal(row.signals_snapshot?.trade_journal);
  const nowIso = new Date().toISOString();

  let nextJournal: TradeJournalDto;
  let nextStatus = row.status;

  if (action === "unmark") {
    nextJournal = buildDefaultTradeJournal();
  } else if (action === "enter") {
    const invested =
      invested_amount_usd !== undefined && invested_amount_usd > 0
        ? invested_amount_usd
        : currentJournal.invested_amount_usd;
    const lev =
      leverage !== undefined && leverage >= 1
        ? leverage
        : currentJournal.leverage;
    const entryPx =
      actual_entry_price !== undefined && actual_entry_price > 0
        ? actual_entry_price
        : Number(row.entry_price);
    nextJournal = {
      ...currentJournal,
      entered_real_money: true,
      trade_state: "open",
      invested_amount_usd: Number(invested.toFixed(2)),
      leverage: lev,
      actual_entry_price: entryPx,
      entered_at: currentJournal.entered_at ?? nowIso,
      actual_exit_price: null,
      closed_at: null,
      realized_pnl_usd: null,
      realized_pnl_pct: null,
      notes: notes !== undefined ? notes : currentJournal.notes,
      mistake_tag:
        mistake_tag !== undefined ? mistake_tag : currentJournal.mistake_tag,
    };
  } else {
    // action === "close"
    const entryPx =
      actual_entry_price !== undefined && actual_entry_price > 0
        ? actual_entry_price
        : currentJournal.actual_entry_price ?? Number(row.entry_price);
    const exitPx =
      actual_exit_price !== undefined && actual_exit_price > 0
        ? actual_exit_price
        : Number(row.entry_price);
    const invested =
      invested_amount_usd !== undefined && invested_amount_usd > 0
        ? invested_amount_usd
        : currentJournal.invested_amount_usd;
    const lev =
      leverage !== undefined && leverage >= 1
        ? leverage
        : currentJournal.leverage;
    const pnl = computeRealMoneyTradePnl({
      direction:
        row.direction === "long" || row.direction === "short"
          ? row.direction
          : "no_trade",
      investedAmountUsd: invested,
      leverage: lev,
      entryPrice: entryPx,
      exitPrice: exitPx,
    });
    nextJournal = {
      ...currentJournal,
      entered_real_money: true,
      trade_state: "closed",
      invested_amount_usd: Number(invested.toFixed(2)),
      leverage: lev,
      actual_entry_price: entryPx,
      entered_at: currentJournal.entered_at ?? nowIso,
      actual_exit_price: exitPx,
      closed_at: nowIso,
      realized_pnl_usd: pnl.realized_pnl_usd,
      realized_pnl_pct: pnl.realized_pnl_pct,
      notes: notes !== undefined ? notes : currentJournal.notes,
      mistake_tag:
        mistake_tag !== undefined ? mistake_tag : currentJournal.mistake_tag,
    };
    if (nextStatus === "active" || nextStatus === "pending_confirmation") {
      nextStatus = "manually_closed";
    }
  }

  const nextSnap = {
    ...(row.signals_snapshot ?? {}),
    trade_journal: nextJournal,
  };

  const { error: updErr } = await supabase
    .from("predictions")
    .update({ status: nextStatus, signals_snapshot: nextSnap })
    .eq("id", predictionId)
    .eq("user_id", userId);

  if (updErr) {
    throw new Error(updErr.message);
  }

  return mapToTrackRecordEntry({
    ...row,
    status: nextStatus,
    signals_snapshot: nextSnap,
  });
}

export async function generateReviewForPrediction(options: {
  userId: string;
  predictionId: string;
  preferredModel?: string;
  env?: Env;
}): Promise<{ ai_review_text: string } | null> {
  const { userId, predictionId, preferredModel, env } = options;
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return null;

  const supabase = createSupabaseAdminClient(env);
  const { data, error } = await supabase
    .from("predictions")
    .select("*, prediction_targets(*), prediction_outcomes(*)")
    .eq("user_id", userId)
    .eq("id", predictionId)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as JoinedPredictionRow;
  const rowMarket = (row.market as MarketCategory) || "spot";
  const rowExchange =
    isCryptoMarket(rowMarket) && isUsdQuotedCryptoSymbol(row.symbol)
      ? "usd_index"
      : row.signals_snapshot?.exchange ?? undefined;
  const rawCandles = await fetchCandlesFromExchange(
    row.symbol,
    (row.timeframe as Timeframe) || "1h",
    200,
    rowMarket,
    undefined,
    rowExchange
  ).catch(() => []);
  const candles = dtoToBars(rawCandles);

  const createdSec = Math.floor(new Date(row.created_at).getTime() / 1000);
  const since = candles.filter((c) => c.time >= createdSec);
  const rawOutcome = Array.isArray(row.prediction_outcomes)
    ? row.prediction_outcomes[0]
    : row.prediction_outcomes;

  const effectiveOutcomeStatus: "hit_sl" | "untriggered" | "expired" =
    rawOutcome?.outcome_status === "expired"
      ? "expired"
      : rawOutcome?.outcome_status === "untriggered"
        ? "untriggered"
        : row.status === "expired"
          ? "expired"
          : row.status === "untriggered"
            ? "untriggered"
            : "hit_sl";

  const reviewText = await generatePostOutcomeAiReview({
    symbol: row.symbol,
    market: row.market,
    timeframe: row.timeframe,
    direction: row.direction,
    entryPrice: Number(row.entry_price),
    stopLoss: row.stop_loss !== null ? Number(row.stop_loss) : null,
    closedPrice:
      rawOutcome?.closed_price !== undefined && rawOutcome?.closed_price !== null
        ? Number(rawOutcome.closed_price)
        : effectiveOutcomeStatus === "hit_sl" && row.stop_loss !== null
          ? Number(row.stop_loss)
          : candles.length > 0
            ? candles[candles.length - 1].close
            : null,
    headline: row.headline,
    riskWarnings: Array.isArray(row.risk_warnings) ? row.risk_warnings : [],
    highestTargetHit: Number(rawOutcome?.highest_target_hit ?? 0),
    candlesSinceCreation: since,
    outcomeStatus: effectiveOutcomeStatus,
    invalidationReason: row.no_trade_reason ?? row.invalidation_basis ?? null,
    preferredModel,
    env,
  });

  await supabase.from("prediction_outcomes").upsert(
    {
      prediction_id: row.id,
      outcome_status: effectiveOutcomeStatus,
      hit_stop_loss:
        rawOutcome?.hit_stop_loss !== undefined
          ? Boolean(rawOutcome.hit_stop_loss)
          : effectiveOutcomeStatus === "hit_sl",
      highest_target_hit: Number(rawOutcome?.highest_target_hit ?? 0),
      closed_price:
        rawOutcome?.closed_price !== undefined &&
        rawOutcome?.closed_price !== null
          ? String(rawOutcome.closed_price)
          : effectiveOutcomeStatus === "hit_sl" && row.stop_loss !== null
            ? String(row.stop_loss)
            : candles.length > 0
              ? String(candles[candles.length - 1].close)
              : null,
      realized_r:
        rawOutcome?.realized_r !== undefined && rawOutcome?.realized_r !== null
          ? String(rawOutcome.realized_r)
          : effectiveOutcomeStatus === "hit_sl"
            ? "-1"
            : "0",
      closed_at: rawOutcome?.closed_at ?? new Date().toISOString(),
      ai_review_text: reviewText,
    },
    { onConflict: "prediction_id" }
  );

  return { ai_review_text: reviewText };
}
