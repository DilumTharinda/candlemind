import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import type { MarketCategory } from "../../../lib/api";
import type { SymbolDetailsData } from "../hooks/useSymbolDetailsData";
import {
  computePerformanceMetrics,
  computeSeasonalSeries,
} from "../utils/performanceMath";
import { getTimezoneOffsetLabel } from "../../../pages/chart/TradingChart/chartTransforms";
import { SeasonalsChart } from "./SeasonalsChart";

function fmtUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  if (val >= 1_000_000_000_000) return `${(val / 1_000_000_000_000).toFixed(2)} T`;
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)} B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)} M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(2)} K`;
  return val.toFixed(2);
}

function fmtPrice(val: number | null | undefined, refAbs?: number): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  const abs = refAbs !== undefined ? Math.abs(refAbs) : Math.abs(val);
  if (abs >= 1000) {
    return val.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (abs >= 1) return val.toFixed(2);
  if (abs >= 0.01) return val.toFixed(4);
  return val.toFixed(6);
}

interface SymbolDetailsPanelProps {
  symbol: string;
  symbolName?: string;
  market: MarketCategory;
  currentPrice?: number | null;
  changePct24h?: number | null;
  volume24h?: number | null;
  timezone?: string;
  data: SymbolDetailsData;
}

export function SymbolDetailsPanel({
  symbol,
  symbolName,
  market,
  currentPrice,
  changePct24h,
  volume24h,
  timezone,
  data,
}: SymbolDetailsPanelProps) {
  const [moreStats, setMoreStats] = useState(false);
  const [moreSeasonals, setMoreSeasonals] = useState(false);

  const perf = useMemo(
    () => computePerformanceMetrics(data.dailyCandles, currentPrice ?? undefined),
    [data.dailyCandles, currentPrice]
  );

  const seasonals = useMemo(
    () => computeSeasonalSeries(data.dailyCandles, moreSeasonals ? 5 : 3),
    [data.dailyCandles, moreSeasonals]
  );

  const topNews = data.news[0] ?? null;
  const deriv = data.supporting?.derivatives;
  const macro = data.supporting?.macro;
  const fg = data.supporting?.fearGreed;

  const estLiq24h = useMemo(() => {
    const clusters = data.heatmap?.clusters ?? [];
    if (clusters.length === 0) return null;
    return clusters.reduce((s, c) => s + (c.estimatedVolumeUsd || 0), 0);
  }, [data.heatmap]);

  const absChange =
    currentPrice && typeof changePct24h === "number"
      ? (currentPrice * changePct24h) / 100
      : null;
  const isPos = (changePct24h ?? 0) >= 0;

  const quoteUnit = symbol.includes("/") ? symbol.split("/")[1] : "USD";
  const tzLabel = getTimezoneOffsetLabel(timezone);

  const perfTiles: Array<{ label: string; value: number | null }> = [
    { label: "1W", value: perf.w1 },
    { label: "1M", value: perf.m1 },
    { label: "3M", value: perf.m3 },
    { label: "6M", value: perf.m6 },
    { label: "YTD", value: perf.ytd },
    { label: "1Y", value: perf.y1 },
  ];

  const statRows: Array<{ label: string; value: string; show?: boolean }> = [
    { label: "Volume (last bar)", value: fmtUsd(volume24h) },
    {
      label: "Open interest",
      value: fmtUsd(deriv?.openInterestUsd),
    },
    {
      label: "Est. liquidation pool",
      value: fmtUsd(estLiq24h),
    },
    {
      label: "Funding rate",
      value:
        deriv?.fundingRatePercent !== null &&
        deriv?.fundingRatePercent !== undefined
          ? `${deriv.fundingRatePercent.toFixed(4)}%`
          : "—",
    },
    {
      label: "Long / Short ratio",
      value:
        deriv?.longShortAccountRatio !== null &&
        deriv?.longShortAccountRatio !== undefined
          ? deriv.longShortAccountRatio.toFixed(2)
          : "—",
    },
    {
      label: "Market Cap (Total)",
      value: fmtUsd(macro?.totalMarketCapUsd),
    },
    {
      label: "BTC Dominance",
      value:
        macro?.btcDominance !== null && macro?.btcDominance !== undefined
          ? `${macro.btcDominance.toFixed(2)}%`
          : "—",
      show: moreStats,
    },
    {
      label: "Fear & Greed",
      value: fg ? `${fg.value} (${fg.classification})` : "—",
      show: moreStats,
    },
    {
      label: "Spread %",
      value: data.supporting?.orderBook
        ? `${data.supporting.orderBook.spreadPercent.toFixed(4)}%`
        : "—",
      show: moreStats,
    },
  ];

  return (
    <div className="flex-1 space-y-4 overflow-y-auto bg-surface p-3 text-xs">
      {/* Instrument Header */}
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-base font-black text-amber-400 ring-1 ring-amber-500/40">
              {symbol.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-ink">{symbol}</div>
              <div className="truncate text-[11px] text-ink-muted">
                {symbolName || `${symbol} · ${market.toUpperCase()}`}
              </div>
            </div>
          </div>
          <Link
            to="/news"
            title="View full market news"
            className="rounded-md px-1.5 py-1 text-[11px] text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            ↗
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="rounded bg-surface-muted px-1.5 py-0.5 font-semibold uppercase text-ink-secondary">
            {market}
          </span>
          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Open
          </span>
        </div>

        <div>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono text-2xl font-bold tracking-tight text-ink">
              {fmtPrice(currentPrice)}
            </span>
            <span className="text-[10px] font-semibold text-ink-muted">
              {quoteUnit}
            </span>
            {typeof changePct24h === "number" && (
              <span
                className={`font-mono text-xs font-semibold ${
                  isPos ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {absChange !== null
                  ? `${isPos ? "+" : ""}${fmtPrice(absChange, currentPrice ?? undefined)} `
                  : ""}
                ({isPos ? "+" : ""}
                {changePct24h.toFixed(2)}%)
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[10px] text-ink-muted">
            As of today at{" "}
            {new Date().toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            })}{" "}
            {tzLabel}
          </div>
        </div>
      </div>

      {/* Key facts (Latest News Card) */}
      {topNews && (
        <div className="rounded-xl border border-violet-500/30 bg-gradient-to-br from-violet-600/15 via-surface-muted/30 to-surface p-3">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-violet-400">
            <span>✦</span>
            <span>Key facts</span>
          </div>
          <p className="line-clamp-3 text-[11px] leading-relaxed text-ink-secondary">
            {topNews.summary || topNews.title}
          </p>
          <a
            href={topNews.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-ink-muted hover:text-ink"
          >
            Keep reading ›
          </a>
        </div>
      )}

      {/* Key stats */}
      <div className="space-y-2">
        <div className="text-xs font-bold text-ink">Key stats</div>
        <div className="rounded-xl border border-subtle bg-surface-muted/20 p-2.5">
          <div className="divide-y divide-subtle/40">
            {statRows
              .filter((r) => r.show !== false)
              .map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-2 py-1.5 text-[11px]"
                >
                  <span className="text-ink-muted">{row.label}</span>
                  <span className="font-mono font-semibold text-ink">
                    {row.value}
                  </span>
                </div>
              ))}
          </div>
          <button
            type="button"
            onClick={() => setMoreStats((v) => !v)}
            className="mx-auto mt-1.5 block rounded-full border border-subtle bg-surface px-3 py-0.5 text-[10px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink"
          >
            {moreStats ? "Less info" : "More info"}
          </button>
        </div>
      </div>

      {/* Performance */}
      <div className="space-y-2">
        <div className="text-xs font-bold text-ink">Performance</div>
        <div className="grid grid-cols-3 gap-1.5">
          {perfTiles.map((tile) => {
            const v = tile.value;
            const positive = v !== null && v >= 0;
            return (
              <div
                key={tile.label}
                className={`rounded-lg border px-2 py-2 text-center ${
                  v === null
                    ? "border-subtle bg-surface-muted/30"
                    : positive
                      ? "border-emerald-500/25 bg-emerald-500/12"
                      : "border-rose-500/25 bg-rose-500/12"
                }`}
              >
                <div
                  className={`font-mono text-[11px] font-bold ${
                    v === null
                      ? "text-ink-muted"
                      : positive
                        ? "text-emerald-400"
                        : "text-rose-400"
                  }`}
                >
                  {v === null ? "—" : `${positive ? "+" : ""}${v.toFixed(2)}%`}
                </div>
                <div className="mt-0.5 text-[9px] font-semibold text-ink-muted">
                  {tile.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Seasonals */}
      <div className="space-y-2 pb-4">
        <div className="flex items-center justify-between">
          <div className="text-xs font-bold text-ink">Seasonals</div>
          {data.loading && (
            <span className="text-[10px] text-ink-muted">Loading...</span>
          )}
        </div>
        <SeasonalsChart series={seasonals} expanded={moreSeasonals} />
        <button
          type="button"
          onClick={() => setMoreSeasonals((v) => !v)}
          className="mx-auto block rounded-full border border-subtle bg-surface px-3 py-0.5 text-[10px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink"
        >
          {moreSeasonals ? "Show 3 years" : "More seasonals"}
        </button>
      </div>
    </div>
  );
}
