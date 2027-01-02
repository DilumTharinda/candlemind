import { describe, expect, it, vi } from "vitest";

import {
  normalizeTradingViewSymbol,
  stripHtmlTags,
} from "../src/services/exchange/marketData/tradingViewSearch";
import { fetchSupportedSymbolsWithTickers } from "../src/services/exchange/marketData/candlesService";

describe("TradingView symbol search normalization", () => {
  it("strips HTML highlight tags from TradingView results", () => {
    expect(stripHtmlTags("<em>BTC</em>USDT")).toBe("BTCUSDT");
    expect(stripHtmlTags("Tether / <em>US</em> Dollar")).toBe("Tether / US Dollar");
  });

  it("normalizes crypto spot, perpetual futures, stocks, and forex cleanly", () => {
    const usdtUsd = normalizeTradingViewSymbol({
      symbol: "USDTUSD",
      description: "Tether / U.S. Dollar",
      type: "crypto",
      exchange: "CRYPTO",
    });
    expect(usdtUsd).toMatchObject({
      symbol: "USDT/USD",
      market: "spot",
      base: "USDT",
      quote: "USD",
      exchange_id: "usd_index",
    });

    const btcPerp = normalizeTradingViewSymbol({
      symbol: "BTCUSDT.P",
      description: "Bitcoin / Tether PERP",
      type: "crypto",
      exchange: "BINANCE",
      typespecs: ["swap", "crypto"],
    });
    expect(btcPerp).toMatchObject({
      symbol: "BTC/USDT",
      market: "futures",
      base: "BTC",
      quote: "USDT",
      exchange_id: "binance",
    });

    const aapl = normalizeTradingViewSymbol({
      symbol: "AAPL",
      description: "Apple Inc.",
      type: "stock",
      exchange: "NASDAQ",
      currency_code: "USD",
    });
    expect(aapl).toMatchObject({
      symbol: "AAPL",
      market: "stocks",
      exchange_id: "nasdaq",
    });

    const eurUsd = normalizeTradingViewSymbol({
      symbol: "EURUSD",
      description: "Euro / U.S. Dollar",
      type: "forex",
      exchange: "FX_IDC",
    });
    expect(eurUsd).toMatchObject({
      symbol: "EUR/USD",
      market: "forex",
      base: "EUR",
      quote: "USD",
      exchange_id: "fx_idc",
    });
  });

  it("does not return BTC/USDT when searching for usdtusd", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ symbols: [] }), { status: 200 }));
    try {
      const results = await fetchSupportedSymbolsWithTickers("all", "usdtusd");
      const symbols = results.map((r) => r.symbol);
      expect(symbols).toContain("USDT/USD");
      expect(symbols).not.toContain("BTC/USDT");
      expect(symbols).not.toContain("BTC/USD");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
