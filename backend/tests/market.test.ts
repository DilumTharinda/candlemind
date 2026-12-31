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

  it("supports Crypto USD Index helpers, candle resampling, and canonical AI feed routing", async () => {
    const {
      extractCryptoBase,
      isUsdQuotedCryptoSymbol,
      resampleCandles,
      toCryptoUsdSymbol,
      normalizeCryptoExchangeId,
    } = marketDataModule;
    const { resolveAnalysisCandleFeed } = await import(
      "../src/services/vector-engine/orchestrator"
    );

    expect(extractCryptoBase("BTC/USD")).toBe("BTC");
    expect(extractCryptoBase("BTC/USDT")).toBe("BTC");
    expect(extractCryptoBase("ETHUSD")).toBe("ETH");
    expect(toCryptoUsdSymbol("BTC/USDT")).toBe("BTC/USD");
    expect(isUsdQuotedCryptoSymbol("BTC/USD")).toBe(true);
    expect(isUsdQuotedCryptoSymbol("BTC-USD")).toBe(true);
    expect(isUsdQuotedCryptoSymbol("BTC/USDT")).toBe(false);
    expect(isUsdQuotedCryptoSymbol("BTC/USDC")).toBe(false);
    expect(normalizeCryptoExchangeId("usd_index")).toBe("usd_index");
    expect(normalizeCryptoExchangeId("USD Index")).toBe("usd_index");

    expect(resolveAnalysisCandleFeed("BTC/USDT", "spot", "binance")).toEqual({
      candleSymbol: "BTC/USD",
      candleExchange: "usd_index",
    });
    expect(resolveAnalysisCandleFeed("AAPL", "stocks")).toEqual({
      candleSymbol: "AAPL",
      candleExchange: undefined,
    });

    const resampled = resampleCandles(
      [
        {
          timestamp: "2026-12-30T00:00:00.000Z",
          time: 1798588800,
          open: "100",
          high: "105",
          low: "98",
          close: "102",
          volume: "10",
        },
        {
          timestamp: "2026-12-30T01:00:00.000Z",
          time: 1798592400,
          open: "102",
          high: "108",
          low: "101",
          close: "107",
          volume: "15",
        },
      ],
      7200
    );
    expect(resampled).toHaveLength(1);
    expect(resampled[0].open).toBe("100");
    expect(resampled[0].high).toBe("108");
    expect(resampled[0].low).toBe("98");
    expect(resampled[0].close).toBe("107");
    expect(resampled[0].volume).toBe("25");
  });

  it("search returns Crypto USD Index pairs and DXY for USD/BTC-USD/DXY queries", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));

    const usdResults = await marketDataModule.fetchSupportedSymbolsWithTickers(
      "all",
      "USD"
    );
    expect(
      usdResults.some(
        (s) => s.symbol === "BTC/USD" && s.exchange_id === "usd_index"
      )
    ).toBe(true);
    expect(usdResults.some((s) => s.symbol === "DX-Y.NYB")).toBe(true);
    expect(usdResults.some((s) => s.symbol === "XAU/USD")).toBe(true);

    const dxyResults = await marketDataModule.fetchSupportedSymbolsWithTickers(
      "all",
      "DXY"
    );
    expect(dxyResults.some((s) => s.symbol === "DX-Y.NYB")).toBe(true);

    const btcUsdOnly = await marketDataModule.fetchSupportedSymbolsWithTickers(
      "spot",
      "BTC/USD",
      "usd_index"
    );
    expect(btcUsdOnly.length).toBeGreaterThan(0);
    expect(btcUsdOnly.every((s) => s.exchange_id === "usd_index")).toBe(true);
    expect(btcUsdOnly[0].symbol).toBe("BTC/USD");
  });

  it("supports 3M/6M/12M calendar-aligned resampling and limit up to 5000", async () => {
    const { SUPPORTED_TIMEFRAMES } = await import("../src/schemas/market");
    expect(SUPPORTED_TIMEFRAMES).toEqual(
      expect.arrayContaining(["3M", "6M", "12M"])
    );

    const { resampleCalendarMonths } = marketDataModule;
    const months = [
      { timestamp: "2025-01-01T00:00:00.000Z", time: Date.UTC(2025, 0, 1) / 1000, open: "100", high: "120", low: "95", close: "110", volume: "10" },
      { timestamp: "2025-02-01T00:00:00.000Z", time: Date.UTC(2025, 1, 1) / 1000, open: "110", high: "130", low: "105", close: "125", volume: "20" },
      { timestamp: "2025-04-01T00:00:00.000Z", time: Date.UTC(2025, 3, 1) / 1000, open: "125", high: "140", low: "115", close: "135", volume: "15" },
      { timestamp: "2025-07-01T00:00:00.000Z", time: Date.UTC(2025, 6, 1) / 1000, open: "135", high: "160", low: "120", close: "150", volume: "30" },
    ];

    const q = resampleCalendarMonths(months, 3);
    expect(q).toHaveLength(3);
    expect(q[0].open).toBe("100");
    expect(q[0].high).toBe("130");
    expect(q[0].low).toBe("95");
    expect(q[0].close).toBe("125");
    expect(q[0].volume).toBe("30");

    const h = resampleCalendarMonths(months, 6);
    expect(h).toHaveLength(2);
    expect(h[0].high).toBe("140");
    expect(h[0].close).toBe("135");

    const y = resampleCalendarMonths(months, 12);
    expect(y).toHaveLength(1);
    expect(y[0].open).toBe("100");
    expect(y[0].high).toBe("160");
    expect(y[0].low).toBe("95");
    expect(y[0].close).toBe("150");
    expect(y[0].volume).toBe("75");

    vi.spyOn(marketDataModule, "fetchCandlesFromExchange").mockResolvedValue(y);
    vi.spyOn(marketDataModule, "persistCandlesToDb").mockResolvedValue();
    const res = await app.request(
      "/api/v1/market/candles?symbol=BTC/USD&market=spot&timeframe=12M&limit=5000",
      {},
      TEST_ENV
    );
    expect(res.status).toBe(200);
  });

  it("buildMedianCompositeCandles eliminates single-exchange scam wicks", () => {
    const { buildMedianCompositeCandles } = marketDataModule;
    const t = 1798642500;
    const feed1 = [
      { timestamp: "2026-12-30T15:00:00.000Z", time: t, open: "461.0", high: "461.4", low: "460.8", close: "461.2", volume: "100" },
    ];
    const feed2 = [
      { timestamp: "2026-12-30T15:00:00.000Z", time: t, open: "461.1", high: "461.5", low: "460.9", close: "461.3", volume: "120" },
    ];
    // Rogue exchange scam spike (high=999, low=10)
    const rogue = [
      { timestamp: "2026-12-30T15:00:00.000Z", time: t, open: "461.2", high: "999.0", low: "10.0", close: "461.1", volume: "50" },
    ];

    const composite = buildMedianCompositeCandles([feed1, feed2, rogue], 10);
    expect(composite).toHaveLength(1);
    expect(Number(composite[0].high)).toBeCloseTo(461.5, 4);
    expect(Number(composite[0].low)).toBeCloseTo(460.8, 4);
    expect(Number(composite[0].close)).toBeCloseTo(461.2, 4);
  });

  it("searching bnbusd returns Crypto USD Index and multi-venue Spot/Futures contracts", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("okx.com/api/v5/market/tickers")) {
        return new Response(
          JSON.stringify({
            data: [{ instId: "BNB-USDT", last: "461.36", open24h: "460.00", volCcy24h: "90000000" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error("offline");
    });

    const results = await marketDataModule.fetchSupportedSymbolsWithTickers("all", "bnbusd");
    const exchanges = new Set(results.map((r) => r.exchange_id));
    expect(exchanges.has("usd_index")).toBe(true);
    expect(exchanges.has("binance")).toBe(true);
    expect(exchanges.has("okx")).toBe(true);
    expect(exchanges.has("bybit")).toBe(true);
    expect(exchanges.has("kucoin")).toBe(true);
    expect(exchanges.has("kraken")).toBe(true);
    expect(results.some((r) => r.market === "futures" && r.exchange_id === "bybit")).toBe(true);
    expect(results.some((r) => r.market === "futures" && r.exchange_id === "okx")).toBe(true);
    expect(results.some((r) => r.market === "futures" && r.exchange_id === "kraken")).toBe(true);
  });
});
