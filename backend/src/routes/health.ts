import { Hono } from "hono";

import { checkDatabaseConnection } from "../db/client";
import type { HealthResponse } from "../schemas/health";
import type { Env } from "../types/env";

export const healthRoute = new Hono<{ Bindings: Env }>();

healthRoute.get("/health", async (c) => {
  const dbCheck = await checkDatabaseConnection(c.env?.DATABASE_URL);
  if (!dbCheck.connected && dbCheck.error) {
    console.error("Database health check failed:", dbCheck.error);
  }

  const payload: HealthResponse = {
    status: "ok",
    service: c.env?.APP_NAME ?? "CandleMind API",
    version: c.env?.APP_VERSION ?? "0.1.0",
    environment: c.env?.APP_ENV ?? "development",
    database: dbCheck.connected ? "connected" : "disconnected",
    timescaledb_enabled: dbCheck.timescaledbEnabled,
    timestamp: new Date().toISOString(),
  };

  return c.json(payload, 200);
});
