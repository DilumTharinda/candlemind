import type { OhlcvBar } from "../indicators";

export interface DetectedPattern {
  name: string;
  category: "candlestick" | "chart";
  bias: "bullish" | "bearish" | "neutral";
  confidence: number; // 0 to 100
  detectedAt: number; // Unix seconds
  description: string;
}

function bodySize(b: OhlcvBar): number {
  return Math.abs(b.close - b.open);
}

function upperWick(b: OhlcvBar): number {
  return b.high - Math.max(b.open, b.close);
}

function lowerWick(b: OhlcvBar): number {
  return Math.min(b.open, b.close) - b.low;
}

function fullRange(b: OhlcvBar): number {
  return Math.max(b.high - b.low, 1e-9);
}

function isBullish(b: OhlcvBar): boolean {
  return b.close > b.open;
}

function isBearish(b: OhlcvBar): boolean {
  return b.close < b.open;
}

function detectCandlestickPatterns(bars: OhlcvBar[]): DetectedPattern[] {
  const out: DetectedPattern[] = [];
  if (bars.length < 4) return out;

  // Inspect the last 3 completed/active candles for fresh actionable signals
  const lastIdx = bars.length - 1;
  const c = bars[lastIdx];
  const prev = bars[lastIdx - 1];
  const prev2 = bars[lastIdx - 2];

  const cBody = bodySize(c);
  const cRange = fullRange(c);
  const cUpper = upperWick(c);
  const cLower = lowerWick(c);

  // 1. Doji / Dragonfly / Gravestone
  if (cBody / cRange <= 0.1) {
    if (cLower >= cRange * 0.6 && cUpper <= cRange * 0.15) {
      out.push({
        name: "Dragonfly Doji",
        category: "candlestick",
        bias: "bullish",
        confidence: 70,
        detectedAt: c.time,
        description: "Long lower wick rejection with open/close near the high.",
      });
    } else if (cUpper >= cRange * 0.6 && cLower <= cRange * 0.15) {
      out.push({
        name: "Gravestone Doji",
        category: "candlestick",
        bias: "bearish",
        confidence: 70,
        detectedAt: c.time,
        description: "Long upper wick rejection with open/close near the low.",
      });
    } else {
      out.push({
        name: "Doji",
        category: "candlestick",
        bias: "neutral",
        confidence: 60,
        detectedAt: c.time,
        description: "Indecision candle where buyers and sellers closed nearly even.",
      });
    }
  }

  // 2. Hammer / Shooting Star / Pin Bar
  if (cBody / cRange > 0.1 && cBody / cRange <= 0.35) {
    if (cLower >= cBody * 2 && cUpper <= cBody * 0.6) {
      out.push({
        name: "Hammer / Bullish Pin Bar",
        category: "candlestick",
        bias: "bullish",
        confidence: 74,
        detectedAt: c.time,
        description: "Strong buying pressure rejected lower prices.",
      });
    } else if (cUpper >= cBody * 2 && cLower <= cBody * 0.6) {
      out.push({
        name: "Shooting Star / Bearish Pin Bar",
        category: "candlestick",
        bias: "bearish",
        confidence: 74,
        detectedAt: c.time,
        description: "Strong selling pressure rejected higher prices.",
      });
    }
  }

  // 3. Marubozu (strong momentum candle)
  if (cBody / cRange >= 0.85) {
    out.push({
      name: isBullish(c) ? "Bullish Marubozu" : "Bearish Marubozu",
      category: "candlestick",
      bias: isBullish(c) ? "bullish" : "bearish",
      confidence: 72,
      detectedAt: c.time,
      description: isBullish(c)
        ? "Full-bodied bullish momentum candle with minimal wicks."
        : "Full-bodied bearish momentum candle with minimal wicks.",
    });
  }

  // 4. Bullish / Bearish Engulfing
  if (
    isBearish(prev) &&
    isBullish(c) &&
    c.open <= prev.close &&
    c.close >= prev.open &&
    cBody > bodySize(prev)
  ) {
    out.push({
      name: "Bullish Engulfing",
      category: "candlestick",
      bias: "bullish",
      confidence: 82,
      detectedAt: c.time,
      description: "Bullish candle completely engulfed the prior red candle's body.",
    });
  } else if (
    isBullish(prev) &&
    isBearish(c) &&
    c.open >= prev.close &&
    c.close <= prev.open &&
    cBody > bodySize(prev)
  ) {
    out.push({
      name: "Bearish Engulfing",
      category: "candlestick",
      bias: "bearish",
      confidence: 82,
      detectedAt: c.time,
      description: "Bearish candle completely engulfed the prior green candle's body.",
    });
  }

  // 5. Inside Bar (consolidation breakout setup)
  if (c.high < prev.high && c.low > prev.low) {
    out.push({
      name: "Inside Bar",
      category: "candlestick",
      bias: "neutral",
      confidence: 65,
      detectedAt: c.time,
      description: "Price contracted inside the prior candle's range — watch for breakout.",
    });
  }

  // 6. Morning Star / Evening Star (3-candle reversal)
  const p2Body = bodySize(prev2);
  const pBody = bodySize(prev);
  const p2Mid = (prev2.open + prev2.close) / 2;

  if (
    isBearish(prev2) &&
    p2Body / fullRange(prev2) > 0.45 &&
    pBody < p2Body * 0.4 &&
    isBullish(c) &&
    c.close > p2Mid
  ) {
    out.push({
      name: "Morning Star",
      category: "candlestick",
      bias: "bullish",
      confidence: 84,
      detectedAt: c.time,
      description: "Classic 3-candle bullish reversal closing above the first candle's midpoint.",
    });
  } else if (
    isBullish(prev2) &&
    p2Body / fullRange(prev2) > 0.45 &&
    pBody < p2Body * 0.4 &&
    isBearish(c) &&
    c.close < p2Mid
  ) {
    out.push({
      name: "Evening Star",
      category: "candlestick",
      bias: "bearish",
      confidence: 84,
      detectedAt: c.time,
      description: "Classic 3-candle bearish reversal closing below the first candle's midpoint.",
    });
  }

  return out;
}

interface Pivot {
  index: number;
  time: number;
  price: number;
}

function findPivots(bars: OhlcvBar[], wing = 3): {
  highs: Pivot[];
  lows: Pivot[];
} {
  const highs: Pivot[] = [];
  const lows: Pivot[] = [];
  for (let i = wing; i < bars.length - wing; i++) {
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= wing; k++) {
      if (bars[i].high < bars[i - k].high || bars[i].high < bars[i + k].high) {
        isHigh = false;
      }
      if (bars[i].low > bars[i - k].low || bars[i].low > bars[i + k].low) {
        isLow = false;
      }
    }
    if (isHigh) highs.push({ index: i, time: bars[i].time, price: bars[i].high });
    if (isLow) lows.push({ index: i, time: bars[i].time, price: bars[i].low });
  }
  return { highs, lows };
}

function detectChartPatterns(bars: OhlcvBar[]): DetectedPattern[] {
  const out: DetectedPattern[] = [];
  if (bars.length < 30) return out;

  const recent = bars.slice(-100);
  const { highs, lows } = findPivots(recent, 3);
  const last = recent[recent.length - 1];

  // 1. Double Top / Double Bottom
  if (highs.length >= 2) {
    const h1 = highs[highs.length - 2];
    const h2 = highs[highs.length - 1];
    const pctDiff = Math.abs(h2.price - h1.price) / h1.price;
    if (h2.index - h1.index >= 5 && pctDiff <= 0.015) {
      const neckline = Math.min(
        ...recent.slice(h1.index, h2.index + 1).map((b) => b.low)
      );
      if (last.close < h2.price * 0.995) {
        out.push({
          name: "Double Top",
          category: "chart",
          bias: "bearish",
          confidence: last.close < neckline ? 82 : 68,
          detectedAt: h2.time,
          description: `Two peaks near ${h2.price.toFixed(2)} with neckline support at ${neckline.toFixed(2)}.`,
        });
      }
    }
  }

  if (lows.length >= 2) {
    const l1 = lows[lows.length - 2];
    const l2 = lows[lows.length - 1];
    const pctDiff = Math.abs(l2.price - l1.price) / l1.price;
    if (l2.index - l1.index >= 5 && pctDiff <= 0.015) {
      const neckline = Math.max(
        ...recent.slice(l1.index, l2.index + 1).map((b) => b.high)
      );
      if (last.close > l2.price * 1.005) {
        out.push({
          name: "Double Bottom",
          category: "chart",
          bias: "bullish",
          confidence: last.close > neckline ? 82 : 68,
          detectedAt: l2.time,
          description: `Two troughs near ${l2.price.toFixed(2)} with neckline resistance at ${neckline.toFixed(2)}.`,
        });
      }
    }
  }

  // 2. Head & Shoulders / Inverse Head & Shoulders
  if (highs.length >= 3) {
    const [ls, head, rs] = highs.slice(-3);
    const shoulderDiff = Math.abs(rs.price - ls.price) / ls.price;
    if (head.price > ls.price * 1.015 && head.price > rs.price * 1.015 && shoulderDiff <= 0.025) {
      out.push({
        name: "Head & Shoulders",
        category: "chart",
        bias: "bearish",
        confidence: 76,
        detectedAt: rs.time,
        description: `Bearish reversal structure with head at ${head.price.toFixed(2)} and symmetrical shoulders.`,
      });
    }
  }

  if (lows.length >= 3) {
    const [ls, head, rs] = lows.slice(-3);
    const shoulderDiff = Math.abs(rs.price - ls.price) / ls.price;
    if (head.price < ls.price * 0.985 && head.price < rs.price * 0.985 && shoulderDiff <= 0.025) {
      out.push({
        name: "Inverse Head & Shoulders",
        category: "chart",
        bias: "bullish",
        confidence: 76,
        detectedAt: rs.time,
        description: `Bullish reversal structure with head at ${head.price.toFixed(2)} and symmetrical shoulders.`,
      });
    }
  }

  // 3. Triangles & Wedges (compare slope of last 2 swing highs & last 2 swing lows)
  if (highs.length >= 2 && lows.length >= 2) {
    const [h1, h2] = highs.slice(-2);
    const [l1, l2] = lows.slice(-2);
    const hSlope = (h2.price - h1.price) / Math.max(h1.price, 1e-9);
    const lSlope = (l2.price - l1.price) / Math.max(l1.price, 1e-9);

    if (Math.abs(hSlope) <= 0.01 && lSlope > 0.012) {
      out.push({
        name: "Ascending Triangle",
        category: "chart",
        bias: "bullish",
        confidence: 73,
        detectedAt: last.time,
        description: "Flat horizontal resistance with rising higher lows.",
      });
    } else if (Math.abs(lSlope) <= 0.01 && hSlope < -0.012) {
      out.push({
        name: "Descending Triangle",
        category: "chart",
        bias: "bearish",
        confidence: 73,
        detectedAt: last.time,
        description: "Flat horizontal support with falling lower highs.",
      });
    } else if (hSlope < -0.01 && lSlope > 0.01) {
      out.push({
        name: "Symmetrical Triangle",
        category: "chart",
        bias: "neutral",
        confidence: 68,
        detectedAt: last.time,
        description: "Converging lower highs and higher lows — breakout pending.",
      });
    } else if (hSlope > 0.012 && lSlope > hSlope * 1.15) {
      out.push({
        name: "Rising Wedge",
        category: "chart",
        bias: "bearish",
        confidence: 70,
        detectedAt: last.time,
        description: "Upward-sloping converging range that often breaks downward.",
      });
    } else if (lSlope < -0.012 && hSlope < lSlope * 1.15) {
      out.push({
        name: "Falling Wedge",
        category: "chart",
        bias: "bullish",
        confidence: 70,
        detectedAt: last.time,
        description: "Downward-sloping converging range that often breaks upward.",
      });
    }
  }

  return out;
}

export function detectAllPatterns(bars: OhlcvBar[]): DetectedPattern[] {
  return [...detectCandlestickPatterns(bars), ...detectChartPatterns(bars)];
}
