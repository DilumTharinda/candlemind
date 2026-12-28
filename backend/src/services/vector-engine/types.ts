import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { EntryZone, MultiTimeframeAlignmentReport, TechnicalSignalsReport, TradeExecutionPlan } from "../trend-follower";
import type { ModelHealthStatus, PositionSizingPlanDto } from "../flame-guard/calibration";
import type { AiRiskReviewDto } from "./gemini";
import type { AgentStepDto, MtfAgreementSummary } from "./multiAgentPipeline";
import type { MacroFundamentalReport } from "./macroFundamentals";
import type {
  CrossAssetCorrelationCheck,
  HtfBiasGateResult,
  MacroEventGateResult,
  TradingSessionContext,
} from "./traderContext";

export const DISCLAIMER =
  "Not financial advice — educational decision support only. CandleMind never places trades automatically.";

export interface TraderContextDto {
  htfGate: HtfBiasGateResult | null;
  session: TradingSessionContext;
  eventGate: MacroEventGateResult;
  crossAsset: CrossAssetCorrelationCheck;
  dealingRangeZone: "discount" | "premium" | "equilibrium" | null;
  oiPriceRegime: string | null;
  fundingExtreme: string | null;
  liquidationTrapWarning?: string | null;
  expectancyWarning?: string | null;
  orderFlowConflictWarning?: string | null;
}

export interface AppliedAiRiskReviewDto extends AiRiskReviewDto {
  applied_confidence_delta: number;
  veto_applied: boolean;
}

export interface PredictionTargetDto {
  target_index: number;
  label: string;
  price: number;
  risk_reward: number;
}

export interface PredictionDto {
  id: string;
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  direction: "long" | "short" | "no_trade";
  entry_price: number;
  stop_loss: number | null;
  risk_reward: number | null;
  confidence: number;
  status:
    | "pending_confirmation"
    | "active"
    | "skipped_low_rr"
    | "hit_tp"
    | "hit_sl"
    | "expired"
    | "untriggered"
    | "manually_closed";
  model_used: string;
  headline: string;
  explanation: string;
  invalidation_basis: string | null;
  no_trade_reason: string | null;
  risk_warnings: string[];
  key_factors: {
    bullish: string[];
    bearish: string[];
  };
  targets: PredictionTargetDto[];
  mtf_alignment: {
    overallBias: "bullish" | "bearish" | "mixed";
    confluenceScore: number;
  } | null;
  technical_summary: {
    rating: string;
    score: number;
    marketStructure: string;
    wyckoffPhase: string;
    regime: string;
  } | null;
  sources_used?: Array<{
    name: string;
    category: "market_data" | "indicators" | "news" | "fundamentals";
    detail: string;
    url?: string | null;
    /** Phase E: Explicitly mark measured exchange/market data vs modeled estimates */
    dataQuality?: "measured" | "modeled";
  }>;
  chart_tools?: {
    orderBlocks: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      time?: number;
      mitigated: boolean;
    }>;
    fairValueGaps: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      time?: number;
      filled: boolean;
    }>;
    supplyDemandZones?: Array<{
      type: "demand" | "supply";
      pattern: "DBR" | "RBR" | "RBD" | "DBD";
      top: number;
      bottom: number;
      time: number;
      fresh: boolean;
      testCount: number;
      strength: "strong" | "moderate";
    }>;
    supportResistance: Array<{
      type: "support" | "resistance";
      price: number;
      strength: string;
    }>;
    fibonacci?: {
      direction: "uptrend" | "downtrend";
      swingHigh: number;
      swingLow: number;
      level50: number;
      oteTop: number;
      oteBottom: number;
      inGoldenPocket: boolean;
    } | null;
    structureEvent?: {
      type: "BOS" | "CHoCH";
      bias: "bullish" | "bearish";
      level: number;
      time: number;
    } | null;
    liquidityPools?: Array<{
      label: string;
      side: "buy_side" | "sell_side";
      price: number;
    }>;
    liquiditySweep?: {
      side: "buy_side" | "sell_side";
      level: number;
      wickExtreme: number;
      hasDisplacement: boolean;
    } | null;
    dealingRange?: {
      high: number;
      low: number;
      equilibrium: number;
      zone: "discount" | "premium" | "equilibrium";
    } | null;
    chartPattern?: {
      name: string;
      bias: "bullish" | "bearish" | "neutral";
      confidence: number;
    } | null;
    regressionChannel?: {
      startTime: number;
      endTime: number;
      midStart: number;
      midEnd: number;
      upperStart: number;
      upperEnd: number;
      lowerStart: number;
      lowerEnd: number;
      r: number;
    } | null;
    fibExtensions?: Array<{ ratio: number; price: number }> | null;
    pivots?: { p: number; r1: number; s1: number } | null;
    vpvrPoc?: number | null;
    supertrend?: { value: number; direction: "bullish" | "bearish" } | null;
    parabolicSar?: { value: number; direction: "bullish" | "bearish" } | null;
    swingWave?: Array<{ time: number; price: number; label: string }> | null;
    activeIndicatorsUsed?: string[];
    playbook?: string;
    selectedIndicators?: string[];
    selectedDrawingTools?: string[];
  } | null;
  agent_steps?: AgentStepDto[];
  mtf_agreement?: MtfAgreementSummary | null;
  /** Phase C: Retest entry zone, holding horizon & scenario framing */
  entry_zone?: EntryZone | null;
  time_horizon_hours?: number | null;
  scenario?: {
    baseCase: string;
    invalidationCase: string;
  } | null;
  /** Phase D & F: Versioned engine, honest calibrated confidence & safeguards */
  engine_version?: string;
  calibrated_confidence?: number;
  scoring_mode?: "trend_following" | "mean_reversion" | "neutral_chop" | null;
  why_this_might_fail?: string[];
  model_health?: ModelHealthStatus | null;
  /** Phase B, C, E & G: Institutional execution plan, asymmetric AI risk review & position sizing */
  execution_plan?: TradeExecutionPlan | null;
  ai_risk_review?: AppliedAiRiskReviewDto | null;
  risk_management?: PositionSizingPlanDto | null;
  trader_context?: TraderContextDto | null;
  cached?: boolean;
  precheck_reason?: string | null;
  disclaimer: string;
  created_at: string;
}


export interface DeterministicVerdict {
  direction: "long" | "short" | "no_trade";
  confidence: number;
  compositeScore: number; // -100 to +100
  noTradeReason: string | null;
  pillars: {
    technicals: number;
    smcStructure: number;
    mtfConfluence: number;
    macroFundamentals: number;
    sentimentFlow: number;
  };
  traderContext?: TraderContextDto;
}

/**
 * Deterministic Multi-Factor Quantitative Decision Engine (v3 Institutional Upgrade).
 * Combines Technicals, SMC Structure (Dealing Range + Displaced Liquidity Sweeps),
 * Top-Down 1W/1D HTF Gate, Session Kill-Zones, Event Blackout Guard, Cross-Asset Correlation,
 * Macro/Geopolitical/Oil/Finance/Stock/Investment Fundamentals, and Real OI/Funding Order Flow.
 * Guarantees identical market data ALWAYS produces the exact same direction & confidence.
 */

export interface StoredPredictionRow {
  id: string;
  symbol: string;
  market: string;
  timeframe: string;
  direction: string;
  entry_price: string | number;
  stop_loss: string | number | null;
  risk_reward: string | number | null;
  confidence: number;
  status: string;
  model_used: string;
  headline: string;
  explanation: string;
  invalidation_basis: string | null;
  no_trade_reason: string | null;
  risk_warnings: string[] | null;
  key_factors: { bullish?: string[]; bearish?: string[] } | null;
  signals_snapshot: {
    mtf_alignment?: PredictionDto["mtf_alignment"];
    mtf_agreement?: PredictionDto["mtf_agreement"];
    technical_summary?: PredictionDto["technical_summary"];
    chart_tools?: PredictionDto["chart_tools"];
    sources_used?: PredictionDto["sources_used"];
    agent_steps?: AgentStepDto[];
    targets?: PredictionTargetDto[];
    entry_zone?: PredictionDto["entry_zone"];
    time_horizon_hours?: PredictionDto["time_horizon_hours"];
    scenario?: PredictionDto["scenario"];
    engine_version?: string;
    calibrated_confidence?: number;
    scoring_mode?: PredictionDto["scoring_mode"];
    why_this_might_fail?: string[];
    model_health?: PredictionDto["model_health"];
    execution_plan?: PredictionDto["execution_plan"];
    ai_risk_review?: PredictionDto["ai_risk_review"];
    risk_management?: PredictionDto["risk_management"];
    trader_context?: PredictionDto["trader_context"];
  } | null;
  agent_steps?: AgentStepDto[] | null;
  created_at: string;
  prediction_targets?: Array<{
    target_index: number;
    label: string;
    price: string | number;
    risk_reward: string | number;
  }>;
}


export interface PersistedChatMessageDto {
  id: string;
  prediction_id: string;
  role: "user" | "assistant";
  content: string;
  model_used: string | null;
  revised_prediction_id: string | null;
  created_at: string;
}

