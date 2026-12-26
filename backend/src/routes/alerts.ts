import { Hono } from "hono";
import { z } from "zod";

import { requireAuth, type AuthVariables } from "../middleware/auth";
import { MARKET_CATEGORIES, type MarketCategory } from "../schemas/market";
import {
  checkAndTriggerAlerts,
  createUserAlert,
  deleteUserAlert,
  listUserAlerts,
  type AlertCondition,
} from "../services/alerts";
import { sendTestNotificationEmail } from "../services/notifications/dispatcher";
import type { Env } from "../types/env";

const CreateAlertSchema = z.object({
  symbol: z.string().trim().min(1).max(30),
  market: z.enum(MARKET_CATEGORIES).default("spot"),
  condition: z.enum([
    "price_near_sl",
    "price_near_target",
    "price_above",
    "price_below",
  ]),
  target_price: z.coerce
    .number()
    .positive("Target price must be greater than zero."),
  proximity_percent: z.coerce.number().min(0.1).max(20).default(1.0),
  prediction_id: z.string().uuid().nullable().optional(),
});

export const alertsRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

alertsRoute.use("*", requireAuth);

alertsRoute.get("/", async (c) => {
  const user = c.get("authUser");
  const alerts = await listUserAlerts(user.id, c.env);
  const triggeredCount = alerts.filter((a) => a.is_triggered).length;
  return c.json(
    { count: alerts.length, triggered_count: triggeredCount, alerts },
    200
  );
});

alertsRoute.post("/", async (c) => {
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

  const parsed = CreateAlertSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid alert payload.",
        },
      },
      400
    );
  }

  const user = c.get("authUser");
  try {
    const alert = await createUserAlert(
      user.id,
      {
        symbol: parsed.data.symbol,
        market: parsed.data.market as MarketCategory,
        condition: parsed.data.condition as AlertCondition,
        target_price: parsed.data.target_price,
        proximity_percent: parsed.data.proximity_percent,
        prediction_id: parsed.data.prediction_id ?? null,
      },
      c.env
    );
    return c.json({ alert }, 201);
  } catch (err) {
    console.error("Failed to create alert:", err);
    return c.json(
      {
        error: {
          code: "ALERT_CREATE_FAILED",
          message:
            err instanceof Error
              ? err.message
              : "Unable to create alert right now.",
        },
      },
      500
    );
  }
});

alertsRoute.post("/check", async (c) => {
  const user = c.get("authUser");
  const result = await checkAndTriggerAlerts({ userId: user.id, env: c.env });
  const alerts = await listUserAlerts(user.id, c.env);
  return c.json({ ...result, alerts }, 200);
});

alertsRoute.post("/test-email", async (c) => {
  const user = c.get("authUser");
  try {
    const result = await sendTestNotificationEmail(user.email, c.env);
    return c.json({ ...result, email: user.email }, 200);
  } catch (err) {
    return c.json(
      {
        error: {
          code: "TEST_EMAIL_FAILED",
          message:
            err instanceof Error
              ? err.message
              : "Unable to send test notification email.",
        },
      },
      500
    );
  }
});

alertsRoute.delete("/:id", async (c) => {
  const user = c.get("authUser");
  const id = c.req.param("id");
  const ok = await deleteUserAlert(user.id, id, c.env);
  if (!ok) {
    return c.json(
      {
        error: {
          code: "DELETE_FAILED",
          message: "Unable to delete alert.",
        },
      },
      500
    );
  }
  return c.json({ deleted: true, id }, 200);
});
