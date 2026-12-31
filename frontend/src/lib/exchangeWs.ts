import type { MarketCategory } from "./api";

export interface LiveCandleTick {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isFinal: boolean;
}

export type WsConnectionStatus = "connecting" | "connected" | "disconnected";

function isUsdCryptoSymbol(symbol: string): boolean {
  const clean = symbol.trim().toUpperCase();
  if (clean.endsWith("USDT") || clean.endsWith("USDC")) return false;
  return clean.endsWith("/USD") || clean.endsWith("-USD") || (clean.endsWith("USD") && clean.length > 3 && !clean.includes("/"));
}

function tfToSeconds(tf: string): number {
  switch (tf) {
    case "1m": return 60;
    case "3m": return 180;
    case "5m": return 300;
    case "15m": return 900;
    case "30m": return 1800;
    case "1h": return 3600;
    case "2h": return 7200;
    case "4h": return 14400;
    case "6h": return 21600;
    case "8h": return 28800;
    case "12h": return 43200;
    case "1d": return 86400;
    case "3d": return 259200;
    case "1w": return 604800;
    case "1M": return 2592000;
    case "3M": return 7776000;
    case "6M": return 15552000;
    case "12M": return 31536000;
    default: return 3600;
  }
}

function getCandleBucketTime(tsSec: number, tf: string): number {
  const months =
    tf === "1M" ? 1 : tf === "3M" ? 3 : tf === "6M" ? 6 : tf === "12M" ? 12 : 0;
  if (months > 0) {
    const d = new Date(tsSec * 1000);
    const bucketMonth = Math.floor(d.getUTCMonth() / months) * months;
    return Math.floor(Date.UTC(d.getUTCFullYear(), bucketMonth, 1) / 1000);
  }
  const bucketSec = tfToSeconds(tf);
  return Math.floor(tsSec / bucketSec) * bucketSec;
}

const COINBASE_USD_BASES = new Set([
  "BTC",
  "ETH",
  "SOL",
  "XRP",
  "ADA",
  "DOGE",
  "AVAX",
  "LINK",
  "LTC",
  "DOT",
  "SUI",
  "ARB",
  "OP",
  "ATOM",
  "NEAR",
  "UNI",
  "AAVE",
  "BCH",
  "SHIB",
  "PEPE",
  "APT",
  "FIL",
  "HBAR",
  "XLM",
  "INJ",
  "SEI",
  "TIA",
  "RENDER",
  "FET",
  "ONDO",
]);

function extractBase(symbol: string): string {
  const clean = symbol.trim().toUpperCase().split(":")[0];
  if (clean.includes("/")) return clean.split("/")[0];
  if (clean.includes("-")) return clean.split("-")[0];
  for (const s of ["USDT", "USDC", "USD"]) {
    if (clean.endsWith(s) && clean.length > s.length) {
      return clean.slice(0, -s.length);
    }
  }
  return clean;
}

/**
 * Subscribe to live exchange kline/ticker updates:
 * - For Coinbase-supported XXX/USD pairs: Coinbase Exchange Public WS
 * - For other XXX/USD pairs (e.g. BNB/USD, TRX/USD, TON/USD): OKX Public WS (fast 1-2s live ticks!)
 * - For USDT pairs: Binance Spot or Futures WebSocket
 * - For non-crypto markets (stocks, indices, forex, commodities, ETFs, bonds): no-op (ChartPage refreshes via REST).
 */
export function subscribeToLiveCandles(
  symbol: string,
  timeframe: string,
  market: MarketCategory,
  onTick: (tick: LiveCandleTick) => void,
  onStatus?: (status: WsConnectionStatus) => void
): () => void {
  if (market !== "spot" && market !== "futures" && market !== "margin") {
    onStatus?.("connected");
    return () => {};
  }

  let ws: WebSocket | null = null;
  let closedByUser = false;
  let reconnectTimer: number | null = null;

  if (isUsdCryptoSymbol(symbol)) {
    const base = extractBase(symbol);
    let currentBucket = 0;
    let open = 0;
    let high = 0;
    let low = 0;
    let lastVol = 0;

    const emitPrice = (price: number, tsSec: number, size: number) => {
      if (!Number.isFinite(price) || price <= 0) return;
      const bucket = getCandleBucketTime(tsSec, timeframe);
      if (bucket !== currentBucket) {
        currentBucket = bucket;
        open = price;
        high = price;
        low = price;
        lastVol = size;
      } else {
        if (price > high) high = price;
        if (price < low) low = price;
        lastVol += size;
      }
      onTick({
        time: currentBucket,
        open,
        high,
        low,
        close: price,
        volume: lastVol,
        isFinal: false,
      });
    };

    if (COINBASE_USD_BASES.has(base)) {
      const productId = `${base}-USD`;
      const connectCoinbase = () => {
        if (closedByUser) return;
        onStatus?.("connecting");
        try {
          ws = new WebSocket("wss://ws-feed.exchange.coinbase.com");
        } catch {
          onStatus?.("disconnected");
          return;
        }
        ws.onopen = () => {
          if (closedByUser || !ws) return;
          onStatus?.("connected");
          ws.send(
            JSON.stringify({
              type: "subscribe",
              product_ids: [productId],
              channels: ["ticker"],
            })
          );
        };
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as {
              type?: string;
              price?: string;
              last_size?: string;
              time?: string;
            };
            if (msg.type !== "ticker" || !msg.price) return;
            const tsSec = msg.time
              ? Math.floor(new Date(msg.time).getTime() / 1000)
              : Math.floor(Date.now() / 1000);
            emitPrice(Number(msg.price), tsSec, Number(msg.last_size ?? 0) || 0);
          } catch {
            // Ignore malformed ticks
          }
        };
        ws.onerror = () => onStatus?.("disconnected");
        ws.onclose = () => {
          if (closedByUser) return;
          onStatus?.("disconnected");
          reconnectTimer = window.setTimeout(connectCoinbase, 3000);
        };
      };
      connectCoinbase();
    } else {
      // OKX public real-time WS for BNB/USD, TRX/USD, TON/USD, etc. (where Coinbase has no USD pair)
      const instId = `${base}-USDT`;
      const connectOkx = () => {
        if (closedByUser) return;
        onStatus?.("connecting");
        try {
          ws = new WebSocket("wss://ws.okx.com:8443/ws/v5/public");
        } catch {
          onStatus?.("disconnected");
          return;
        }
        ws.onopen = () => {
          if (closedByUser || !ws) return;
          onStatus?.("connected");
          ws.send(
            JSON.stringify({
              op: "subscribe",
              args: [{ channel: "tickers", instId }],
            })
          );
        };
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as {
              data?: Array<{ last?: string; lastSz?: string; ts?: string }>;
            };
            const row = msg.data?.[0];
            if (!row?.last) return;
            const tsSec = row.ts
              ? Math.floor(Number(row.ts) / 1000)
              : Math.floor(Date.now() / 1000);
            emitPrice(Number(row.last), tsSec, Number(row.lastSz ?? 0) || 0);
          } catch {
            // Ignore malformed ticks
          }
        };
        ws.onerror = () => onStatus?.("disconnected");
        ws.onclose = () => {
          if (closedByUser) return;
          onStatus?.("disconnected");
          reconnectTimer = window.setTimeout(connectOkx, 3000);
        };
      };
      connectOkx();
    }

    return () => {
      closedByUser = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
    };
  }

  const streamSymbol = symbol.replace("/", "").toLowerCase();
  const baseWs =
    market === "futures"
      ? "wss://fstream.binance.com/ws"
      : "wss://stream.binance.com:9443/ws";
  const url = `${baseWs}/${streamSymbol}@kline_${timeframe}`;

  function connect() {
    if (closedByUser) return;
    onStatus?.("connecting");

    try {
      ws = new WebSocket(url);
    } catch {
      onStatus?.("disconnected");
      return;
    }

    ws.onopen = () => {
      if (!closedByUser) onStatus?.("connected");
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          k?: {
            t: number;
            o: string;
            h: string;
            l: string;
            c: string;
            v: string;
            x: boolean;
          };
        };
        if (!msg.k) return;
        onTick({
          time: Math.floor(msg.k.t / 1000),
          open: Number(msg.k.o),
          high: Number(msg.k.h),
          low: Number(msg.k.l),
          close: Number(msg.k.c),
          volume: Number(msg.k.v),
          isFinal: Boolean(msg.k.x),
        });
      } catch {
        // Ignore malformed ticks
      }
    };

    ws.onerror = () => {
      onStatus?.("disconnected");
    };

    ws.onclose = () => {
      if (closedByUser) return;
      onStatus?.("disconnected");
      reconnectTimer = window.setTimeout(connect, 3000);
    };
  }

  connect();

  return () => {
    closedByUser = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    if (ws && ws.readyState <= WebSocket.OPEN) {
      ws.close();
    }
  };
}
