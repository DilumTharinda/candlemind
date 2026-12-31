import { useEffect, useState } from "react";

import type { AssetProfileDto } from "../../lib/api";

function fmtUsdCompact(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000_000) return `$${(val / 1_000_000_000_000).toFixed(2)}T`;
  if (abs >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(2)}`;
}

function fmtSupply(val: number | null | undefined, symbol: string): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B ${symbol}`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M ${symbol}`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K ${symbol}`;
  return `${val.toLocaleString()} ${symbol}`;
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

function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function AssetStatsSidebar({
  profile,
  livePrice,
}: {
  profile: AssetProfileDto;
  livePrice?: number | null;
}) {
  const isCrypto = profile.assetClass === "crypto";
  const [mode, setMode] = useState<"spot" | "derivatives">(
    profile.market === "futures" ? "derivatives" : "spot"
  );
  const price =
    typeof livePrice === "number" && Number.isFinite(livePrice) && livePrice > 0
      ? livePrice
      : profile.price;

  const [baseAmount, setBaseAmount] = useState("1");
  const [quoteAmount, setQuoteAmount] = useState(() =>
    price ? String(Number(price.toFixed(price >= 1 ? 2 : 6))) : ""
  );
  const [copiedUcid, setCopiedUcid] = useState(false);
  const [copiedContract, setCopiedContract] = useState<string | null>(null);
  const [explorersOpen, setExplorersOpen] = useState(false);
  const [socialsMoreOpen, setSocialsMoreOpen] = useState(false);
  const [contractsOpen, setContractsOpen] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);

  useEffect(() => {
    if (!price) return;
    const b = Number(baseAmount);
    if (Number.isFinite(b)) {
      setQuoteAmount(String(Number((b * price).toFixed(price >= 1 ? 2 : 6))));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [price, profile.symbol]);

  const handleBaseChange = (val: string) => {
    setBaseAmount(val);
    const n = Number(val);
    if (!val || !Number.isFinite(n) || !price) {
      setQuoteAmount("");
      return;
    }
    setQuoteAmount(String(Number((n * price).toFixed(price >= 1 ? 2 : 6))));
  };

  const handleQuoteChange = (val: string) => {
    setQuoteAmount(val);
    const n = Number(val);
    if (!val || !Number.isFinite(n) || !price || price <= 0) {
      setBaseAmount("");
      return;
    }
    setBaseAmount(String(Number((n / price).toFixed(6))));
  };

  const isPos24h = (profile.change24hPct ?? 0) >= 0;
  const spot = profile.spotStats;
  const deriv = profile.derivativesStats;
  const eq = profile.equityStats;
  const perf = profile.pricePerformance;

  const liqLong = deriv.liquidations24hLongUsd ?? 0;
  const liqShort = deriv.liquidations24hShortUsd ?? 0;
  const liqSum = liqLong + liqShort;
  const longPct = liqSum > 0 ? Math.round((liqLong / liqSum) * 100) : 50;

  const rangeLow = perf.low24h ?? eq?.week52Low ?? null;
  const rangeHigh = perf.high24h ?? eq?.week52High ?? null;
  const rangePos =
    rangeLow !== null &&
    rangeHigh !== null &&
    rangeHigh > rangeLow &&
    price !== null
      ? Math.max(0, Math.min(100, ((price - rangeLow) / (rangeHigh - rangeLow)) * 100))
      : null;

  return (
    <div className="space-y-4 rounded-xl border border-subtle bg-surface p-4 text-xs">
      {/* Header: Logo, Name, Ticker, Rank, Source */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {profile.logo ? (
            <img
              src={profile.logo}
              alt={profile.base}
              className="h-8 w-8 shrink-0 rounded-full border border-subtle bg-surface-muted object-cover"
            />
          ) : (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/20 text-sm font-black text-amber-400">
              {profile.base.slice(0, 1)}
            </span>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-bold text-ink">
                {profile.name}
              </span>
              <span className="text-[11px] font-semibold text-ink-muted">
                {profile.base}
              </span>
              {profile.rank && (
                <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-bold text-ink-secondary">
                  #{profile.rank}
                </span>
              )}
            </div>
            <span className="mt-0.5 inline-block text-[10px] uppercase tracking-wider text-ink-muted">
              {profile.source.replace(/_/g, " ")}
            </span>
          </div>
        </div>
      </div>

      {/* Price */}
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-mono text-2xl font-extrabold tracking-tight text-ink">
          ${fmtPrice(price)}
        </span>
        {typeof profile.change24hPct === "number" && (
          <span
            className={`font-mono text-xs font-bold ${
              isPos24h ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {isPos24h ? "▲" : "▼"} {Math.abs(profile.change24hPct).toFixed(2)}% (24h)
          </span>
        )}
      </div>

      {/* Crypto Spot | Derivatives Card */}
      {isCrypto ? (
        <div className="overflow-hidden rounded-xl border border-subtle bg-surface-muted/25">
          <div className="grid grid-cols-2 border-b border-subtle bg-surface-muted/40 p-1">
            <button
              type="button"
              onClick={() => setMode("spot")}
              className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                mode === "spot"
                  ? "bg-surface text-ink shadow-sm ring-1 ring-subtle"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Spot
            </button>
            <button
              type="button"
              onClick={() => setMode("derivatives")}
              className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                mode === "derivatives"
                  ? "bg-surface text-ink shadow-sm ring-1 ring-subtle"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Derivatives
            </button>
          </div>

          {mode === "spot" ? (
            <div className="divide-y divide-subtle/40 px-3 py-1">
              <StatRow
                label="Market cap"
                value={fmtUsdCompact(spot.marketCap)}
                pct={spot.marketCapChange24hPct}
              />
              <StatRow
                label="Volume (24h)"
                value={fmtUsdCompact(spot.volume24h)}
                pct={spot.volumeChange24hPct}
              />
              <StatRow
                label="Vol/Mkt Cap (24h)"
                value={spot.volToMcapPct !== null ? `${spot.volToMcapPct}%` : "—"}
              />
              <StatRow
                label="FDV"
                value={fmtUsdCompact(spot.fdv)}
                badge={
                  spot.dilutionRisk === "high"
                    ? { text: "High Dilution", tone: "rose" }
                    : spot.dilutionRisk === "moderate"
                      ? { text: "Moderate", tone: "amber" }
                      : spot.dilutionRisk === "low"
                        ? { text: "Healthy Float", tone: "emerald" }
                        : undefined
                }
              />
              <div className="py-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-ink-muted">Circulating supply</span>
                  <span className="font-mono font-semibold text-ink">
                    {fmtSupply(spot.circulatingSupply, profile.base)}
                  </span>
                </div>
                {spot.supplyPct !== null && (
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className="h-full rounded-full bg-brand"
                        style={{ width: `${spot.supplyPct}%` }}
                      />
                    </div>
                    <span className="font-mono text-[9px] text-ink-muted">
                      {spot.supplyPct}%
                    </span>
                  </div>
                )}
              </div>
              <StatRow
                label="Total supply"
                value={fmtSupply(spot.totalSupply, profile.base)}
              />
              <StatRow
                label="Max. supply"
                value={
                  spot.maxSupply
                    ? fmtSupply(spot.maxSupply, profile.base)
                    : "∞"
                }
              />
            </div>
          ) : (
            <div className="divide-y divide-subtle/40 px-3 py-1">
              <StatRow
                label="Open Interest"
                value={fmtUsdCompact(deriv.openInterestUsd)}
                pct={deriv.oiChange24hPct}
              />
              <StatRow
                label="Volume (24h)"
                value={fmtUsdCompact(deriv.derivativesVolume24hUsd)}
              />
              <StatRow
                label="Avg. Funding Rate"
                value={
                  deriv.avgFundingRatePct !== null
                    ? `${deriv.avgFundingRatePct.toFixed(4)}%`
                    : "—"
                }
                valueClass={
                  deriv.avgFundingRatePct === null
                    ? "text-ink-muted"
                    : deriv.avgFundingRatePct >= 0
                      ? "text-emerald-400"
                      : "text-rose-400"
                }
              />
              <div className="py-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-ink-muted">
                    Liquidations (24h)
                    {deriv.liquidationSource === "coinmarketcap" && (
                      <span className="ml-1 rounded bg-brand/15 px-1 py-px text-[8px] font-bold text-brand-text">
                        CMC
                      </span>
                    )}
                  </span>
                  <span className="font-mono font-bold text-ink">
                    {fmtUsdCompact(deriv.liquidations24hTotalUsd)}
                  </span>
                </div>
                {liqSum > 0 && (
                  <>
                    <div className="mt-1 flex justify-end gap-1 font-mono text-[10px] font-semibold">
                      <span className="text-emerald-400">
                        {fmtUsdCompact(liqLong)}
                      </span>
                      <span className="text-ink-muted">/</span>
                      <span className="text-rose-400">
                        {fmtUsdCompact(liqShort)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-rose-500/70">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${longPct}%` }}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Non-Crypto Stats Card (Stocks / ETFs / Forex / Indices / Commodities) */
        <div className="divide-y divide-subtle/40 rounded-xl border border-subtle bg-surface-muted/25 px-3 py-1">
          {spot.marketCap !== null && (
            <StatRow label="Market cap" value={fmtUsdCompact(spot.marketCap)} />
          )}
          <StatRow
            label="Volume (24h)"
            value={
              spot.volume24h !== null
                ? spot.volume24h.toLocaleString()
                : "—"
            }
          />
          {eq?.avgVolume !== null && eq?.avgVolume !== undefined && (
            <StatRow label="Avg Volume" value={fmtUsdCompact(eq.avgVolume).replace("$", "")} />
          )}
          {eq?.peRatio !== null && eq?.peRatio !== undefined && (
            <StatRow label="P/E Ratio" value={eq.peRatio.toFixed(2)} />
          )}
          {eq?.eps !== null && eq?.eps !== undefined && (
            <StatRow label="EPS (TTM)" value={`$${eq.eps.toFixed(2)}`} />
          )}
          {eq?.dividendYieldPct !== null && eq?.dividendYieldPct !== undefined && (
            <StatRow
              label="Dividend Yield"
              value={`${eq.dividendYieldPct.toFixed(2)}%`}
            />
          )}
          {eq?.sector && <StatRow label="Sector" value={eq.sector} />}
          {eq?.exchangeName && (
            <StatRow label="Exchange" value={eq.exchangeName} />
          )}
        </div>
      )}

      {/* Links, Contracts & UCID */}
      {(profile.links.website ||
        profile.links.whitepaper ||
        profile.links.explorers.length > 0 ||
        profile.links.socials.twitter ||
        profile.links.socials.reddit ||
        profile.links.socials.github ||
        profile.links.socials.telegram ||
        (profile.links.socials.chat?.length ?? 0) > 0 ||
        profile.links.socials.messageBoard ||
        (profile.contracts?.length ?? 0) > 0 ||
        profile.ucid) && (
        <div className="space-y-2 border-t border-subtle/70 pt-3 text-[11px]">
          {(profile.links.website || profile.links.whitepaper) && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-muted">Website</span>
              <div className="flex flex-wrap justify-end gap-1.5">
                {profile.links.website && (
                  <a
                    href={profile.links.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md border border-subtle bg-surface-muted/60 px-2 py-0.5 text-[10px] font-semibold text-ink hover:border-brand/50"
                  >
                    {hostLabel(profile.links.website)}
                  </a>
                )}
                {profile.links.whitepaper && (
                  <a
                    href={profile.links.whitepaper}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md border border-subtle bg-surface-muted/60 px-2 py-0.5 text-[10px] font-semibold text-ink hover:border-brand/50"
                  >
                    Whitepaper
                  </a>
                )}
              </div>
            </div>
          )}

          {(profile.links.socials.twitter ||
            profile.links.socials.reddit ||
            profile.links.socials.github ||
            profile.links.socials.telegram ||
            (profile.links.socials.chat?.length ?? 0) > 0 ||
            profile.links.socials.messageBoard) && (() => {
            const extraChatLinks = (profile.links.socials.chat ?? []).filter(
              (url) => url !== profile.links.socials.telegram
            );
            const hasMoreSocials =
              extraChatLinks.length > 0 || Boolean(profile.links.socials.messageBoard);
            return (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">Socials</span>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {profile.links.socials.twitter && (
                      <a
                        href={profile.links.socials.twitter}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-subtle bg-surface-muted/60 px-2 py-0.5 text-[10px] font-semibold text-ink hover:border-brand/50"
                      >
                        X
                      </a>
                    )}
                    {profile.links.socials.reddit && (
                      <a
                        href={profile.links.socials.reddit}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-subtle bg-surface-muted/60 px-2 py-0.5 text-[10px] font-semibold text-ink hover:border-brand/50"
                      >
                        Reddit
                      </a>
                    )}
                    {profile.links.socials.github && (
                      <a
                        href={profile.links.socials.github}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-subtle bg-surface-muted/60 px-2 py-0.5 text-[10px] font-semibold text-ink hover:border-brand/50"
                      >
                        GitHub
                      </a>
                    )}
                    {profile.links.socials.telegram && (
                      <a
                        href={profile.links.socials.telegram}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-subtle bg-surface-muted/60 px-2 py-0.5 text-[10px] font-semibold text-ink hover:border-brand/50"
                      >
                        Telegram
                      </a>
                    )}
                    {hasMoreSocials && (
                      <button
                        type="button"
                        onClick={() => setSocialsMoreOpen((v) => !v)}
                        aria-expanded={socialsMoreOpen}
                        title="More community links"
                        className="rounded-md border border-subtle bg-surface-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink"
                      >
                        {socialsMoreOpen ? "▴" : "▾"}
                      </button>
                    )}
                  </div>
                </div>
                {hasMoreSocials && socialsMoreOpen && (
                  <div className="flex flex-wrap justify-end gap-1.5 pt-0.5">
                    {extraChatLinks.map((url) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-subtle bg-surface-muted/40 px-2 py-0.5 text-[10px] text-ink-secondary hover:border-brand/50 hover:text-ink"
                      >
                        {hostLabel(url)}
                      </a>
                    ))}
                    {profile.links.socials.messageBoard && (
                      <a
                        href={profile.links.socials.messageBoard}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-subtle bg-surface-muted/40 px-2 py-0.5 text-[10px] text-ink-secondary hover:border-brand/50 hover:text-ink"
                      >
                        Blog / Forum
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {profile.links.explorers.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">Explorers</span>
                <div className="flex min-w-0 items-center gap-1">
                  <a
                    href={profile.links.explorers[0]}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate rounded-md border border-subtle bg-surface-muted/60 px-2 py-0.5 text-[10px] font-semibold text-ink hover:border-brand/50"
                  >
                    {hostLabel(profile.links.explorers[0])}
                  </a>
                  {profile.links.explorers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setExplorersOpen((v) => !v)}
                      aria-expanded={explorersOpen}
                      title="Show all explorers"
                      className="shrink-0 rounded-md border border-subtle bg-surface-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink"
                    >
                      {explorersOpen ? "▴" : "▾"}
                    </button>
                  )}
                </div>
              </div>
              {profile.links.explorers.length > 1 && explorersOpen && (
                <div className="flex flex-wrap justify-end gap-1.5 pt-0.5">
                  {profile.links.explorers.slice(1).map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-md border border-subtle bg-surface-muted/40 px-2 py-0.5 text-[10px] text-ink-secondary hover:border-brand/50 hover:text-ink"
                    >
                      {hostLabel(url)}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          {profile.contracts && profile.contracts.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">Contracts</span>
                <div className="flex min-w-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const addr = profile.contracts![0].address;
                      void navigator.clipboard?.writeText(addr);
                      setCopiedContract(addr);
                      window.setTimeout(() => setCopiedContract(null), 1500);
                    }}
                    title={`Copy ${profile.contracts[0].platform}: ${profile.contracts[0].address}`}
                    className="truncate rounded-md border border-subtle bg-surface-muted/60 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink hover:border-brand/50"
                  >
                    {copiedContract === profile.contracts[0].address
                      ? "Copied ✓"
                      : `${profile.contracts[0].platform} ${profile.contracts[0].address.slice(0, 6)}…${profile.contracts[0].address.slice(-4)} ⧉`}
                  </button>
                  {profile.contracts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setContractsOpen((v) => !v)}
                      aria-expanded={contractsOpen}
                      title="Show all contract addresses"
                      className="shrink-0 rounded-md border border-subtle bg-surface-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink"
                    >
                      {contractsOpen ? "▴" : "▾"}
                    </button>
                  )}
                </div>
              </div>
              {profile.contracts.length > 1 && contractsOpen && (
                <div className="flex flex-col items-end gap-1 pt-0.5">
                  {profile.contracts.slice(1).map((c) => (
                    <button
                      key={`${c.platform}-${c.address}`}
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(c.address);
                        setCopiedContract(c.address);
                        window.setTimeout(() => setCopiedContract(null), 1500);
                      }}
                      title={`Copy ${c.platform}: ${c.address}`}
                      className="rounded-md border border-subtle bg-surface-muted/40 px-2 py-0.5 font-mono text-[10px] text-ink-secondary hover:border-brand/50 hover:text-ink"
                    >
                      {copiedContract === c.address
                        ? "Copied ✓"
                        : `${c.platform} ${c.address.slice(0, 6)}…${c.address.slice(-4)} ⧉`}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {profile.ucid && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-muted">UCID</span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(String(profile.ucid));
                  setCopiedUcid(true);
                  window.setTimeout(() => setCopiedUcid(false), 1500);
                }}
                className="rounded-md border border-subtle bg-surface-muted/60 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink hover:border-brand/50"
              >
                {copiedUcid ? "Copied ✓" : `${profile.ucid} ⧉`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Live Two-Way Converter */}
      <div className="space-y-1.5 border-t border-subtle/70 pt-3">
        <div className="text-[11px] font-bold text-ink">
          {profile.base} to {profile.quote} converter
        </div>
        <div className="overflow-hidden rounded-lg border border-subtle bg-surface-muted/35">
          <div className="flex items-center justify-between border-b border-subtle/70 px-3 py-1.5">
            <span className="text-[11px] font-semibold text-ink-secondary">
              {profile.base}
            </span>
            <input
              type="number"
              step="any"
              value={baseAmount}
              onChange={(e) => handleBaseChange(e.target.value)}
              className="w-28 bg-transparent text-right font-mono text-xs font-bold text-ink focus:outline-none"
            />
          </div>
          <div className="flex items-center justify-between px-3 py-1.5">
            <span className="text-[11px] font-semibold text-ink-secondary">
              {profile.quote}
            </span>
            <input
              type="number"
              step="any"
              value={quoteAmount}
              onChange={(e) => handleQuoteChange(e.target.value)}
              className="w-28 bg-transparent text-right font-mono text-xs font-bold text-ink focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Price Performance Range & ATH */}
      {(rangePos !== null || perf.ath !== null) && (
        <div className="space-y-2 border-t border-subtle/70 pt-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-ink">Price performance</span>
            <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
              {perf.low24h !== null ? "24h" : "52W"}
            </span>
          </div>
          {rangePos !== null && rangeLow !== null && rangeHigh !== null && (
            <div className="space-y-1">
              <div className="flex justify-between font-mono text-[10px]">
                <span className="text-ink-muted">
                  Low <strong className="text-ink">${fmtPrice(rangeLow)}</strong>
                </span>
                <span className="text-ink-muted">
                  High <strong className="text-ink">${fmtPrice(rangeHigh)}</strong>
                </span>
              </div>
              <div className="relative h-1.5 rounded-full bg-surface-muted">
                <div
                  className="absolute top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand"
                  style={{ left: `${rangePos}%` }}
                />
              </div>
            </div>
          )}
          {perf.ath !== null && (
            <div className="flex items-center justify-between pt-1 text-[11px]">
              <div>
                <div className="text-ink-muted">
                  {isCrypto ? "All-time high" : "5Y High"}
                </div>
                {perf.athDate && (
                  <div className="text-[10px] text-ink-muted">
                    {new Date(perf.athDate).toLocaleDateString(undefined, {
                      month: "short",
                      day: "2-digit",
                      year: "numeric",
                    })}
                  </div>
                )}
              </div>
              <div className="text-right font-mono">
                <div className="font-bold text-ink">${fmtPrice(perf.ath)}</div>
                {perf.athChangePct !== null && (
                  <div className="text-[10px] font-semibold text-rose-400">
                    {perf.athChangePct.toFixed(2)}%
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* CMC Category, Tags & Collapsible About Description */}
      {(profile.category ||
        (profile.tags && profile.tags.length > 0) ||
        profile.description) && (
        <div className="space-y-2 border-t border-subtle/70 pt-3 text-[11px]">
          {(profile.category || (profile.tags && profile.tags.length > 0)) && (
            <div className="flex flex-wrap gap-1">
              {profile.category && (
                <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-brand-text">
                  {profile.category}
                </span>
              )}
              {profile.tags?.map((tag) => (
                <span
                  key={tag}
                  className="rounded border border-subtle bg-surface-muted/50 px-1.5 py-0.5 text-[9px] font-medium text-ink-secondary"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
          {profile.description && (
            <div>
              <button
                type="button"
                onClick={() => setAboutExpanded((v) => !v)}
                aria-expanded={aboutExpanded}
                className="flex w-full items-center justify-between text-left text-[11px] font-bold text-ink hover:text-brand-text"
              >
                <span>About {profile.name}</span>
                <span className="text-[10px] text-ink-muted">
                  {aboutExpanded ? "▴" : "▾"}
                </span>
              </button>
              {aboutExpanded && (
                <p className="mt-1.5 leading-relaxed text-[10.5px] text-ink-secondary">
                  {profile.description}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatRow({
  label,
  value,
  pct,
  valueClass = "text-ink",
  badge,
}: {
  label: string;
  value: string;
  pct?: number | null;
  valueClass?: string;
  badge?: { text: string; tone: "emerald" | "amber" | "rose" };
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-2 text-[11px]">
      <span className="text-ink-muted">{label}</span>
      <div className="flex items-center gap-1.5 font-mono">
        {badge && (
          <span
            className={`rounded px-1.5 py-px font-sans text-[9px] font-bold ${
              badge.tone === "rose"
                ? "bg-rose-500/15 text-rose-400"
                : badge.tone === "amber"
                  ? "bg-amber-500/15 text-amber-400"
                  : "bg-emerald-500/15 text-emerald-400"
            }`}
          >
            {badge.text}
          </span>
        )}
        <span className={`font-semibold ${valueClass}`}>{value}</span>
        {typeof pct === "number" && Number.isFinite(pct) && (
          <span
            className={`text-[10px] font-semibold ${
              pct >= 0 ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {pct >= 0 ? "▲" : "▼"}
            {Math.abs(pct).toFixed(2)}%
          </span>
        )}
      </div>
    </div>
  );
}
