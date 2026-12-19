import { createSupabaseAdminClient } from "../../db/supabase";
import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import type { PredictionDto } from "./predictionEngine";

export const PRECHECK_TTL_MS = 15 * 60 * 1000; // 15 minutes

export interface FingerprintInput {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  model: string;
  minRiskReward: number;
  latestCandleTime: number;
  lastPrice: number;
  deterministicDirection: "long" | "short" | "no_trade";
  deterministicScore: number;
  topNewsIds: string[];
}

/**
 * Computes a deterministic, noise-tolerant fingerprint for FR-25 pre-check caching.
 * Price is quantized to ~0.35% buckets and score to 3-point buckets so tiny ticks
 * reuse the cached analysis while meaningful market shifts invalidate immediately.
 */
export function buildInputFingerprint(input: FingerprintInput): string {
  // Logarithmic 0.35% bucketing: invariant across scales, invalidates on meaningful moves
  const priceBucket =
    input.lastPrice > 0
      ? Math.round(Math.log(input.lastPrice) / Math.log(1.0035))
      : 0;
  const scoreBucket = Math.round(input.deterministicScore / 3) * 3;
  const newsKey = input.topNewsIds
    .slice(0, 5)
    .map((id) => id.trim())
    .sort()
    .join(",");

  const raw = [
    input.symbol.toUpperCase(),
    input.market,
    input.timeframe,
    input.model.trim().toLowerCase(),
    input.minRiskReward.toFixed(2),
    String(input.latestCandleTime),
    String(priceBucket),
    input.deterministicDirection,
    String(scoreBucket),
    newsKey,
  ].join("|");

  // Fast synchronous FNV-1a 64-bit style hex hash (Workers-safe, no Node crypto needed)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h1 >>> 0) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `fp_${part1}${part2}`;
}

export interface CachedPredictionRow {
  id: string;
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
  signals_snapshot: Record<string, unknown> | null;
  agent_steps?: unknown;
  input_fingerprint?: string | null;
  created_at: string;
  prediction_targets?: Array<{
    target_index: number;
    label: string;
    price: string | number;
    risk_reward: string | number;
  }>;
}

/**
 * Looks up a fresh cached prediction matching the user & FR-25 fingerprint within TTL.
 * Fails open (returns null) if the DB column isn't migrated yet or Supabase isn't configured.
 */
export async function findFreshCachedPrediction(
  userId: string,
  fingerprint: string,
  env: Env | undefined,
  mapper: (row: CachedPredictionRow) => PredictionDto,
  ttlMs: number = PRECHECK_TTL_MS
): Promise<PredictionDto | null> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return null;
  }

  try {
    const supabase = createSupabaseAdminClient(env);
    const cutoffIso = new Date(Date.now() - ttlMs).toISOString();

    const { data, error } = await supabase
      .from("predictions")
      .select("*, prediction_targets(*)")
      .eq("user_id", userId)
      .eq("input_fingerprint", fingerprint)
      .gte("created_at", cutoffIso)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    const mapped = mapper(data as CachedPredictionRow);
    const ageMinutes = Math.max(
      0,
      Math.round((Date.now() - new Date(mapped.created_at).getTime()) / 60000)
    );

    return {
      ...mapped,
      cached: true,
      precheck_reason: `Reused recent analysis (${ageMinutes}m ago) — market price, candle, verdict, and top news have not materially changed (FR-25 token saver).`,
    };
  } catch {
    return null;
  }
}
