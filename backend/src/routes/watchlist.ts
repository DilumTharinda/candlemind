import { Hono } from "hono";

import { type AuthVariables, requireAuth } from "../middleware/auth";
import { AddWatchlistSchema, SymbolSchema } from "../schemas/market";
import { createWatchlistRepository } from "../services/market/watchlistRepo";
import type { Env } from "../types/env";

export const watchlistRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

watchlistRoute.use("*", requireAuth);

watchlistRoute.get("/", async (c) => {
  const authUser = c.get("authUser");
  const repo = createWatchlistRepository(c.env);
  const items = await repo.listByUser(authUser.id);
  return c.json({ items }, 200);
});

watchlistRoute.post("/", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = AddWatchlistSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid symbol.",
        },
      },
      400
    );
  }

  const authUser = c.get("authUser");
  const repo = createWatchlistRepository(c.env);
  const item = await repo.addSymbol(authUser.id, parsed.data.symbol);
  return c.json({ item }, 201);
});

watchlistRoute.delete("/:symbol", async (c) => {
  // Accept URL-safe dash format (BTC-USDT) or encoded slash (BTC%2FUSDT)
  const rawSymbol = decodeURIComponent(c.req.param("symbol")).replace("-", "/");
  const parsed = SymbolSchema.safeParse(rawSymbol);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid symbol format.",
        },
      },
      400
    );
  }

  const authUser = c.get("authUser");
  const repo = createWatchlistRepository(c.env);
  await repo.removeSymbol(authUser.id, parsed.data);
  return c.json({ removed: parsed.data }, 200);
});
