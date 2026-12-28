import { createSupabaseAdminClient } from "../../db/supabase";
import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import { computePositionSizingPlan, ENGINE_VERSION } from "../flame-guard/calibration";
import {
  DISCLAIMER,
  type PredictionDto,
  type PredictionTargetDto,
  type StoredPredictionRow,
} from "./types";

export async function persistPrediction(
  userId: string,
  prediction: PredictionDto,
  env?: Env,
  inputFingerprint?: string | null
): Promise<string> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return prediction.id;
  }
  try {
    const supabase = createSupabaseAdminClient(env);
    const basePayload = {
      user_id: userId,
      symbol: prediction.symbol,
      market: prediction.market,
      timeframe: prediction.timeframe,
      direction: prediction.direction,
      entry_price: String(prediction.entry_price),
      stop_loss:
        prediction.stop_loss !== null ? String(prediction.stop_loss) : null,
      risk_reward:
        prediction.risk_reward !== null
          ? String(prediction.risk_reward)
          : null,
      confidence: prediction.confidence,
      status: prediction.status,
      model_used: prediction.model_used,
      headline: prediction.headline,
      explanation: prediction.explanation,
      invalidation_basis: prediction.invalidation_basis,
      no_trade_reason: prediction.no_trade_reason,
      risk_warnings: prediction.risk_warnings,
      key_factors: prediction.key_factors,
      signals_snapshot: {
        mtf_alignment: prediction.mtf_alignment,
        mtf_agreement: prediction.mtf_agreement ?? null,
        technical_summary: prediction.technical_summary,
        chart_tools: prediction.chart_tools ?? null,
        sources_used: prediction.sources_used ?? [],
        agent_steps: prediction.agent_steps ?? [],
        targets: prediction.targets,
        entry_zone: prediction.entry_zone ?? null,
        time_horizon_hours: prediction.time_horizon_hours ?? null,
        scenario: prediction.scenario ?? null,
        engine_version: prediction.engine_version ?? ENGINE_VERSION,
        calibrated_confidence:
          prediction.calibrated_confidence ?? prediction.confidence,
        scoring_mode: prediction.scoring_mode ?? null,
        why_this_might_fail: prediction.why_this_might_fail ?? [],
        model_health: prediction.model_health ?? null,
        execution_plan: prediction.execution_plan ?? null,
        ai_risk_review: prediction.ai_risk_review ?? null,
        risk_management: prediction.risk_management ?? null,
        trader_context: prediction.trader_context ?? null,
      },
    };

    let { data, error } = await supabase
      .from("predictions")
      .insert({
        ...basePayload,
        agent_steps: prediction.agent_steps ?? [],
        input_fingerprint: inputFingerprint ?? null,
      })
      .select("id")
      .single();

    // Graceful fallback if migration 0006 columns haven't been pushed to remote DB yet
    if (
      error &&
      (error.message?.includes("agent_steps") ||
        error.message?.includes("input_fingerprint") ||
        error.message?.includes("schema cache"))
    ) {
      const retry = await supabase
        .from("predictions")
        .insert(basePayload)
        .select("id")
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data?.id) {
      console.warn("Failed to persist prediction:", error?.message);
      return prediction.id;
    }

    const savedId = String(data.id);

    if (prediction.targets.length > 0) {
      const targetRows = prediction.targets.map((t) => ({
        prediction_id: savedId,
        target_index: t.target_index,
        label: t.label,
        price: String(t.price),
        risk_reward: String(t.risk_reward),
      }));
      const { error: tErr } = await supabase
        .from("prediction_targets")
        .insert(targetRows);
      if (tErr) {
        console.warn("Failed to persist prediction_targets:", tErr.message);
      }
    }

    return savedId;
  } catch (err) {
    console.warn("Prediction persistence error:", err);
    return prediction.id;
  }
}



export function mapStoredPrediction(row: StoredPredictionRow): PredictionDto {
  const entryPrice = Number(row.entry_price);
  const stopLoss = row.stop_loss !== null ? Number(row.stop_loss) : null;
  const riskReward = row.risk_reward !== null ? Number(row.risk_reward) : null;
  const direction = (row.direction as PredictionDto["direction"]) || "no_trade";

  let targets: PredictionTargetDto[] = (row.prediction_targets ?? [])
    .slice()
    .sort((a, b) => a.target_index - b.target_index)
    .map((t) => ({
      target_index: t.target_index,
      label: t.label,
      price: Number(t.price),
      risk_reward: Number(t.risk_reward),
    }))
    .filter((t) => Number.isFinite(t.price) && t.price > 0);

  // Fallback 1: recover from signals_snapshot.targets if prediction_targets rows were missing
  if (targets.length === 0 && Array.isArray(row.signals_snapshot?.targets)) {
    targets = row.signals_snapshot.targets
      .slice()
      .sort((a, b) => a.target_index - b.target_index)
      .map((t) => ({
        target_index: t.target_index,
        label: t.label,
        price: Number(t.price),
        risk_reward: Number(t.risk_reward),
      }))
      .filter((t) => Number.isFinite(t.price) && t.price > 0);
  }

  // Fallback 2: reconstruct structural R-multiple targets for active long/short trades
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
        { target_index: 1, label: "TP1 (Conservative)", price: p1, risk_reward: Number(rr1.toFixed(2)) },
        { target_index: 2, label: "TP2 (Extended)", price: p2, risk_reward: rr2 },
      ];
    }
  }

  return {
    id: row.id,
    symbol: row.symbol,
    market: (row.market as MarketCategory) || "spot",
    timeframe: (row.timeframe as Timeframe) || "1h",
    direction,
    entry_price: entryPrice,
    stop_loss: stopLoss,
    risk_reward: riskReward,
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
    entry_zone: row.signals_snapshot?.entry_zone ?? null,
    time_horizon_hours: row.signals_snapshot?.time_horizon_hours ?? null,
    scenario: row.signals_snapshot?.scenario ?? null,
    engine_version: row.signals_snapshot?.engine_version,
    calibrated_confidence:
      row.signals_snapshot?.calibrated_confidence ?? row.confidence,
    scoring_mode: row.signals_snapshot?.scoring_mode ?? null,
    why_this_might_fail: row.signals_snapshot?.why_this_might_fail,
    model_health: row.signals_snapshot?.model_health ?? null,
    execution_plan: row.signals_snapshot?.execution_plan ?? null,
    ai_risk_review: row.signals_snapshot?.ai_risk_review ?? null,
    risk_management:
      row.signals_snapshot?.risk_management ??
      ((direction === "long" || direction === "short") && stopLoss !== null
        ? computePositionSizingPlan({
            entryPrice,
            stopLoss,
            market: ((row.market as MarketCategory) || "spot"),
          })
        : null),
    trader_context: row.signals_snapshot?.trader_context ?? null,
    disclaimer: DISCLAIMER,
    created_at: row.created_at,
  };
}

export async function listUserPredictions(
  userId: string,
  env?: Env,
  limit = 15
): Promise<PredictionDto[]> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return [];
  const supabase = createSupabaseAdminClient(env);
  const { data, error } = await supabase
    .from("predictions")
    .select("*, prediction_targets(*)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return (data as StoredPredictionRow[]).map(mapStoredPrediction);
}

export async function getUserPredictionById(
  userId: string,
  id: string,
  env?: Env
): Promise<PredictionDto | null> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return null;
  const supabase = createSupabaseAdminClient(env);
  const { data, error } = await supabase
    .from("predictions")
    .select("*, prediction_targets(*)")
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return null;
  return mapStoredPrediction(data as StoredPredictionRow);
}

export async function deleteUserPrediction(
  userId: string,
  id: string,
  env?: Env
): Promise<boolean> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return true;
  const supabase = createSupabaseAdminClient(env);
  const { error } = await supabase
    .from("predictions")
    .delete()
    .eq("user_id", userId)
    .eq("id", id);

  if (error) {
    console.warn("Failed to delete prediction:", error.message);
    return false;
  }
  return true;
}

