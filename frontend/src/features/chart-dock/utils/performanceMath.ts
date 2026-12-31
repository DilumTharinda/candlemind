import type { OhlcvCandle } from "../../../components/Chart/indicators";
import type { PerformanceMetrics, SeasonalYearSeries } from "../types";

const SEASONAL_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#a855f7", "#ec4899"];

function pctChange(current: number, reference: number | null): number | null {
  if (
    reference === null ||
    !Number.isFinite(reference) ||
    reference <= 0 ||
    !Number.isFinite(current)
  ) {
    return null;
  }
  return ((current - reference) / reference) * 100;
}

function findCloseDaysAgo(
  daily: OhlcvCandle[],
  latestTime: number,
  days: number
): number | null {
  const target = latestTime - days * 86400;
  let candidate: OhlcvCandle | null = null;
  for (let i = daily.length - 1; i >= 0; i--) {
    if (daily[i].time <= target) {
      candidate = daily[i];
      break;
    }
  }
  return candidate ? candidate.close : null;
}

export function computePerformanceMetrics(
  dailyCandles: OhlcvCandle[],
  currentPrice?: number
): PerformanceMetrics {
  if (dailyCandles.length < 2) {
    return { w1: null, m1: null, m3: null, m6: null, ytd: null, y1: null };
  }
  const latest = dailyCandles[dailyCandles.length - 1];
  const price =
    typeof currentPrice === "number" && Number.isFinite(currentPrice) && currentPrice > 0
      ? currentPrice
      : latest.close;

  const latestYear = new Date(latest.time * 1000).getUTCFullYear();
  const jan1Ts = Date.UTC(latestYear, 0, 1) / 1000;
  let ytdRef: number | null = null;
  for (const c of dailyCandles) {
    if (c.time >= jan1Ts) {
      ytdRef = c.open || c.close;
      break;
    }
  }

  return {
    w1: pctChange(price, findCloseDaysAgo(dailyCandles, latest.time, 7)),
    m1: pctChange(price, findCloseDaysAgo(dailyCandles, latest.time, 30)),
    m3: pctChange(price, findCloseDaysAgo(dailyCandles, latest.time, 90)),
    m6: pctChange(price, findCloseDaysAgo(dailyCandles, latest.time, 180)),
    ytd: pctChange(price, ytdRef),
    y1: pctChange(price, findCloseDaysAgo(dailyCandles, latest.time, 365)),
  };
}

function getDayOfYearUtc(tsSeconds: number): number {
  const d = new Date(tsSeconds * 1000);
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  const curr = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.max(0, Math.min(365, Math.floor((curr - start) / 86400000)));
}

export function computeSeasonalSeries(
  dailyCandles: OhlcvCandle[],
  yearsCount = 3
): SeasonalYearSeries[] {
  if (dailyCandles.length < 5) return [];

  const byYear = new Map<number, OhlcvCandle[]>();
  for (const c of dailyCandles) {
    const yr = new Date(c.time * 1000).getUTCFullYear();
    const list = byYear.get(yr);
    if (list) list.push(c);
    else byYear.set(yr, [c]);
  }

  const years = Array.from(byYear.keys())
    .sort((a, b) => b - a)
    .slice(0, yearsCount);

  return years.map((yr, idx) => {
    const bars = (byYear.get(yr) ?? []).sort((a, b) => a.time - b.time);
    const base = bars[0]?.open || bars[0]?.close || 1;
    // Downsample gently if more than 180 points for fast SVG rendering
    const step = bars.length > 180 ? Math.ceil(bars.length / 180) : 1;
    const points = bars
      .filter((_, i) => i % step === 0 || i === bars.length - 1)
      .map((c) => {
        const dt = new Date(c.time * 1000);
        const dateLabel = dt.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        });
        return {
          dayOfYear: getDayOfYearUtc(c.time),
          pct: base > 0 ? ((c.close - base) / base) * 100 : 0,
          dateLabel,
        };
      });

    return {
      year: yr,
      color: SEASONAL_COLORS[idx % SEASONAL_COLORS.length],
      points,
    };
  });
}
