import { Hono } from "hono";
import { z } from "zod";

import { createRateLimiter } from "../middleware/rateLimit";

import {
  fetchAggregatedNews,
  fetchListingAnnouncements,
  type SentimentLabel,
} from "../services/news";
import type { Env } from "../types/env";

const NewsQuerySchema = z.object({
  symbol: z.string().trim().max(24).optional(),
  sentiment: z
    .enum(["all", "bullish", "bearish", "neutral"])
    .default("all"),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export const newsRoute = new Hono<{ Bindings: Env }>();

newsRoute.use(
  "*",
  createRateLimiter({
    keyPrefix: "news-public",
    maxRequests: 120,
    windowMs: 60_000,
  })
);

newsRoute.get("/", async (c) => {
  const parsed = NewsQuerySchema.safeParse({
    symbol: c.req.query("symbol") || undefined,
    sentiment: c.req.query("sentiment") ?? "all",
    limit: c.req.query("limit") ?? "25",
  });

  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid news filter parameters.",
        },
      },
      400
    );
  }

  try {
    const result = await fetchAggregatedNews({
      env: c.env,
      symbol: parsed.data.symbol,
      sentiment: parsed.data.sentiment as SentimentLabel | "all",
      limit: parsed.data.limit,
    });
    return c.json(
      {
        count: result.articles.length,
        sources: result.sourcesUsed,
        articles: result.articles,
      },
      200
    );
  } catch (err) {
    console.error("Failed to fetch news:", err);
    return c.json(
      {
        error: {
          code: "NEWS_UNAVAILABLE",
          message: "Unable to load news feed right now.",
        },
      },
      502
    );
  }
});

newsRoute.get("/listings", async (c) => {
  const limit = Math.min(40, Math.max(1, Number(c.req.query("limit")) || 25));
  try {
    const result = await fetchListingAnnouncements({
      env: c.env,
      limit,
    });
    return c.json(
      {
        count: result.articles.length,
        sources: result.sourcesUsed,
        articles: result.articles,
      },
      200
    );
  } catch (err) {
    console.error("Failed to fetch listing news:", err);
    return c.json(
      {
        error: {
          code: "NEWS_UNAVAILABLE",
          message: "Unable to load listing/delisting news right now.",
        },
      },
      502
    );
  }
});
