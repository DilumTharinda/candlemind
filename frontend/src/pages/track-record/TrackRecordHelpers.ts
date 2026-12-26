import type { AlertCondition, TrackRecordEntryDto } from "../../lib/api";

export const STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "pending_confirmation", label: "Awaiting" },
  { id: "wins", label: "TP Hit" },
  { id: "losses", label: "SL Hit" },
  { id: "untriggered", label: "Invalidated" },
  { id: "expired", label: "Expired" },
  { id: "manually_closed", label: "Closed" },
] as const;

export const SOURCE_FILTERS = [
  { id: "all", label: "All Sources" },
  { id: "ai", label: "AI Mode" },
  { id: "drawing", label: "Drawing Mode" },
] as const;

export const TRADE_FILTERS = [
  { id: "all", label: "All Analyses" },
  { id: "real_open", label: "Open Real Trades" },
  { id: "real_closed", label: "Closed Real Trades" },
  { id: "real_all", label: "All Real Money" },
] as const;

export const MISTAKE_TAGS = [
  "Disciplined Plan",
  "Chased Entry",
  "FOMO",
  "Moved Stop-Loss",
  "Early Exit",
  "Over-Leveraged",
  "News Event",
  "Revenge Trade",
] as const;

export function statusBadge(entry: TrackRecordEntryDto): {
  label: string;
  cls: string;
} {
  const s = entry.outcome?.outcome_status ?? entry.status;
  if (s === "pending_confirmation") {
    return {
      label: "AWAITING CONFIRM",
      cls: "border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-400",
    };
  }
  if (s === "untriggered") {
    const text = `${entry.no_trade_reason ?? ""} ${entry.headline ?? ""}`.toLowerCase();
    const isMissed = text.includes("missed move") || text.includes("tp1 was already");
    return {
      label: isMissed ? "MISSED MOVE" : "INVALIDATED",
      cls: isMissed
        ? "border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-300"
        : "border-orange-500/40 bg-orange-500/15 text-orange-600 dark:text-orange-300",
    };
  }
  if (s === "hit_tp") {
    const top = entry.outcome?.highest_target_hit ?? 0;
    return {
      label: top >= 2 ? "TP2 HIT" : "TP1 HIT",
      cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    };
  }
  if (s === "hit_sl") {
    return {
      label: "SL HIT",
      cls: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-400",
    };
  }
  if (s === "expired") {
    return {
      label: "EXPIRED",
      cls: "border-slate-500/40 bg-slate-500/15 text-slate-600 dark:text-slate-300",
    };
  }
  if (s === "manually_closed") {
    return {
      label: "MANUALLY CLOSED",
      cls: "border-indigo-500/40 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300",
    };
  }
  if (entry.direction === "no_trade" || s === "skipped_low_rr") {
    return {
      label: "NO TRADE",
      cls: "border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400",
    };
  }
  return {
    label: "ACTIVE",
    cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  };
}

export function conditionLabel(cond: AlertCondition): string {
  switch (cond) {
    case "price_near_sl":
      return "Near Stop-Loss";
    case "price_near_target":
      return "Near Target";
    case "price_above":
      return "Price Above";
    case "price_below":
      return "Price Below";
    case "event:entry_confirmed":
      return "Entry Confirmed";
    case "event:tp1_hit":
      return "TP1 Hit";
    case "event:tp2_hit":
      return "TP2 Hit";
    case "event:sl_hit":
      return "Stop-Loss Hit";
    case "event:invalidated":
      return "Invalidated";
    case "event:expired":
      return "Expired";
    case "event:stagnation_warning":
      return "Stagnation Alert";
    default:
      return String(cond).replace(/^event:/, "").replace(/_/g, " ");
  }
}

export function fmtUsd(value: number, signed = false): string {
  if (!Number.isFinite(value)) return "$0.00";
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (value < 0) return `-$${formatted}`;
  if (signed && value > 0) return `+$${formatted}`;
  return `$${formatted}`;
}

export function fmtPct(value: number, signed = false): string {
  if (!Number.isFinite(value)) return "0.00%";
  const sign = signed && value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function computeUnrealizedPnl(
  entry: TrackRecordEntryDto,
  livePrice?: number | null
): { pnlUsd: number; pnlPct: number } | null {
  const j = entry.trade_journal;
  if (
    !j ||
    !j.entered_real_money ||
    j.trade_state !== "open" ||
    !livePrice ||
    !Number.isFinite(livePrice) ||
    livePrice <= 0
  ) {
    return null;
  }
  const entryPx = j.actual_entry_price ?? entry.entry_price;
  if (!entryPx || entryPx <= 0 || !j.invested_amount_usd) return null;
  const rawPct =
    entry.direction === "short"
      ? ((entryPx - livePrice) / entryPx) * 100
      : ((livePrice - entryPx) / entryPx) * 100;
  const pnlPct = rawPct * (j.leverage || 1);
  const pnlUsd = j.invested_amount_usd * (pnlPct / 100);
  return {
    pnlUsd: Number(pnlUsd.toFixed(2)),
    pnlPct: Number(pnlPct.toFixed(2)),
  };
}

export function exportTrackRecordCsv(entries: TrackRecordEntryDto[]): void {
  const headers = [
    "ID",
    "Date",
    "Symbol",
    "Market",
    "Timeframe",
    "Source",
    "Direction",
    "Status",
    "TrackingEnabled",
    "EntryPrice",
    "StopLoss",
    "TP1",
    "TP2",
    "RealMoney",
    "TradeState",
    "InvestedUSD",
    "Leverage",
    "ActualEntry",
    "ActualExit",
    "RealizedPnL_USD",
    "RealizedPnL_Pct",
    "RealizedR",
    "MistakeTag",
    "Notes",
  ];

  const escapeCsv = (val: unknown): string => {
    const s = val === null || val === undefined ? "" : String(val);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = entries.map((e) => {
    const j = e.trade_journal;
    const tp1 = e.targets.find((t) => t.target_index === 1)?.price ?? "";
    const tp2 = e.targets.find((t) => t.target_index === 2)?.price ?? "";
    return [
      e.id,
      e.created_at,
      e.symbol,
      e.market,
      e.timeframe,
      e.source_mode ?? "ai",
      e.direction,
      e.outcome?.outcome_status ?? e.status,
      e.tracking_enabled !== false ? "true" : "false",
      e.entry_price,
      e.stop_loss ?? "",
      tp1,
      tp2,
      j?.entered_real_money ? "true" : "false",
      j?.trade_state ?? "not_entered",
      j?.invested_amount_usd ?? 0,
      j?.leverage ?? 1,
      j?.actual_entry_price ?? "",
      j?.actual_exit_price ?? "",
      j?.realized_pnl_usd ?? "",
      j?.realized_pnl_pct ?? "",
      e.outcome?.realized_r ?? "",
      j?.mistake_tag ?? "",
      j?.notes ?? "",
    ]
      .map(escapeCsv)
      .join(",");
  });

  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute(
    "download",
    `candlemind-track-record-${new Date().toISOString().slice(0, 10)}.csv`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
