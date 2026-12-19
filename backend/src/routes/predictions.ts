import { Hono } from "hono";
import { z } from "zod";

import { requireAuth, type AuthVariables } from "../middleware/auth";
import {
  MARKET_CATEGORIES,
  SUPPORTED_TIMEFRAMES,
  type MarketCategory,
  type Timeframe,
} from "../schemas/market";
import {
  chatWithChartAnalyst,
  deleteUserPrediction,
  generateGroundedPrediction,
  getUserPredictionById,
  listUserPredictions,
  type PredictionDto,
} from "../services/ai/predictionEngine";
import type { Env } from "../types/env";

const AnalyzePredictionSchema = z.object({
  symbol: z.string().trim().min(1).max(30),
  market: z.enum(MARKET_CATEGORIES).default("spot"),
  timeframe: z.enum(SUPPORTED_TIMEFRAMES).default("1h"),
  minRiskReward: z.coerce.number().min(1).max(5).default(1.5),
});

const ChatPredictionSchema = z.object({
  symbol: z.string().trim().min(1).max(30),
  market: z.enum(MARKET_CATEGORIES).default("spot"),
  timeframe: z.enum(SUPPORTED_TIMEFRAMES).default("1h"),
  message: z.string().trim().min(1).max(1200),
  minRiskReward: z.coerce.number().min(1).max(5).default(1.5),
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

export const predictionsRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

predictionsRoute.use("*", requireAuth);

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

  try {
    const prediction = await generateGroundedPrediction({
      userId: user.id,
      symbol: parsed.data.symbol.toUpperCase(),
      market: parsed.data.market as MarketCategory,
      timeframe: parsed.data.timeframe as Timeframe,
      minRiskReward: parsed.data.minRiskReward,
      env: c.env,
    });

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
          message:
            message.includes("Gemini API")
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

  try {
    const result = await chatWithChartAnalyst({
      symbol: parsed.data.symbol.toUpperCase(),
      market: parsed.data.market as MarketCategory,
      timeframe: parsed.data.timeframe as Timeframe,
      message: parsed.data.message,
      history: parsed.data.history,
      minRiskReward: parsed.data.minRiskReward,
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
          message:
            message.includes("Gemini API")
              ? message
              : "Unable to answer right now. Please try again.",
        },
      },
      502
    );
  }
});

predictionsRoute.get("/", async (c) => {
  const user = c.get("authUser");
  const limit = Math.min(30, Math.max(1, Number(c.req.query("limit")) || 12));
  const predictions = await listUserPredictions(user.id, c.env, limit);
  return c.json({ count: predictions.length, predictions }, 200);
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
