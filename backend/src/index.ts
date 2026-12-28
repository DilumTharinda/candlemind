import { Hono } from "hono";
import { cors } from "hono/cors";

import { alertsRoute } from "./routes/alerts";
import { authRoute } from "./routes/auth";
import { healthRoute } from "./routes/health";
import { marketRoute } from "./routes/market";
import { newsRoute } from "./routes/news";
import { predictionsRoute } from "./routes/predictions";
import { usersRoute } from "./routes/users";
import { watchlistRoute } from "./routes/watchlist";
import type { RootResponse } from "./schemas/health";
import { evaluateOpenPredictions } from "./services/watcher";
import { checkAndTriggerAlerts } from "./services/alerts";
import { EmailDeliveryError } from "./services/auth/emailOtp";
import { purgeOldNewsData } from "./services/users/preferences";
import type { Env } from "./types/env";

const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, next) => {
  const origins = (c.env?.CORS_ORIGINS ?? "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const middleware = cors({
    origin: origins,
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  });

  return middleware(c, next);
});

// Defense-in-depth HTTP security headers on all API responses
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (c.req.url.startsWith("https://")) {
    c.header(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
});

app.onError((err, c) => {
  if (err instanceof EmailDeliveryError) {
    return c.json(
      {
        error: {
          code: err.code,
          message: err.message,
        },
      },
      502
    );
  }
  console.error("Unhandled API error:", err);
  return c.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong. Please try again later.",
      },
    },
    500
  );
});

app.get("/", (c) => {
  const payload: RootResponse = {
    message: "CandleMind API is running",
    version: c.env?.APP_VERSION ?? "0.1.0",
  };
  return c.json(payload, 200);
});

app.route("/api/v1", healthRoute);
app.route("/api/v1/auth", authRoute);
app.route("/api/v1/users", usersRoute);
app.route("/api/v1/market", marketRoute);
app.route("/api/v1/news", newsRoute);
app.route("/api/v1/predictions", predictionsRoute);
app.route("/api/v1/watchlist", watchlistRoute);
app.route("/api/v1/alerts", alertsRoute);

const worker = Object.assign(app, {
  async scheduled(
    _event: ScheduledEvent,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(
      Promise.allSettled([
        evaluateOpenPredictions({ env, limit: 15 }),
        checkAndTriggerAlerts({ env }),
        purgeOldNewsData({ env }),
      ])
    );
  },
});

export default worker;
