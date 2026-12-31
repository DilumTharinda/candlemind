export interface ParsedColor {
  r: number;
  g: number;
  b: number;
  a: number;
  hex: string;
  opacityPct: number;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function toHex2(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
}

export function parseColorToRgba(input: string, fallback = "#64748b"): ParsedColor {
  const raw = (input || "").trim() || fallback;

  const rgbMatch = raw.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  if (rgbMatch) {
    const r = clamp(Math.round(Number(rgbMatch[1])), 0, 255);
    const g = clamp(Math.round(Number(rgbMatch[2])), 0, 255);
    const b = clamp(Math.round(Number(rgbMatch[3])), 0, 255);
    const a =
      rgbMatch[4] !== undefined ? clamp(Number(rgbMatch[4]), 0, 1) : 1;
    return {
      r,
      g,
      b,
      a,
      hex: `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`,
      opacityPct: Math.round(a * 100),
    };
  }

  if (raw.startsWith("#")) {
    let hexPart = raw.slice(1);
    if (hexPart.length === 3) {
      hexPart = hexPart
        .split("")
        .map((ch) => ch + ch)
        .join("");
    }
    if (hexPart.length === 6 || hexPart.length === 8) {
      const r = parseInt(hexPart.slice(0, 2), 16);
      const g = parseInt(hexPart.slice(2, 4), 16);
      const b = parseInt(hexPart.slice(4, 6), 16);
      const a =
        hexPart.length === 8
          ? parseInt(hexPart.slice(6, 8), 16) / 255
          : 1;
      if ([r, g, b, a].every((v) => Number.isFinite(v))) {
        return {
          r,
          g,
          b,
          a,
          hex: `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`,
          opacityPct: Math.round(a * 100),
        };
      }
    }
  }

  if (raw !== fallback) {
    return parseColorToRgba(fallback, "#64748b");
  }
  return { r: 100, g: 116, b: 139, a: 1, hex: "#64748b", opacityPct: 100 };
}

export function rgbaToCss(hex: string, opacityPct: number): string {
  const parsed = parseColorToRgba(hex);
  const pct = clamp(Math.round(opacityPct), 0, 100);
  if (pct >= 100) return parsed.hex;
  const alpha = Number((pct / 100).toFixed(2));
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${alpha})`;
}

export function hasExplicitAlpha(color?: string): boolean {
  if (!color) return false;
  const trimmed = color.trim().toLowerCase();
  if (trimmed.startsWith("rgba(")) return true;
  if (trimmed.startsWith("#") && trimmed.length === 9) return true;
  return false;
}

export function withColorOpacity(color: string, defaultAlpha: number): string {
  if (hasExplicitAlpha(color)) return color;
  const parsed = parseColorToRgba(color);
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${clamp(defaultAlpha, 0, 1)})`;
}
