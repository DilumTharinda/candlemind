import { useMemo, useState } from "react";

import type { AssetProfileDto, MarketCategory } from "../../lib/api";

function fmtUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

function fmtPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  const abs = Math.abs(val);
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

export function ExchangeMarketsTable({
  profile,
  onSelectMarket,
}: {
  profile: AssetProfileDto;
  onSelectMarket?: (
    symbol: string,
    market: MarketCategory,
    exchange?: string
  ) => void;
}) {
  const isCrypto = profile.assetClass === "crypto";
  const [typeFilter, setTypeFilter] = useState<"all" | "spot" | "perpetual">(
    "all"
  );
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return profile.markets.filter((row) => {
      if (isCrypto && typeFilter !== "all" && row.marketType !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.exchange.toLowerCase().includes(q) ||
        row.pair.toLowerCase().includes(q)
      );
    });
  }, [profile.markets, isCrypto, typeFilter, query]);

  const visible = filtered;

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-subtle bg-surface xl:absolute xl:inset-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold text-ink">
            {isCrypto
              ? `${profile.name} Markets`
              : `${profile.name} Peers & Benchmarks`}
          </h3>
          <p className="text-[10px] text-ink-muted">
            {isCrypto
              ? "Live multi-exchange prices & spread vs median composite — click any row to open chart"
              : "Live related equities & benchmarks — click any row to open chart"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCrypto && (
            <div className="inline-flex rounded-lg border border-subtle bg-surface-muted/50 p-0.5 text-[11px] font-semibold">
              {(["all", "spot", "perpetual"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setTypeFilter(tab)}
                  className={`rounded-md px-2.5 py-1 capitalize transition ${
                    typeFilter === tab
                      ? "bg-surface text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {tab === "perpetual" ? "Perp" : tab}
                </button>
              ))}
            </div>
          )}

          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isCrypto ? "Filter exchange..." : "Filter symbol..."}
            className="h-7 w-36 rounded-lg border border-subtle bg-surface-muted/60 px-2.5 text-[11px] text-ink focus:border-brand focus:outline-none"
          />
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden max-h-[560px] min-h-0 flex-1 overflow-auto md:block xl:max-h-none">
        <table className="w-full min-w-[640px] border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-b border-subtle/80 bg-surface-muted/35 text-left text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              <th className="w-10 px-3 py-2.5">#</th>
              <th className="px-3 py-2.5">{isCrypto ? "Exchange" : "Venue / Asset"}</th>
              <th className="px-3 py-2.5">Pair</th>
              <th className="px-3 py-2.5 text-right">Price</th>
              <th className="px-3 py-2.5 text-right">
                {isCrypto ? "Spread vs Index" : "24h Chg"}
              </th>
              <th className="px-3 py-2.5 text-right">Volume (24h)</th>
              {isCrypto && (
                <>
                  <th className="px-3 py-2.5 text-right">Volume %</th>
                  <th className="px-3 py-2.5 text-right">Liquidity</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-subtle/40">
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={isCrypto ? 8 : 6}
                  className="px-4 py-8 text-center text-xs text-ink-muted"
                >
                  No matching markets found.
                </td>
              </tr>
            ) : (
              visible.map((row) => {
                const spreadAbs = Math.abs(row.deviationFromIndexPct ?? 0);
                const isWideSpread = isCrypto && spreadAbs > 0.15;
                return (
                  <tr
                    key={`${row.exchange}-${row.pair}-${row.marketType}`}
                    onClick={() =>
                      onSelectMarket?.(
                        row.pair,
                        row.market as MarketCategory,
                        row.exchangeId !== "yahoo" ? row.exchangeId : undefined
                      )
                    }
                    className="cursor-pointer transition hover:bg-surface-muted/45"
                  >
                    <td className="px-3 py-2.5 font-mono text-[11px] text-ink-muted">
                      {row.rank}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-ink">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand/15 text-[10px] font-black text-brand-text">
                          {row.exchange.slice(0, 1)}
                        </span>
                        <span className="truncate">{row.exchange}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="font-mono font-semibold text-sky-400">
                        {row.pair}
                      </span>
                      {isCrypto && (
                        <span className="ml-1.5 rounded bg-surface-muted px-1 py-px text-[9px] font-bold uppercase text-ink-muted">
                          {row.marketType === "perpetual" ? "PERP" : "SPOT"}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-ink">
                      ${fmtPrice(row.price)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[11px]">
                      {isCrypto ? (
                        row.deviationFromIndexPct !== null ? (
                          <span
                            className={`rounded px-1.5 py-0.5 font-semibold ${
                              isWideSpread
                                ? "bg-amber-500/15 text-amber-400"
                                : "text-ink-secondary"
                            }`}
                          >
                            {row.deviationFromIndexPct >= 0 ? "+" : ""}
                            {row.deviationFromIndexPct.toFixed(3)}%
                          </span>
                        ) : (
                          "—"
                        )
                      ) : typeof row.change24hPct === "number" ? (
                        <span
                          className={`font-semibold ${
                            row.change24hPct >= 0
                              ? "text-emerald-400"
                              : "text-rose-400"
                          }`}
                        >
                          {row.change24hPct >= 0 ? "+" : ""}
                          {row.change24hPct.toFixed(2)}%
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-400">
                      {isCrypto
                        ? fmtUsd(row.volume24hUsd)
                        : row.volume24hUsd
                          ? row.volume24hUsd.toLocaleString()
                          : "—"}
                    </td>
                    {isCrypto && (
                      <>
                        <td className="px-3 py-2.5 text-right font-mono text-ink-secondary">
                          {row.volumeSharePct !== null
                            ? `${row.volumeSharePct.toFixed(2)}%`
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span className="inline-flex items-center gap-1.5 rounded bg-surface-muted/70 px-2 py-0.5 font-mono text-[10px] font-bold text-ink">
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                            />
                            {row.liquidityScore ?? "—"}
                          </span>
                        </td>
                      </>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Cards */}
      <div className="divide-y divide-subtle/40 md:hidden">
        {visible.length === 0 ? (
          <div className="p-6 text-center text-xs text-ink-muted">
            No matching markets found.
          </div>
        ) : (
          visible.map((row) => (
            <button
              key={`m-${row.exchange}-${row.pair}-${row.marketType}`}
              type="button"
              onClick={() =>
                onSelectMarket?.(
                  row.pair,
                  row.market as MarketCategory,
                  row.exchangeId !== "yahoo" ? row.exchangeId : undefined
                )
              }
              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-surface-muted/40"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-ink">
                    {row.exchange}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-sky-400">
                    {row.pair}
                  </span>
                </div>
                <div className="mt-0.5 text-[10px] text-ink-muted">
                  Vol:{" "}
                  {isCrypto
                    ? fmtUsd(row.volume24hUsd)
                    : row.volume24hUsd?.toLocaleString() ?? "—"}
                  {isCrypto && row.volumeSharePct !== null
                    ? ` (${row.volumeSharePct}%)`
                    : ""}
                </div>
              </div>
              <div className="shrink-0 text-right font-mono">
                <div className="text-xs font-bold text-ink">
                  ${fmtPrice(row.price)}
                </div>
                <div
                  className={`text-[10px] font-semibold ${
                    isCrypto
                      ? Math.abs(row.deviationFromIndexPct ?? 0) > 0.15
                        ? "text-amber-400"
                        : "text-ink-muted"
                      : (row.change24hPct ?? 0) >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                  }`}
                >
                  {isCrypto
                    ? row.deviationFromIndexPct !== null
                      ? `${row.deviationFromIndexPct >= 0 ? "+" : ""}${row.deviationFromIndexPct.toFixed(3)}%`
                      : "—"
                    : typeof row.change24hPct === "number"
                      ? `${row.change24hPct >= 0 ? "+" : ""}${row.change24hPct.toFixed(2)}%`
                      : "—"}
                </div>
              </div>
            </button>
          ))
        )}
      </div>

      {/* Footer */}
      {filtered.length > 0 && (
        <div className="mt-auto flex shrink-0 items-center justify-between border-t border-subtle px-4 py-2 text-[10px] text-ink-muted">
          <span>
            {filtered.length === profile.markets.length
              ? `Showing all ${filtered.length} markets`
              : `Showing ${filtered.length} of ${profile.markets.length} markets`}
          </span>
        </div>
      )}
    </div>
  );
}
