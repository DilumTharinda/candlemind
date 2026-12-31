export type RightDockTab = "watchlist" | "alerts" | "objects" | null;

export type WatchlistFlagColor =
  | "none"
  | "red"
  | "amber"
  | "green"
  | "blue"
  | "purple";

export interface WatchlistSectionConfig {
  id: string;
  title: string;
  symbols: string[];
  collapsed?: boolean;
}

export interface PerformanceMetrics {
  w1: number | null;
  m1: number | null;
  m3: number | null;
  m6: number | null;
  ytd: number | null;
  y1: number | null;
}

export interface SeasonalPoint {
  dayOfYear: number;
  pct: number;
  dateLabel: string;
}

export interface SeasonalYearSeries {
  year: number;
  color: string;
  points: SeasonalPoint[];
}
