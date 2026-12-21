import { z } from "zod";

export const GeminiVerdictSchema = z.object({
  direction: z.enum(["long", "short", "no_trade"]),
  confidence: z.number().min(0).max(100),
  headline: z.string().min(5).max(180),
  explanation: z.string().min(20).max(4000),
  no_trade_reason: z.string().max(800).nullable().optional(),
  key_factors: z.object({
    bullish: z.array(z.string().max(260)).max(6).default([]),
    bearish: z.array(z.string().max(260)).max(6).default([]),
  }),
  risk_warnings: z.array(z.string().max(280)).max(6).default([]),
});

export type GeminiPredictionVerdict = z.infer<typeof GeminiVerdictSchema>;

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const SUPPORTED_AI_MODEL_IDS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
] as const;

export type SupportedAiModelId = (typeof SUPPORTED_AI_MODEL_IDS)[number];

export interface AiModelOption {
  id: SupportedAiModelId;
  name: string;
  provider: "Google Gemini";
  tier: "Free-Tier Recommended" | "Balanced" | "Lightweight" | "Legacy";
  speed: "Fastest" | "Balanced" | "Fast";
  description: string;
}

export const AI_MODEL_CATALOG: AiModelOption[] = [
  {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    provider: "Google Gemini",
    tier: "Free-Tier Recommended",
    speed: "Fastest",
    description:
      "Default model. Low latency and ideal for free-tier quotas with clear, structured market synthesis.",
  },
  {
    id: "gemini-3.5-flash",
    name: "Gemini 3.5 Flash",
    provider: "Google Gemini",
    tier: "Balanced",
    speed: "Balanced",
    description:
      "Deeper multi-factor reasoning for complex setups and nuanced chat challenges.",
  },
  {
    id: "gemini-2.5-flash-lite",
    name: "Gemini 2.5 Flash-Lite",
    provider: "Google Gemini",
    tier: "Lightweight",
    speed: "Fastest",
    description:
      "Ultra-lightweight fallback model when you prefer minimal token overhead.",
  },
  {
    id: "gemini-2.0-flash",
    name: "Gemini 2.0 Flash",
    provider: "Google Gemini",
    tier: "Legacy",
    speed: "Fast",
    description:
      "Legacy fast model kept available for compatibility and automatic fallback.",
  },
];

const FALLBACK_MODELS = [...SUPPORTED_AI_MODEL_IDS];

function buildAiStudioEndpoint(model: string): string {
  const cleanModel = encodeURIComponent(model.replace(/^models\//, ""));
  return `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent`;
}

function buildVertexExpressEndpoint(apiKey: string, model: string): string {
  const cleanModel = encodeURIComponent(model.replace(/^models\//, ""));
  const cleanKey = encodeURIComponent(apiKey.trim());
  return `https://aiplatform.googleapis.com/v1/publishers/google/models/${cleanModel}:generateContent?key=${cleanKey}`;
}

async function postGeminiWithFallback(
  apiKey: string,
  preferredModel: string,
  body: Record<string, unknown>
): Promise<{ res: Response; modelUsed: string }> {
  const cleanKey = apiKey.trim();
  const primaryModel = preferredModel.replace(/^models\//, "");
  const candidates = Array.from(new Set([primaryModel, ...FALLBACK_MODELS]));

  let lastRes: Response | null = null;
  let lastModel = primaryModel;

  // 1. Try Google AI Studio (generativelanguage.googleapis.com) across model fallback chain
  for (const model of candidates) {
    lastModel = model;
    const aiStudioRes = await fetch(buildAiStudioEndpoint(model), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": cleanKey,
      },
      body: JSON.stringify(body),
    });

    if (aiStudioRes.ok) {
      return { res: aiStudioRes, modelUsed: model };
    }

    lastRes = aiStudioRes;

    // Only continue trying fallback models on 404 (deprecated/unavailable model)
    if (aiStudioRes.status !== 404) {
      break;
    }
  }

  // 2. If AI Studio rejected an AQ. key with 401/403, try Vertex AI Express Mode as secondary fallback
  if (
    lastRes &&
    cleanKey.startsWith("AQ.") &&
    (lastRes.status === 401 || lastRes.status === 403)
  ) {
    const vertexRes = await fetch(
      buildVertexExpressEndpoint(cleanKey, primaryModel),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    if (vertexRes.ok) {
      return { res: vertexRes, modelUsed: primaryModel };
    }
  }

  return { res: lastRes as Response, modelUsed: lastModel };
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

export async function callGeminiStructuredPrediction(options: {
  apiKey: string;
  model?: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ verdict: GeminiPredictionVerdict; modelUsed: string }> {
  const requestedModel = (options.model?.trim() || DEFAULT_GEMINI_MODEL).replace(
    /^models\//,
    ""
  );

  const { res, modelUsed } = await postGeminiWithFallback(
    options.apiKey,
    requestedModel,
    {
      systemInstruction: {
        parts: [{ text: options.systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: options.userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 2200,
        responseMimeType: "application/json",
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Gemini API HTTP ${res.status}: ${errText.slice(0, 240)}`
    );
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };

  const rawText = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!rawText) {
    throw new Error("Gemini API returned an empty response.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripJsonFences(rawText));
  } catch {
    throw new Error("Gemini API returned malformed JSON.");
  }

  const validated = GeminiVerdictSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(
      `Gemini verdict failed schema validation: ${validated.error.issues[0]?.message ?? "invalid format"}`
    );
  }

  return {
    verdict: validated.data,
    modelUsed,
  };
}

export const GeminiChatReplySchema = z.object({
  reply: z.string().min(5).max(3000),
  suggested_direction: z.enum(["long", "short", "no_trade"]).nullable().optional(),
  suggested_confidence: z.number().min(0).max(100).nullable().optional(),
  revised_headline: z.string().max(180).nullable().optional(),
  revised_explanation: z.string().max(2000).nullable().optional(),
});

export type GeminiChatReply = z.infer<typeof GeminiChatReplySchema>;

export async function callGeminiAnalystChat(options: {
  apiKey: string;
  model?: string;
  systemPrompt: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  userMessage: string;
}): Promise<{ chat: GeminiChatReply; modelUsed: string }> {
  const requestedModel = (options.model?.trim() || DEFAULT_GEMINI_MODEL).replace(
    /^models\//,
    ""
  );

  const contents = [
    ...options.history.slice(-10).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    {
      role: "user",
      parts: [{ text: options.userMessage }],
    },
  ];

  const { res, modelUsed } = await postGeminiWithFallback(
    options.apiKey,
    requestedModel,
    {
      systemInstruction: {
        parts: [{ text: options.systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 1000,
        responseMimeType: "application/json",
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Gemini API HTTP ${res.status}: ${errText.slice(0, 240)}`
    );
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };

  const rawText = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!rawText) {
    throw new Error("Gemini API returned an empty chat response.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripJsonFences(rawText));
  } catch {
    // Graceful plain-text fallback if model ignores JSON mime
    return {
      chat: { reply: rawText.slice(0, 2500) },
      modelUsed,
    };
  }

  const validated = GeminiChatReplySchema.safeParse(parsedJson);
  if (!validated.success) {
    return {
      chat: { reply: rawText.slice(0, 2500) },
      modelUsed,
    };
  }

  return {
    chat: validated.data,
    modelUsed,
  };
}
