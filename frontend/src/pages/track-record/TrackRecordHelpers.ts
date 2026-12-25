import type { AlertCondition, TrackRecordEntryDto } from "../../lib/api";

export const STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "wins", label: "Wins (TP)" },
  { id: "losses", label: "Losses (SL)" },
  { id: "untriggered", label: "Untriggered" },
  { id: "no_trade", label: "No Trade" },
] as const;

export function statusBadge(entry: TrackRecordEntryDto): { label: string; cls: string } {
  const s = entry.outcome?.outcome_status ?? entry.status;
  if (s === "pending_confirmation") {
    return {
      label: "AWAITING CONFIRM",
      cls: "border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-400",
    };
  }
  if (s === "untriggered") {
    return {
      label: "UNTRIGGERED",
      cls: "border-slate-500/40 bg-slate-500/15 text-slate-600 dark:text-slate-300",
    };
  }
  if (s === "hit_tp") {
    return {
      label: "HIT TP",
      cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    };
  }
  if (s === "hit_sl") {
    return {
      label: "HIT SL",
      cls: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-400",
    };
  }
  if (s === "expired") {
    return {
      label: "EXPIRED",
      cls: "border-slate-500/40 bg-slate-500/15 text-slate-600 dark:text-slate-300",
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
    cls: "border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-400",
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
  }
}

