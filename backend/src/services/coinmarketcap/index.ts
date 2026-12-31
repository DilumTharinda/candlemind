import { fetchWithTimeout } from "../../lib/http";
import { TtlCache } from "../../lib/ttlCache";
import type { MarketCategory } from "../../schemas/market";
import type { Env } from "../../types/env";
import { resolveYahooSymbol } from "../exchange/marketData/yahooAdapter";
import { fetchSupportingMarketData } from "../supporting";
import {
  fetchCmcCoinInfo,
  fetchCmcLiquidations,
  fetchCmcTopListings,
  fetchCoinGeckoCoinSnapshot,
} from "./client";
import type {
  AssetProfileDto,
  DilutionRiskLevel,
  ExchangeMarketRowDto,
} from "./types";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const profileCache = new TtlCache<string, AssetProfileDto>(120);
const PROFILE_TTL_MS = 3 * 60 * 1000;

export function classifyDilutionRisk(
  marketCap: number | null,
  fdv: number | null
): DilutionRiskLevel {
  if (!marketCap || !fdv || marketCap <= 0 || fdv <= 0) return null;
  const ratio = fdv / marketCap;
  if (ratio >= 3) return "high";
  if (ratio >= 1.6) return "moderate";
  return "low";
}

export function computeVolToMcapPct(
  volume24h: number | null,
  marketCap: number | null
): number | null {
  if (!volume24h || !marketCap || marketCap <= 0) return null;
  return Number(((volume24h / marketCap) * 100).toFixed(2));
}

export function computeSupplyPct(
  circulating: number | null,
  maxSupply: number | null
): number | null {
  if (!circulating || !maxSupply || maxSupply <= 0) return null;
  return Math.min(100, Number(((circulating / maxSupply) * 100).toFixed(2)));
}

function splitSymbol(symbol: string, market: MarketCategory): { base: string; quote: string } {
  const clean = symbol.trim().toUpperCase();
  if (clean.includes("/")) {
    const [base, quote] = clean.split("/");
    return { base: base || clean, quote: quote || "USD" };
  }
  if (market === "forex" && clean.length === 6) {
    return { base: clean.slice(0, 3), quote: clean.slice(3) };
  }
  return { base: clean, quote: "USD" };
}

function median(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1
    ? valid[mid]
    : (valid[mid - 1] + valid[mid]) / 2;
}

interface RawVenueRow {
  exchange: string;
  exchangeId: string;
  pair: string;
  market: MarketCategory;
  marketType: "spot" | "perpetual";
  price: number | null;
  volume24hUsd: number | null;
  liquidityScore: number;
}

async function fetchExchangeTickersForCrypto(
  base: string
): Promise<ExchangeMarketRowDto[]> {
  const usdtCompact = `${base}USDT`;
  const usdDash = `${base}-USD`;
  const usdtDash = `${base}-USDT`;
  const usdtSwap = `${base}-USDT-SWAP`;
  const usdtUnder = `${base}_USDT`;
  const krakenBase = base === "BTC" ? "XBT" : base;

  const jobs: Array<Promise<RawVenueRow | null>> = [
    // Binance Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.binance.com/api/v3/ticker/24hr?symbol=${usdtCompact}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as { lastPrice?: string; quoteVolume?: string };
        return {
          exchange: "Binance",
          exchangeId: "binance",
          pair: `${base}/USDT`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(j.lastPrice) || null,
          volume24hUsd: Number(j.quoteVolume) || null,
          liquidityScore: 960,
        };
      } catch {
        return null;
      }
    })(),
    // Binance Perp
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=${usdtCompact}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as { lastPrice?: string; quoteVolume?: string };
        return {
          exchange: "Binance Perp",
          exchangeId: "binance",
          pair: `${base}/USDT`,
          market: "futures" as const,
          marketType: "perpetual" as const,
          price: Number(j.lastPrice) || null,
          volume24hUsd: Number(j.quoteVolume) || null,
          liquidityScore: 940,
        };
      } catch {
        return null;
      }
    })(),
    // Coinbase USD Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.exchange.coinbase.com/products/${usdDash}/stats`,
          { headers: { "User-Agent": BROWSER_UA } },
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as { last?: string; volume?: string };
        const p = Number(j.last) || null;
        const vBase = Number(j.volume) || 0;
        return {
          exchange: "Coinbase",
          exchangeId: "coinbase",
          pair: `${base}/USD`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: p,
          volume24hUsd: p && vBase ? p * vBase : null,
          liquidityScore: 890,
        };
      } catch {
        return null;
      }
    })(),
    // OKX Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://www.okx.com/api/v5/market/ticker?instId=${usdtDash}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          data?: Array<{ last?: string; volCcy24h?: string }>;
        };
        const d = j.data?.[0];
        if (!d) return null;
        return {
          exchange: "OKX",
          exchangeId: "okx",
          pair: `${base}/USDT`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(d.last) || null,
          volume24hUsd: Number(d.volCcy24h) || null,
          liquidityScore: 880,
        };
      } catch {
        return null;
      }
    })(),
    // OKX Perp
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://www.okx.com/api/v5/market/ticker?instId=${usdtSwap}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          data?: Array<{ last?: string; volCcy24h?: string }>;
        };
        const d = j.data?.[0];
        if (!d) return null;
        const p = Number(d.last) || null;
        return {
          exchange: "OKX Perp",
          exchangeId: "okx",
          pair: `${base}/USDT`,
          market: "futures" as const,
          marketType: "perpetual" as const,
          price: p,
          volume24hUsd: d.volCcy24h && p ? Number(d.volCcy24h) * p : null,
          liquidityScore: 865,
        };
      } catch {
        return null;
      }
    })(),
    // Bybit Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.bybit.com/v5/market/tickers?category=spot&symbol=${usdtCompact}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          result?: { list?: Array<{ lastPrice?: string; turnover24h?: string }> };
        };
        const d = j.result?.list?.[0];
        if (!d) return null;
        return {
          exchange: "Bybit",
          exchangeId: "bybit",
          pair: `${base}/USDT`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(d.lastPrice) || null,
          volume24hUsd: Number(d.turnover24h) || null,
          liquidityScore: 850,
        };
      } catch {
        return null;
      }
    })(),
    // Bybit Perp
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.bybit.com/v5/market/tickers?category=linear&symbol=${usdtCompact}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          result?: { list?: Array<{ lastPrice?: string; turnover24h?: string }> };
        };
        const d = j.result?.list?.[0];
        if (!d) return null;
        return {
          exchange: "Bybit Perp",
          exchangeId: "bybit",
          pair: `${base}/USDT`,
          market: "futures" as const,
          marketType: "perpetual" as const,
          price: Number(d.lastPrice) || null,
          volume24hUsd: Number(d.turnover24h) || null,
          liquidityScore: 840,
        };
      } catch {
        return null;
      }
    })(),
    // KuCoin Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.kucoin.com/api/v1/market/stats?symbol=${usdtDash}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          data?: { last?: string; volValue?: string };
        };
        if (!j.data) return null;
        return {
          exchange: "KuCoin",
          exchangeId: "kucoin",
          pair: `${base}/USDT`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(j.data.last) || null,
          volume24hUsd: Number(j.data.volValue) || null,
          liquidityScore: 820,
        };
      } catch {
        return null;
      }
    })(),
    // Gate.io Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.gateio.ws/api/v4/spot/tickers?currency_pair=${usdtUnder}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as Array<{ last?: string; quote_volume?: string }>;
        const d = j?.[0];
        if (!d) return null;
        return {
          exchange: "Gate.io",
          exchangeId: "gateio",
          pair: `${base}/USDT`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(d.last) || null,
          volume24hUsd: Number(d.quote_volume) || null,
          liquidityScore: 810,
        };
      } catch {
        return null;
      }
    })(),
    // Kraken USD Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.kraken.com/0/public/Ticker?pair=${krakenBase}USD`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          result?: Record<string, { c?: [string]; v?: [string, string] }>;
        };
        const first = j.result ? Object.values(j.result)[0] : undefined;
        if (!first) return null;
        const p = Number(first.c?.[0]) || null;
        const vBase = Number(first.v?.[1]) || 0;
        return {
          exchange: "Kraken",
          exchangeId: "kraken",
          pair: `${base}/USD`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: p,
          volume24hUsd: p && vBase ? p * vBase : null,
          liquidityScore: 870,
        };
      } catch {
        return null;
      }
    })(),
    // Binance USDC Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.binance.com/api/v3/ticker/24hr?symbol=${base}USDC`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as { lastPrice?: string; quoteVolume?: string };
        return {
          exchange: "Binance",
          exchangeId: "binance",
          pair: `${base}/USDC`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(j.lastPrice) || null,
          volume24hUsd: Number(j.quoteVolume) || null,
          liquidityScore: 930,
        };
      } catch {
        return null;
      }
    })(),
    // Binance FDUSD Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.binance.com/api/v3/ticker/24hr?symbol=${base}FDUSD`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as { lastPrice?: string; quoteVolume?: string };
        return {
          exchange: "Binance",
          exchangeId: "binance",
          pair: `${base}/FDUSD`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(j.lastPrice) || null,
          volume24hUsd: Number(j.quoteVolume) || null,
          liquidityScore: 915,
        };
      } catch {
        return null;
      }
    })(),
    // Bitget Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.bitget.com/api/v2/spot/market/tickers?symbol=${usdtCompact}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          data?: Array<{ lastPr?: string; usdtVolume?: string }>;
        };
        const d = j.data?.[0];
        if (!d) return null;
        return {
          exchange: "Bitget",
          exchangeId: "bitget",
          pair: `${base}/USDT`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(d.lastPr) || null,
          volume24hUsd: Number(d.usdtVolume) || null,
          liquidityScore: 845,
        };
      } catch {
        return null;
      }
    })(),
    // Bitget Perp
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.bitget.com/api/v2/mix/market/tickers?productType=USDT-FUTURES&symbol=${usdtCompact}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          data?: Array<{ lastPr?: string; usdtVolume?: string }>;
        };
        const d = j.data?.[0];
        if (!d) return null;
        return {
          exchange: "Bitget Perp",
          exchangeId: "bitget",
          pair: `${base}/USDT`,
          market: "futures" as const,
          marketType: "perpetual" as const,
          price: Number(d.lastPr) || null,
          volume24hUsd: Number(d.usdtVolume) || null,
          liquidityScore: 835,
        };
      } catch {
        return null;
      }
    })(),
    // MEXC Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.mexc.com/api/v3/ticker/24hr?symbol=${usdtCompact}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as { lastPrice?: string; quoteVolume?: string };
        return {
          exchange: "MEXC",
          exchangeId: "mexc",
          pair: `${base}/USDT`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(j.lastPrice) || null,
          volume24hUsd: Number(j.quoteVolume) || null,
          liquidityScore: 790,
        };
      } catch {
        return null;
      }
    })(),
    // Gate.io Perp
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.gateio.ws/api/v4/futures/usdt/tickers?contract=${usdtUnder}`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as Array<{ last?: string; volume_24h_quote?: string }>;
        const d = j?.[0];
        if (!d) return null;
        return {
          exchange: "Gate.io Perp",
          exchangeId: "gateio",
          pair: `${base}/USDT`,
          market: "futures" as const,
          marketType: "perpetual" as const,
          price: Number(d.last) || null,
          volume24hUsd: Number(d.volume_24h_quote) || null,
          liquidityScore: 805,
        };
      } catch {
        return null;
      }
    })(),
    // Bitstamp USD Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://www.bitstamp.net/api/v2/ticker/${base.toLowerCase()}usd/`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as { last?: string; volume?: string };
        const p = Number(j.last) || null;
        const vBase = Number(j.volume) || 0;
        return {
          exchange: "Bitstamp",
          exchangeId: "bitstamp",
          pair: `${base}/USD`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: p,
          volume24hUsd: p && vBase ? p * vBase : null,
          liquidityScore: 830,
        };
      } catch {
        return null;
      }
    })(),
    // OKX USDC Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://www.okx.com/api/v5/market/ticker?instId=${base}-USDC`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          data?: Array<{ last?: string; volCcy24h?: string }>;
        };
        const d = j.data?.[0];
        if (!d) return null;
        return {
          exchange: "OKX",
          exchangeId: "okx",
          pair: `${base}/USDC`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(d.last) || null,
          volume24hUsd: Number(d.volCcy24h) || null,
          liquidityScore: 855,
        };
      } catch {
        return null;
      }
    })(),
    // Bybit USDC Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.bybit.com/v5/market/tickers?category=spot&symbol=${base}USDC`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          result?: { list?: Array<{ lastPrice?: string; turnover24h?: string }> };
        };
        const d = j.result?.list?.[0];
        if (!d) return null;
        return {
          exchange: "Bybit",
          exchangeId: "bybit",
          pair: `${base}/USDC`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(d.lastPrice) || null,
          volume24hUsd: Number(d.turnover24h) || null,
          liquidityScore: 825,
        };
      } catch {
        return null;
      }
    })(),
    // Kraken USDT Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.kraken.com/0/public/Ticker?pair=${krakenBase}USDT`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          result?: Record<string, { c?: [string]; v?: [string, string] }>;
        };
        const first = j.result ? Object.values(j.result)[0] : undefined;
        if (!first) return null;
        const p = Number(first.c?.[0]) || null;
        const vBase = Number(first.v?.[1]) || 0;
        return {
          exchange: "Kraken",
          exchangeId: "kraken",
          pair: `${base}/USDT`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: p,
          volume24hUsd: p && vBase ? p * vBase : null,
          liquidityScore: 840,
        };
      } catch {
        return null;
      }
    })(),
    // HTX Spot
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.huobi.pro/market/detail/merged?symbol=${base.toLowerCase()}usdt`,
          {},
          3500
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          tick?: { close?: number; vol?: number };
        };
        if (!j.tick?.close) return null;
        return {
          exchange: "HTX",
          exchangeId: "htx",
          pair: `${base}/USDT`,
          market: "spot" as const,
          marketType: "spot" as const,
          price: Number(j.tick.close) || null,
          volume24hUsd: Number(j.tick.vol) || null,
          liquidityScore: 780,
        };
      } catch {
        return null;
      }
    })(),
  ];

  const rawSettled = (await Promise.all(jobs)).filter(
    (r): r is RawVenueRow => r !== null && r.price !== null && r.price > 0
  );

  // Deduplicate by (exchange, pair, marketType)
  const seenVenueKeys = new Set<string>();
  const settled = rawSettled.filter((r) => {
    const k = `${r.exchange}|${r.pair}|${r.marketType}`;
    if (seenVenueKeys.has(k)) return false;
    seenVenueKeys.add(k);
    return true;
  });

  const medPrice = median(settled.map((r) => r.price as number));
  const totalVol = settled.reduce((s, r) => s + (r.volume24hUsd ?? 0), 0);

  return settled
    .sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0))
    .map((r, idx) => ({
      rank: idx + 1,
      exchange: r.exchange,
      exchangeId: r.exchangeId,
      pair: r.pair,
      market: r.market,
      marketType: r.marketType,
      price: r.price,
      deviationFromIndexPct:
        medPrice && r.price
          ? Number((((r.price - medPrice) / medPrice) * 100).toFixed(3))
          : null,
      depthPlus2Usd: null,
      depthMinus2Usd: null,
      volume24hUsd: r.volume24hUsd,
      volumeSharePct:
        totalVol > 0 && r.volume24hUsd
          ? Number(((r.volume24hUsd / totalVol) * 100).toFixed(2))
          : null,
      liquidityScore: r.liquidityScore,
    }));
}

async function fetchYahooChartMeta(yahooSym: string) {
  try {
    const res = await fetchWithTimeout(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=1d&range=5y`,
      { headers: { "User-Agent": BROWSER_UA } },
      5000
    );
    if (!res.ok) return null;
    const j = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            symbol?: string;
            longName?: string;
            shortName?: string;
            exchangeName?: string;
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            regularMarketDayHigh?: number;
            regularMarketDayLow?: number;
            regularMarketVolume?: number;
            fiftyTwoWeekHigh?: number;
            fiftyTwoWeekLow?: number;
            currency?: string;
          };
          indicators?: {
            quote?: Array<{
              high?: Array<number | null>;
            }>;
          };
        }>;
      };
    };
    const r = j.chart?.result?.[0];
    if (!r?.meta) return null;
    const highs = (r.indicators?.quote?.[0]?.high ?? []).filter(
      (x): x is number => typeof x === "number" && Number.isFinite(x)
    );
    const ath5y = highs.length > 0 ? Math.max(...highs) : null;
    return { meta: r.meta, ath5y };
  } catch {
    return null;
  }
}

const PEER_GROUPS: Record<string, Array<{ symbol: string; market: MarketCategory; label: string }>> = {
  stocks: [
    { symbol: "AAPL", market: "stocks", label: "Apple Inc." },
    { symbol: "MSFT", market: "stocks", label: "Microsoft" },
    { symbol: "NVDA", market: "stocks", label: "NVIDIA" },
    { symbol: "GOOGL", market: "stocks", label: "Alphabet" },
    { symbol: "AMZN", market: "stocks", label: "Amazon" },
    { symbol: "META", market: "stocks", label: "Meta Platforms" },
    { symbol: "TSLA", market: "stocks", label: "Tesla" },
  ],
  etfs: [
    { symbol: "SPY", market: "etfs", label: "SPDR S&P 500" },
    { symbol: "QQQ", market: "etfs", label: "Invesco QQQ" },
    { symbol: "DIA", market: "etfs", label: "SPDR Dow Jones" },
    { symbol: "IWM", market: "etfs", label: "iShares Russell 2000" },
    { symbol: "GLD", market: "etfs", label: "SPDR Gold Shares" },
  ],
  forex: [
    { symbol: "EUR/USD", market: "forex", label: "Euro / US Dollar" },
    { symbol: "GBP/USD", market: "forex", label: "British Pound / USD" },
    { symbol: "USD/JPY", market: "forex", label: "USD / Japanese Yen" },
    { symbol: "AUD/USD", market: "forex", label: "Australian Dollar / USD" },
    { symbol: "USD/CHF", market: "forex", label: "USD / Swiss Franc" },
    { symbol: "USD/CAD", market: "forex", label: "USD / Canadian Dollar" },
  ],
  indices: [
    { symbol: "SPX", market: "indices", label: "S&P 500" },
    { symbol: "NDX", market: "indices", label: "Nasdaq 100" },
    { symbol: "DJI", market: "indices", label: "Dow Jones" },
    { symbol: "DXY", market: "indices", label: "US Dollar Index" },
    { symbol: "VIX", market: "indices", label: "Volatility Index" },
  ],
  commodities: [
    { symbol: "XAU/USD", market: "commodities", label: "Gold" },
    { symbol: "XAG/USD", market: "commodities", label: "Silver" },
    { symbol: "WTI", market: "commodities", label: "Crude Oil WTI" },
    { symbol: "NGAS", market: "commodities", label: "Natural Gas" },
  ],
  bonds: [
    { symbol: "US10Y", market: "bonds", label: "US 10Y Treasury" },
    { symbol: "US30Y", market: "bonds", label: "US 30Y Treasury" },
    { symbol: "US05Y", market: "bonds", label: "US 5Y Treasury" },
    { symbol: "TLT", market: "etfs", label: "20+ Yr Treasury ETF" },
  ],
};

function marketToAssetClass(market: MarketCategory): AssetProfileDto["assetClass"] {
  if (market === "stocks") return "stock";
  if (market === "etfs") return "etf";
  if (market === "forex") return "forex";
  if (market === "indices") return "index";
  if (market === "commodities") return "commodity";
  if (market === "bonds") return "bond";
  return "crypto";
}

export async function fetchAssetProfile(
  symbol: string,
  market: MarketCategory,
  env?: Env
): Promise<AssetProfileDto> {
  const normSym = symbol.trim().toUpperCase();
  const cacheKey = `${normSym}|${market}`;
  const cached = profileCache.get(cacheKey);
  if (cached) return cached;

  const { base, quote } = splitSymbol(normSym, market);
  const isCrypto = market === "spot" || market === "futures" || market === "margin";

  if (isCrypto) {
    // Load cached CMC Top-200 listings first so we look up CMC metadata by exact UCID
    const cmcListings = await fetchCmcTopListings(env);
    const cmc = cmcListings?.get(base) ?? null;

    const [cmcInfo, cmcLiq, cgSnap, supporting, venueRows] =
      await Promise.all([
        fetchCmcCoinInfo(base, env, cmc?.id),
        fetchCmcLiquidations(base, env),
        fetchCoinGeckoCoinSnapshot(base, env),
        fetchSupportingMarketData(normSym, env).catch(() => null),
        fetchExchangeTickersForCrypto(base),
      ]);
    const price =
      cmc?.price ??
      cgSnap?.price ??
      venueRows[0]?.price ??
      supporting?.derivatives?.markPrice ??
      null;
    const marketCap = cmc?.marketCap ?? cgSnap?.marketCap ?? null;
    const fdv = cmc?.fdv ?? cgSnap?.fdv ?? null;
    const volume24h = cmc?.volume24h ?? cgSnap?.volume24h ?? null;
    const circ = cmc?.circulatingSupply ?? cgSnap?.circulatingSupply ?? null;
    const maxSup = cmc?.maxSupply ?? cgSnap?.maxSupply ?? null;

    const ath = cgSnap?.ath ?? null;
    const athChangePct =
      cgSnap?.athChangePct ??
      (ath && price && ath > 0 ? Number((((price - ath) / ath) * 100).toFixed(2)) : null);

    const perpVol = venueRows
      .filter((r) => r.marketType === "perpetual")
      .reduce((s, r) => s + (r.volume24hUsd ?? 0), 0);

    const profile: AssetProfileDto = {
      symbol: normSym,
      base,
      quote,
      name: cmc?.name ?? cgSnap?.name ?? base,
      market,
      assetClass: "crypto",
      source: cmc
        ? "coinmarketcap"
        : cgSnap
          ? "coingecko"
          : "exchange_composite",
      rank: cmc?.rank ?? cgSnap?.rank ?? null,
      ucid: cmcInfo?.id ?? cmc?.id ?? null,
      logo: cmcInfo?.logo ?? cgSnap?.logo ?? null,
      price,
      change24hPct:
        cmc?.change24hPct ??
        cgSnap?.change24hPct ??
        supporting?.derivatives?.priceChange24hPercent ??
        null,
      updatedAt: new Date().toISOString(),
      spotStats: {
        marketCap,
        marketCapChange24hPct:
          cmc?.marketCapChange24hPct ?? cgSnap?.marketCapChange24hPct ?? null,
        volume24h,
        volumeChange24hPct: cmc?.volumeChange24hPct ?? null,
        volToMcapPct: computeVolToMcapPct(volume24h, marketCap),
        fdv,
        circulatingSupply: circ,
        totalSupply: cmc?.totalSupply ?? cgSnap?.totalSupply ?? null,
        maxSupply: maxSup,
        supplyPct: computeSupplyPct(circ, maxSup),
        dilutionRisk: classifyDilutionRisk(marketCap, fdv),
      },
      derivativesStats: {
        openInterestUsd: supporting?.derivatives?.openInterestUsd ?? null,
        oiChange24hPct: supporting?.derivatives?.oiChange24hPercent ?? null,
        derivativesVolume24hUsd: perpVol > 0 ? perpVol : null,
        avgFundingRatePct: supporting?.derivatives?.fundingRatePercent ?? null,
        liquidations24hTotalUsd: cmcLiq?.total24hUsd ?? null,
        liquidations24hLongUsd: cmcLiq?.long24hUsd ?? null,
        liquidations24hShortUsd: cmcLiq?.short24hUsd ?? null,
        liquidationSource: cmcLiq?.source ?? null,
      },
      pricePerformance: {
        low24h: cgSnap?.low24h ?? null,
        high24h: cgSnap?.high24h ?? null,
        ath,
        athDate: cgSnap?.athDate ?? null,
        athChangePct,
      },
      description: cmcInfo?.description ?? null,
      category: cmcInfo?.category ?? null,
      tags: cmcInfo?.tags,
      dateLaunched: cmcInfo?.dateLaunched ?? null,
      contracts: cmcInfo?.contracts,
      links: {
        // When CMC metadata is present, treat it as authoritative (do NOT fall back to stale CoinGecko whitepaper/links)
        website: cmcInfo ? cmcInfo.website : cgSnap?.website ?? null,
        whitepaper: cmcInfo ? cmcInfo.whitepaper : cgSnap?.whitepaper ?? null,
        explorers: cmcInfo ? cmcInfo.explorers : cgSnap?.explorers ?? [],
        socials: cmcInfo
          ? cmcInfo.socials
          : {
              reddit: cgSnap?.socials.reddit,
              github: cgSnap?.socials.github,
              twitter: cgSnap?.socials.twitter,
            },
      },
      markets: venueRows,
    };

    profileCache.set(cacheKey, profile, PROFILE_TTL_MS);
    return profile;
  }

  // Non-Crypto branch (Stocks, ETFs, Forex, Indices, Commodities, Bonds) via Yahoo Finance + optional Finnhub
  const yahooSym = resolveYahooSymbol(normSym, market);
  const finnhubKey = env?.FINNHUB_API_KEY?.trim();

  const [yahooData, fhProfile, fhMetric, peerRows] = await Promise.all([
    fetchYahooChartMeta(yahooSym),
    finnhubKey && (market === "stocks" || market === "etfs")
      ? fetchWithTimeout(
          `https://finnhub.io/api/v1/stock/profile2?symbol=${encodeURIComponent(base)}&token=${encodeURIComponent(finnhubKey)}`,
          {},
          4000
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null),
    finnhubKey && (market === "stocks" || market === "etfs")
      ? fetchWithTimeout(
          `https://finnhub.io/api/v1/stock/metric?symbol=${encodeURIComponent(base)}&metric=all&token=${encodeURIComponent(finnhubKey)}`,
          {},
          4000
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null),
    (async (): Promise<ExchangeMarketRowDto[]> => {
      const peers = (PEER_GROUPS[market] ?? PEER_GROUPS.stocks).filter(
        (p) => p.symbol.toUpperCase() !== normSym
      );
      const settled = await Promise.all(
        peers.slice(0, 6).map(async (peer) => {
          const ySym = resolveYahooSymbol(peer.symbol, peer.market);
          const d = await fetchYahooChartMeta(ySym);
          if (!d?.meta?.regularMarketPrice) return null;
          const prev = d.meta.previousClose ?? d.meta.chartPreviousClose ?? null;
          const chg =
            prev && prev > 0
              ? Number((((d.meta.regularMarketPrice - prev) / prev) * 100).toFixed(2))
              : null;
          return {
            exchange: d.meta.exchangeName || peer.label,
            exchangeId: "yahoo",
            pair: peer.symbol,
            market: peer.market,
            marketType:
              peer.market === "stocks" || peer.market === "etfs"
                ? ("equity" as const)
                : ("benchmark" as const),
            price: d.meta.regularMarketPrice,
            deviationFromIndexPct: null,
            depthPlus2Usd: null,
            depthMinus2Usd: null,
            volume24hUsd: d.meta.regularMarketVolume ?? null,
            volumeSharePct: null,
            liquidityScore: 900,
            change24hPct: chg,
          };
        })
      );
      return settled
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .map((row, idx) => ({ ...row, rank: idx + 1 }));
    })(),
  ]);

  const meta = yahooData?.meta;
  const fhP = fhProfile as {
    name?: string;
    logo?: string;
    weburl?: string;
    marketCapitalization?: number;
    shareOutstanding?: number;
    finnhubIndustry?: string;
    exchange?: string;
  } | null;
  const fhM = fhMetric as {
    metric?: {
      peBasicExclExtraTTM?: number;
      epsBasicExclExtraItemsTTM?: number;
      dividendYieldIndicatedAnnual?: number;
      "10DayAverageTradingVolume"?: number;
    };
  } | null;

  const price = meta?.regularMarketPrice ?? null;
  const prevClose = meta?.previousClose ?? meta?.chartPreviousClose ?? null;
  const change24hPct =
    price && prevClose && prevClose > 0
      ? Number((((price - prevClose) / prevClose) * 100).toFixed(2))
      : null;
  const marketCapUsd =
    typeof fhP?.marketCapitalization === "number"
      ? fhP.marketCapitalization * 1_000_000
      : null;
  const ath = yahooData?.ath5y ?? meta?.fiftyTwoWeekHigh ?? null;

  const profile: AssetProfileDto = {
    symbol: normSym,
    base,
    quote: meta?.currency || quote,
    name: fhP?.name || meta?.longName || meta?.shortName || normSym,
    market,
    assetClass: marketToAssetClass(market),
    source: fhP?.name ? "finnhub" : "yahoo",
    rank: null,
    ucid: null,
    logo: fhP?.logo ?? null,
    price,
    change24hPct,
    updatedAt: new Date().toISOString(),
    spotStats: {
      marketCap: marketCapUsd,
      marketCapChange24hPct: null,
      volume24h: meta?.regularMarketVolume ?? null,
      volumeChange24hPct: null,
      volToMcapPct: null,
      fdv: null,
      circulatingSupply:
        typeof fhP?.shareOutstanding === "number"
          ? fhP.shareOutstanding * 1_000_000
          : null,
      totalSupply: null,
      maxSupply: null,
      supplyPct: null,
      dilutionRisk: null,
    },
    equityStats: {
      peRatio: fhM?.metric?.peBasicExclExtraTTM ?? null,
      eps: fhM?.metric?.epsBasicExclExtraItemsTTM ?? null,
      dividendYieldPct: fhM?.metric?.dividendYieldIndicatedAnnual ?? null,
      week52High: meta?.fiftyTwoWeekHigh ?? null,
      week52Low: meta?.fiftyTwoWeekLow ?? null,
      avgVolume:
        typeof fhM?.metric?.["10DayAverageTradingVolume"] === "number"
          ? fhM.metric["10DayAverageTradingVolume"] * 1_000_000
          : null,
      sharesOutstanding:
        typeof fhP?.shareOutstanding === "number"
          ? fhP.shareOutstanding * 1_000_000
          : null,
      sector: fhP?.finnhubIndustry ?? null,
      industry: fhP?.finnhubIndustry ?? null,
      exchangeName: fhP?.exchange ?? meta?.exchangeName ?? null,
      marketState: null,
    },
    derivativesStats: {
      openInterestUsd: null,
      oiChange24hPct: null,
      derivativesVolume24hUsd: null,
      avgFundingRatePct: null,
      liquidations24hTotalUsd: null,
      liquidations24hLongUsd: null,
      liquidations24hShortUsd: null,
      liquidationSource: null,
    },
    pricePerformance: {
      low24h: meta?.regularMarketDayLow ?? null,
      high24h: meta?.regularMarketDayHigh ?? null,
      ath,
      athDate: null,
      athChangePct:
        ath && price && ath > 0
          ? Number((((price - ath) / ath) * 100).toFixed(2))
          : null,
    },
    links: {
      website: fhP?.weburl ?? null,
      whitepaper: null,
      explorers: [],
      socials: {},
    },
    markets: peerRows,
  };

  profileCache.set(cacheKey, profile, PROFILE_TTL_MS);
  return profile;
}
