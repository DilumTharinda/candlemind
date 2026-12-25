import { Suspense, lazy, memo, useCallback, useEffect, useState } from "react";

import type { OhlcvCandle } from "./indicators";

const LiquidationHeatmapCanvas = lazy(() =>
  import("../LiquidationHeatmapCanvas").then((m) => ({
    default: m.LiquidationHeatmapCanvas,
  }))
);
import {
  type CommunityOpinionDto,
  type LiquidationHeatmapDto,
  type MarketCategory,
  type SupportingMarketDataDto,
  fetchCommunityOpinion,
  fetchLiquidationHeatmap,
  fetchSupportingMarketData,
} from "../../lib/api";

type DockTab = "heatmap" | "intel";

interface ChartMarketIntelDockProps {
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  candles: OhlcvCandle[];
  subscribeVisibleRange?: (
    listener: (range: { from: number; to: number } | null) => void
  ) => () => void;
}

function fmtUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  if (val >= 1_000_000_000_000) return `$${(val / 1_000_000_000_000).toFixed(2)}T`;
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

export const ChartMarketIntelDock = memo(function ChartMarketIntelDock({
  symbol,
  market,
  timeframe,
  candles,
  subscribeVisibleRange,
}: ChartMarketIntelDockProps) {
  const [activeTab, setActiveTab] = useState<DockTab>("heatmap");
  const [expanded, setExpanded] = useState(true);
  const [loading, setLoading] = useState(false);
  const [heatmap, setHeatmap] = useState<LiquidationHeatmapDto | null>(null);
  const [supporting, setSupporting] = useState<SupportingMarketDataDto | null>(
    null
  );
  const [opinion, setOpinion] = useState<CommunityOpinionDto | null>(null);

  const loadData = useCallback(() => {
    setLoading(true);
    Promise.allSettled([
      fetchLiquidationHeatmap(symbol),
      fetchSupportingMarketData(symbol),
      fetchCommunityOpinion(symbol),
    ])
      .then(([heatR, supR, opR]) => {
        if (heatR.status === "fulfilled") setHeatmap(heatR.value);
        if (supR.status === "fulfilled") setSupporting(supR.value);
        if (opR.status === "fulfilled") setOpinion(opR.value);
      })
      .finally(() => setLoading(false));
  }, [symbol]);

  useEffect(() => {
    if (!expanded) return;
    loadData();
  }, [expanded, loadData]);

  const macro = supporting?.macro;

  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-subtle bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
      {/* Chart-Matched Pane Header Bar (same compact language as RSI / MACD panes) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle bg-surface px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveTab("heatmap");
              if (!expanded) setExpanded(true);
            }}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider transition ${
              expanded && activeTab === "heatmap"
                ? "bg-brand/15 text-brand-text ring-1 ring-brand/40"
                : "text-ink-muted hover:bg-surface-muted hover:text-ink"
            }`}
          >
            Liquidation Heat Map
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("intel");
              if (!expanded) setExpanded(true);
            }}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider transition ${
              expanded && activeTab === "intel"
                ? "bg-brand/15 text-brand-text ring-1 ring-brand/40"
                : "text-ink-muted hover:bg-surface-muted hover:text-ink"
            }`}
          >
            Market Intel &amp; On-Chain
          </button>

          <span className="hidden items-center gap-1.5 rounded bg-surface-muted/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-secondary sm:inline-flex">
            <span>{symbol}</span>
            <span className="text-ink-muted">·</span>
            <span>{timeframe}</span>
            <span className="text-ink-muted">·</span>
            <span className="uppercase text-brand-text">{market}</span>
          </span>
        </div>

        <div className="flex items-center gap-1">
          {expanded && (
            <button
              type="button"
              disabled={loading}
              onClick={loadData}
              title="Refresh market intelligence"
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-ink-muted transition hover:bg-surface-muted hover:text-ink disabled:opacity-50"
            >
              <span className={loading ? "animate-spin" : ""}>↻</span>
              <span className="hidden sm:inline">Refresh</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? "Collapse panel" : "Expand panel"}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-ink-muted transition hover:bg-surface-muted hover:text-ink"
          >
            <svg
              className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
            <span className="hidden sm:inline">
              {expanded ? "Hide" : "Show"}
            </span>
          </button>
        </div>
      </div>

      {/* Slim Scanning Progress Bar while fetching */}
      {expanded && loading && (
        <div className="screener-scan-bar h-0.5 w-full" />
      )}

      {/* Pane Body */}
      {expanded && (
        <div className="p-3">
          {activeTab === "heatmap" ? (
            <Suspense
              fallback={
                <div className="screener-shimmer h-52 w-full rounded-xl" />
              }
            >
              <LiquidationHeatmapCanvas
                symbol={symbol}
                market={market}
                timeframe={timeframe}
                candles={candles}
                subscribeVisibleRange={subscribeVisibleRange}
                heatmap={heatmap}
              />
            </Suspense>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {/* 1. Order Book Imbalance */}
              <div className="rounded-xl border border-subtle bg-surface-muted/25 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                    Order Book Imbalance ({symbol})
                  </h3>
                  <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                    {supporting?.orderBook?.exchange ?? "—"}
                  </span>
                </div>
                {supporting?.orderBook ? (
                  <div className="space-y-3 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-semibold text-emerald-500">
                        Bids: {supporting.orderBook.bidRatioPercent}% (
                        {fmtUsd(supporting.orderBook.bidVolumeUsd)})
                      </span>
                      <span className="font-semibold text-rose-500">
                        Asks:{" "}
                        {(100 - supporting.orderBook.bidRatioPercent).toFixed(1)}
                        % ({fmtUsd(supporting.orderBook.askVolumeUsd)})
                      </span>
                    </div>
                    <div className="flex h-2.5 overflow-hidden rounded-full bg-rose-500/70">
                      <div
                        style={{
                          width: `${supporting.orderBook.bidRatioPercent}%`,
                        }}
                        className="h-full bg-emerald-500 transition-all duration-500"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-0.5 font-mono text-[11px]">
                      <div className="rounded-lg border border-subtle/70 bg-surface p-2.5">
                        <div className="font-sans text-[10px] text-ink-muted">
                          Top Bid Wall
                        </div>
                        <div className="mt-0.5 font-bold text-emerald-500">
                          $
                          {supporting.orderBook.topBidWall?.price.toLocaleString() ??
                            "—"}{" "}
                          <span className="text-[10px] font-medium text-ink-muted">
                            ({fmtUsd(supporting.orderBook.topBidWall?.sizeUsd)})
                          </span>
                        </div>
                      </div>
                      <div className="rounded-lg border border-subtle/70 bg-surface p-2.5">
                        <div className="font-sans text-[10px] text-ink-muted">
                          Top Ask Wall
                        </div>
                        <div className="mt-0.5 font-bold text-rose-500">
                          $
                          {supporting.orderBook.topAskWall?.price.toLocaleString() ??
                            "—"}{" "}
                          <span className="text-[10px] font-medium text-ink-muted">
                            ({fmtUsd(supporting.orderBook.topAskWall?.sizeUsd)})
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : loading ? (
                  <div className="space-y-2">
                    <div className="screener-shimmer h-3 w-full rounded" />
                    <div className="screener-shimmer h-10 w-full rounded-lg" />
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted">
                    Order book snapshot unavailable for this market.
                  </p>
                )}
              </div>

              {/* 2. Derivatives — Funding & Open Interest */}
              <div className="rounded-xl border border-subtle bg-surface-muted/25 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                    Derivatives · Funding &amp; Open Interest
                  </h3>
                  <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                    {supporting?.derivatives?.exchange ?? "Perp"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg border border-subtle/70 bg-surface p-3">
                    <div className="text-[10px] font-semibold uppercase text-ink-muted">
                      Funding Rate (8h)
                    </div>
                    <div className="mt-1 font-mono text-base font-bold text-ink">
                      {supporting?.derivatives?.fundingRatePercent !== null &&
                      supporting?.derivatives?.fundingRatePercent !== undefined
                        ? `${supporting.derivatives.fundingRatePercent >= 0 ? "+" : ""}${supporting.derivatives.fundingRatePercent}%`
                        : "—"}
                    </div>
                    <div className="mt-0.5 text-[11px] capitalize text-ink-muted">
                      {(supporting?.derivatives?.fundingBias ?? "neutral").replace(
                        "_",
                        " "
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg border border-subtle/70 bg-surface p-3">
                    <div className="text-[10px] font-semibold uppercase text-ink-muted">
                      Open Interest
                    </div>
                    <div className="mt-1 font-mono text-base font-bold text-ink">
                      {fmtUsd(supporting?.derivatives?.openInterestUsd)}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                      Mark: $
                      {supporting?.derivatives?.markPrice?.toLocaleString() ??
                        "—"}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Bitcoin On-Chain Activity */}
              <div className="rounded-xl border border-subtle bg-surface-muted/25 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                    Bitcoin On-Chain Activity
                  </h3>
                  <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                    {macro?.onChainBtc.source ?? "Mempool"}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg border border-subtle/70 bg-surface p-2.5">
                    <div className="text-[10px] text-ink-muted">Block Height</div>
                    <div className="mt-1 font-mono font-bold text-ink">
                      {macro?.onChainBtc.blockHeight?.toLocaleString() ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-subtle/70 bg-surface p-2.5">
                    <div className="text-[10px] text-ink-muted">Mempool Txs</div>
                    <div className="mt-1 font-mono font-bold text-ink">
                      {macro?.onChainBtc.mempoolTxCount?.toLocaleString() ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-subtle/70 bg-surface p-2.5">
                    <div className="text-[10px] text-ink-muted">Fastest Fee</div>
                    <div className="mt-1 font-mono font-bold text-brand-text">
                      {macro?.onChainBtc.fastestFeeSatVb !== null &&
                      macro?.onChainBtc.fastestFeeSatVb !== undefined
                        ? `${macro.onChainBtc.fastestFeeSatVb} sat/vB`
                        : "—"}
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. Community Opinion */}
              <div className="rounded-xl border border-subtle bg-surface-muted/25 p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                    Community Opinion ({symbol})
                  </h3>
                  {opinion && (
                    <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-bold uppercase text-brand-text">
                      {opinion.overallMood}
                    </span>
                  )}
                </div>
                {opinion ? (
                  <div className="space-y-2.5 text-xs">
                    <p className="text-ink-secondary">{opinion.summary}</p>
                    <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-muted">
                      <div
                        style={{ width: `${opinion.bullishPercent}%` }}
                        className="bg-emerald-500 transition-all duration-500"
                      />
                      <div
                        style={{ width: `${opinion.neutralPercent}%` }}
                        className="bg-amber-400 transition-all duration-500"
                      />
                      <div
                        style={{ width: `${opinion.bearishPercent}%` }}
                        className="bg-rose-500 transition-all duration-500"
                      />
                    </div>
                    <div className="flex justify-between font-mono text-[11px] font-semibold">
                      <span className="text-emerald-500">
                        Bullish {opinion.bullishPercent}%
                      </span>
                      <span className="text-amber-500">
                        Neutral {opinion.neutralPercent}%
                      </span>
                      <span className="text-rose-500">
                        Bearish {opinion.bearishPercent}%
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 pt-1">
                    <div className="screener-scan-bar h-1 w-full rounded-full" />
                    <div className="screener-shimmer h-3 w-3/4 rounded" />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
