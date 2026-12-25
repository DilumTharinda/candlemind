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

export interface SupplyDemandZone {
  type: "demand" | "supply";
  pattern: "DBR" | "RBR" | "RBD" | "DBD";
  top: number;
  bottom: number;
  time: number;
  fresh: boolean;
  testCount: number;
  broken: boolean;
  departureAtr: number;
  strength: "strong" | "moderate";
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
  wickExtreme?: number;
  hasDisplacement?: boolean;
  time: number;
  description: string;
}

export interface LiquidityPool {
  kind: "EQH" | "EQL" | "PDH" | "PDL" | "PWH" | "PWL";
  side: "buy_side" | "sell_side";
  price: number;
  touches: number;
  swept: boolean;
  label: string;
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
  supplyDemandZones?: SupplyDemandZone[];
  supportResistanceZones: SupportResistanceZone[];
  liquiditySweeps: LiquiditySweep[];
  liquidityPools?: LiquidityPool[];
  keySessionLevels?: {
    pdh: number | null;
    pdl: number | null;
    pwh: number | null;
    pwl: number | null;
  };
  dealingRange?: {
    high: number;
    low: number;
    equilibrium: number;
    positionPct: number;
    zone: "discount" | "premium" | "equilibrium";
  };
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

function computePrevDayWeekLevels(bars: OhlcvBar[]): {
  pdh: number | null;
  pdl: number | null;
  pwh: number | null;
  pwl: number | null;
} {
  if (bars.length < 4) {
    return { pdh: null, pdl: null, pwh: null, pwl: null };
  }
  const DAY_SEC = 86400;
  const WEEK_SEC = 7 * 86400;
  const lastTime = bars[bars.length - 1].time;
  const currentDayId = Math.floor(lastTime / DAY_SEC);
  // Unix epoch 1970-01-01 was Thursday; offset by 3 days so weeks start Monday 00:00 UTC
  const weekIdOf = (t: number) => Math.floor((t + 3 * DAY_SEC) / WEEK_SEC);
  const currentWeekId = weekIdOf(lastTime);

  // Find most recent completed day bucket prior to currentDayId
  let prevDayId: number | null = null;
  let prevWeekId: number | null = null;
  for (let i = bars.length - 1; i >= 0; i--) {
    const dId = Math.floor(bars[i].time / DAY_SEC);
    if (dId < currentDayId && prevDayId === null) {
      prevDayId = dId;
    }
    const wId = weekIdOf(bars[i].time);
    if (wId < currentWeekId && prevWeekId === null) {
      prevWeekId = wId;
    }
    if (prevDayId !== null && prevWeekId !== null) break;
  }

  let pdh: number | null = null;
  let pdl: number | null = null;
  let pwh: number | null = null;
  let pwl: number | null = null;

  for (const b of bars) {
    const dId = Math.floor(b.time / DAY_SEC);
    const wId = weekIdOf(b.time);
    if (prevDayId !== null && dId === prevDayId) {
      pdh = pdh === null ? b.high : Math.max(pdh, b.high);
      pdl = pdl === null ? b.low : Math.min(pdl, b.low);
    }
    if (prevWeekId !== null && wId === prevWeekId) {
      pwh = pwh === null ? b.high : Math.max(pwh, b.high);
      pwl = pwl === null ? b.low : Math.min(pwl, b.low);
    }
  }

  return {
    pdh: pdh !== null ? round(pdh) : null,
    pdl: pdl !== null ? round(pdl) : null,
    pwh: pwh !== null ? round(pwh) : null,
    pwl: pwl !== null ? round(pwl) : null,
  };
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
      liquidityPools: [],
      keySessionLevels: { pdh: null, pdl: null, pwh: null, pwl: null },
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

  // 4. Institutional Liquidity Pools: Equal Highs (EQH), Equal Lows (EQL), PDH/PDL, PWH/PWL
  const eqTolerance = Math.max(atr * 0.28, last.close * 0.0022);
  const liquidityPools: LiquidityPool[] = [];

  const eqhGroups: Array<{ prices: number[]; lastIdx: number }> = [];
  for (const sh of swingHighs) {
    const g = eqhGroups.find(
      (x) =>
        Math.abs(
          x.prices.reduce((a, b) => a + b, 0) / x.prices.length - sh.price
        ) <= eqTolerance
    );
    if (g) {
      g.prices.push(sh.price);
      g.lastIdx = Math.max(g.lastIdx, sh.index);
    } else {
      eqhGroups.push({ prices: [sh.price], lastIdx: sh.index });
    }
  }
  for (const g of eqhGroups) {
    if (g.prices.length < 2) continue;
    const level = round(Math.max(...g.prices));
    const swept = recent
      .slice(g.lastIdx + 1)
      .some((b) => b.close > level + eqTolerance * 0.4);
    if (!swept && level > last.close) {
      liquidityPools.push({
        kind: "EQH",
        side: "buy_side",
        price: level,
        touches: g.prices.length,
        swept: false,
        label: `Equal Highs (${g.prices.length}x BSL)`,
      });
    }
  }

  const eqlGroups: Array<{ prices: number[]; lastIdx: number }> = [];
  for (const sl of swingLows) {
    const g = eqlGroups.find(
      (x) =>
        Math.abs(
          x.prices.reduce((a, b) => a + b, 0) / x.prices.length - sl.price
        ) <= eqTolerance
    );
    if (g) {
      g.prices.push(sl.price);
      g.lastIdx = Math.max(g.lastIdx, sl.index);
    } else {
      eqlGroups.push({ prices: [sl.price], lastIdx: sl.index });
    }
  }
  for (const g of eqlGroups) {
    if (g.prices.length < 2) continue;
    const level = round(Math.min(...g.prices));
    const swept = recent
      .slice(g.lastIdx + 1)
      .some((b) => b.close < level - eqTolerance * 0.4);
    if (!swept && level < last.close) {
      liquidityPools.push({
        kind: "EQL",
        side: "sell_side",
        price: level,
        touches: g.prices.length,
        swept: false,
        label: `Equal Lows (${g.prices.length}x SSL)`,
      });
    }
  }

  const keySessionLevels = computePrevDayWeekLevels(bars);
  if (keySessionLevels.pdh !== null && keySessionLevels.pdh > last.close) {
    liquidityPools.push({
      kind: "PDH",
      side: "buy_side",
      price: keySessionLevels.pdh,
      touches: 1,
      swept: false,
      label: "Previous Day High (PDH)",
    });
  }
  if (keySessionLevels.pdl !== null && keySessionLevels.pdl < last.close) {
    liquidityPools.push({
      kind: "PDL",
      side: "sell_side",
      price: keySessionLevels.pdl,
      touches: 1,
      swept: false,
      label: "Previous Day Low (PDL)",
    });
  }
  if (keySessionLevels.pwh !== null && keySessionLevels.pwh > last.close) {
    liquidityPools.push({
      kind: "PWH",
      side: "buy_side",
      price: keySessionLevels.pwh,
      touches: 1,
      swept: false,
      label: "Previous Week High (PWH)",
    });
  }
  if (keySessionLevels.pwl !== null && keySessionLevels.pwl < last.close) {
    liquidityPools.push({
      kind: "PWL",
      side: "sell_side",
      price: keySessionLevels.pwl,
      touches: 1,
      swept: false,
      label: "Previous Week Low (PWL)",
    });
  }

  // 5. Liquidity Sweeps + Displacement Confirmation (recent 10 bars)
  const avgBody =
    recent
      .slice(-25)
      .reduce((s, b) => s + Math.abs(b.close - b.open), 0) /
      Math.min(25, recent.length) || atr * 0.4;
  const liquiditySweeps: LiquiditySweep[] = [];
  const priorHigh =
    swingHighs.length >= 2
      ? swingHighs[swingHighs.length - 2]
      : swingHighs[0] ?? null;
  const priorLow =
    swingLows.length >= 2
      ? swingLows[swingLows.length - 2]
      : swingLows[0] ?? null;

  const sweepStartIdx = Math.max(0, recent.length - 10);
  for (let idx = sweepStartIdx; idx < recent.length; idx++) {
    const bar = recent[idx];
    const refHigh = priorHigh?.price ?? keySessionLevels.pdh;
    if (refHigh && bar.high > refHigh && bar.close < refHigh) {
      const displaced = recent
        .slice(idx)
        .some((b) => b.open - b.close >= avgBody * 1.15);
      liquiditySweeps.push({
        side: "buy_side",
        level: round(refHigh),
        wickExtreme: round(bar.high),
        hasDisplacement: displaced,
        time: bar.time,
        description: `Wick swept buy-side liquidity above ${refHigh.toFixed(2)} (high ${bar.high.toFixed(2)}) and rejected lower${displaced ? " with bearish displacement" : ""}.`,
      });
      break;
    }
  }
  for (let idx = sweepStartIdx; idx < recent.length; idx++) {
    const bar = recent[idx];
    const refLow = priorLow?.price ?? keySessionLevels.pdl;
    if (refLow && bar.low < refLow && bar.close > refLow) {
      const displaced = recent
        .slice(idx)
        .some((b) => b.close - b.open >= avgBody * 1.15);
      liquiditySweeps.push({
        side: "sell_side",
        level: round(refLow),
        wickExtreme: round(bar.low),
        hasDisplacement: displaced,
        time: bar.time,
        description: `Wick swept sell-side liquidity below ${refLow.toFixed(2)} (low ${bar.low.toFixed(2)}) and reclaimed higher${displaced ? " with bullish displacement" : ""}.`,
      });
      break;
    }
  }

  // 6. Dealing Range (Premium / Discount Equilibrium) & Wyckoff Phase
  const hiAll = Math.max(...recent.map((b) => b.high));
  const loAll = Math.min(...recent.map((b) => b.low));
  const posInRange =
    hiAll > loAll ? (last.close - loAll) / (hiAll - loAll) : 0.5;
  const equilibrium = round((hiAll + loAll) / 2);
  const dealingZone: "discount" | "premium" | "equilibrium" =
    posInRange <= 0.45
      ? "discount"
      : posInRange >= 0.55
        ? "premium"
        : "equilibrium";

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

  // 7. Institutional Supply & Demand Zones (DBR / RBR Demand, RBD / DBD Supply)
  const avgVol =
    recent.reduce((sum, b) => sum + Math.max(0, Number(b.volume)), 0) /
    Math.max(1, recent.length);
  const rawSdZones: SupplyDemandZone[] = [];

  for (let i = 3; i < recent.length - 2; i++) {
    const localAtr = atrSeries[i] ?? avgBody * 1.5;
    if (!Number.isFinite(localAtr) || localAtr <= 0) continue;

    // Look for a tight 1–2 candle consolidation base (small bodies <= 0.85 * ATR)
    const b1 = recent[i];
    const b1Body = Math.abs(b1.close - b1.open);
    if (b1Body > localAtr * 0.85) continue;

    const b2 = recent[i - 1];
    const b2Body = Math.abs(b2.close - b2.open);
    const hasTwoCandleBase = b2Body <= localAtr * 0.85;
    const baseBars = hasTwoCandleBase ? [b2, b1] : [b1];
    const baseOriginTime = baseBars[0].time;
    const baseLow = Math.min(...baseBars.map((b) => b.low));
    const baseHigh = Math.max(...baseBars.map((b) => b.high));
    const baseBodyHigh = Math.max(...baseBars.map((b) => Math.max(b.open, b.close)));
    const baseBodyLow = Math.min(...baseBars.map((b) => Math.min(b.open, b.close)));

    // Measure impulsive departure over the next 2 candles
    const d1 = recent[i + 1];
    const d2 = recent[i + 2];
    const bullDeparture = Math.max(d1.close, d2.close) - baseHigh;
    const bearDeparture = baseLow - Math.min(d1.close, d2.close);
    const depVol = Math.max(Number(d1.volume), Number(d2.volume));
    const hasVolBoost = avgVol <= 0 || depVol >= avgVol * 1.1;

    // Prior leg direction (3 bars before base) to classify DBR vs RBR / RBD vs DBD
    const preStart = recent[Math.max(0, i - (hasTwoCandleBase ? 4 : 3))];
    const priorMove = baseBars[0].open - preStart.open;

    if (bullDeparture >= localAtr * 1.65 && d1.close > d1.open) {
      const top = round(baseBodyHigh > baseLow ? baseBodyHigh : baseHigh);
      const bottom = round(baseLow);
      if (top > bottom) {
        let testCount = 0;
        let broken = false;
        for (let k = i + 3; k < recent.length; k++) {
          const bar = recent[k];
          if (bar.close < bottom) {
            broken = true;
            break;
          }
          if (bar.low <= top && bar.low >= bottom) {
            testCount += 1;
          }
        }
        if (!broken) {
          const depAtr = Number((bullDeparture / localAtr).toFixed(2));
          rawSdZones.push({
            type: "demand",
            pattern: priorMove < 0 ? "DBR" : "RBR",
            top,
            bottom,
            time: baseOriginTime,
            fresh: testCount === 0,
            testCount,
            broken: false,
            departureAtr: depAtr,
            strength: depAtr >= 2.2 && hasVolBoost && testCount === 0 ? "strong" : "moderate",
          });
        }
      }
    } else if (bearDeparture >= localAtr * 1.65 && d1.close < d1.open) {
      const top = round(baseHigh);
      const bottom = round(baseBodyLow < baseHigh ? baseBodyLow : baseLow);
      if (top > bottom) {
        let testCount = 0;
        let broken = false;
        for (let k = i + 3; k < recent.length; k++) {
          const bar = recent[k];
          if (bar.close > top) {
            broken = true;
            break;
          }
          if (bar.high >= bottom && bar.high <= top) {
            testCount += 1;
          }
        }
        if (!broken) {
          const depAtr = Number((bearDeparture / localAtr).toFixed(2));
          rawSdZones.push({
            type: "supply",
            pattern: priorMove > 0 ? "RBD" : "DBD",
            top,
            bottom,
            time: baseOriginTime,
            fresh: testCount === 0,
            testCount,
            broken: false,
            departureAtr: depAtr,
            strength: depAtr >= 2.2 && hasVolBoost && testCount === 0 ? "strong" : "moderate",
          });
        }
      }
    }
  }

  // Deduplicate overlapping Supply/Demand zones, keeping strongest/freshest
  const latestAtr = atrSeries[atrSeries.length - 1] ?? avgBody * 1.5;
  const dedupSdZones: SupplyDemandZone[] = [];
  for (const z of rawSdZones.sort(
    (a, b) =>
      (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0) ||
      b.departureAtr - a.departureAtr ||
      b.time - a.time
  )) {
    const mid = (z.top + z.bottom) / 2;
    const overlaps = dedupSdZones.some(
      (ex) =>
        ex.type === z.type &&
        Math.abs((ex.top + ex.bottom) / 2 - mid) <= latestAtr * 0.65
    );
    if (!overlaps) dedupSdZones.push(z);
  }
  const supplyDemandZones = dedupSdZones
    .sort(
      (a, b) =>
        Math.abs((a.top + a.bottom) / 2 - last.close) -
        Math.abs((b.top + b.bottom) / 2 - last.close)
    )
    .slice(0, 6);

  // Keep most relevant active/recent zones
  const activeObs = orderBlocks.filter((o) => !o.mitigated).slice(-4);
  const activeFvgs = fairValueGaps.filter((f) => !f.filled).slice(-4);

  return {
    marketStructure: currentTrend,
    wyckoffPhase,
    lastEvent: events.length > 0 ? events[events.length - 1] : null,
    events: events.slice(-6),
    orderBlocks: activeObs.length > 0 ? activeObs : orderBlocks.slice(-3),
    fairValueGaps: activeFvgs.length > 0 ? activeFvgs : fairValueGaps.slice(-3),
    supplyDemandZones,
    supportResistanceZones,
    liquiditySweeps,
    liquidityPools: liquidityPools.slice(0, 8),
    keySessionLevels,
    dealingRange: {
      high: round(hiAll),
      low: round(loAll),
      equilibrium,
      positionPct: Math.round(posInRange * 100),
      zone: dealingZone,
    },
  };
}
