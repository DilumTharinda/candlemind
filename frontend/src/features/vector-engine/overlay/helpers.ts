import type { PredictionOverlayData } from "../../../components/Chart/predictionOverlayUtils";
export type { PredictionOverlayData };

export function timeframeHours(tf?: string): number {
  switch (tf) {
    case "1m":
      return 1 / 60;
    case "3m":
      return 3 / 60;
    case "5m":
      return 5 / 60;
    case "15m":
      return 0.25;
    case "30m":
      return 0.5;
    case "1h":
      return 1;
    case "2h":
      return 2;
    case "4h":
      return 4;
    case "6h":
      return 6;
    case "8h":
      return 8;
    case "12h":
      return 12;
    case "1d":
      return 24;
    case "3d":
      return 72;
    case "1w":
      return 168;
    case "1M":
      return 720;
    case "3M":
      return 2160;
    case "6M":
      return 4320;
    case "12M":
      return 8760;
    default:
      return 1;
  }
}

export function shortBasisTag(basis?: string | null): string {
  if (!basis) return "";
  const lower = basis.toLowerCase();
  if (lower.includes("pdh")) return "PDH";
  if (lower.includes("pdl")) return "PDL";
  if (lower.includes("pwh")) return "PWH";
  if (lower.includes("pwl")) return "PWL";
  if (lower.includes("equal high") || lower.includes("eqh")) return "EQH";
  if (lower.includes("equal low") || lower.includes("eql")) return "EQL";
  if (lower.includes("fvg")) return "FVG";
  if (lower.includes("order block") || lower.includes("ob")) return "OB";
  if (lower.includes("resistance")) return "Res";
  if (lower.includes("support")) return "Sup";
  if (lower.includes("127.2")) return "Fib 1.27";
  if (lower.includes("161.8")) return "Fib 1.62";
  return "";
}

/** Builds a smooth Catmull-Rom-style cubic Bezier SVG path through waypoints */
export function buildSmoothBezierPath(points: Array<[number, number]>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  if (points.length === 2) {
    return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)} L ${points[1][0].toFixed(1)} ${points[1][1].toFixed(1)}`;
  }

  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}


export function resolveLabelCollisions(
  items: Array<{ id: string; y: number }>,
  minGap = 22,
  minY = 18,
  maxY = 480
): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const placed: Array<{ id: string; y: number }> = [];

  for (const item of sorted) {
    let y = Math.max(minY, Math.min(maxY, item.y));
    if (placed.length > 0) {
      const prev = placed[placed.length - 1];
      if (y - prev.y < minGap) {
        y = prev.y + minGap;
      }
    }
    placed.push({ id: item.id, y });
  }

  for (let i = placed.length - 1; i >= 0; i--) {
    if (placed[i].y > maxY) {
      placed[i].y = maxY;
      for (let j = i - 1; j >= 0; j--) {
        if (placed[j + 1].y - placed[j].y < minGap) {
          placed[j].y = Math.max(minY, placed[j + 1].y - minGap);
        }
      }
    }
  }

  return new Map(placed.map((p) => [p.id, p.y]));
}

