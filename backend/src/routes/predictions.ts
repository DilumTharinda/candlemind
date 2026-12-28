import { Hono } from "hono";
import { z } from "zod";

import { requireAuth, type AuthVariables } from "../middleware/auth";
import { createRateLimiter } from "../middleware/rateLimit";
import {
  MARKET_CATEGORIES,
  SUPPORTED_TIMEFRAMES,
  type MarketCategory,
  type Timeframe,
} from "../schemas/market";
import { SUPPORTED_AI_MODEL_IDS } from "../services/vector-engine/gemini";
import { runLiveBacktestForSymbol } from "../services/watcher/backtest";
import {
  createDrawingModeTrackEntry,
  evaluateOpenPredictions,
  generateReviewForPrediction,
  getTrackRecordHistory,
  setPredictionTrackingEnabled,
  updatePredictionNotificationSettings,
  updatePredictionTradeJournal,
} from "../services/watcher";
import { recordInAppNotification } from "../services/notifications/dispatcher";
import {
  chatOnSavedPrediction,
  chatWithChartAnalyst,
  clearPredictionChatMessages,
  deleteUserPrediction,
  generateGroundedPrediction,
  getUserPredictionById,
  listPredictionChatMessages,
  listUserPredictions,
  type PredictionDto,
} from "../services/vector-engine";
import { explainWhyNotCoin, screenBestCoins } from "../services/candle-radar";
import { createAuthRepository } from "../services/auth/repository";
import type { Env } from "../types/env";

const AnalyzePredictionSchema = z.object({
  symbol: z.string().trim().min(1).max(30),
  market: z.enum(MARKET_CATEGORIES).default("spot"),
  timeframe: z.enum(SUPPORTED_TIMEFRAMES).default("1h"),
  minRiskReward: z.coerce.number().min(1).max(5).optional(),
  model: z.enum(SUPPORTED_AI_MODEL_IDS).optional(),
  exchange: z.string().trim().toLowerCase().max(24).optional(),
  forceRefresh: z.boolean().optional(),
});

const ChatPredictionSchema = z.object({
  symbol: z.string().trim().min(1).max(30),
  market: z.enum(MARKET_CATEGORIES).default("spot"),
  timeframe: z.enum(SUPPORTED_TIMEFRAMES).default("1h"),
  message: z.string().trim().min(1).max(1200),
  minRiskReward: z.coerce.number().min(1).max(5).optional(),
  model: z.enum(SUPPORTED_AI_MODEL_IDS).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(2000),
      })
    )
    .max(20)
    .default([]),
  activePrediction: z.unknown().optional(),
});

const SavedChatMessageSchema = z.object({
  message: z.string().trim().min(1).max(1200),
  minRiskReward: z.coerce.number().min(1).max(5).optional(),
  model: z.enum(SUPPORTED_AI_MODEL_IDS).optional(),
});

const WhyNotSchema = z.object({
  symbol: z.string().trim().min(1).max(30),
  market: z.enum(MARKET_CATEGORIES).default("spot"),
  timeframe: z.enum(SUPPORTED_TIMEFRAMES).default("1h"),
  minRiskReward: z.coerce.number().min(1).max(5).optional(),
  exchange: z.string().trim().toLowerCase().max(24).optional(),
});

const DrawingTrackSchema = z.object({
  symbol: z.string().trim().min(1).max(30),
  market: z.enum(MARKET_CATEGORIES).default("spot"),
  timeframe: z.enum(SUPPORTED_TIMEFRAMES).default("1h"),
  direction: z.enum(["long", "short"]),
  entry_price: z.coerce.number().positive(),
  stop_loss: z.coerce.number().positive(),
  target1: z.coerce.number().positive(),
  target2: z.coerce.number().positive().nullable().optional(),
  headline: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(800).optional(),
  entered_real_money: z.boolean().optional(),
  invested_amount_usd: z.coerce.number().min(0).max(100_000_000).optional(),
  leverage: z.coerce.number().min(1).max(125).optional(),
});

const TrackingToggleSchema = z.object({
  tracking_enabled: z.boolean(),
});

const TradeJournalUpdateSchema = z.object({
  action: z.enum(["enter", "close", "unmark"]),
  invested_amount_usd: z.coerce.number().min(0).max(100_000_000).optional(),
  leverage: z.coerce.number().min(1).max(125).optional(),
  actual_entry_price: z.coerce.number().positive().optional(),
  actual_exit_price: z.coerce.number().positive().optional(),
  notes: z.string().trim().max(800).nullable().optional(),
  mistake_tag: z.string().trim().max(64).nullable().optional(),
});

const ChannelToggleSchema = z.object({
  in_app: z.boolean().optional(),
  email: z.boolean().optional(),
});

const PredictionNotificationUpdateSchema = z.object({
  in_app_enabled: z.boolean().optional(),
  email_enabled: z.boolean().optional(),
  events: z
    .object({
      entry_confirmed: ChannelToggleSchema.optional(),
      tp1_hit: ChannelToggleSchema.optional(),
      tp2_hit: ChannelToggleSchema.optional(),
      sl_hit: ChannelToggleSchema.optional(),
      invalidated: ChannelToggleSchema.optional(),
      expired: ChannelToggleSchema.optional(),
      stagnation_warning: ChannelToggleSchema.optional(),
    })
    .optional(),
});

async function loadUserAiPrefs(
  userId: string,
  env: Env
): Promise<{ preferredModel?: string; defaultMinRr: number }> {
  try {
    const repo = createAuthRepository(env);
    const user = await repo.findUserById(userId);
    const minRr = Number(user?.default_min_rr);
    return {
      preferredModel: user?.preferred_ai_model || undefined,
      defaultMinRr: Number.isFinite(minRr) && minRr >= 1 ? minRr : 1.5,
    };
  } catch {
    return { defaultMinRr: 1.5 };
  }
}

export const predictionsRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

predictionsRoute.use("*", requireAuth);

const aiGenerateLimiter = createRateLimiter({
  keyPrefix: "ai-generate",
  maxRequests: 25,
  windowMs: 5 * 60_000,
  byUser: true,
});

const aiScreenerLimiter = createRateLimiter({
  keyPrefix: "ai-screener",
  maxRequests: 35,
  windowMs: 5 * 60_000,
  byUser: true,
});

predictionsRoute.use("/analyze", aiGenerateLimiter);
predictionsRoute.use("/chat", aiGenerateLimiter);
predictionsRoute.use("/screener", aiScreenerLimiter);
predictionsRoute.use("/screener/*", aiScreenerLimiter);

predictionsRoute.post("/analyze", async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = AnalyzePredictionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid prediction request.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  const prefs = await loadUserAiPrefs(user.id, c.env);

  try {
    const prediction = await generateGroundedPrediction({
      userId: user.id,
      symbol: parsed.data.symbol.toUpperCase(),
      market: parsed.data.market as MarketCategory,
      timeframe: parsed.data.timeframe as Timeframe,
      minRiskReward: parsed.data.minRiskReward ?? prefs.defaultMinRr,
      preferredModel: parsed.data.model ?? prefs.preferredModel,
      exchange: parsed.data.exchange,
      forceRefresh: parsed.data.forceRefresh ?? false,
      env: c.env,
    });

    // Record a real in-app notification when a fresh actionable AI prediction is generated
    if (
      !prediction.cached &&
      (prediction.direction === "long" || prediction.direction === "short")
    ) {
      const tp1 = prediction.targets?.[0]?.price;
      const dirLabel = prediction.direction === "long" ? "Long" : "Short";
      const summaryParts = [
        `${dirLabel} Setup at $${prediction.entry_price} (${prediction.confidence}% confidence).`,
      ];
      if (tp1) summaryParts.push(`TP1 $${tp1}`);
      if (prediction.stop_loss) summaryParts.push(`SL $${prediction.stop_loss}`);
      await recordInAppNotification({
        userId: user.id,
        predictionId: prediction.id,
        symbol: prediction.symbol,
        market: prediction.market,
        condition: "event:ai_prediction",
        price: prediction.entry_price,
        message: `${prediction.symbol} (${dirLabel}): AI Prediction Triggered — ${summaryParts.join(" · ")}`,
        env: c.env,
      });
    }

    return c.json({ prediction }, 200);
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    const message =
      err instanceof Error
        ? err.message
        : "Unable to generate AI prediction right now.";

    if (code === "AI_NOT_CONFIGURED") {
      return c.json({ error: { code, message } }, 503);
    }
    if (code === "INSUFFICIENT_DATA") {
      return c.json({ error: { code, message } }, 422);
    }

    console.error("Prediction analysis failed:", err);
    return c.json(
      {
        error: {
          code: "PREDICTION_FAILED",
          message: message.includes("Gemini API")
            ? message
            : "Unable to complete AI analysis right now. Please try again.",
        },
      },
      502
    );
  }
});

predictionsRoute.post("/chat", async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = ChatPredictionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid chat message.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  const prefs = await loadUserAiPrefs(user.id, c.env);

  try {
    const result = await chatWithChartAnalyst({
      symbol: parsed.data.symbol.toUpperCase(),
      market: parsed.data.market as MarketCategory,
      timeframe: parsed.data.timeframe as Timeframe,
      message: parsed.data.message,
      history: parsed.data.history,
      minRiskReward: parsed.data.minRiskReward ?? prefs.defaultMinRr,
      preferredModel: parsed.data.model ?? prefs.preferredModel,
      activePrediction:
        (parsed.data.activePrediction as PredictionDto | null | undefined) ??
        null,
      env: c.env,
    });
    return c.json(result, 200);
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    const message =
      err instanceof Error ? err.message : "AI chat failed right now.";
    if (code === "AI_NOT_CONFIGURED") {
      return c.json({ error: { code, message } }, 503);
    }
    console.error("AI chat failed:", err);
    return c.json(
      {
        error: {
          code: "CHAT_FAILED",
          message: message.includes("Gemini API")
            ? message
            : "Unable to answer right now. Please try again.",
        },
      },
      502
    );
  }
});

// Phase 8: Register static screener routes BEFORE /:id
predictionsRoute.get("/best-coins", async (c) => {
  const rawMarket = c.req.query("market") || "spot";
  const rawTf = c.req.query("timeframe") || "1h";
  const rawMinRr = c.req.query("minRiskReward") ?? c.req.query("min_rr");
  const rawExchange = c.req.query("exchange")?.trim().toLowerCase() || undefined;
  const forceRefresh =
    c.req.query("forceRefresh") === "1" ||
    c.req.query("forceRefresh") === "true";

  const marketParsed = z
    .union([z.enum(MARKET_CATEGORIES), z.literal("watchlist"), z.literal("all")])
    .safeParse(rawMarket);
  const tfParsed = z.enum(SUPPORTED_TIMEFRAMES).safeParse(rawTf);

  if (!marketParsed.success || !tfParsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid market or timeframe parameter.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  const prefs = await loadUserAiPrefs(user.id, c.env);
  const parsedRr = rawMinRr ? Number(rawMinRr) : prefs.defaultMinRr;
  const minRiskReward =
    Number.isFinite(parsedRr) && parsedRr >= 1 && parsedRr <= 5
      ? parsedRr
      : prefs.defaultMinRr;

  try {
    const result = await screenBestCoins({
      market: marketParsed.data,
      timeframe: tfParsed.data as Timeframe,
      minRiskReward,
      exchange: rawExchange,
      userId: user.id,
      forceRefresh,
      env: c.env,
    });
    return c.json(result, 200);
  } catch (err) {
    console.error("Screener failed:", err);
    return c.json(
      {
        error: {
          code: "SCREENER_FAILED",
          message: "Unable to screen markets right now. Please try again.",
        },
      },
      502
    );
  }
});

predictionsRoute.post("/why-not", async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = WhyNotSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid why-not request.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  const prefs = await loadUserAiPrefs(user.id, c.env);

  try {
    const result = await explainWhyNotCoin({
      symbol: parsed.data.symbol.toUpperCase(),
      market: parsed.data.market as MarketCategory,
      timeframe: parsed.data.timeframe as Timeframe,
      minRiskReward: parsed.data.minRiskReward ?? prefs.defaultMinRr,
      preferredModel: prefs.preferredModel,
      exchange: parsed.data.exchange,
      env: c.env,
    });
    return c.json(result, 200);
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    const message =
      err instanceof Error ? err.message : "Unable to evaluate symbol right now.";
    if (code === "INSUFFICIENT_DATA") {
      return c.json({ error: { code, message } }, 422);
    }
    return c.json(
      {
        error: {
          code: "WHY_NOT_FAILED",
          message,
        },
      },
      502
    );
  }
});

// Phase A Accuracy Lab: Zero-look-ahead historical replay backtest & calibration (before /:id)
predictionsRoute.get("/backtest", async (c) => {
  const symbol = (c.req.query("symbol") || "BTC/USDT").toUpperCase();
  const rawMarket = c.req.query("market") || "spot";
  const rawTf = c.req.query("timeframe") || "1h";
  const rawRr = c.req.query("minRiskReward") || "1.5";
  const marketParsed = z.enum(MARKET_CATEGORIES).safeParse(rawMarket);
  const tfParsed = z.enum(SUPPORTED_TIMEFRAMES).safeParse(rawTf);

  if (!marketParsed.success || !tfParsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid market or timeframe parameter.",
        },
      },
      400
    );
  }

  const parsedRr = Number(rawRr);
  const minRiskReward =
    Number.isFinite(parsedRr) && parsedRr >= 1 && parsedRr <= 5 ? parsedRr : 1.5;

  try {
    const report = await runLiveBacktestForSymbol({
      symbol,
      market: marketParsed.data as MarketCategory,
      timeframe: tfParsed.data as Timeframe,
      minRiskReward,
    });
    return c.json(report, 200);
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    const message =
      err instanceof Error ? err.message : "Unable to run backtest right now.";
    if (code === "INSUFFICIENT_DATA") {
      return c.json({ error: { code, message } }, 422);
    }
    return c.json({ error: { code: "BACKTEST_FAILED", message } }, 502);
  }
});

// Phase 9: Register static track-record & evaluator routes BEFORE /:id
predictionsRoute.get("/history", async (c) => {
  const user = c.get("authUser");
  const status = c.req.query("status") || "all";
  const symbol = c.req.query("symbol") || undefined;
  const sourceMode = c.req.query("source_mode") || "all";
  const realMoneyOnly =
    c.req.query("real_money_only") === "1" ||
    c.req.query("real_money_only") === "true";
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit")) || 50));

  const history = await getTrackRecordHistory({
    userId: user.id,
    status,
    symbol,
    source_mode: sourceMode,
    real_money_only: realMoneyOnly,
    limit,
    env: c.env,
  });
  return c.json(history, 200);
});

predictionsRoute.post("/drawing", async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = DrawingTrackSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid drawing setup payload.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  try {
    const entry = await createDrawingModeTrackEntry({
      userId: user.id,
      symbol: parsed.data.symbol,
      market: parsed.data.market as MarketCategory,
      timeframe: parsed.data.timeframe as Timeframe,
      direction: parsed.data.direction,
      entry_price: parsed.data.entry_price,
      stop_loss: parsed.data.stop_loss,
      target1: parsed.data.target1,
      target2: parsed.data.target2 ?? null,
      headline: parsed.data.headline,
      notes: parsed.data.notes,
      entered_real_money: parsed.data.entered_real_money,
      invested_amount_usd: parsed.data.invested_amount_usd,
      leverage: parsed.data.leverage,
      env: c.env,
    });
    return c.json({ entry }, 201);
  } catch (err) {
    console.error("Failed to create drawing setup:", err);
    return c.json(
      {
        error: {
          code: "DRAWING_TRACK_FAILED",
          message:
            err instanceof Error
              ? err.message
              : "Unable to save drawing setup right now.",
        },
      },
      500
    );
  }
});

predictionsRoute.post("/evaluate", async (c) => {
  const user = c.get("authUser");
  const prefs = await loadUserAiPrefs(user.id, c.env);
  const result = await evaluateOpenPredictions({
    userId: user.id,
    limit: 20,
    preferredModel: prefs.preferredModel,
    env: c.env,
  });
  return c.json(result, 200);
});

predictionsRoute.get("/", async (c) => {
  const user = c.get("authUser");
  const limit = Math.min(30, Math.max(1, Number(c.req.query("limit")) || 12));
  const predictions = await listUserPredictions(user.id, c.env, limit);
  return c.json({ count: predictions.length, predictions }, 200);
});

predictionsRoute.get("/:id/chat", async (c) => {
  const user = c.get("authUser");
  const id = c.req.param("id");
  const messages = await listPredictionChatMessages(user.id, id, c.env);
  return c.json({ prediction_id: id, count: messages.length, messages }, 200);
});

predictionsRoute.post("/:id/chat", async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = SavedChatMessageSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid chat message.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  const id = c.req.param("id");
  const prefs = await loadUserAiPrefs(user.id, c.env);

  try {
    const result = await chatOnSavedPrediction({
      userId: user.id,
      predictionId: id,
      message: parsed.data.message,
      minRiskReward: parsed.data.minRiskReward ?? prefs.defaultMinRr,
      preferredModel: parsed.data.model ?? prefs.preferredModel,
      env: c.env,
    });
    return c.json(result, 200);
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    const message =
      err instanceof Error ? err.message : "AI chat failed right now.";
    if (code === "NOT_FOUND") {
      return c.json({ error: { code, message } }, 404);
    }
    if (code === "AI_NOT_CONFIGURED") {
      return c.json({ error: { code, message } }, 503);
    }
    console.error("Saved prediction chat failed:", err);
    return c.json(
      {
        error: {
          code: "CHAT_FAILED",
          message: message.includes("Gemini API")
            ? message
            : "Unable to answer right now. Please try again.",
        },
      },
      502
    );
  }
});

predictionsRoute.delete("/:id/chat", async (c) => {
  const user = c.get("authUser");
  const id = c.req.param("id");
  const ok = await clearPredictionChatMessages(user.id, id, c.env);
  if (!ok) {
    return c.json(
      {
        error: {
          code: "DELETE_FAILED",
          message: "Unable to clear chat thread.",
        },
      },
      500
    );
  }
  return c.json({ cleared: true, prediction_id: id }, 200);
});

predictionsRoute.post("/:id/review", async (c) => {
  const user = c.get("authUser");
  const id = c.req.param("id");
  const prefs = await loadUserAiPrefs(user.id, c.env);
  const result = await generateReviewForPrediction({
    userId: user.id,
    predictionId: id,
    preferredModel: prefs.preferredModel,
    env: c.env,
  });
  if (!result) {
    return c.json(
      {
        error: {
          code: "NOT_FOUND",
          message: "Prediction not found.",
        },
      },
      404
    );
  }
  return c.json(result, 200);
});

predictionsRoute.patch("/:id/tracking", async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      400
    );
  }

  const parsed = TrackingToggleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid tracking payload.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  const id = c.req.param("id");
  try {
    const entry = await setPredictionTrackingEnabled({
      userId: user.id,
      predictionId: id,
      trackingEnabled: parsed.data.tracking_enabled,
      env: c.env,
    });
    if (!entry) {
      return c.json(
        { error: { code: "NOT_FOUND", message: "Prediction not found." } },
        404
      );
    }
    return c.json({ entry }, 200);
  } catch (err) {
    return c.json(
      {
        error: {
          code: "TRACKING_UPDATE_FAILED",
          message: err instanceof Error ? err.message : "Unable to update tracking.",
        },
      },
      500
    );
  }
});

predictionsRoute.patch("/:id/trade-journal", async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      400
    );
  }

  const parsed = TradeJournalUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid trade journal payload.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  const id = c.req.param("id");
  try {
    const entry = await updatePredictionTradeJournal({
      userId: user.id,
      predictionId: id,
      action: parsed.data.action,
      invested_amount_usd: parsed.data.invested_amount_usd,
      leverage: parsed.data.leverage,
      actual_entry_price: parsed.data.actual_entry_price,
      actual_exit_price: parsed.data.actual_exit_price,
      notes: parsed.data.notes,
      mistake_tag: parsed.data.mistake_tag,
      env: c.env,
    });
    if (!entry) {
      return c.json(
        { error: { code: "NOT_FOUND", message: "Prediction not found." } },
        404
      );
    }
    return c.json({ entry }, 200);
  } catch (err) {
    return c.json(
      {
        error: {
          code: "TRADE_JOURNAL_UPDATE_FAILED",
          message:
            err instanceof Error
              ? err.message
              : "Unable to update trade journal.",
        },
      },
      500
    );
  }
});

predictionsRoute.patch("/:id/notifications", async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = PredictionNotificationUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ??
            "Invalid prediction notification settings.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  const id = c.req.param("id");
  try {
    const entry = await updatePredictionNotificationSettings({
      userId: user.id,
      predictionId: id,
      settings: parsed.data as Parameters<
        typeof updatePredictionNotificationSettings
      >[0]["settings"],
      env: c.env,
    });
    if (!entry) {
      return c.json(
        { error: { code: "NOT_FOUND", message: "Prediction not found." } },
        404
      );
    }
    return c.json({ entry }, 200);
  } catch (err) {
    return c.json(
      {
        error: {
          code: "NOTIFICATION_SETTINGS_UPDATE_FAILED",
          message:
            err instanceof Error
              ? err.message
              : "Unable to update prediction notification settings.",
        },
      },
      500
    );
  }
});

predictionsRoute.get("/:id", async (c) => {
  const user = c.get("authUser");
  const id = c.req.param("id");
  const prediction = await getUserPredictionById(user.id, id, c.env);
  if (!prediction) {
    return c.json(
      {
        error: {
          code: "NOT_FOUND",
          message: "Prediction not found.",
        },
      },
      404
    );
  }
  return c.json({ prediction }, 200);
});

predictionsRoute.delete("/:id", async (c) => {
  const user = c.get("authUser");
  const id = c.req.param("id");
  const ok = await deleteUserPrediction(user.id, id, c.env);
  if (!ok) {
    return c.json(
      {
        error: {
          code: "DELETE_FAILED",
          message: "Unable to delete prediction.",
        },
      },
      500
    );
  }
  return c.json({ deleted: true, id }, 200);
});
