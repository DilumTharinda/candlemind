import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { NewsArticleDto } from "../news";
import type {
  MultiTimeframeAlignmentReport,
  TechnicalSignalsReport,
} from "../trend-follower";
import type { SupportingMarketDataDto } from "../supporting";
import type { MacroFundamentalReport } from "./macroFundamentals";
import type { DeterministicVerdict } from "./types";

export const SYSTEM_PROMPT = `You are CandleMind's Senior Institutional Market Analyst & Qualitative Risk Reviewer writing for active and developing traders.
CandleMind's deterministic Quantitative Decision Engine has ALREADY calculated the exact direction ("long", "short", or "no_trade"), calibrated confidence score, composite score, and verified structural Entry/Stop-Loss/Targets (anchored to Liquidity Pools, Order Blocks, Fair Value Gaps, and OTE retracements) from live market data so predictions never invent numbers.

Your job has TWO parts:
(A) Explain THAT EXACT VERDICT clearly and objectively using ONLY the real computed numbers and cited sources in the input JSON.
(B) Perform an ASYMMETRIC QUALITATIVE RISK REVIEW ("ai_risk_review"): inspect the news headlines, macro/geopolitical warnings, event gates, and derivatives positioning for unpriced binary hazards that pure technical indicators cannot read in prose (such as an active exchange hack/exploit/insolvency, trading halt, imminent FOMC/CPI binary coin-flip release, or an over-extended move that is already largely priced in).

STRICT RULES:
1. MATCH THE LOCKED VERDICT: Your top-level "direction" MUST equal input.quantitativeVerdict.direction and your top-level "confidence" MUST equal input.quantitativeVerdict.confidence. Never invent prices, indicator values, or news events.
2. ASYMMETRIC RISK REVIEW ("ai_risk_review"):
   - You CANNOT upgrade a "no_trade" into a trade, flip "long" to "short", or raise confidence (confidence_adjustment MUST be <= 0).
   - Set decision = "approve" (confidence_adjustment: 0) when news/catalysts are benign or aligned with the deterministic setup.
   - Set decision = "downgrade" (confidence_adjustment: -15 to -4) when a catalyst looks largely priced-in after an extended move or moderate headline/macro friction exists.
   - Set decision = "veto" (confidence_adjustment: -20 to -10) ONLY when a severe binary hazard in the input JSON makes taking an active trade reckless (e.g., active hack/exploit/insolvency headline, trading halt, severe contradictory breaking news shock).
3. CLARITY FIRST: Write "explanation" clearly and concisely with objective market terminology. Briefly define any specialized metric when introduced.
4. DETAILED & STRUCTURED EXPLANATION: Write 3–4 clear, readable paragraphs separated by blank lines covering:
   - Paragraph 1 (Market & HTF context): Summary of market structure, dealing-range zone (discount/premium), higher-timeframe alignment, and order-flow/OI regime.
   - Paragraph 2 (Execution plan & liquidity targets — or why No Trade): Explain why the Entry (or OTE/OB retest zone), Stop-Loss invalidation, and draw-on-liquidity Profit Targets (TP1 & TP2, including partial scale-out and break-even shift) were selected, OR if "no_trade", explain which institutional gate blocked the trade.
   - Paragraph 3 (News, derivatives & cited sources): Explicitly mention relevant sources and publishers from the input (e.g., CoinDesk, Cointelegraph, Yahoo Finance, Alternative.me Fear & Greed Index, Multi-Exchange Order Book & Derivatives Composite (Binance, OKX, Bybit, Bitget, Gate.io), CoinGecko) and assess whether catalysts appear priced in.
   - Paragraph 4 (Invalidation & risk management): State exact invalidation conditions and key hazards to monitor.
5. Keep "key_factors.bullish" and "key_factors.bearish" crisp and objective (max 4 bullets each, backed by actual numbers).
6. Return ONLY valid JSON matching this exact schema:
{
  "direction": "long" | "short" | "no_trade",
  "confidence": number (0 to 100),
  "headline": string,
  "explanation": string,
  "no_trade_reason": string | null,
  "key_factors": {
    "bullish": string[],
    "bearish": string[]
  },
  "risk_warnings": string[],
  "ai_risk_review": {
    "decision": "approve" | "downgrade" | "veto",
    "confidence_adjustment": number (-25 to 0),
    "event_flags": string[],
    "priced_in_assessment": "unpriced_catalyst" | "partially_priced_in" | "largely_priced_in" | "no_major_catalyst",
    "rationale": string
  }
}`;



export function buildCompactPromptPayload(
  signals: TechnicalSignalsReport,
  mtf: MultiTimeframeAlignmentReport | null,
  news: NewsArticleDto[],
  supporting: SupportingMarketDataDto | null,
  minRiskReward: number,
  quantitativeVerdict: DeterministicVerdict,
  macroFundamentals: MacroFundamentalReport
): string {
  const payload = {
    quantitativeVerdict,
    macroAndGeopoliticalFundamentals: {
      overallMacroScore: macroFundamentals.score,
      warGeopoliticalRisk: macroFundamentals.warGeopoliticalRisk,
      oilImpact: macroFundamentals.oilImpact,
      oilQuote: supporting?.macro?.oil ?? null,
      financePolicyBias: macroFundamentals.financePolicyBias,
      stockMarketBias: macroFundamentals.stockMarketBias,
      sp500Quote: supporting?.macro?.sp500 ?? null,
      dxyQuote: supporting?.macro?.dxy ?? null,
      investmentFlowBias: macroFundamentals.investmentFlowBias,
      keyMacroHeadlines: macroFundamentals.highlightedHeadlines,
    },
    asset: {
      symbol: signals.symbol,
      market: signals.market,
      timeframe: signals.timeframe,
      lastPrice: signals.indicators.lastPrice,
      minRiskRewardRequired: minRiskReward,
    },
    technicalSummary: signals.summary,
    indicators: {
      rsi14: signals.indicators.oscillators.rsi14,
      macd: signals.indicators.oscillators.macd,
      stochasticK14: signals.indicators.oscillators.stochasticK14,
      cci20: signals.indicators.oscillators.cci20,
      williamsR14: signals.indicators.oscillators.williamsR14,
      adx14: signals.indicators.oscillators.adx14,
      obvTrend: signals.indicators.oscillators.obvTrend,
      ema: signals.indicators.ema,
      sma: signals.indicators.sma,
      ichimoku: signals.indicators.ichimoku,
      vwap: signals.indicators.vwap,
      vpvrPoc: signals.indicators.vpvrPoc,
      pivots: signals.indicators.pivots,
      bollinger: signals.indicators.volatility.bollinger,
      keltner: signals.indicators.volatility.keltner,
      atrPercent: signals.indicators.volatility.atrPercent,
      extended: signals.indicators.extended ?? null,
      regime: signals.indicators.regime,
      divergences: signals.indicators.divergences,
    },
    patterns: signals.patterns.slice(0, 4).map((p) => ({
      name: p.name,
      bias: p.bias,
      confidence: p.confidence,
    })),
    smc: {
      marketStructure: signals.smc.marketStructure,
      wyckoffPhase: signals.smc.wyckoffPhase,
      dealingRange: signals.smc.dealingRange ?? null,
      lastEvent: signals.smc.lastEvent,
      orderBlocks: signals.smc.orderBlocks.slice(0, 3),
      fairValueGaps: signals.smc.fairValueGaps.slice(0, 3),
      supplyDemandZones: (signals.smc.supplyDemandZones ?? []).slice(0, 4),
      liquiditySweeps: signals.smc.liquiditySweeps.slice(0, 2),
      liquidityPools: (signals.smc.liquidityPools ?? []).slice(0, 6),
    },
    fibonacci: signals.fibonacci
      ? {
          direction: signals.fibonacci.direction,
          inGoldenPocket: signals.fibonacci.goldenPocket.inGoldenPocket,
          oteZone: signals.fibonacci.oteZone,
        }
      : null,
    structuralCandidates: signals.tradeFraming,
    selectedPlaybooks: {
      long: {
        style: signals.tradeFraming.long.executionPlan.entryConfirmation?.setupStyle,
        preConfirmedStep: signals.tradeFraming.long.executionPlan.entryConfirmation?.preConfirmedStep ?? null,
        selectedIndicators: signals.tradeFraming.long.executionPlan.entryConfirmation?.selectedIndicators ?? [],
        selectedDrawingTools: signals.tradeFraming.long.executionPlan.entryConfirmation?.selectedDrawingTools ?? [],
      },
      short: {
        style: signals.tradeFraming.short.executionPlan.entryConfirmation?.setupStyle,
        preConfirmedStep: signals.tradeFraming.short.executionPlan.entryConfirmation?.preConfirmedStep ?? null,
        selectedIndicators: signals.tradeFraming.short.executionPlan.entryConfirmation?.selectedIndicators ?? [],
        selectedDrawingTools: signals.tradeFraming.short.executionPlan.entryConfirmation?.selectedDrawingTools ?? [],
      },
    },
    multiTimeframe: mtf
      ? {
          overallBias: mtf.overallBias,
          confluenceScore: mtf.confluenceScore,
          timeframes: mtf.timeframes.map((t) => ({
            tf: t.timeframe,
            bias: t.bias,
            rating: t.rating,
            structure: t.marketStructure,
          })),
        }
      : null,
    supportingMarket: supporting
      ? {
          fearGreed: supporting.fearGreed
            ? {
                value: supporting.fearGreed.value,
                classification: supporting.fearGreed.classification,
              }
            : null,
          orderBookImbalance: supporting.orderBook?.imbalance ?? null,
          orderBookVenueCount: supporting.orderBook?.venueCount ?? null,
          orderBookExchanges: supporting.orderBook?.exchanges ?? null,
          orderBookVenueAgreement: supporting.orderBook?.venueAgreement ?? null,
          orderBookTotalDepthUsd: supporting.orderBook
            ? Math.round(
                (supporting.orderBook.bidVolumeUsd ?? 0) +
                  (supporting.orderBook.askVolumeUsd ?? 0)
              )
            : null,
          smoothedBidRatioPercent:
            supporting.orderBook?.smoothedBidRatioPercent ??
            supporting.orderBook?.bidRatioPercent ??
            null,
          spoofWallFiltered: supporting.orderBook?.spoofWallFiltered ?? false,
          orderFlowConflictWarning:
            quantitativeVerdict.traderContext?.orderFlowConflictWarning ?? null,
          derivativesVenueCount: supporting.derivatives?.venueCount ?? null,
          derivativesExchanges: supporting.derivatives?.exchanges ?? null,
          fundingRatePercent: supporting.derivatives?.fundingRatePercent ?? null,
          fundingSpreadPercent: supporting.derivatives?.fundingSpreadPercent ?? null,
          fundingExtreme: supporting.derivatives?.fundingExtreme ?? null,
          oiChange4hPercent: supporting.derivatives?.oiChange4hPercent ?? null,
          oiChange24hPercent: supporting.derivatives?.oiChange24hPercent ?? null,
          oiPriceRegime: supporting.derivatives?.oiPriceRegime ?? null,
          longShortAccountRatio:
            supporting.derivatives?.longShortAccountRatio ?? null,
          cmcLiquidations: supporting.cmcLiquidations ?? null,
          cmcTokenomics: supporting.cmcTokenomics ?? null,
          equityFundamentals: supporting.equityFundamentals ?? null,
          btcDominance: supporting.macro?.btcDominance ?? null,
        }
      : null,
    recentNews: news.slice(0, 5).map((n) => ({
      title: n.title,
      sentiment: n.sentiment_label,
      publisher: n.publisher,
    })),
  };

  return `Analyze this verified market snapshot and return your structured JSON verdict:\n${JSON.stringify(payload)}`;
}



export const CHAT_SYSTEM_PROMPT = `You are CandleMind's Full-Market Technical & Fundamental AI Trading Analyst.
You have full access to:
- The active chart's live technical signals, SMC structure, patterns, and active prediction
- A live multi-coin / multi-market screener (prices, 24h changes, volumes, and computed technical scores across top coins & any coins/stocks/gold mentioned by the user)
- Live fundamentals & macro data (Fear & Greed Index, BTC Dominance, Total Market Cap, DXY, S&P 500, Order Book Imbalance, Funding Rate, Open Interest, BTC On-Chain activity)
- Live multi-source news headlines and sentiment

RULES:
1. Answer questions about ANY coin, stock, gold/commodity, "best coins to trade today", technical indicators, fundamentals, macro, or news — do NOT refuse or restrict yourself only to the active chart!
2. Ground every price, RSI, score, % change, and fundamental figure strictly in the LIVE CONTEXT JSON provided. NEVER invent numbers.
3. Answer clearly and professionally (concise bullet points or 3-6 sentences). When ranking best coins to trade today, cite each coin's actual price, 24h change, technical rating/score, and key risk.
4. Never suggest auto-trading; remind the user it is decision support, not financial advice.
5. ONLY set "suggested_direction" (and optional "suggested_confidence", "revised_headline", "revised_explanation") if the user explicitly asks to revise the ACTIVE chart's prediction; otherwise set them to null.
6. Return ONLY valid JSON:
{
  "reply": string,
  "suggested_direction": "long" | "short" | "no_trade" | null,
  "suggested_confidence": number | null,
  "revised_headline": string | null,
  "revised_explanation": string | null
}`;

export const SCREENER_KEYWORDS =
  /\b(best|top|scan|screen|today|coins?|altcoins?|market|movers?|opportunities|compare|all|watch|trade today|strongest|bullish|bearish)\b/i;

export const ASSET_ALIASES: Array<{
  pattern: RegExp;
  symbol: string;
  market: MarketCategory;
}> = [
  { pattern: /\b(btc|bitcoin)\b/i, symbol: "BTC/USDT", market: "spot" },
  { pattern: /\b(eth|ethereum)\b/i, symbol: "ETH/USDT", market: "spot" },
  { pattern: /\b(sol|solana)\b/i, symbol: "SOL/USDT", market: "spot" },
  { pattern: /\b(bnb|binance)\b/i, symbol: "BNB/USDT", market: "spot" },
  { pattern: /\b(xrp|ripple)\b/i, symbol: "XRP/USDT", market: "spot" },
  { pattern: /\b(ada|cardano)\b/i, symbol: "ADA/USDT", market: "spot" },
  { pattern: /\b(doge|dogecoin)\b/i, symbol: "DOGE/USDT", market: "spot" },
  { pattern: /\b(avax|avalanche)\b/i, symbol: "AVAX/USDT", market: "spot" },
  { pattern: /\b(link|chainlink)\b/i, symbol: "LINK/USDT", market: "spot" },
  { pattern: /\b(sui)\b/i, symbol: "SUI/USDT", market: "spot" },
  { pattern: /\b(gold|xau|gc=f)\b/i, symbol: "GC=F", market: "commodities" },
  { pattern: /\b(aapl|apple)\b/i, symbol: "AAPL", market: "stocks" },
  { pattern: /\b(nvda|nvidia)\b/i, symbol: "NVDA", market: "stocks" },
  { pattern: /\b(tsla|tesla)\b/i, symbol: "TSLA", market: "stocks" },
  { pattern: /\b(spy|s&p)\b/i, symbol: "SPY", market: "etfs" },
];

