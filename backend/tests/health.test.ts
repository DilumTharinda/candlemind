import { describe, expect, it, vi } from "vitest";

import * as dbClient from "../src/db/client";
import app from "../src/index";

describe("Health & Root endpoints", () => {
  it("GET / returns running status", async () => {
    const res = await app.request("/", {}, { APP_VERSION: "0.1.0" });
    expect(res.status).toBe(200);

    const data = (await res.json()) as { message: string; version: string };
    expect(data.message).toBe("CandleMind API is running");
    expect(data.version).toBe("0.1.0");
  });

  it("GET /api/v1/health reports connected when Supabase/Postgres responds", async () => {
    const spy = vi
      .spyOn(dbClient, "checkDatabaseConnection")
      .mockResolvedValueOnce({
        connected: true,
        timescaledbEnabled: false,
        error: null,
      });

    const res = await app.request(
      "/api/v1/health",
      {},
      {
        APP_NAME: "CandleMind API",
        APP_VERSION: "0.1.0",
        APP_ENV: "test",
        DATABASE_URL: "postgresql://postgres:test@localhost:5432/postgres",
      }
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      status: string;
      database: string;
      timescaledb_enabled: boolean;
      timestamp: string;
    };
    expect(data.status).toBe("ok");
    expect(data.database).toBe("connected");
    expect(data.timescaledb_enabled).toBe(false);
    expect(data.timestamp).toBeTruthy();

    spy.mockRestore();
  });

  it("GET /api/v1/health reports disconnected when database is unreachable", async () => {
    const spy = vi
      .spyOn(dbClient, "checkDatabaseConnection")
      .mockResolvedValueOnce({
        connected: false,
        timescaledbEnabled: false,
        error: "connection refused",
      });

    const res = await app.request("/api/v1/health", {}, { APP_ENV: "test" });

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      status: string;
      database: string;
      timescaledb_enabled: boolean;
    };
    expect(data.status).toBe("ok");
    expect(data.database).toBe("disconnected");
    expect(data.timescaledb_enabled).toBe(false);

    spy.mockRestore();
  });
});
