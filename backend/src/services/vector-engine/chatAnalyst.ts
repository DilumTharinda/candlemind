import { createSupabaseAdminClient } from "../../db/supabase";
import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import {
  fetchCandlesFromExchange,
  fetchSupportedSymbolsWithTickers,
  isCryptoMarket,
  toCryptoUsdSymbol,
} from "../exchange/marketData";
import { fetchAggregatedNews, type NewsArticleDto } from "../news";
import {
  analyzeMultiTimeframeAlignment,
  analyzeTechnicalSignals,
  dropFormingCandle,
  dtoToBars,
  type TechnicalSignalsReport,
} from "../trend-follower";
import { fetchSupportingMarketData } from "../supporting";
import { callGeminiAnalystChat, DEFAULT_GEMINI_MODEL } from "./gemini";
import { analyzeMacroFundamentals } from "./macroFundamentals";
import { computeDeterministicVerdict } from "./deterministicVerdict";
import { generateGroundedPrediction } from "./orchestrator";
import {
  ASSET_ALIASES,
  CHAT_SYSTEM_PROMPT,
  SCREENER_KEYWORDS,
} from "./prompts";
import { getUserPredictionById, persistPrediction } from "./repository";
import { applyRiskRewardGateAndAssemble } from "../flame-guard/riskGate";
import type { PersistedChatMessageDto, PredictionDto } from "./types";

export async function chatWithChartAnalyst(options: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  message: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  activePrediction?: PredictionDto | null;
  minRiskReward?: number;
  preferredModel?: string;
  env?: Env;
}): Promise<{
  reply: string;
  model_used: string;
  revised_prediction: PredictionDto | null;
}> {
  const {
    symbol,
    market,
    timeframe,
    message,
    history,
    activePrediction,
    minRiskReward = 1.5,
    preferredModel,
    env,
  } = options;

  if (!env?.GEMINI_API_KEY) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Add a free Gemini API key in .env to use AI Chat."
    );
    (err as Error & { code?: string }).code = "AI_NOT_CONFIGURED";
    throw err;
  }

  // Detect any specific coins/stocks/gold mentioned in the user's message
  const mentionedAssets = ASSET_ALIASES.filter(
    (a) => a.pattern.test(message) && a.symbol !== symbol
  ).slice(0, 4);

  const wantsMarketScreen =
    SCREENER_KEYWORDS.test(message) || mentionedAssets.length === 0;

  // Determine which extra assets to run live Phase 5 technical screening on
  const extraTargets: Array<{ symbol: string; market: MarketCategory }> = [
    ...mentionedAssets.map((a) => ({ symbol: a.symbol, market: a.market })),
  ];
  if (wantsMarketScreen) {
    for (const defaultSym of [
      "BTC/USDT",
      "ETH/USDT",
      "SOL/USDT",
      "BNB/USDT",
      "XRP/USDT",
      "DOGE/USDT",
    ]) {
      if (
        defaultSym !== symbol &&
        !extraTargets.some((t) => t.symbol === defaultSym) &&
        extraTargets.length < 5
      ) {
        extraTargets.push({ symbol: defaultSym, market: "spot" });
      }
    }
  }

  // Fetch active chart signals, multi-coin tickers, fundamentals/macro, news, and extra asset technicals in parallel
  const [
    activeCandlesR,
    tickersR,
    supportingR,
    newsR,
    extraSignalsList,
  ] = await Promise.all([
    fetchCandlesFromExchange(
      isCryptoMarket(market) ? toCryptoUsdSymbol(symbol) : symbol,
      timeframe,
      200,
      market,
      undefined,
      isCryptoMarket(market) ? "usd_index" : undefined
    ).catch(() => []),
    fetchSupportedSymbolsWithTickers("spot").catch(() => []),
    fetchSupportingMarketData(symbol, env).catch(() => null),
    fetchAggregatedNews({ env, limit: 8 }).catch(() => ({
      articles: [] as NewsArticleDto[],
      sourcesUsed: [],
    })),
    Promise.all(
      extraTargets.map(async (target) => {
        try {
          const isCryptoTarget = isCryptoMarket(target.market);
          const barsDto = await fetchCandlesFromExchange(
            isCryptoTarget ? toCryptoUsdSymbol(target.symbol) : target.symbol,
            timeframe,
            120,
            target.market,
            undefined,
            isCryptoTarget ? "usd_index" : undefined
          );
          if (barsDto.length < 30) return null;
          const rep = analyzeTechnicalSignals(
            target.symbol,
            target.market,
            timeframe,
            dtoToBars(barsDto)
          );
          return {
            symbol: target.symbol,
            market: target.market,
            price: rep.indicators.lastPrice,
            rating: rep.summary.rating,
            score: rep.summary.score,
            bias: rep.summary.bias,
            rsi14: rep.indicators.oscillators.rsi14,
            structure: rep.smc.marketStructure,
            wyckoff: rep.smc.wyckoffPhase,
            regime: rep.indicators.regime.regime,
            topPattern: rep.patterns[0]?.name ?? null,
            longRR1: rep.tradeFraming.long.riskReward1,
            shortRR1: rep.tradeFraming.short.riskReward1,
          };
        } catch {
          return null;
        }
      })
    ),
  ]);

  let signals: TechnicalSignalsReport | null = null;
  if (activeCandlesR.length >= 30) {
    signals = analyzeTechnicalSignals(
      symbol,
      market,
      timeframe,
      dtoToBars(activeCandlesR)
    );
  }

  const marketTickers = tickersR.slice(0, 15).map((t) => ({
    symbol: t.symbol,
    price: t.price,
    change24hPct: t.change_24h_percent,
    volume24h: t.volume_24h,
  }));

  const screenedAssets = extraSignalsList.filter(Boolean);

  const contextBlock = JSON.stringify({
    activeChart: {
      symbol,
      market,
      timeframe,
      activePrediction: activePrediction
        ? {
            direction: activePrediction.direction,
            entry_price: activePrediction.entry_price,
            stop_loss: activePrediction.stop_loss,
            targets: activePrediction.targets,
            confidence: activePrediction.confidence,
            headline: activePrediction.headline,
            explanation: activePrediction.explanation,
            risk_warnings: activePrediction.risk_warnings,
            agent_steps: activePrediction.agent_steps ?? [],
          }
        : null,
      liveSignals: signals
        ? {
            lastPrice: signals.indicators.lastPrice,
            rating: signals.summary,
            rsi14: signals.indicators.oscillators.rsi14,
            macd: signals.indicators.oscillators.macd,
            marketStructure: signals.smc.marketStructure,
            wyckoffPhase: signals.smc.wyckoffPhase,
            regime: signals.indicators.regime.regime,
            patterns: signals.patterns.slice(0, 3).map((p) => p.name),
            structuralCandidates: signals.tradeFraming,
          }
        : null,
    },
    multiAssetTechnicalScreener: screenedAssets,
    liveCryptoMarketTickers: marketTickers,
    fundamentalsAndMacro: supportingR
      ? {
          fearGreed: supportingR.fearGreed,
          macro: supportingR.macro,
          orderBook: supportingR.orderBook,
          derivatives: supportingR.derivatives,
        }
      : null,
    latestMarketNews: newsR.articles.slice(0, 6).map((n) => ({
      title: n.title,
      sentiment: n.sentiment_label,
      publisher: n.publisher,
      symbols: n.related_symbols,
    })),
  });

  const { chat, modelUsed } = await callGeminiAnalystChat({
    apiKey: env.GEMINI_API_KEY,
    model: preferredModel?.trim() || env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    systemPrompt: `${CHAT_SYSTEM_PROMPT}\n\nLIVE CONTEXT:\n${contextBlock}`,
    history,
    userMessage: message,
  });

  let revisedPrediction: PredictionDto | null = null;
  if (
    chat.suggested_direction &&
    signals &&
    (activePrediction || chat.revised_explanation)
  ) {
    revisedPrediction = applyRiskRewardGateAndAssemble({
      id: activePrediction?.id ?? crypto.randomUUID(),
      symbol,
      market,
      timeframe,
      minRiskReward,
      modelUsed,
      verdict: {
        direction: chat.suggested_direction,
        confidence:
          chat.suggested_confidence ?? activePrediction?.confidence ?? 60,
        headline:
          chat.revised_headline ??
          activePrediction?.headline ??
          `Revised ${chat.suggested_direction.toUpperCase()} view on ${symbol}`,
        explanation:
          chat.revised_explanation ?? chat.reply,
        no_trade_reason:
          chat.suggested_direction === "no_trade" ? chat.reply : null,
        key_factors: activePrediction?.key_factors ?? {
          bullish: [],
          bearish: [],
        },
        risk_warnings: activePrediction?.risk_warnings ?? [],
      },
      signals,
      mtf: null,
      supporting: null,
    });
  }

  return {
    reply: chat.reply,
    model_used: modelUsed,
    revised_prediction: revisedPrediction,
  };
}


export async function listPredictionChatMessages(
  userId: string,
  predictionId: string,
  env?: Env
): Promise<PersistedChatMessageDto[]> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return [];
  try {
    const supabase = createSupabaseAdminClient(env);
    const { data, error } = await supabase
      .from("prediction_chat_messages")
      .select(
        "id, prediction_id, role, content, model_used, revised_prediction_id, created_at"
      )
      .eq("user_id", userId)
      .eq("prediction_id", predictionId)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error || !data) return [];
    return (data as PersistedChatMessageDto[]).map((m) => ({
      id: m.id,
      prediction_id: m.prediction_id,
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
      model_used: m.model_used ?? null,
      revised_prediction_id: m.revised_prediction_id ?? null,
      created_at: m.created_at,
    }));
  } catch {
    return [];
  }
}

export async function clearPredictionChatMessages(
  userId: string,
  predictionId: string,
  env?: Env
): Promise<boolean> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return true;
  try {
    const supabase = createSupabaseAdminClient(env);
    const { error } = await supabase
      .from("prediction_chat_messages")
      .delete()
      .eq("user_id", userId)
      .eq("prediction_id", predictionId);
    if (error) {
      if (error.message?.includes("prediction_chat_messages")) return true;
      console.warn("Failed to clear prediction chat messages:", error.message);
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

export async function chatOnSavedPrediction(options: {
  userId: string;
  predictionId: string;
  message: string;
  minRiskReward?: number;
  preferredModel?: string;
  env?: Env;
}): Promise<{
  reply: string;
  model_used: string;
  revised_prediction: PredictionDto | null;
  messages: PersistedChatMessageDto[];
}> {
  const { userId, predictionId, message, minRiskReward, preferredModel, env } =
    options;

  const prediction = await getUserPredictionById(userId, predictionId, env);
  if (!prediction) {
    const err = new Error("Prediction not found.");
    (err as Error & { code?: string }).code = "NOT_FOUND";
    throw err;
  }

  const existingMessages = await listPredictionChatMessages(
    userId,
    predictionId,
    env
  );

  const history = existingMessages.slice(-16).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const chatRes = await chatWithChartAnalyst({
    symbol: prediction.symbol,
    market: prediction.market,
    timeframe: prediction.timeframe,
    message,
    history,
    activePrediction: prediction,
    minRiskReward: minRiskReward ?? 1.5,
    preferredModel,
    env,
  });

  // If AI proposed a revised prediction that cleared FR-15, persist it as a new row linked to this message
  let revisedSaved: PredictionDto | null = null;
  if (chatRes.revised_prediction) {
    const revisedWithAgents: PredictionDto = {
      ...chatRes.revised_prediction,
      id: crypto.randomUUID(),
      agent_steps: prediction.agent_steps ?? [],
      mtf_agreement: prediction.mtf_agreement ?? null,
    };
    const savedRevisedId = await persistPrediction(
      userId,
      revisedWithAgents,
      env,
      null
    );
    revisedSaved = { ...revisedWithAgents, id: savedRevisedId };
  }

  // Persist user & assistant messages (graceful fallback if migration 0006 isn't applied yet)
  const nowIso = new Date().toISOString();
  const userMsg: PersistedChatMessageDto = {
    id: crypto.randomUUID(),
    prediction_id: predictionId,
    role: "user",
    content: message,
    model_used: null,
    revised_prediction_id: null,
    created_at: nowIso,
  };
  const assistantMsg: PersistedChatMessageDto = {
    id: crypto.randomUUID(),
    prediction_id: predictionId,
    role: "assistant",
    content: chatRes.reply,
    model_used: chatRes.model_used,
    revised_prediction_id: revisedSaved?.id ?? null,
    created_at: new Date(Date.now() + 1).toISOString(),
  };

  let persisted = false;
  if (env?.SUPABASE_URL && env?.SUPABASE_SECRET_KEY) {
    try {
      const supabase = createSupabaseAdminClient(env);
      const { error } = await supabase
        .from("prediction_chat_messages")
        .insert([
          {
            id: userMsg.id,
            prediction_id: predictionId,
            user_id: userId,
            role: "user",
            content: message,
            model_used: null,
            revised_prediction_id: null,
          },
          {
            id: assistantMsg.id,
            prediction_id: predictionId,
            user_id: userId,
            role: "assistant",
            content: chatRes.reply,
            model_used: chatRes.model_used,
            revised_prediction_id: revisedSaved?.id ?? null,
          },
        ]);
      if (!error) persisted = true;
    } catch {
      // ignore if table not yet migrated
    }
  }

  const messages = persisted
    ? await listPredictionChatMessages(userId, predictionId, env)
    : [...existingMessages, userMsg, assistantMsg];

  return {
    reply: chatRes.reply,
    model_used: chatRes.model_used,
    revised_prediction: revisedSaved,
    messages,
  };
}
