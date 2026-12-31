/* eslint-disable react-refresh/only-export-components */
import type {
  DashboardSectionKey,
  MarketCategory,
  NewsRetentionDays,
} from "../../../lib/api";

export type SettingsSectionId =
  | "security"
  | "ai"
  | "risk"
  | "alerts"
  | "chart"
  | "dashboard"
  | "data";

export const SETTINGS_SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "security",
    label: "Account & Security",
    shortLabel: "Security",
    description: "Profile, password & multi-factor auth",
  },
  {
    id: "ai",
    label: "AI & Analysis",
    shortLabel: "AI Engine",
    description: "Gemini model, market, exchange & timeframe",
  },
  {
    id: "risk",
    label: "Risk Management",
    shortLabel: "Risk",
    description: "Equity, risk %, daily loss cap & min R:R",
  },
  {
    id: "alerts",
    label: "Alerts & Notifications",
    shortLabel: "Alerts",
    description: "In-app & email alerts, proximity & test mail",
  },
  {
    id: "chart",
    label: "Chart & Appearance",
    shortLabel: "Appearance",
    description: "Theme, seasonal effects, timezone & overlays",
  },
  {
    id: "dashboard",
    label: "Dashboard Layout",
    shortLabel: "Dashboard",
    description: "Visible widgets, live chart & news slider",
  },
  {
    id: "data",
    label: "Storage & Data",
    shortLabel: "Storage",
    description: "News & candle retention, cleanup & cache",
  },
];

export const TIMEZONE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "auto", label: "Auto-detect (Browser Local Time)" },
  { value: "UTC", label: "UTC (Coordinated Universal)" },
  { value: "America/New_York", label: "America/New_York (EST/EDT)" },
  { value: "Europe/London", label: "Europe/London (GMT/BST)" },
  { value: "Asia/Colombo", label: "Asia/Colombo (IST / UTC+5:30)" },
  { value: "Asia/Singapore", label: "Asia/Singapore (SGT / UTC+8)" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo (JST / UTC+9)" },
];

export const NEWS_RETENTION_CHOICES: Array<{
  days: NewsRetentionDays;
  label: string;
  hint: string;
}> = [
  { days: 7, label: "7 Days", hint: "Lean DB · Fastest queries" },
  { days: 14, label: "14 Days", hint: "Balanced · Recommended" },
  { days: 30, label: "30 Days", hint: "Extended macro history" },
];

export const CANDLE_RETENTION_CHOICES: Array<{ days: number; label: string }> = [
  { days: 7, label: "7 Days" },
  { days: 14, label: "14 Days" },
  { days: 30, label: "30 Days" },
  { days: 90, label: "90 Days" },
  { days: 0, label: "Never" },
];

export const MARKET_DEFAULTS: Array<{ value: MarketCategory; label: string }> = [
  { value: "spot", label: "Crypto Spot" },
  { value: "futures", label: "Crypto Futures" },
  { value: "stocks", label: "Stocks" },
  { value: "indices", label: "Indices" },
  { value: "etfs", label: "ETFs" },
  { value: "forex", label: "Forex" },
  { value: "commodities", label: "Commodities" },
];

export const EXCHANGE_DEFAULTS = [
  { value: "auto", label: "Auto (USD Index)" },
  { value: "usd_index", label: "USD Index" },
  { value: "binance", label: "Binance" },
  { value: "okx", label: "OKX" },
  { value: "bybit", label: "Bybit" },
  { value: "coinbase", label: "Coinbase" },
  { value: "kucoin", label: "KuCoin" },
  { value: "gateio", label: "Gate.io" },
  { value: "mexc", label: "MEXC" },
  { value: "kraken", label: "Kraken" },
] as const;

export const TIMEFRAME_DEFAULTS = ["5m", "15m", "1h", "4h", "1d", "1w", "1M", "3M", "6M", "12M"] as const;
export const RR_DEFAULTS = [1.5, 2.0, 2.5, 3.0] as const;
export const PROXIMITY_DEFAULTS = [0.5, 1.0, 1.5, 2.0] as const;

export const DASHBOARD_SECTION_LABELS: Record<
  DashboardSectionKey,
  { title: string; subtitle: string }
> = {
  kpi_cards: {
    title: "Top KPI Summary Cards",
    subtitle: "AI Predictions, 30D Hit Rate, Security & Linked Exchanges",
  },
  predictions_watchlist: {
    title: "Recent AI Predictions & Watchlist",
    subtitle: "Latest AI trade setups alongside your starred Watchlist",
  },
  top_coins: {
    title: "Top Coins (Live Chart + List)",
    subtitle: "Full-width live crypto line chart & top coin selector",
  },
  top_shares: {
    title: "Top Shares (Live Chart + List)",
    subtitle: "Full-width live equities line chart & top share selector",
  },
  news_section: {
    title: "Latest News Carousel & Recent News",
    subtitle: "Auto-swapping news image banner + recent headlines below",
  },
  oil_commodities: {
    title: "Oil & Commodities (Live Chart + List)",
    subtitle: "Full-width WTI/Brent Oil, Natural Gas, Gold & Silver chart",
  },
  forex_indices: {
    title: "Forex & Indices (Live Chart + List)",
    subtitle: "Full-width S&P 500, NASDAQ, DXY, EUR/USD & GBP/USD chart",
  },
};

export function SectionIcon({ id }: { id: SettingsSectionId }) {
  switch (id) {
    case "data":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <ellipse cx="12" cy="5" rx="9" ry="3" />
          <path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5" />
          <path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3" />
        </svg>
      );
    case "dashboard":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <rect width="7" height="9" x="3" y="3" rx="1" />
          <rect width="7" height="5" x="14" y="3" rx="1" />
          <rect width="7" height="9" x="14" y="12" rx="1" />
          <rect width="7" height="5" x="3" y="16" rx="1" />
        </svg>
      );
    case "ai":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
        </svg>
      );
    case "risk":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "chart":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M3 3v18h18" />
          <path d="m19 9-5 5-4-4-3 3" />
        </svg>
      );
    case "alerts":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
      );
    case "security":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      );
  }
}

export function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-muted/25 px-3 py-3 sm:gap-4 sm:px-4 sm:py-3.5">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{title}</p>
        <p className="mt-0.5 text-xs text-ink-secondary">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
          checked ? "bg-brand" : "bg-surface-muted ring-1 ring-subtle"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}

