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

/**
 * Subscribe to live exchange kline updates via Binance Spot or Futures WebSocket (NFR-1).
 * For non-crypto markets (stocks, indices, forex, commodities, ETFs, bonds),
 * returns a no-op cleanup since ChartPage refreshes via REST.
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

  const streamSymbol = symbol.replace("/", "").toLowerCase();
  const baseWs =
    market === "futures"
      ? "wss://fstream.binance.com/ws"
      : "wss://stream.binance.com:9443/ws";
  const url = `${baseWs}/${streamSymbol}@kline_${timeframe}`;

  let ws: WebSocket | null = null;
  let closedByUser = false;
  let reconnectTimer: number | null = null;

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
