import { z } from "zod";

import { fetchWithTimeout } from "../../lib/http";

const GEMINI_TIMEOUT_MS = 28_000;

export const AiRiskReviewSchema = z.object({
  decision: z.enum(["approve", "downgrade", "veto"]).default("approve"),
  confidence_adjustment: z.number().min(-25).max(15).default(0),
  event_flags: z.array(z.string().max(90)).max(5).default([]),
  priced_in_assessment: z
    .enum([
      "unpriced_catalyst",
      "partially_priced_in",
      "largely_priced_in",
      "no_major_catalyst",
    ])
    .default("no_major_catalyst"),
  rationale: z.string().max(360).default(""),
});

export type AiRiskReviewDto = z.infer<typeof AiRiskReviewSchema>;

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
  ai_risk_review: AiRiskReviewSchema.optional(),
});

export type GeminiPredictionVerdict = z.infer<typeof GeminiVerdictSchema>;

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const SUPPORTED_AI_MODEL_IDS = [
  "gemini-4-neon",
  "gemini-4-carbon",
  "gemini-helium",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
] as const;

export type SupportedAiModelId = (typeof SUPPORTED_AI_MODEL_IDS)[number];

/** Maps legacy/short aliases to their exact Google AI Studio model IDs */
const MODEL_ID_ALIASES: Record<string, SupportedAiModelId> = {
  "gemini-neon": "gemini-4-neon",
  "gemini-carbon": "gemini-4-carbon",
};

export function normalizeGeminiModelId(raw?: string | null): string {
  const clean = (raw?.trim() || DEFAULT_GEMINI_MODEL).replace(/^models\//, "");
  return MODEL_ID_ALIASES[clean] ?? clean;
}

export interface AiModelOption {
  id: SupportedAiModelId;
  name: string;
  provider: "Google Gemini";
  tier: "Flagship" | "Free Tier" | "Free-Tier Recommended" | "Balanced";
  speed: "Fastest" | "Balanced" | "Fast";
  description: string;
}

export const AI_MODEL_CATALOG: AiModelOption[] = [
  {
    id: "gemini-4-neon",
    name: "Gemini 4 Neon",
    provider: "Google Gemini",
    tier: "Flagship",
    speed: "Balanced",
    description:
      "Frontier intelligence with efficient execution for deep multi-factor market synthesis and risk review.",
  },
  {
    id: "gemini-4-carbon",
    name: "Gemini 4 Carbon",
    provider: "Google Gemini",
    tier: "Flagship",
    speed: "Balanced",
    description:
      "Highest-tier deep reasoning model for complex institutional market structure and macro synthesis.",
  },
  {
    id: "gemini-helium",
    name: "Gemini Helium",
    provider: "Google Gemini",
    tier: "Free Tier",
    speed: "Fast",
    description:
      "Free-tier next-generation model balancing fast response times with sharp institutional market reasoning.",
  },
  {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    provider: "Google Gemini",
    tier: "Free Tier",
    speed: "Fast",
    description:
      "Free-tier Flash model delivering rapid technical, SMC, and news synthesis with high accuracy.",
  },
  {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    provider: "Google Gemini",
    tier: "Free-Tier Recommended",
    speed: "Fastest",
    description:
      "Default model. Ultra-low latency and generous free-tier quotas with structured market synthesis.",
  },
  {
    id: "gemini-3.5-flash",
    name: "Gemini 3.5 Flash",
    provider: "Google Gemini",
    tier: "Balanced",
    speed: "Balanced",
    description:
      "Balanced reasoning model kept available for compatibility and nuanced chat follow-ups.",
  },
];

const FALLBACK_MODELS = [
  "gemini-3.8-flash",
  "gemini-helium",
  "gemini-3.5-flash-lite",
  "gemini-4-neon",
  "gemini-3.5-flash",
] as const;

function buildAiStudioEndpoint(model: string): string {
  const cleanModel = encodeURIComponent(model.replace(/^models\//, ""));
  return `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent`;
}

function buildVertexExpressEndpoint(apiKey: string, model: string): string {
  const cleanModel = encodeURIComponent(model.replace(/^models\//, ""));
  const cleanKey = encodeURIComponent(apiKey.trim());
  return `https://aiplatform.googleapis.com/v1/publishers/google/models/${cleanModel}:generateContent?key=${cleanKey}`;
}

const FALLBACK_RETRYABLE_STATUSES = new Set([404, 429, 500, 502, 503, 504]);

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postGeminiWithFallback(
  apiKey: string,
  preferredModel: string,
  body: Record<string, unknown>
): Promise<{ res: Response; modelUsed: string }> {
  const cleanKey = apiKey.trim();
  const primaryModel = normalizeGeminiModelId(preferredModel);
  const candidates = Array.from(new Set([primaryModel, ...FALLBACK_MODELS]));

  let lastRes: Response | null = null;
  let lastModel = primaryModel;

  // 1. Try Google AI Studio (generativelanguage.googleapis.com) with transient retry + fallback chain
  for (const model of candidates) {
    lastModel = model;
    const maxAttempts = model === primaryModel ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const aiStudioRes = await fetchWithTimeout(
        buildAiStudioEndpoint(model),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": cleanKey,
          },
          body: JSON.stringify(body),
        },
        GEMINI_TIMEOUT_MS
      );

      if (aiStudioRes.ok) {
        return { res: aiStudioRes, modelUsed: model };
      }

      lastRes = aiStudioRes;

      // Retry the user's selected primary model once on transient overload (503/500/502/504)
      if (
        attempt < maxAttempts &&
        (aiStudioRes.status === 503 ||
          aiStudioRes.status === 500 ||
          aiStudioRes.status === 502 ||
          aiStudioRes.status === 504)
      ) {
        await sleepMs(650);
        continue;
      }

      break;
    }

    // Continue to next fallback model on unavailable/overloaded/rate-limited statuses;
    // stop immediately on auth/client errors (400/401/403)
    if (!lastRes || !FALLBACK_RETRYABLE_STATUSES.has(lastRes.status)) {
      break;
    }
  }

  // 2. If AI Studio rejected an AQ. key with 401/403, try Vertex AI Express Mode as secondary fallback
  if (
    lastRes &&
    cleanKey.startsWith("AQ.") &&
    (lastRes.status === 401 || lastRes.status === 403)
  ) {
    const vertexRes = await fetchWithTimeout(
      buildVertexExpressEndpoint(cleanKey, primaryModel),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      GEMINI_TIMEOUT_MS
    );
    if (vertexRes.ok) {
      return { res: vertexRes, modelUsed: primaryModel };
    }
  }

  return { res: lastRes as Response, modelUsed: lastModel };
}

const GEMINI_VERDICT_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    direction: { type: "STRING", enum: ["long", "short", "no_trade"] },
    confidence: { type: "NUMBER" },
    headline: { type: "STRING" },
    explanation: { type: "STRING" },
    no_trade_reason: { type: "STRING", nullable: true },
    key_factors: {
      type: "OBJECT",
      properties: {
        bullish: { type: "ARRAY", items: { type: "STRING" } },
        bearish: { type: "ARRAY", items: { type: "STRING" } },
      },
      required: ["bullish", "bearish"],
    },
    risk_warnings: { type: "ARRAY", items: { type: "STRING" } },
    ai_risk_review: {
      type: "OBJECT",
      properties: {
        decision: { type: "STRING", enum: ["approve", "downgrade", "veto"] },
        confidence_adjustment: { type: "NUMBER" },
        event_flags: { type: "ARRAY", items: { type: "STRING" } },
        priced_in_assessment: {
          type: "STRING",
          enum: [
            "unpriced_catalyst",
            "partially_priced_in",
            "largely_priced_in",
            "no_major_catalyst",
          ],
        },
        rationale: { type: "STRING" },
      },
      required: [
        "decision",
        "confidence_adjustment",
        "event_flags",
        "priced_in_assessment",
        "rationale",
      ],
    },
  },
  required: [
    "direction",
    "confidence",
    "headline",
    "explanation",
    "key_factors",
    "risk_warnings",
  ],
} as const;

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

/**
 * Repairs common LLM JSON quirks without altering valid JSON:
 * - Escapes raw unescaped newlines, carriage returns, and tabs inside double-quoted strings.
 * - Removes trailing commas before closing `}` or `]`.
 */
function sanitizeJsonCandidate(raw: string): string {
  let out = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === "\\") {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === "\n") {
        out += "\\n";
      } else if (ch === "\r") {
        out += "\\r";
      } else if (ch === "\t") {
        out += "\\t";
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
    }
  }

  return out.replace(/,\s*([}\]])/g, "$1");
}

export function extractGeminiResponseText(data: {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
  }>;
}): string {
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  // Thinking models (Gemini 4 Neon/Carbon, Helium, 3.8 Flash) emit `thought: true` parts
  // before the final answer; strictly exclude thought parts so we never try to JSON.parse
  // internal reasoning prose if thinking exhausted the token budget.
  const answerParts = parts.filter(
    (p) => !p.thought && typeof p.text === "string"
  );
  return answerParts
    .map((p) => p.text ?? "")
    .join("")
    .trim();
}

export function parseJsonObjectLenient(rawText: string): unknown {
  const cleaned = stripJsonFences(rawText);
  const candidates: string[] = [cleaned];

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end > start) {
    const sliced = cleaned.slice(start, end + 1);
    if (sliced !== cleaned) {
      candidates.push(sliced);
    }
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      try {
        return JSON.parse(sanitizeJsonCandidate(candidate));
      } catch {
        // try next candidate
      }
    }
  }

  throw new Error("Malformed JSON");
}

async function fetchGeminiModelOnce(
  apiKey: string,
  model: string,
  body: Record<string, unknown>
): Promise<Response> {
  const cleanKey = apiKey.trim();
  const aiStudioRes = await fetchWithTimeout(
    buildAiStudioEndpoint(model),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": cleanKey,
      },
      body: JSON.stringify(body),
    },
    GEMINI_TIMEOUT_MS
  );

  if (
    !aiStudioRes.ok &&
    cleanKey.startsWith("AQ.") &&
    (aiStudioRes.status === 401 || aiStudioRes.status === 403)
  ) {
    const vertexRes = await fetchWithTimeout(
      buildVertexExpressEndpoint(cleanKey, model),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      GEMINI_TIMEOUT_MS
    );
    if (vertexRes.ok) {
      return vertexRes;
    }
  }

  return aiStudioRes;
}

export async function callGeminiStructuredPrediction(options: {
  apiKey: string;
  model?: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ verdict: GeminiPredictionVerdict; modelUsed: string }> {
  const requestedModel = normalizeGeminiModelId(options.model);
  const candidates = Array.from(new Set([requestedModel, ...FALLBACK_MODELS]));

  let lastError = "Gemini API returned malformed JSON.";

  for (const model of candidates) {
    const isPrimary = model === requestedModel;
    // Give the user's selected model up to 2 attempts (e.g. transient 503 or thinking-budget retry)
    const maxAttempts = isPrimary ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const compactReminder =
        attempt > 1
          ? "\n\nCRITICAL: Keep internal reasoning minimal and output ONLY a single compact valid JSON object matching the required schema."
          : "";

      const buildBody = (includeSchema: boolean): Record<string, unknown> => ({
        systemInstruction: {
          parts: [{ text: options.systemPrompt + compactReminder }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: options.userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 8192,
          responseMimeType: "application/json",
          ...(includeSchema
            ? { responseSchema: GEMINI_VERDICT_RESPONSE_SCHEMA }
            : {}),
        },
      });

      let res = await fetchGeminiModelOnce(
        options.apiKey,
        model,
        buildBody(true)
      );

      // If a model/endpoint rejects responseSchema with HTTP 400, retry immediately without responseSchema
      if (res.status === 400) {
        res = await fetchGeminiModelOnce(
          options.apiKey,
          model,
          buildBody(false)
        );
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        lastError = `Gemini API HTTP ${res.status}: ${errText.slice(0, 240)}`;

        // Auth/client errors (400/401/403) should fail fast rather than looping all models
        if (!FALLBACK_RETRYABLE_STATUSES.has(res.status)) {
          throw new Error(lastError);
        }

        if (
          attempt < maxAttempts &&
          (res.status === 503 ||
            res.status === 500 ||
            res.status === 502 ||
            res.status === 504)
        ) {
          await sleepMs(650);
          continue;
        }

        break;
      }

      const data = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string; thought?: boolean }>;
          };
        }>;
      };

      const rawText = extractGeminiResponseText(data);
      if (!rawText) {
        lastError = "Gemini API returned an empty response.";
        continue;
      }

      let parsedJson: unknown;
      try {
        parsedJson = parseJsonObjectLenient(rawText);
      } catch {
        lastError = "Gemini API returned malformed JSON.";
        continue;
      }

      const validated = GeminiVerdictSchema.safeParse(parsedJson);
      if (!validated.success) {
        lastError = `Gemini verdict failed schema validation: ${validated.error.issues[0]?.message ?? "invalid format"}`;
        continue;
      }

      return {
        verdict: validated.data,
        modelUsed: model,
      };
    }
  }

  throw new Error(lastError);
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
  const requestedModel = normalizeGeminiModelId(options.model);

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
        maxOutputTokens: 4096,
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
        parts?: Array<{ text?: string; thought?: boolean }>;
      };
    }>;
  };

  const rawText = extractGeminiResponseText(data);

  if (!rawText) {
    throw new Error("Gemini API returned an empty chat response.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = parseJsonObjectLenient(rawText);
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
