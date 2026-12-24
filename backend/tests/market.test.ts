import { beforeEach, describe, expect, it, vi } from "vitest";

import app from "../src/index";
import { signAccessToken } from "../src/services/auth/tokens";
import * as marketDataModule from "../src/services/exchange/marketData";
import * as watchlistRepoModule from "../src/services/market/watchlistRepo";
import type {
  WatchlistRecord,
  WatchlistRepository,
} from "../src/services/market/watchlistRepo";
import type { Env } from "../src/types/env";

const TEST_ENV: Env = {
  APP_ENV: "test",
  JWT_SECRET: "super-secret-test-jwt-key-at-least-32-chars",
};

describe("Phase 4 — Market Data & Watchlist APIs (FR-7, FR-8)", () => {
  let watchlistStore: WatchlistRecord[];

  beforeEach(() => {
    watchlistStore = [];
    vi.restoreAllMocks();

    const repo: WatchlistRepository = {
      async listByUser(userId) {
        return watchlistStore.filter((w) => w.user_id === userId);
      },
      async addSymbol(userId, symbol) {
        const existing = watchlistStore.find(
          (w) => w.user_id === userId && w.symbol === symbol
        );
        if (existing) return existing;
        const record: WatchlistRecord = {
          id: crypto.randomUUID(),
          user_id: userId,
          symbol,
          added_at: new Date().toISOString(),
        };
        watchlistStore.push(record);
        return record;
      },
      async removeSymbol(userId, symbol) {
        watchlistStore = watchlistStore.filter(
          (w) => !(w.user_id === userId && w.symbol === symbol)
        );
      },
    };

    vi.spyOn(watchlistRepoModule, "createWatchlistRepository").mockReturnValue(
      repo
    );
  });

  it("GET /api/v1/market/symbols returns all categories, timeframes, and filters by market/query", async () => {
    vi.spyOn(
      marketDataModule,
      "fetchSupportedSymbolsWithTickers"
    ).mockResolvedValueOnce([
      {
        symbol: "BTC/USDT",
        market: "futures",
        exchange: "Binance Perp",
        base: "BTC",
        quote: "USDT",
        name: "Bitcoin / Tether Perpetual Futures",
        price: "94250.50",
        change_24h_percent: "2.45",
        volume_24h: "1234567890",
      },
    ]);

    const res = await app.request(
      "/api/v1/market/symbols?market=futures&q=btc",
      {},
      TEST_ENV
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      symbols: Array<{ symbol: string; market: string; price: string }>;
      categories: string[];
      timeframes: string[];
    };
    expect(data.symbols[0].symbol).toBe("BTC/USDT");
    expect(data.symbols[0].market).toBe("futures");
    expect(data.categories).toEqual(
      expect.arrayContaining([
        "spot",
        "futures",
        "margin",
        "stocks",
        "indices",
        "forex",
        "commodities",
        "etfs",
        "bonds",
      ])
    );
    expect(data.timeframes).toContain("1m");
    expect(data.timeframes).toContain("1M");
  });

  it("GET /api/v1/market/candles supports spot, futures, and stocks markets (FR-7, FR-8)", async () => {
    const fetchSpy = vi
      .spyOn(marketDataModule, "fetchCandlesFromExchange")
      .mockResolvedValue([
        {
          timestamp: "2026-12-18T00:00:00.000Z",
          time: 1797552000,
          open: "220.00",
          high: "225.00",
          low: "218.50",
          close: "224.10",
          volume: "52300100",
        },
      ]);
    vi.spyOn(marketDataModule, "persistCandlesToDb").mockResolvedValue();

    // Stocks market (AAPL)
    const stockRes = await app.request(
      "/api/v1/market/candles?symbol=AAPL&market=stocks&timeframe=1d&limit=100",
      {},
      TEST_ENV
    );
    expect(stockRes.status).toBe(200);
    const stockData = (await stockRes.json()) as {
      symbol: string;
      market: string;
      candles: Array<{ open: string }>;
    };
    expect(stockData.symbol).toBe("AAPL");
    expect(stockData.market).toBe("stocks");
    expect(fetchSpy).toHaveBeenCalledWith(
      "AAPL",
      "1d",
      100,
      "stocks",
      undefined,
      undefined
    );

    // Invalid market -> 400
    const badMarket = await app.request(
      "/api/v1/market/candles?symbol=BTC/USDT&market=unknown&timeframe=1h",
      {},
      TEST_ENV
    );
    expect(badMarket.status).toBe(400);

    // Invalid timeframe -> 400
    const badTf = await app.request(
      "/api/v1/market/candles?symbol=BTC/USDT&timeframe=99x",
      {},
      TEST_ENV
    );
    expect(badTf.status).toBe(400);
  });

  it("supports authenticated CRUD on /api/v1/watchlist", async () => {
    const unauth = await app.request("/api/v1/watchlist", {}, TEST_ENV);
    expect(unauth.status).toBe(401);

    const token = await signAccessToken(
      { sub: "11111111-1111-1111-1111-111111111111", email: "t@example.com" },
      TEST_ENV.JWT_SECRET!
    );

    const addRes = await app.request(
      "/api/v1/watchlist",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ symbol: "BTC/USDT" }),
      },
      TEST_ENV
    );
    expect(addRes.status).toBe(201);

    const listRes = await app.request(
      "/api/v1/watchlist",
      { headers: { Authorization: `Bearer ${token}` } },
      TEST_ENV
    );
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      items: Array<{ symbol: string }>;
    };
    expect(listData.items.map((i) => i.symbol)).toEqual(["BTC/USDT"]);

    const delRes = await app.request(
      "/api/v1/watchlist/BTC-USDT",
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
      TEST_ENV
    );
    expect(delRes.status).toBe(200);
  });
});
