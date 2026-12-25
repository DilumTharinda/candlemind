import { createSupabaseAdminClient } from "../../../db/supabase";
import type { MarketCategory, Timeframe } from "../../../schemas/market";
import type { Env } from "../../../types/env";
import { fetchCandlesFromExchange } from "../../exchange/marketData";
import type { OhlcvBar } from "../../indicators";
import { dtoToBars, getConfirmationHorizonBars } from "../../signals";
import { callGeminiAnalystChat, DEFAULT_GEMINI_MODEL } from "../gemini";
import type { PredictionDto, PredictionTargetDto } from "../predictionEngine";
import {
  DISCLAIMER,
  evaluateCandlesAgainstPrediction,
  evaluatePendingConfirmation,
  getHorizonSeconds,
  type PredictionOutcomeDto,
  type TrackRecordEntryDto,
  type TrackRecordResponseDto,
  type TrackRecordStatsDto,
  type TrackRecordTargetDto,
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
}): string {
  const dirLabel = params.direction.toUpperCase();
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
 * Generates a plain-English FR-24 AI post-outcome review for a missed prediction.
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
  preferredModel?: string;
  env?: Env;
}): Promise<string> {
  const highs = params.candlesSinceCreation.map((c) => c.high);
  const lows = params.candlesSinceCreation.map((c) => c.low);
  const postHigh = highs.length > 0 ? Math.max(...highs) : null;
  const postLow = lows.length > 0 ? Math.min(...lows) : null;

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
  });

  if (!params.env?.GEMINI_API_KEY) {
    return fallback;
  }

  try {
    const model =
      params.preferredModel?.trim() ||
      params.env.GEMINI_MODEL ||
      DEFAULT_GEMINI_MODEL;

    const { chat } = await callGeminiAnalystChat({
      apiKey: params.env.GEMINI_API_KEY,
      model,
      systemPrompt: `You are CandleMind's Post-Trade Review Analyst. A prediction hit its stop-loss. Write a concise, objective post-trade review (2 short paragraphs) explaining what actually happened in price action versus the original prediction, and one practical risk-management takeaway. Cite ONLY the numbers provided. Return ONLY valid JSON: { "reply": string }`,
      history: [],
      userMessage: JSON.stringify({
        symbol: params.symbol,
        market: params.market,
        timeframe: params.timeframe,
        predictedDirection: params.direction,
        originalHeadline: params.headline,
        entryPrice: params.entryPrice,
        stopLoss: params.stopLoss,
        closedPrice: params.closedPrice,
        highestTargetHitBeforeSL: params.highestTargetHit,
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
    evaluated += 1;
    try {
      const rawCandles = await fetchCandlesFromExchange(
        row.symbol,
        (row.timeframe as Timeframe) || "1h",
        200,
        (row.market as MarketCategory) || "spot",
        undefined,
        row.signals_snapshot?.exchange ?? undefined
      );
      if (rawCandles.length === 0) continue;
      const candles = dtoToBars(rawCandles);

      let evalStartIso = row.created_at;
      let effectiveEntryPrice = Number(row.entry_price);
      if (row.status === "pending_confirmation") {
        const snap = row.signals_snapshot as
          | {
              execution_plan?: {
                entryConfirmation?: {
                  confirmationPrice?: number;
                  minConfirmVolumeRatio?: number;
                  maxConfirmationBars?: number;
                };
              } | null;
            }
          | null
          | undefined;
        const ec = snap?.execution_plan?.entryConfirmation;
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
          direction: row.direction as "long" | "short",
          stop_loss: row.stop_loss !== null ? Number(row.stop_loss) : null,
          target1: tp1Price !== null && Number.isFinite(tp1Price) ? tp1Price : null,
          confirmationPrice: confirmPrice,
          created_at: row.created_at,
          candles,
          minConfirmVolumeRatio: ec?.minConfirmVolumeRatio ?? 1.35,
          maxConfirmationBars: horizonBars,
        });

        if (pendingRes.state === "pending") {
          continue;
        }
        if (pendingRes.state === "untriggered") {
          closed += 1;
          updatedIds.push(row.id);
          await supabase
            .from("predictions")
            .update({ status: "untriggered" })
            .eq("id", row.id);
          continue;
        }
        // Confirmed -> promote to active, anchor entry to confirmed candle close, and evaluate TP/SL onward
        updatedIds.push(row.id);
        if (pendingRes.confirmedPrice !== null) {
          effectiveEntryPrice = pendingRes.confirmedPrice;
        }
        await supabase
          .from("predictions")
          .update({
            status: "active",
            entry_price: String(effectiveEntryPrice),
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
      }

      if (evalRes.status !== "active") {
        closed += 1;
        updatedIds.push(row.id);

        await supabase
          .from("predictions")
          .update({ status: evalRes.status })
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
  limit?: number;
  env?: Env;
}): Promise<TrackRecordResponseDto> {
  const { userId, status, symbol, limit = 50, env } = options;

  const emptyStats: TrackRecordStatsDto = {
    total_predictions: 0,
    closed_count: 0,
    active_count: 0,
    wins: 0,
    losses: 0,
    expired_count: 0,
    no_trade_count: 0,
    win_rate_percent: 0,
    avg_realized_r: 0,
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
      wins,
      losses,
      expired_count: expiredCount,
      no_trade_count: noTradeCount,
      win_rate_percent: winRatePercent,
      avg_realized_r: avgRealizedR,
    },
    count: filtered.length,
    entries: filtered,
  };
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
  const rawCandles = await fetchCandlesFromExchange(
    row.symbol,
    (row.timeframe as Timeframe) || "1h",
    200,
    (row.market as MarketCategory) || "spot"
  ).catch(() => []);
  const candles = dtoToBars(rawCandles);

  const createdSec = Math.floor(new Date(row.created_at).getTime() / 1000);
  const since = candles.filter((c) => c.time >= createdSec);
  const rawOutcome = Array.isArray(row.prediction_outcomes)
    ? row.prediction_outcomes[0]
    : row.prediction_outcomes;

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
        : row.stop_loss !== null
          ? Number(row.stop_loss)
          : null,
    headline: row.headline,
    riskWarnings: Array.isArray(row.risk_warnings) ? row.risk_warnings : [],
    highestTargetHit: Number(rawOutcome?.highest_target_hit ?? 0),
    candlesSinceCreation: since,
    preferredModel,
    env,
  });

  await supabase.from("prediction_outcomes").upsert(
    {
      prediction_id: row.id,
      outcome_status: rawOutcome?.outcome_status ?? "hit_sl",
      hit_stop_loss: Boolean(rawOutcome?.hit_stop_loss ?? true),
      highest_target_hit: Number(rawOutcome?.highest_target_hit ?? 0),
      closed_price:
        rawOutcome?.closed_price !== undefined &&
        rawOutcome?.closed_price !== null
          ? String(rawOutcome.closed_price)
          : row.stop_loss !== null
            ? String(row.stop_loss)
            : null,
      realized_r:
        rawOutcome?.realized_r !== undefined && rawOutcome?.realized_r !== null
          ? String(rawOutcome.realized_r)
          : "-1",
      closed_at: rawOutcome?.closed_at ?? new Date().toISOString(),
      ai_review_text: reviewText,
    },
    { onConflict: "prediction_id" }
  );

  return { ai_review_text: reviewText };
}
