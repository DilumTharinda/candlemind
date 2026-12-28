import type { MarketCategory } from "../../schemas/market";
import type { NewsArticleDto } from "../news";
import type { SupportingMarketDataDto } from "../supporting";

export interface MacroFundamentalReport {
  score: number; // -100 to +100 (asset-aware: positive = tailwind for this asset, negative = headwind)
  warGeopoliticalRisk: "high" | "moderate" | "low";
  oilImpact: "bullish" | "bearish" | "neutral";
  financePolicyBias: "bullish" | "bearish" | "neutral";
  stockMarketBias: "bullish" | "bearish" | "neutral";
  investmentFlowBias: "bullish" | "bearish" | "neutral";
  warnings: string[];
  highlightedHeadlines: Array<{
    category:
      | "war_geopolitics"
      | "oil_energy"
      | "finance_policy"
      | "stock_market"
      | "investment_flows";
    title: string;
    publisher: string;
    url: string;
    sentiment: string;
  }>;
}

const WAR_ESCALATION_RX =
  /\b(war|missile|airstrike|invasion|sanctions|military strike|escalation|conflict|middle east|strait of hormuz|tariff war|geopolitical crisis|nuclear|attack on)\b/i;
const WAR_DEESCALATION_RX =
  /\b(ceasefire|peace deal|peace talks|truce|de-escalation|sanctions lifted|trade deal)\b/i;
const OIL_RX =
  /\b(oil|crude|opec|brent|wti|energy crisis|barrel|petroleum|fuel prices)\b/i;
const FINANCE_POLICY_RX =
  /\b(fed|fomc|federal reserve|interest rate|rate cut|rate hike|cpi|inflation|recession|treasury yield|powell|ecb|central bank|gdp|unemployment|bond yield)\b/i;
const STOCK_MARKET_RX =
  /\b(s&p 500|nasdaq|dow jones|wall street|stock market|equities|earnings|tech stocks|rally|sell-off|market crash|bull market|bear market)\b/i;
const INVESTMENT_FLOW_RX =
  /\b(etf inflow|etf outflow|blackrock|fidelity|institutional|venture capital|funding round|fundraise|investment|capital inflow|capital outflow|ipo|acquisition|merger|treasury reserve)\b/i;

/**
 * Deterministic Fundamental News & Macro Analyzer.
 * Evaluates live headlines & macro quotes across:
 * 1) Country War / Geopolitical Risk
 * 2) Oil Price & Energy Shocks
 * 3) Finance & Central Bank Policy (Fed, Rates, Inflation)
 * 4) Stock Market & Equity Trend (S&P 500, DXY, Wall Street)
 * 5) Investment & Institutional Capital Flows (ETFs, Funds, M&A)
 */
export function analyzeMacroFundamentals(params: {
  symbol: string;
  market: MarketCategory;
  macroNews: NewsArticleDto[];
  supporting: SupportingMarketDataDto | null;
}): MacroFundamentalReport {
  const { symbol, market, macroNews, supporting } = params;
  const isSafeHaven =
    market === "commodities" ||
    symbol.toUpperCase().includes("GC=F") ||
    symbol.toUpperCase().includes("GOLD") ||
    symbol.toUpperCase().includes("CL=F") ||
    symbol.toUpperCase().includes("OIL");

  let warHits = 0;
  let peaceHits = 0;
  let oilScore = 0;
  let financeScore = 0;
  let stockScore = 0;
  let investmentScore = 0;

  const warnings: string[] = [];
  const highlightedHeadlines: MacroFundamentalReport["highlightedHeadlines"] =
    [];

  // Exponential freshness decay + source reliability + asset relevance weighting
  const nowMs = Date.now();
  const baseAsset = symbol.split("/")[0].toUpperCase();
  const RELIABLE_SOURCE_RX =
    /\b(reuters|bloomberg|financial times|wsj|wall street journal|coindesk|cointelegraph|yahoo finance|cnbc|ap news|associated press)\b/i;

  for (const item of macroNews) {
    const text = `${item.title} ${item.summary}`;
    const pubMs = new Date(item.published_at).getTime();
    const ageHours = Number.isFinite(pubMs)
      ? Math.max(0, (nowMs - pubMs) / 3_600_000)
      : 24;
    const freshness = Math.exp((-Math.LN2 * ageHours) / 18);
    const reliability = RELIABLE_SOURCE_RX.test(item.publisher) ? 1.0 : 0.65;
    const isAssetDirect = item.related_symbols.some(
      (rs) => rs.toUpperCase() === baseAsset
    );
    const relevance = isAssetDirect ? 1.25 : 0.85;
    const weight = freshness * reliability * relevance;

    if (WAR_ESCALATION_RX.test(text)) {
      warHits += 1;
      if (highlightedHeadlines.length < 6) {
        highlightedHeadlines.push({
          category: "war_geopolitics",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    } else if (WAR_DEESCALATION_RX.test(text)) {
      peaceHits += 1;
    }

    if (OIL_RX.test(text)) {
      const isOilSpike =
        /\b(surge|spike|jump|soar|rally|higher|crisis|cut supply)\b/i.test(text);
      const isOilDrop = /\b(drop|fall|plunge|slump|ease|lower)\b/i.test(text);
      if (isOilSpike) oilScore += (isSafeHaven ? 25 : -20) * weight;
      else if (isOilDrop) oilScore += (isSafeHaven ? -20 : 15) * weight;
      if (
        highlightedHeadlines.length < 6 &&
        !highlightedHeadlines.some((h) => h.url === item.url)
      ) {
        highlightedHeadlines.push({
          category: "oil_energy",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    }

    if (FINANCE_POLICY_RX.test(text)) {
      const dovish =
        /\b(rate cut|easing|cooling inflation|lower inflation|stimulus|liquidity)\b/i.test(
          text
        );
      const hawkish =
        /\b(rate hike|hot inflation|higher for longer|recession|default|debt crisis|tightening)\b/i.test(
          text
        );
      if (dovish) financeScore += 25 * weight;
      else if (hawkish) financeScore -= 25 * weight;
      else financeScore += item.sentiment_score * 20 * weight;
      if (
        highlightedHeadlines.length < 6 &&
        !highlightedHeadlines.some((h) => h.url === item.url)
      ) {
        highlightedHeadlines.push({
          category: "finance_policy",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    }

    if (STOCK_MARKET_RX.test(text)) {
      stockScore += item.sentiment_score * 25 * weight;
      if (
        highlightedHeadlines.length < 6 &&
        !highlightedHeadlines.some((h) => h.url === item.url)
      ) {
        highlightedHeadlines.push({
          category: "stock_market",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    }

    if (INVESTMENT_FLOW_RX.test(text)) {
      const inflow =
        /\b(inflow|buys|raises|invests|approved|launches|accumulation|acquires)\b/i.test(
          text
        );
      const outflow =
        /\b(outflow|sells|withdraws|exits|dumps|redemption|halts)\b/i.test(
          text
        );
      if (inflow) investmentScore += 25 * weight;
      else if (outflow) investmentScore -= 25 * weight;
      else investmentScore += item.sentiment_score * 20 * weight;
      if (
        highlightedHeadlines.length < 6 &&
        !highlightedHeadlines.some((h) => h.url === item.url)
      ) {
        highlightedHeadlines.push({
          category: "investment_flows",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    }
  }

  const oilQuote = supporting?.macro?.oil;
  if (oilQuote) {
    if (oilQuote.changePercent >= 2.5) {
      oilScore += isSafeHaven ? 30 : -25;
      warnings.push(
        `Oil price shock: WTI Crude Oil jumped +${oilQuote.changePercent}% ($${oilQuote.price}) — rising energy costs often pressure crypto & equities.`
      );
    } else if (oilQuote.changePercent <= -2.5) {
      oilScore += isSafeHaven ? -25 : 15;
    }
  }

  const sp500 = supporting?.macro?.sp500;
  if (sp500) {
    if (sp500.changePercent >= 0.7) stockScore += 25;
    else if (sp500.changePercent <= -0.7) stockScore -= 25;
  }

  const dxy = supporting?.macro?.dxy;
  if (dxy) {
    if (dxy.changePercent >= 0.5) financeScore -= 20;
    else if (dxy.changePercent <= -0.5) financeScore += 20;
  }

  const warGeopoliticalRisk: MacroFundamentalReport["warGeopoliticalRisk"] =
    warHits >= 2 ? "high" : warHits === 1 ? "moderate" : "low";

  let warScore = 0;
  if (warGeopoliticalRisk === "high") {
    warScore = isSafeHaven ? 45 : -45;
    warnings.push(
      `Geopolitical / War Risk (${warHits} headlines): Active conflict/escalation headlines increase sudden volatility and risk-off selling.`
    );
  } else if (warGeopoliticalRisk === "moderate") {
    warScore = isSafeHaven ? 20 : -20;
  } else if (peaceHits > 0) {
    warScore = isSafeHaven ? -15 : 20;
  }

  const clamp = (v: number) => Math.max(-100, Math.min(100, Math.round(v)));
  const cOil = clamp(oilScore);
  const cFin = clamp(financeScore);
  const cStock = clamp(stockScore);
  const cInv = clamp(investmentScore);

  const combinedMacroScore = clamp(
    warScore * 0.25 + cOil * 0.15 + cFin * 0.25 + cStock * 0.2 + cInv * 0.15
  );

  const toBias = (v: number): "bullish" | "bearish" | "neutral" =>
    v >= 15 ? "bullish" : v <= -15 ? "bearish" : "neutral";

  return {
    score: combinedMacroScore,
    warGeopoliticalRisk,
    oilImpact: toBias(cOil),
    financePolicyBias: toBias(cFin),
    stockMarketBias: toBias(cStock),
    investmentFlowBias: toBias(cInv),
    warnings,
    highlightedHeadlines,
  };
}
