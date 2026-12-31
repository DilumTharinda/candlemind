import type { AssetProfileDto, MarketCategory } from "../../lib/api";
import { AssetStatsSidebar } from "./AssetStatsSidebar";
import { ExchangeMarketsTable } from "./ExchangeMarketsTable";

export function AssetMarketsTab({
  profile,
  loading,
  livePrice,
  onSelectMarket,
}: {
  profile: AssetProfileDto | null;
  loading: boolean;
  livePrice?: number | null;
  onSelectMarket?: (
    symbol: string,
    market: MarketCategory,
    exchange?: string
  ) => void;
}) {
  if (loading && !profile) {
    return (
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[330px_1fr]">
        <div className="space-y-3 rounded-xl border border-subtle bg-surface p-4">
          <div className="screener-shimmer h-8 w-44 rounded" />
          <div className="screener-shimmer h-7 w-32 rounded" />
          <div className="screener-shimmer h-40 w-full rounded-xl" />
          <div className="screener-shimmer h-20 w-full rounded-lg" />
        </div>
        <div className="space-y-2 rounded-xl border border-subtle bg-surface p-4">
          <div className="screener-shimmer h-6 w-52 rounded" />
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="screener-shimmer h-9 w-full rounded" />
          ))}
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="rounded-xl border border-subtle bg-surface-muted/20 p-6 text-center text-xs text-ink-muted">
        Asset profile and exchange markets are temporarily unavailable.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[330px_1fr] xl:items-stretch">
      <AssetStatsSidebar profile={profile} livePrice={livePrice} />
      <div className="relative min-w-0 xl:min-h-0">
        <ExchangeMarketsTable profile={profile} onSelectMarket={onSelectMarket} />
      </div>
    </div>
  );
}
