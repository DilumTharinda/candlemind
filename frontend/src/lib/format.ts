/**
 * Shared price, symbol-route, and watchlist-key formatting helpers.
 * Single source of truth across Dashboard, Chart, Screener, Track Record, and Overlays.
 */

export function fmtPrice(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1000) {
    return n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (abs >= 1) return n.toFixed(2);
  if (abs >= 0.01) return n.toFixed(4);
  if (abs === 0) return "0.00";
  return n.toFixed(6);
}

export function symbolToRouteParam(symbol: string): string {
  return encodeURIComponent(symbol.replace(/\//g, "-"));
}

export function buildScopedWatchlistKey(
  symbol: string,
  market: string,
  exchange?: string
): string {
  const symUpper = symbol.trim().toUpperCase();
  const mktUpper = market.trim().toUpperCase();
  const isCrypto =
    mktUpper === "SPOT" || mktUpper === "FUTURES" || mktUpper === "MARGIN";
  const exUpper =
    isCrypto && exchange
      ? exchange.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "")
      : "";
  return exUpper ? `${symUpper}:${mktUpper}:${exUpper}` : `${symUpper}:${mktUpper}`;
}
