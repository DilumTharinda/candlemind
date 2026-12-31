import { useMemo, useState } from "react";

import type { SeasonalYearSeries } from "../types";

const MONTH_TICKS = [
  { label: "Jan", day: 0 },
  { label: "Mar", day: 59 },
  { label: "May", day: 120 },
  { label: "Jul", day: 181 },
  { label: "Sep", day: 243 },
  { label: "Nov", day: 304 },
];

export function SeasonalsChart({
  series,
  expanded = false,
}: {
  series: SeasonalYearSeries[];
  expanded?: boolean;
}) {
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const w = 300;
  const h = expanded ? 185 : 138;
  const padL = 8;
  const padR = 8;
  const padT = 10;
  const padB = 20;

  const bounds = useMemo(() => {
    let min = -5;
    let max = 5;
    for (const yr of series) {
      for (const p of yr.points) {
        if (p.pct < min) min = p.pct;
        if (p.pct > max) max = p.pct;
      }
    }
    const span = Math.max(10, max - min);
    return { min: min - span * 0.08, max: max + span * 0.08 };
  }, [series]);

  if (series.length === 0) {
    return (
      <div className="flex h-28 items-center justify-center rounded-xl border border-subtle bg-surface-muted/20 text-[11px] text-ink-muted">
        Not enough daily history for seasonals yet.
      </div>
    );
  }

  const toX = (day: number) =>
    padL + (Math.max(0, Math.min(365, day)) / 365) * (w - padL - padR);
  const toY = (pct: number) =>
    padT +
    (1 - (pct - bounds.min) / Math.max(1, bounds.max - bounds.min)) *
      (h - padT - padB);
  const zeroY = toY(0);

  return (
    <div className="rounded-xl border border-subtle bg-surface-muted/20 p-2.5">
      <div className="relative">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-auto w-full select-none overflow-visible"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * w;
            const d = Math.round(((relX - padL) / (w - padL - padR)) * 365);
            setHoverDay(Math.max(0, Math.min(365, d)));
          }}
          onMouseLeave={() => setHoverDay(null)}
        >
          {/* Month vertical guides */}
          {MONTH_TICKS.map((m) => (
            <g key={m.label}>
              <line
                x1={toX(m.day)}
                y1={padT}
                x2={toX(m.day)}
                y2={h - padB}
                stroke="currentColor"
                className="text-subtle"
                strokeOpacity={0.55}
                strokeDasharray="3 3"
              />
              <text
                x={toX(m.day)}
                y={h - 5}
                textAnchor="middle"
                fontSize={9}
                className="fill-ink-muted"
              >
                {m.label}
              </text>
            </g>
          ))}

          {/* 0% baseline */}
          <line
            x1={padL}
            y1={zeroY}
            x2={w - padR}
            y2={zeroY}
            stroke="currentColor"
            className="text-ink-muted"
            strokeOpacity={0.4}
            strokeWidth={1}
          />

          {/* Year polylines */}
          {series.map((yr, idx) => {
            if (yr.points.length < 2) return null;
            const d = yr.points
              .map(
                (p, i) =>
                  `${i === 0 ? "M" : "L"}${toX(p.dayOfYear).toFixed(1)},${toY(p.pct).toFixed(1)}`
              )
              .join(" ");
            const last = yr.points[yr.points.length - 1];
            return (
              <g key={yr.year}>
                <path
                  d={d}
                  fill="none"
                  stroke={yr.color}
                  strokeWidth={idx === 0 ? 2 : 1.35}
                  strokeOpacity={idx === 0 ? 1 : 0.85}
                  strokeLinejoin="round"
                />
                {idx === 0 && (
                  <circle
                    cx={toX(last.dayOfYear)}
                    cy={toY(last.pct)}
                    r={3.2}
                    fill={yr.color}
                  />
                )}
              </g>
            );
          })}

          {hoverDay !== null && (
            <line
              x1={toX(hoverDay)}
              y1={padT}
              x2={toX(hoverDay)}
              y2={h - padB}
              stroke="currentColor"
              className="text-ink-muted"
              strokeOpacity={0.6}
              strokeWidth={1}
            />
          )}
        </svg>

        {hoverDay !== null && (
          <div className="pointer-events-none absolute right-1 top-0 rounded-md border border-subtle bg-surface/95 px-2 py-1 text-[9px] shadow-lg">
            {series.map((yr) => {
              const nearest = yr.points.reduce((best, p) =>
                Math.abs(p.dayOfYear - hoverDay) <
                Math.abs(best.dayOfYear - hoverDay)
                  ? p
                  : best
              );
              return (
                <div key={yr.year} className="flex items-center justify-between gap-2 font-mono">
                  <span style={{ color: yr.color }}>{yr.year}</span>
                  <span
                    className={
                      nearest.pct >= 0 ? "text-emerald-400" : "text-rose-400"
                    }
                  >
                    {nearest.pct >= 0 ? "+" : ""}
                    {nearest.pct.toFixed(1)}%
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="mt-1 flex flex-wrap items-center justify-center gap-3 text-[10px] font-medium text-ink-secondary">
        {series.map((yr) => (
          <span key={yr.year} className="inline-flex items-center gap-1.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: yr.color }}
            />
            {yr.year}
          </span>
        ))}
      </div>
    </div>
  );
}
