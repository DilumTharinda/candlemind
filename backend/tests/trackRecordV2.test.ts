import { describe, expect, it, vi } from "vitest";

import app from "../src/index";
import {
  buildDefaultPredictionNotificationSettings,
  buildDefaultTradeJournal,
  computeRealMoneyPeriodStats,
  computeRealMoneyTradePnl,
  normalizePredictionNotificationSettings,
  type TrackRecordEntryDto,
} from "../src/services/watcher";
import {
  EmailDeliveryError,
  sendEmailOtp,
} from "../src/services/auth/emailOtp";
import { signAccessToken } from "../src/services/auth/tokens";
import {
  dispatchTradeEventNotification,
  sendTestNotificationEmail,
  shouldSendEmailForEvent,
  shouldSendInAppForEvent,
} from "../src/services/notifications/dispatcher";
import {
  DEFAULT_DASHBOARD_CONFIG,
  DEFAULT_NOTIFICATION_MATRIX,
  NOTIFICATION_EVENT_KEYS,
  NotificationMatrixSchema,
} from "../src/services/users/preferences";

function makeEntry(overrides: Partial<TrackRecordEntryDto>): TrackRecordEntryDto {
  return {
    id: crypto.randomUUID(),
    symbol: "BTC/USDT",
    market: "spot",
    timeframe: "1h",
    direction: "long",
    entry_price: 100,
    stop_loss: 95,
    risk_reward: 2,
    confidence: 70,
    status: "hit_tp",
    model_used: "test",
    headline: "Test Setup",
    explanation: "Test explanation",
    invalidation_basis: null,
    no_trade_reason: null,
    risk_warnings: [],
    key_factors: { bullish: [], bearish: [] },
    targets: [],
    mtf_alignment: null,
    technical_summary: null,
    outcome: null,
    source_mode: "ai",
    tracking_enabled: true,
    trade_journal: buildDefaultTradeJournal(),
    disclaimer: "Not financial advice.",
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("Track Record V2 — Real-Money PnL, Period Stats & Notification Gating", () => {
  it("computes accurate PnL for long and short trades with 1x and 5x leverage", () => {
    const long1x = computeRealMoneyTradePnl({
      direction: "long",
      investedAmountUsd: 1000,
      leverage: 1,
      entryPrice: 100,
      exitPrice: 110,
    });
    expect(long1x.realized_pnl_pct).toBe(10);
    expect(long1x.realized_pnl_usd).toBe(100);

    const long5x = computeRealMoneyTradePnl({
      direction: "long",
      investedAmountUsd: 500,
      leverage: 5,
      entryPrice: 100,
      exitPrice: 104,
    });
    expect(long5x.realized_pnl_pct).toBe(20);
    expect(long5x.realized_pnl_usd).toBe(100);

    const short1x = computeRealMoneyTradePnl({
      direction: "short",
      investedAmountUsd: 1000,
      leverage: 1,
      entryPrice: 100,
      exitPrice: 92,
    });
    expect(short1x.realized_pnl_pct).toBe(8);
    expect(short1x.realized_pnl_usd).toBe(80);

    const short5xLoss = computeRealMoneyTradePnl({
      direction: "short",
      investedAmountUsd: 200,
      leverage: 5,
      entryPrice: 100,
      exitPrice: 103,
    });
    expect(short5xLoss.realized_pnl_pct).toBe(-15);
    expect(short5xLoss.realized_pnl_usd).toBe(-30);
  });

  it("aggregates Daily/Weekly/Monthly/All-Time strictly from closed real-money trades", () => {
    const nowMs = Date.UTC(2026, 11, 26, 12, 0, 0);
    const isoAgo = (hours: number) =>
      new Date(nowMs - hours * 3600_000).toISOString();

    const entries: TrackRecordEntryDto[] = [
      // Paper trade (NOT real money) -> MUST be excluded from all PnL periods!
      makeEntry({
        status: "hit_tp",
        trade_journal: {
          ...buildDefaultTradeJournal(),
          entered_real_money: false,
          trade_state: "closed",
          invested_amount_usd: 9999,
          realized_pnl_usd: 5000,
          realized_pnl_pct: 50,
          closed_at: isoAgo(2),
        },
      }),
      // Open real trade -> MUST count in open exposure, NOT closed PnL
      makeEntry({
        status: "active",
        trade_journal: {
          ...buildDefaultTradeJournal(),
          entered_real_money: true,
          trade_state: "open",
          invested_amount_usd: 400,
          leverage: 2,
          actual_entry_price: 100,
        },
      }),
      // Closed real win 6h ago (Daily + Weekly + Monthly + All-Time)
      makeEntry({
        symbol: "ETH/USDT",
        trade_journal: {
          ...buildDefaultTradeJournal(),
          entered_real_money: true,
          trade_state: "closed",
          invested_amount_usd: 1000,
          leverage: 1,
          actual_entry_price: 100,
          actual_exit_price: 112,
          realized_pnl_usd: 120,
          realized_pnl_pct: 12,
          closed_at: isoAgo(6),
        },
      }),
      // Closed real loss 4 days ago (Weekly + Monthly + All-Time, NOT Daily)
      makeEntry({
        symbol: "SOL/USDT",
        trade_journal: {
          ...buildDefaultTradeJournal(),
          entered_real_money: true,
          trade_state: "closed",
          invested_amount_usd: 500,
          leverage: 1,
          actual_entry_price: 100,
          actual_exit_price: 92,
          realized_pnl_usd: -40,
          realized_pnl_pct: -8,
          closed_at: isoAgo(96),
        },
      }),
      // Closed real win 20 days ago (Monthly + All-Time, NOT Weekly/Daily)
      makeEntry({
        symbol: "BTC/USDT",
        trade_journal: {
          ...buildDefaultTradeJournal(),
          entered_real_money: true,
          trade_state: "closed",
          invested_amount_usd: 500,
          leverage: 2,
          actual_entry_price: 100,
          actual_exit_price: 105,
          realized_pnl_usd: 50,
          realized_pnl_pct: 10,
          closed_at: isoAgo(20 * 24),
        },
      }),
    ];

    const res = computeRealMoneyPeriodStats(entries, nowMs);
    expect(res.real_money_open_exposure_usd).toBe(400);
    expect(res.real_money_periods.daily.realized_pnl_usd).toBe(120);
    expect(res.real_money_periods.daily.closed_trades).toBe(1);
    expect(res.real_money_periods.weekly.realized_pnl_usd).toBe(80);
    expect(res.real_money_periods.weekly.closed_trades).toBe(2);
    expect(res.real_money_periods.monthly.realized_pnl_usd).toBe(130);
    expect(res.real_money_periods.monthly.closed_trades).toBe(3);
    expect(res.real_money_periods.all_time.realized_pnl_usd).toBe(130);
    expect(res.real_money_periods.all_time.invested_usd).toBe(2000);
    expect(res.real_money_periods.all_time.realized_pnl_pct).toBe(6.5);
    expect(res.equity_curve.map((p) => p.cumulative_pnl_usd)).toEqual([50, 10, 130]);
  });

  it("gates in-app and email notifications independently including real_money_email_only", () => {
    const parsed = NotificationMatrixSchema.parse({
      tp1_hit: { in_app: true, email: false },
      sl_hit: { in_app: false, email: true },
      real_money_email_only: true,
    });

    const prefs = {
      email_alerts_enabled: true,
      dashboard_config: {
        ...DEFAULT_DASHBOARD_CONFIG,
        notification_matrix: parsed,
      },
    };

    expect(shouldSendInAppForEvent(prefs, "tp1_hit")).toBe(true);
    expect(shouldSendEmailForEvent(prefs, "tp1_hit", true)).toBe(false);
    expect(shouldSendInAppForEvent(prefs, "sl_hit")).toBe(false);
    // real_money_email_only blocks paper setups, allows real-money setups
    expect(shouldSendEmailForEvent(prefs, "sl_hit", false)).toBe(false);
    expect(shouldSendEmailForEvent(prefs, "sl_hit", true)).toBe(true);
    // Master email toggle off blocks everything
    expect(
      shouldSendEmailForEvent(
        { ...prefs, email_alerts_enabled: false },
        "sl_hit",
        true
      )
    ).toBe(false);

    // Defaults remain sane
    expect(DEFAULT_NOTIFICATION_MATRIX.entry_confirmed.email).toBe(true);
    expect(DEFAULT_NOTIFICATION_MATRIX.invalidated.email).toBe(false);
  });

  it("enforces auth and validation on drawing setup, tracking toggle, journal & test email routes", async () => {
    const secret = "test-jwt-secret-must-be-long-enough-123456";
    const token = await signAccessToken(
      { sub: "user-test-v2", email: "trader@example.com" },
      secret
    );
    const env = { JWT_SECRET: secret };

    // 1. Unauthenticated rejected
    const unauth = await app.request(
      "/api/v1/predictions/drawing",
      { method: "POST", body: JSON.stringify({}) },
      env
    );
    expect(unauth.status).toBe(401);

    // 2. Valid POST /drawing creates a drawing-mode entry cleanly (fallback mode without Supabase)
    const createRes = await app.request(
      "/api/v1/predictions/drawing",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          symbol: "BTC/USDT",
          market: "futures",
          timeframe: "1h",
          direction: "long",
          entry_price: 90000,
          stop_loss: 88000,
          target1: 94000,
          entered_real_money: true,
          invested_amount_usd: 250,
          leverage: 3,
        }),
      },
      env
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as { entry: TrackRecordEntryDto };
    expect(createdJson.entry.source_mode).toBe("drawing");
    expect(createdJson.entry.risk_reward).toBe(2);
    expect(createdJson.entry.trade_journal?.entered_real_money).toBe(true);
    expect(createdJson.entry.trade_journal?.invested_amount_usd).toBe(250);

    // 3. Invalid tracking payload fails Zod validation
    const badTrack = await app.request(
      "/api/v1/predictions/11111111-1111-1111-1111-111111111111/tracking",
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ tracking_enabled: "yes" }),
      },
      env
    );
    expect(badTrack.status).toBe(400);

    // 4. Invalid trade-journal action fails Zod validation
    const badJournal = await app.request(
      "/api/v1/predictions/11111111-1111-1111-1111-111111111111/trade-journal",
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "invalid_action" }),
      },
      env
    );
    expect(badJournal.status).toBe(400);

    // 5. POST /alerts/test-email falls back to console cleanly without BREVO_API_KEY
    const testEmailRes = await app.request(
      "/api/v1/alerts/test-email",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
      env
    );
    expect(testEmailRes.status).toBe(200);
    const emailJson = (await testEmailRes.json()) as {
      delivered: boolean;
      mode: string;
      email: string;
    };
    expect(emailJson.delivered).toBe(true);
    expect(emailJson.mode).toBe("console");
    expect(emailJson.email).toBe("trader@example.com");
  });

  it("defaults per-prediction notification settings to web ON and email OFF, and merges overrides", () => {
    const defaults = buildDefaultPredictionNotificationSettings();
    expect(defaults.in_app_enabled).toBe(true);
    expect(defaults.email_enabled).toBe(false);
    expect(NOTIFICATION_EVENT_KEYS).toHaveLength(7);
    for (const key of NOTIFICATION_EVENT_KEYS) {
      expect(defaults.events[key]).toEqual({ in_app: true, email: false });
    }

    const merged = normalizePredictionNotificationSettings({
      email_enabled: true,
      events: {
        tp1_hit: { email: true },
        sl_hit: { in_app: false },
      },
    });
    expect(merged.in_app_enabled).toBe(true);
    expect(merged.email_enabled).toBe(true);
    expect(merged.events.tp1_hit).toEqual({ in_app: true, email: true });
    expect(merged.events.sl_hit).toEqual({ in_app: false, email: false });
    expect(merged.events.entry_confirmed).toEqual({ in_app: true, email: false });
    expect(merged.events.expired).toEqual({ in_app: true, email: false });
  });

  it("respects per-prediction notification overrides in dispatchTradeEventNotification", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const defaults = buildDefaultPredictionNotificationSettings();
      const baseInput = {
        userId: "user-test-notify",
        predictionId: "11111111-1111-1111-1111-111111111111",
        symbol: "ETH/USDT",
        market: "spot" as const,
        direction: "long" as const,
        event: "tp1_hit" as const,
        price: 3500,
        headline: "TP1 Hit",
        details: "Target reached",
        isRealMoney: true,
      };

      // Default per-prediction settings: email OFF even though global defaults enable email for tp1_hit
      const resDefault = await dispatchTradeEventNotification({
        ...baseInput,
        predictionNotificationSettings: defaults,
      });
      expect(resDefault.deduped).toBe(false);
      expect(resDefault.notifiedEmail).toBe(false);
      expect(infoSpy).not.toHaveBeenCalled();

      // Explicit per-prediction email ON triggers dry-run email dispatch log
      const enabled = normalizePredictionNotificationSettings({
        email_enabled: true,
        events: { tp1_hit: { in_app: true, email: true } },
      });
      const resEnabled = await dispatchTradeEventNotification({
        ...baseInput,
        predictionNotificationSettings: enabled,
      });
      expect(resEnabled.deduped).toBe(false);
      expect(infoSpy).toHaveBeenCalledTimes(1);
      expect(infoSpy.mock.calls[0]?.[0]).toContain("TP1 Target Hit");
    } finally {
      infoSpy.mockRestore();
    }
  });

  it("enforces auth and validation on PATCH /api/v1/predictions/:id/notifications", async () => {
    const secret = "test-jwt-secret-must-be-long-enough-123456";
    const token = await signAccessToken(
      { sub: "user-test-notify-route", email: "trader@example.com" },
      secret
    );
    const env = { JWT_SECRET: secret };
    const id = "11111111-1111-1111-1111-111111111111";

    const unauth = await app.request(
      `/api/v1/predictions/${id}/notifications`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email_enabled: true }),
      },
      env
    );
    expect(unauth.status).toBe(401);

    const invalid = await app.request(
      `/api/v1/predictions/${id}/notifications`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email_enabled: "yes" }),
      },
      env
    );
    expect(invalid.status).toBe(400);

    const invalidEvent = await app.request(
      `/api/v1/predictions/${id}/notifications`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ events: { tp1_hit: { in_app: "nope" } } }),
      },
      env
    );
    expect(invalidEvent.status).toBe(400);
  });

  it("sanitizes Brevo 400 sender errors so personal email and config secrets never leak to the client", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            message:
              "Sender owner@example.com is not valid. Please verify it first.",
          }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        )
      );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const res = await sendTestNotificationEmail("other@example.com", {
        BREVO_API_KEY: "xkeysib-test-key-123",
        EMAIL_FROM: "CandleMind <owner@example.com>",
      });
      expect(res.mode).toBe("brevo");
      expect(res.delivered).toBe(false);
      expect(res.error).toBe(
        "Unable to deliver email right now. Please try again later or contact support."
      );
      expect(res.error).not.toContain("owner@example.com");
      expect(res.error).not.toContain(".env");
      expect(res.error).not.toContain("BREVO_API_KEY");
      expect(warnSpy).toHaveBeenCalled();
      expect(String(warnSpy.mock.calls[0]?.[0] ?? "")).toContain("owner@example.com");
    } finally {
      fetchSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("throws sanitized EmailDeliveryError when sendEmailOtp gets Brevo 401 (logs details server-side only)", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            message: "Key not found for account owner@example.com",
          }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        )
      );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(
        sendEmailOtp("other@example.com", "123456", "2fa_setup", {
          BREVO_API_KEY: "xkeysib-invalid-key",
          EMAIL_FROM: "CandleMind <owner@example.com>",
        })
      ).rejects.toSatisfy((err: unknown) => {
        return (
          err instanceof EmailDeliveryError &&
          err.code === "EMAIL_DELIVERY_FAILED" &&
          err.statusCode === 502 &&
          !err.message.includes("owner@example.com") &&
          !err.message.includes(".env") &&
          !err.message.includes("BREVO_API_KEY")
        );
      });
      expect(warnSpy).toHaveBeenCalled();
      expect(String(warnSpy.mock.calls[0]?.[0] ?? "")).toContain("owner@example.com");
    } finally {
      fetchSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("sends test and OTP emails via Brevo to any recipient when BREVO_API_KEY is configured", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messageId: "<brevo-msg-1>" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messageId: "<brevo-msg-2>" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        })
      );
    try {
      const env = {
        BREVO_API_KEY: "xkeysib-test-key-123",
        EMAIL_FROM: "CandleMind <owner@gmail.com>",
      };

      const testRes = await sendTestNotificationEmail("anyuser@example.com", env);
      expect(testRes.mode).toBe("brevo");
      expect(testRes.delivered).toBe(true);
      expect(testRes.messageId).toBe("<brevo-msg-1>");

      const firstCall = fetchSpy.mock.calls[0];
      expect(firstCall?.[0]).toBe("https://api.brevo.com/v3/smtp/email");
      const firstInit = firstCall?.[1] as RequestInit;
      expect((firstInit.headers as Record<string, string>)["api-key"]).toBe(
        "xkeysib-test-key-123"
      );
      const firstBody = JSON.parse(String(firstInit.body)) as {
        sender: { name: string; email: string };
        to: Array<{ email: string }>;
      };
      expect(firstBody.sender).toEqual({
        name: "CandleMind",
        email: "owner@gmail.com",
      });
      expect(firstBody.to).toEqual([{ email: "anyuser@example.com" }]);

      const otpRes = await sendEmailOtp(
        "anotheruser@outlook.com",
        "654321",
        "2fa_setup",
        env
      );
      expect(otpRes.delivered).toBe(true);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("rejects missing or invalid EMAIL_FROM sender when using Brevo without leaking config details", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const res = await sendTestNotificationEmail("anyuser@example.com", {
        BREVO_API_KEY: "xkeysib-test-key-123",
        EMAIL_FROM: "",
      });
      expect(res.mode).toBe("brevo");
      expect(res.delivered).toBe(false);
      expect(res.error).toBe(
        "Email service is not configured yet. Please try again later."
      );
      expect(res.error).not.toContain(".env");
      expect(res.error).not.toContain("BREVO_API_KEY");
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
