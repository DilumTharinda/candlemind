import { Hono } from "hono";
import { cors } from "hono/cors";

import { healthRoute } from "./routes/health";
import type { RootResponse } from "./schemas/health";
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

app.get("/", (c) => {
  const payload: RootResponse = {
    message: "CandleMind API is running",
    version: c.env?.APP_VERSION ?? "0.1.0",
  };
  return c.json(payload, 200);
});

app.route("/api/v1", healthRoute);

export default app;
