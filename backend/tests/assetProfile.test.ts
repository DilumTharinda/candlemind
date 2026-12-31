import { describe, expect, it } from "vitest";

import {
  classifyDilutionRisk,
  computeSupplyPct,
  computeVolToMcapPct,
} from "../src/services/coinmarketcap";
import {
  fetchCmcCoinInfo,
  fetchCmcLiquidations,
  fetchCmcTopListings,
} from "../src/services/coinmarketcap/client";

describe("CoinMarketCap tokenomics helpers", () => {
  it("classifies dilution risk from FDV / Market Cap ratio", () => {
    expect(classifyDilutionRisk(1_000_000_000, 1_050_000_000)).toBe("low");
    expect(classifyDilutionRisk(1_000_000_000, 2_000_000_000)).toBe("moderate");
    expect(classifyDilutionRisk(1_000_000_000, 4_000_000_000)).toBe("high");
    expect(classifyDilutionRisk(null, 100)).toBeNull();
    expect(classifyDilutionRisk(0, 100)).toBeNull();
  });

  it("computes Vol/Mkt Cap % and circulating supply % safely", () => {
    expect(computeVolToMcapPct(28_240_000_000, 1_020_000_000_000)).toBeCloseTo(2.77, 1);
    expect(computeVolToMcapPct(null, 1000)).toBeNull();
    expect(computeSupplyPct(20_130_000, 21_000_000)).toBeCloseTo(95.86, 1);
    expect(computeSupplyPct(25_000_000, 21_000_000)).toBe(100);
    expect(computeSupplyPct(100, null)).toBeNull();
  });

  it("gracefully returns null when CMC_API_KEY is unset", async () => {
    expect(await fetchCmcTopListings({})).toBeNull();
    expect(await fetchCmcCoinInfo("BTC", {})).toBeNull();
    expect(await fetchCmcLiquidations("BTC", {})).toBeNull();
  });
});
