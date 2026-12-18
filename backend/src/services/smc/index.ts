import { calcAtrSeries, type OhlcvBar } from "../indicators";

export interface StructureEvent {
  type: "BOS" | "CHoCH";
  bias: "bullish" | "bearish";
  level: number;
  time: number;
  description: string;
}

export interface OrderBlockZone {
  type: "bullish" | "bearish";
  top: number;
  bottom: number;
  time: number;
  mitigated: boolean;
}

export interface FairValueGapZone {
  type: "bullish" | "bearish";
  top: number;
  bottom: number;
  time: number;
  filled: boolean;
}

export interface SupportResistanceZone {
  type: "support" | "resistance";
  price: number;
  top: number;
  bottom: number;
  touches: number;
  strength: "strong" | "moderate";
}

export interface LiquiditySweep {
  side: "buy_side" | "sell_side";
  level: number;
  time: number;
  description: string;
}

export type WyckoffPhase =
  | "accumulation"
  | "markup"
  | "distribution"
  | "markdown";

export interface SmcAnalysisReport {
  marketStructure: "bullish" | "bearish" | "ranging";
  wyckoffPhase: WyckoffPhase;
  lastEvent: StructureEvent | null;
  events: StructureEvent[];
  orderBlocks: OrderBlockZone[];
  fairValueGaps: FairValueGapZone[];
  supportResistanceZones: SupportResistanceZone[];
  liquiditySweeps: LiquiditySweep[];
}

function round(val: number, decimals = 6): number {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

interface SwingPoint {
  index: number;
  time: number;
  price: number;
  kind: "high" | "low";
}

function detectSwings(bars: OhlcvBar[], wing = 3): SwingPoint[] {
  const swings: SwingPoint[] = [];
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
    if (isHigh) {
      swings.push({ index: i, time: bars[i].time, price: bars[i].high, kind: "high" });
    }
    if (isLow) {
      swings.push({ index: i, time: bars[i].time, price: bars[i].low, kind: "low" });
    }
  }
  return swings;
}

export function analyzeSmc(bars: OhlcvBar[]): SmcAnalysisReport {
  const recent = bars.slice(-150);
  if (recent.length < 20) {
    return {
      marketStructure: "ranging",
      wyckoffPhase: "accumulation",
      lastEvent: null,
      events: [],
      orderBlocks: [],
      fairValueGaps: [],
      supportResistanceZones: [],
      liquiditySweeps: [],
    };
  }

  const last = recent[recent.length - 1];
  const swings = detectSwings(recent, 3);
  const swingHighs = swings.filter((s) => s.kind === "high");
  const swingLows = swings.filter((s) => s.kind === "low");

  // 1. Structure Shifts: BOS & CHoCH + Order Blocks
  const events: StructureEvent[] = [];
  const orderBlocks: OrderBlockZone[] = [];
  let currentTrend: "bullish" | "bearish" | "ranging" = "ranging";

  let activeSwingHigh: SwingPoint | null = swingHighs[0] ?? null;
  let activeSwingLow: SwingPoint | null = swingLows[0] ?? null;

  for (let i = 6; i < recent.length; i++) {
    const bar = recent[i];

    // Update latest confirmed swings prior to bar i
    for (const sh of swingHighs) {
      if (sh.index === i - 3) activeSwingHigh = sh;
    }
    for (const sl of swingLows) {
      if (sl.index === i - 3) activeSwingLow = sl;
    }

    // Bullish break above active swing high
    if (activeSwingHigh && bar.close > activeSwingHigh.price) {
      const eventType: "BOS" | "CHoCH" =
        currentTrend === "bearish" ? "CHoCH" : "BOS";
      events.push({
        type: eventType,
        bias: "bullish",
        level: round(activeSwingHigh.price),
        time: bar.time,
        description:
          eventType === "CHoCH"
            ? `Bullish Change of Character above ${activeSwingHigh.price.toFixed(2)}`
            : `Bullish Break of Structure above ${activeSwingHigh.price.toFixed(2)}`,
      });
      currentTrend = "bullish";

      // Bullish Order Block: last bearish candle before the impulsive break
      for (let j = i - 1; j >= Math.max(0, i - 10); j--) {
        if (recent[j].close < recent[j].open) {
          const obTop = Math.max(recent[j].open, recent[j].close);
          const obBottom = recent[j].low;
          let mitigated = false;
          for (let m = i + 1; m < recent.length; m++) {
            if (recent[m].low <= obTop) {
              mitigated = true;
              break;
            }
          }
          orderBlocks.push({
            type: "bullish",
            top: round(obTop),
            bottom: round(obBottom),
            time: recent[j].time,
            mitigated,
          });
          break;
        }
      }
      activeSwingHigh = null;
    }

    // Bearish break below active swing low
    if (activeSwingLow && bar.close < activeSwingLow.price) {
      const eventType: "BOS" | "CHoCH" =
        currentTrend === "bullish" ? "CHoCH" : "BOS";
      events.push({
        type: eventType,
        bias: "bearish",
        level: round(activeSwingLow.price),
        time: bar.time,
        description:
          eventType === "CHoCH"
            ? `Bearish Change of Character below ${activeSwingLow.price.toFixed(2)}`
            : `Bearish Break of Structure below ${activeSwingLow.price.toFixed(2)}`,
      });
      currentTrend = "bearish";

      // Bearish Order Block: last bullish candle before the impulsive breakdown
      for (let j = i - 1; j >= Math.max(0, i - 10); j--) {
        if (recent[j].close > recent[j].open) {
          const obTop = recent[j].high;
          const obBottom = Math.min(recent[j].open, recent[j].close);
          let mitigated = false;
          for (let m = i + 1; m < recent.length; m++) {
            if (recent[m].high >= obBottom) {
              mitigated = true;
              break;
            }
          }
          orderBlocks.push({
            type: "bearish",
            top: round(obTop),
            bottom: round(obBottom),
            time: recent[j].time,
            mitigated,
          });
          break;
        }
      }
      activeSwingLow = null;
    }
  }

  // 2. Fair Value Gaps (3-candle imbalances)
  const fairValueGaps: FairValueGapZone[] = [];
  for (let i = 2; i < recent.length; i++) {
    const c1 = recent[i - 2];
    const c3 = recent[i];

    // Bullish FVG: candle 3 low > candle 1 high
    if (c3.low > c1.high) {
      const gapPct = (c3.low - c1.high) / Math.max(c1.high, 1e-9);
      if (gapPct >= 0.0015) {
        let filled = false;
        for (let m = i + 1; m < recent.length; m++) {
          if (recent[m].low <= c1.high) {
            filled = true;
            break;
          }
        }
        fairValueGaps.push({
          type: "bullish",
          top: round(c3.low),
          bottom: round(c1.high),
          time: recent[i - 1].time,
          filled,
        });
      }
    }

    // Bearish FVG: candle 3 high < candle 1 low
    if (c3.high < c1.low) {
      const gapPct = (c1.low - c3.high) / Math.max(c1.low, 1e-9);
      if (gapPct >= 0.0015) {
        let filled = false;
        for (let m = i + 1; m < recent.length; m++) {
          if (recent[m].high >= c1.low) {
            filled = true;
            break;
          }
        }
        fairValueGaps.push({
          type: "bearish",
          top: round(c1.low),
          bottom: round(c3.high),
          time: recent[i - 1].time,
          filled,
        });
      }
    }
  }

  // 3. Clustered Support & Resistance Zones (grouped within 0.6 * ATR)
  const atrSeries = calcAtrSeries(recent, 14);
  const atr = atrSeries[recent.length - 1] ?? last.close * 0.01;
  const clusterRadius = Math.max(atr * 0.6, last.close * 0.004);

  const clusters: Array<{ prices: number[] }> = [];
  for (const sw of swings) {
    const match = clusters.find(
      (c) =>
        Math.abs(
          c.prices.reduce((a, b) => a + b, 0) / c.prices.length - sw.price
        ) <= clusterRadius
    );
    if (match) match.prices.push(sw.price);
    else clusters.push({ prices: [sw.price] });
  }

  const supportResistanceZones: SupportResistanceZone[] = clusters
    .filter((c) => c.prices.length >= 2)
    .map((c) => {
      const avg = c.prices.reduce((a, b) => a + b, 0) / c.prices.length;
      const top = Math.max(...c.prices);
      const bottom = Math.min(...c.prices);
      return {
        type: avg <= last.close ? ("support" as const) : ("resistance" as const),
        price: round(avg),
        top: round(top),
        bottom: round(bottom),
        touches: c.prices.length,
        strength: c.prices.length >= 3 ? ("strong" as const) : ("moderate" as const),
      };
    })
    .sort((a, b) => b.touches - a.touches)
    .slice(0, 6);

  // 4. Liquidity Sweeps (recent 10 bars wicking past prior swing & closing back inside)
  const liquiditySweeps: LiquiditySweep[] = [];
  const priorHigh =
    swingHighs.length >= 2 ? swingHighs[swingHighs.length - 2] : null;
  const priorLow =
    swingLows.length >= 2 ? swingLows[swingLows.length - 2] : null;

  for (const bar of recent.slice(-8)) {
    if (priorHigh && bar.high > priorHigh.price && bar.close < priorHigh.price) {
      liquiditySweeps.push({
        side: "buy_side",
        level: round(priorHigh.price),
        time: bar.time,
        description: `Wick swept buy-side liquidity above ${priorHigh.price.toFixed(2)} and closed back below.`,
      });
      break;
    }
  }
  for (const bar of recent.slice(-8)) {
    if (priorLow && bar.low < priorLow.price && bar.close > priorLow.price) {
      liquiditySweeps.push({
        side: "sell_side",
        level: round(priorLow.price),
        time: bar.time,
        description: `Wick swept sell-side liquidity below ${priorLow.price.toFixed(2)} and reclaimed higher.`,
      });
      break;
    }
  }

  // 5. Wyckoff Phase Classifier
  const hiAll = Math.max(...recent.map((b) => b.high));
  const loAll = Math.min(...recent.map((b) => b.low));
  const posInRange =
    hiAll > loAll ? (last.close - loAll) / (hiAll - loAll) : 0.5;

  let wyckoffPhase: WyckoffPhase;
  if (currentTrend === "bullish" && posInRange > 0.45) {
    wyckoffPhase = "markup";
  } else if (currentTrend === "bearish" && posInRange < 0.55) {
    wyckoffPhase = "markdown";
  } else if (posInRange >= 0.55) {
    wyckoffPhase = "distribution";
  } else {
    wyckoffPhase = "accumulation";
  }

  // Keep most relevant active/recent zones
  const activeObs = orderBlocks
    .filter((o) => !o.mitigated)
    .slice(-4);
  const activeFvgs = fairValueGaps
    .filter((f) => !f.filled)
    .slice(-4);

  return {
    marketStructure: currentTrend,
    wyckoffPhase,
    lastEvent: events.length > 0 ? events[events.length - 1] : null,
    events: events.slice(-6),
    orderBlocks: activeObs.length > 0 ? activeObs : orderBlocks.slice(-3),
    fairValueGaps: activeFvgs.length > 0 ? activeFvgs : fairValueGaps.slice(-3),
    supportResistanceZones,
    liquiditySweeps,
  };
}
