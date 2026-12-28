import { createSupabaseAdminClient } from "../../db/supabase";
import type { MarketCategory } from "../../schemas/market";
import type { Env } from "../../types/env";
import {
  DEFAULT_NOTIFICATION_MATRIX,
  getUserPreferencesWithStats,
  type NotificationEventKey,
  type NotificationMatrixDto,
  type UserPreferencesDto,
} from "../users/preferences";
import type { PredictionNotificationSettingsDto } from "../watcher/rules";
import {
  hasEmailProviderConfigured,
  sendTransactionalEmail,
  type EmailProviderMode,
} from "./emailProvider";

export interface DispatchTradeEventInput {
  userId: string;
  predictionId: string;
  symbol: string;
  market: MarketCategory;
  direction: "long" | "short" | "no_trade";
  event: NotificationEventKey;
  price: number;
  headline: string;
  details: string;
  isRealMoney: boolean;
  existingNotifiedEvents?: string[];
  predictionNotificationSettings?: PredictionNotificationSettingsDto | null;
  env?: Env;
}

export interface DispatchTradeEventResult {
  notifiedInApp: boolean;
  notifiedEmail: boolean;
  deduped: boolean;
}

const EVENT_LABEL_MAP: Record<NotificationEventKey, { title: string; color: string }> = {
  entry_confirmed: { title: "Entry Confirmed", color: "#10b981" },
  tp1_hit: { title: "TP1 Target Hit", color: "#22c55e" },
  tp2_hit: { title: "TP2 Target Hit", color: "#16a34a" },
  sl_hit: { title: "Stop-Loss Hit", color: "#ef4444" },
  invalidated: { title: "Setup Invalidated", color: "#f59e0b" },
  expired: { title: "Setup Expired", color: "#64748b" },
  stagnation_warning: { title: "Stagnation Warning", color: "#f97316" },
};

export function resolveNotificationMatrix(
  prefs?: Pick<UserPreferencesDto, "dashboard_config"> | null
): NotificationMatrixDto {
  const raw = prefs?.dashboard_config?.notification_matrix;
  if (!raw) return { ...DEFAULT_NOTIFICATION_MATRIX };
  return {
    entry_confirmed: {
      in_app: raw.entry_confirmed?.in_app ?? DEFAULT_NOTIFICATION_MATRIX.entry_confirmed.in_app,
      email: raw.entry_confirmed?.email ?? DEFAULT_NOTIFICATION_MATRIX.entry_confirmed.email,
    },
    tp1_hit: {
      in_app: raw.tp1_hit?.in_app ?? DEFAULT_NOTIFICATION_MATRIX.tp1_hit.in_app,
      email: raw.tp1_hit?.email ?? DEFAULT_NOTIFICATION_MATRIX.tp1_hit.email,
    },
    tp2_hit: {
      in_app: raw.tp2_hit?.in_app ?? DEFAULT_NOTIFICATION_MATRIX.tp2_hit.in_app,
      email: raw.tp2_hit?.email ?? DEFAULT_NOTIFICATION_MATRIX.tp2_hit.email,
    },
    sl_hit: {
      in_app: raw.sl_hit?.in_app ?? DEFAULT_NOTIFICATION_MATRIX.sl_hit.in_app,
      email: raw.sl_hit?.email ?? DEFAULT_NOTIFICATION_MATRIX.sl_hit.email,
    },
    invalidated: {
      in_app: raw.invalidated?.in_app ?? DEFAULT_NOTIFICATION_MATRIX.invalidated.in_app,
      email: raw.invalidated?.email ?? DEFAULT_NOTIFICATION_MATRIX.invalidated.email,
    },
    expired: {
      in_app: raw.expired?.in_app ?? DEFAULT_NOTIFICATION_MATRIX.expired.in_app,
      email: raw.expired?.email ?? DEFAULT_NOTIFICATION_MATRIX.expired.email,
    },
    stagnation_warning: {
      in_app:
        raw.stagnation_warning?.in_app ??
        DEFAULT_NOTIFICATION_MATRIX.stagnation_warning.in_app,
      email:
        raw.stagnation_warning?.email ??
        DEFAULT_NOTIFICATION_MATRIX.stagnation_warning.email,
    },
    real_money_email_only:
      raw.real_money_email_only ?? DEFAULT_NOTIFICATION_MATRIX.real_money_email_only,
  };
}

export function shouldSendInAppForEvent(
  prefs: Pick<UserPreferencesDto, "dashboard_config"> | null | undefined,
  event: NotificationEventKey
): boolean {
  const matrix = resolveNotificationMatrix(prefs);
  return Boolean(matrix[event]?.in_app);
}

export function shouldSendEmailForEvent(
  prefs:
    | Pick<UserPreferencesDto, "email_alerts_enabled" | "dashboard_config">
    | null
    | undefined,
  event: NotificationEventKey,
  isRealMoney: boolean
): boolean {
  if (prefs && prefs.email_alerts_enabled === false) return false;
  const matrix = resolveNotificationMatrix(prefs);
  if (!matrix[event]?.email) return false;
  if (matrix.real_money_email_only && !isRealMoney) return false;
  return true;
}

function buildTradeEventEmailHtml(params: {
  symbol: string;
  market: string;
  direction: string;
  eventLabel: string;
  accentColor: string;
  price: number;
  headline: string;
  details: string;
  isRealMoney: boolean;
}): string {
  const tag = params.isRealMoney ? "REAL-MONEY TRADE" : "TRACKED SETUP";
  const dirLabel = params.direction.toUpperCase();
  return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:24px;background:#0b1120;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
    <div style="max-width:560px;margin:0 auto;background:#111827;border:1px solid #1e293b;border-radius:14px;overflow:hidden;">
      <div style="padding:18px 22px;border-bottom:1px solid #1e293b;display:flex;align-items:center;justify-content:space-between;">
        <div style="font-size:16px;font-weight:700;letter-spacing:0.02em;color:#f8fafc;">CandleMind</div>
        <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;background:${params.accentColor}22;color:${params.accentColor};border:1px solid ${params.accentColor}55;">
          ${params.eventLabel}
        </span>
      </div>
      <div style="padding:22px;">
        <div style="font-size:11px;letter-spacing:0.08em;color:#94a3b8;font-weight:600;margin-bottom:6px;">${tag} · ${params.market.toUpperCase()}</div>
        <div style="font-size:22px;font-weight:700;color:#f8fafc;margin-bottom:8px;">
          ${params.symbol} <span style="font-size:14px;color:${params.accentColor};font-weight:600;">${dirLabel}</span>
        </div>
        <div style="font-size:15px;font-weight:600;color:#cbd5e1;margin-bottom:12px;">${params.headline}</div>
        <div style="background:#0f172a;border:1px solid #1e293b;border-radius:10px;padding:12px 14px;margin-bottom:14px;">
          <div style="font-size:11px;color:#94a3b8;margin-bottom:4px;">Event Price</div>
          <div style="font-size:18px;font-weight:700;color:#f8fafc;">$${params.price}</div>
        </div>
        <p style="font-size:13px;line-height:1.55;color:#cbd5e1;margin:0 0 18px 0;">${params.details}</p>
        <div style="font-size:11px;color:#64748b;border-top:1px solid #1e293b;padding-top:12px;">
          Not financial advice — educational trade tracking only. You can customize email and in-app alert rules inside Watcher → Notifications.
        </div>
      </div>
    </div>
  </body>
</html>`;
}

export async function dispatchTradeEventNotification(
  input: DispatchTradeEventInput
): Promise<DispatchTradeEventResult> {
  const {
    userId,
    predictionId,
    symbol,
    market,
    direction,
    event,
    price,
    headline,
    details,
    isRealMoney,
    existingNotifiedEvents = [],
    predictionNotificationSettings,
    env,
  } = input;

  if (existingNotifiedEvents.includes(event)) {
    return { notifiedInApp: false, notifiedEmail: false, deduped: true };
  }

  const meta = EVENT_LABEL_MAP[event] ?? {
    title: event,
    color: "#38bdf8",
  };
  const { preferences } = await getUserPreferencesWithStats(userId, env);

  const sendInApp = predictionNotificationSettings
    ? predictionNotificationSettings.in_app_enabled &&
      Boolean(predictionNotificationSettings.events[event]?.in_app)
    : shouldSendInAppForEvent(preferences, event);
  const sendEmail = predictionNotificationSettings
    ? predictionNotificationSettings.email_enabled &&
      Boolean(predictionNotificationSettings.events[event]?.email)
    : shouldSendEmailForEvent(preferences, event, isRealMoney);

  let notifiedInApp = false;
  let notifiedEmail = false;
  const nowIso = new Date().toISOString();
  const message = `${symbol} (${direction.toUpperCase()}): ${meta.title} at $${price} — ${details}`;

  if (env?.SUPABASE_URL && env?.SUPABASE_SECRET_KEY) {
    const supabase = createSupabaseAdminClient(env);

    if (sendInApp) {
      try {
        const { error: alertErr } = await supabase.from("alerts").insert({
          user_id: userId,
          prediction_id: predictionId,
          symbol: symbol.toUpperCase(),
          market,
          condition: `event:${event}`,
          target_price: String(Number.isFinite(price) && price > 0 ? price : 0),
          proximity_percent: "0",
          is_triggered: true,
          triggered_at: nowIso,
          message,
        });
        if (!alertErr) {
          notifiedInApp = true;
        } else {
          console.warn("Event notification alert insert warning:", alertErr.message);
        }
      } catch (err) {
        console.warn("Event notification alert insert error:", err);
      }
    }

    if (sendEmail) {
      const { data: userRow } = await supabase
        .from("users")
        .select("email")
        .eq("id", userId)
        .maybeSingle();
      const email =
        typeof userRow?.email === "string" ? userRow.email.trim() : "";
      if (email) {
        const subject = `[CandleMind] ${symbol} · ${meta.title}${isRealMoney ? " (Real Trade)" : ""}`;
        const html = buildTradeEventEmailHtml({
          symbol,
          market,
          direction,
          eventLabel: meta.title,
          accentColor: meta.color,
          price,
          headline,
          details,
          isRealMoney,
        });
        const sendResult = await sendTransactionalEmail({
          to: email,
          subject,
          text: `${subject}\n\n${message}\n\nNot financial advice.`,
          html,
          env,
        });
        notifiedEmail = sendResult.delivered;
      }
    }
  } else if (sendEmail) {
    console.info(
      `[CandleMind Notification Email (dry)] User: ${userId} | ${meta.title} | ${message}`
    );
  }

  return { notifiedInApp, notifiedEmail, deduped: false };
}

export async function dispatchPriceAlertEmail(params: {
  userId: string;
  symbol: string;
  market: MarketCategory;
  condition: string;
  targetPrice: number;
  livePrice: number;
  message: string;
  env?: Env;
}): Promise<boolean> {
  const { userId, symbol, market, condition, targetPrice, livePrice, message, env } =
    params;
  const { preferences } = await getUserPreferencesWithStats(userId, env);
  if (preferences && preferences.email_alerts_enabled === false) {
    return false;
  }
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return false;
  }
  const supabase = createSupabaseAdminClient(env);
  const { data: userRow } = await supabase
    .from("users")
    .select("email")
    .eq("id", userId)
    .maybeSingle();
  const email = typeof userRow?.email === "string" ? userRow.email.trim() : "";
  if (!email) return false;

  const eventLabel =
    condition === "price_near_sl"
      ? "Stop-Loss Alert"
      : condition === "price_near_target"
        ? "Target Alert"
        : condition === "price_above"
          ? "Price Above"
          : "Price Below";
  const accentColor = condition === "price_near_sl" ? "#ef4444" : "#f59e0b";
  const subject = `[CandleMind] ${symbol} · ${eventLabel} ($${livePrice})`;
  const html = buildTradeEventEmailHtml({
    symbol,
    market,
    direction: "no_trade",
    eventLabel,
    accentColor,
    price: livePrice,
    headline: `Price alert triggered near $${targetPrice}`,
    details: message,
    isRealMoney: false,
  });
  const res = await sendTransactionalEmail({
    to: email,
    subject,
    text: `${subject}\n\n${message}\n\nNot financial advice.`,
    html,
    env,
  });
  return res.delivered;
}

export async function sendTestNotificationEmail(
  email: string,
  env?: Env
): Promise<{
  delivered: boolean;
  mode: EmailProviderMode;
  error?: string;
  messageId?: string;
}> {
  const providerMode = hasEmailProviderConfigured(env);
  const subject = "[CandleMind] Test Notification Email";
  const text =
    "Your CandleMind Watcher email alerts are configured correctly. You will receive updates for the events you enabled in your notification preferences.";
  const html = buildTradeEventEmailHtml({
    symbol: "BTC/USDT",
    market: "spot",
    direction: "long",
    eventLabel: "Test Alert",
    accentColor: "#38bdf8",
    price: 95000,
    headline: "Email Notifications Are Live",
    details: text,
    isRealMoney: true,
  });

  if (providerMode === "console") {
    await sendTransactionalEmail({ to: email, subject, text, html, env });
    return { delivered: true, mode: "console" };
  }

  const res = await sendTransactionalEmail({ to: email, subject, text, html, env });
  return {
    delivered: res.delivered,
    mode: res.mode,
    error: res.error,
    messageId: res.messageId,
  };
}

/**
 * Records a general triggered in-app notification row into the existing `alerts` table
 * (e.g., when a new actionable AI prediction is generated). Safe no-op on error.
 */
export async function recordInAppNotification(params: {
  userId: string;
  predictionId?: string | null;
  symbol: string;
  market: MarketCategory;
  condition: string;
  price?: number;
  message: string;
  env?: Env;
}): Promise<boolean> {
  const {
    userId,
    predictionId = null,
    symbol,
    market,
    condition,
    price = 0,
    message,
    env,
  } = params;
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return false;
  try {
    const supabase = createSupabaseAdminClient(env);
    const { error } = await supabase.from("alerts").insert({
      user_id: userId,
      prediction_id: predictionId,
      symbol: symbol.toUpperCase(),
      market,
      condition,
      target_price: String(Number.isFinite(price) && price > 0 ? price : 0),
      proximity_percent: "0",
      is_triggered: true,
      triggered_at: new Date().toISOString(),
      message,
    });
    if (error) {
      console.warn("recordInAppNotification warning:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("recordInAppNotification error:", err);
    return false;
  }
}
