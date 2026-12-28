import { createSupabaseAdminClient } from "../../db/supabase";
import type { MarketCategory } from "../../schemas/market";
import type { Env } from "../../types/env";
import { fetchCandlesFromExchange } from "../exchange/marketData";
import { dispatchPriceAlertEmail } from "../notifications/dispatcher";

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

/**
 * Pure condition matcher for SL/Target proximity & price alerts (FR-44).
 */
export function isAlertConditionMet(params: {
  condition: AlertCondition;
  targetPrice: number;
  proximityPercent: number;
  currentPrice: number;
}): boolean {
  const { condition, targetPrice, proximityPercent, currentPrice } = params;
  if (
    !Number.isFinite(targetPrice) ||
    !Number.isFinite(currentPrice) ||
    targetPrice <= 0 ||
    currentPrice <= 0
  ) {
    return false;
  }

  switch (condition) {
    case "price_near_sl":
    case "price_near_target": {
      const distPct = (Math.abs(currentPrice - targetPrice) / targetPrice) * 100;
      return distPct <= Math.max(0.05, proximityPercent);
    }
    case "price_above":
      return currentPrice >= targetPrice;
    case "price_below":
      return currentPrice <= targetPrice;
    default:
      return false;
  }
}

interface StoredAlertRow {
  id: string;
  user_id: string;
  prediction_id: string | null;
  symbol: string;
  market: string;
  condition: string;
  target_price: string | number;
  proximity_percent: string | number;
  is_triggered: boolean;
  triggered_at: string | null;
  message: string | null;
  created_at: string;
}

// Graceful in-memory fallback used only when Supabase isn't configured or migration 0007 isn't pushed yet
const memoryAlerts = new Map<string, AlertDto[]>();

function isMissingAlertsTableError(message?: string | null): boolean {
  if (!message) return false;
  return (
    message.includes("public.alerts") ||
    message.includes("schema cache") ||
    message.includes('relation "alerts"')
  );
}

function getMemoryAlerts(userId: string): AlertDto[] {
  return [...(memoryAlerts.get(userId) ?? [])];
}

function addMemoryAlert(userId: string, alert: AlertDto): AlertDto {
  const list = memoryAlerts.get(userId) ?? [];
  memoryAlerts.set(userId, [alert, ...list]);
  return alert;
}

function removeMemoryAlert(userId: string, alertId: string): void {
  const list = memoryAlerts.get(userId) ?? [];
  memoryAlerts.set(
    userId,
    list.filter((a) => a.id !== alertId)
  );
}

function mapAlertRow(row: StoredAlertRow): AlertDto {
  return {
    id: row.id,
    prediction_id: row.prediction_id ?? null,
    symbol: row.symbol,
    market: (row.market as MarketCategory) || "spot",
    condition: row.condition as AlertCondition,
    target_price: Number(row.target_price),
    proximity_percent: Number(row.proximity_percent),
    is_triggered: Boolean(row.is_triggered),
    triggered_at: row.triggered_at ?? null,
    message: row.message ?? null,
    created_at: row.created_at,
  };
}

export async function listUserAlerts(
  userId: string,
  env?: Env
): Promise<AlertDto[]> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return getMemoryAlerts(userId);
  }
  try {
    const supabase = createSupabaseAdminClient(env);
    const { data, error } = await supabase
      .from("alerts")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      if (isMissingAlertsTableError(error.message)) {
        return getMemoryAlerts(userId);
      }
      return [];
    }
    if (!data) return [];
    return (data as StoredAlertRow[]).map(mapAlertRow);
  } catch {
    return getMemoryAlerts(userId);
  }
}

export async function createUserAlert(
  userId: string,
  input: {
    symbol: string;
    market: MarketCategory;
    condition: AlertCondition;
    target_price: number;
    proximity_percent: number;
    prediction_id?: string | null;
  },
  env?: Env
): Promise<AlertDto> {
  const fallback: AlertDto = {
    id: crypto.randomUUID(),
    prediction_id: input.prediction_id ?? null,
    symbol: input.symbol.toUpperCase(),
    market: input.market,
    condition: input.condition,
    target_price: input.target_price,
    proximity_percent: input.proximity_percent,
    is_triggered: false,
    triggered_at: null,
    message: null,
    created_at: new Date().toISOString(),
  };

  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return addMemoryAlert(userId, fallback);
  }

  const supabase = createSupabaseAdminClient(env);
  const { data, error } = await supabase
    .from("alerts")
    .insert({
      user_id: userId,
      prediction_id: input.prediction_id ?? null,
      symbol: input.symbol.toUpperCase(),
      market: input.market,
      condition: input.condition,
      target_price: String(input.target_price),
      proximity_percent: String(input.proximity_percent),
      is_triggered: false,
    })
    .select("*")
    .single();

  if (error || !data) {
    if (isMissingAlertsTableError(error?.message)) {
      return addMemoryAlert(userId, fallback);
    }
    throw new Error(error?.message || "Unable to create alert.");
  }
  return mapAlertRow(data as StoredAlertRow);
}

export async function deleteUserAlert(
  userId: string,
  alertId: string,
  env?: Env
): Promise<boolean> {
  removeMemoryAlert(userId, alertId);
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return true;
  const supabase = createSupabaseAdminClient(env);
  const { error } = await supabase
    .from("alerts")
    .delete()
    .eq("user_id", userId)
    .eq("id", alertId);
  if (error) {
    if (isMissingAlertsTableError(error.message) || error.message?.includes("alerts")) {
      return true;
    }
    console.warn("Failed to delete alert:", error.message);
    return false;
  }
  return true;
}

export async function checkAndTriggerAlerts(options: {
  userId?: string;
  env?: Env;
}): Promise<{ checked: number; triggered: number; triggered_ids: string[] }> {
  const { userId, env } = options;
  const priceCache = new Map<string, number>();

  const getLivePrice = async (
    symbol: string,
    market: MarketCategory
  ): Promise<number | null> => {
    const cacheKey = `${symbol}|${market}`;
    const cached = priceCache.get(cacheKey);
    if (cached !== undefined) return cached;
    try {
      const candles = await fetchCandlesFromExchange(symbol, "5m", 5, market);
      const latest = candles[candles.length - 1];
      const parsedClose = latest ? Number(latest.close) : NaN;
      if (Number.isFinite(parsedClose) && parsedClose > 0) {
        priceCache.set(cacheKey, parsedClose);
        return parsedClose;
      }
    } catch {
      return null;
    }
    return null;
  };

  const checkMemoryAlerts = async () => {
    const targetUsers = userId ? [userId] : Array.from(memoryAlerts.keys());
    let checked = 0;
    const triggeredIds: string[] = [];

    for (const uid of targetUsers) {
      const list = memoryAlerts.get(uid) ?? [];
      for (const alert of list) {
        if (alert.is_triggered) continue;
        checked += 1;
        const livePrice = await getLivePrice(alert.symbol, alert.market);
        if (livePrice === null) continue;
        if (
          isAlertConditionMet({
            condition: alert.condition,
            targetPrice: alert.target_price,
            proximityPercent: alert.proximity_percent,
            currentPrice: livePrice,
          })
        ) {
          const label =
            alert.condition === "price_near_sl"
              ? `Stop-Loss proximity (${alert.proximity_percent}%)`
              : alert.condition === "price_near_target"
                ? `Profit Target proximity (${alert.proximity_percent}%)`
                : alert.condition === "price_above"
                  ? "Price crossed above"
                  : "Price crossed below";
          alert.is_triggered = true;
          alert.triggered_at = new Date().toISOString();
          alert.message = `${alert.symbol}: ${label} triggered at $${livePrice} (level $${alert.target_price}).`;
          triggeredIds.push(alert.id);
        }
      }
    }
    return { checked, triggered: triggeredIds.length, triggered_ids: triggeredIds };
  };

  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return checkMemoryAlerts();
  }

  const supabase = createSupabaseAdminClient(env);
  let query = supabase
    .from("alerts")
    .select("*")
    .eq("is_triggered", false)
    .order("created_at", { ascending: true })
    .limit(50);

  if (userId) {
    query = query.eq("user_id", userId);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingAlertsTableError(error.message)) {
      return checkMemoryAlerts();
    }
    return { checked: 0, triggered: 0, triggered_ids: [] };
  }
  if (!data || data.length === 0) {
    return { checked: 0, triggered: 0, triggered_ids: [] };
  }

  const rows = data as StoredAlertRow[];
  const triggeredIds: string[] = [];

  for (const row of rows) {
    const livePrice = await getLivePrice(
      row.symbol,
      (row.market as MarketCategory) || "spot"
    );
    if (livePrice === null) continue;

    const targetPrice = Number(row.target_price);
    const proxPct = Number(row.proximity_percent);
    const met = isAlertConditionMet({
      condition: row.condition as AlertCondition,
      targetPrice,
      proximityPercent: proxPct,
      currentPrice: livePrice,
    });

    if (met) {
      const label =
        row.condition === "price_near_sl"
          ? `Stop-Loss proximity (${proxPct}%)`
          : row.condition === "price_near_target"
            ? `Profit Target proximity (${proxPct}%)`
            : row.condition === "price_above"
              ? "Price crossed above"
              : "Price crossed below";
      const message = `${row.symbol}: ${label} triggered at $${livePrice} (level $${targetPrice}).`;

      await supabase
        .from("alerts")
        .update({
          is_triggered: true,
          triggered_at: new Date().toISOString(),
          message,
        })
        .eq("id", row.id);

      try {
        await dispatchPriceAlertEmail({
          userId: row.user_id,
          symbol: row.symbol,
          market: (row.market as MarketCategory) || "spot",
          condition: row.condition,
          targetPrice,
          livePrice,
          message,
          env,
        });
      } catch (err) {
        console.warn("Price alert email dispatch error:", err);
      }

      triggeredIds.push(row.id);
    }
  }

  return {
    checked: rows.length,
    triggered: triggeredIds.length,
    triggered_ids: triggeredIds,
  };
}
