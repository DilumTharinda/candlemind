import type { PredictionDto } from "../../../lib/api";

export const QUICK_PROMPTS = [
  "What are the best coins to trade today?",
  "Analyze market fundamentals, macro & sentiment",
  "Compare BTC, ETH, and SOL technical setups",
  "What invalidates the active chart setup?",
];

export function fmtPctDelta(entry: number, target: number | null): string | null {
  if (!Number.isFinite(entry) || entry <= 0 || target === null || !Number.isFinite(target)) {
    return null;
  }
  const pct = ((target - entry) / entry) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
}

export function directionBadge(dir: PredictionDto["direction"]): {
  label: string;
  cls: string;
  accentBar: string;
} {
  if (dir === "long") {
    return {
      label: "LONG SETUP",
      cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40",
      accentBar: "border-l-emerald-500",
    };
  }
  if (dir === "short") {
    return {
      label: "SHORT SETUP",
      cls: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/40",
      accentBar: "border-l-rose-500",
    };
  }
  return {
    label: "NO TRADE",
    cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/40",
    accentBar: "border-l-amber-500",
  };
}

/* ───────────────────────── Standard Crisp SVG Icons ───────────────────────── */


export const PANEL_WIDTH_STORAGE_KEY = "candlemind_ai_panel_width";
export const MIN_PANEL_WIDTH = 380;
export const MAX_PANEL_WIDTH = 680;

export function readPanelWidth(): number {
  try {
    const n = Number(localStorage.getItem(PANEL_WIDTH_STORAGE_KEY));
    if (Number.isFinite(n) && n >= MIN_PANEL_WIDTH && n <= MAX_PANEL_WIDTH) {
      return n;
    }
  } catch {
    // ignore
  }
  return 400;
}

