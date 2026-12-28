import { Hono } from "hono";

import { type AuthVariables, requireAuth } from "../middleware/auth";
import { UpdateUserSettingsSchema, type UserProfile } from "../schemas/auth";
import {
  AI_MODEL_CATALOG,
  normalizeGeminiModelId,
} from "../services/vector-engine/gemini";
import {
  createAuthRepository,
  type UserRecord,
} from "../services/auth/repository";
import { toUserProfile as toBaseUserProfile } from "./auth/helpers";
import {
  getUserPreferencesWithStats,
  purgeOldNewsData,
  updateUserPreferencesRecord,
  UserPreferencesUpdateSchema,
} from "../services/users/preferences";
import type { Env } from "../types/env";

export const usersRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

function toUserProfile(user: UserRecord, passkeyCount?: number): UserProfile {
  const base = toBaseUserProfile(user, passkeyCount);
  const parsedMinRr = Number(user.default_min_rr);
  return {
    ...base,
    preferred_ai_model: normalizeGeminiModelId(user.preferred_ai_model),
    default_min_rr:
      Number.isFinite(parsedMinRr) && parsedMinRr >= 1 ? parsedMinRr : 1.5,
    available_models: AI_MODEL_CATALOG,
  };
}

usersRoute.get("/me", requireAuth, async (c) => {
  const authUser = c.get("authUser");
  const repo = createAuthRepository(c.env);
  const user = await repo.findUserById(authUser.id);

  if (!user) {
    return c.json(
      {
        error: {
          code: "USER_NOT_FOUND",
          message: "Account not found.",
        },
      },
      404
    );
  }

  const passkeys = await repo.listUserPasskeys(user.id).catch(() => []);
  return c.json(toUserProfile(user, passkeys.length), 200);
});

usersRoute.patch("/me", requireAuth, async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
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

  const parsed = UpdateUserSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid user settings update.",
        },
      },
      400
    );
  }

  const authUser = c.get("authUser");
  const repo = createAuthRepository(c.env);
  const updated = await repo.updateUserPreferences(authUser.id, {
    preferred_ai_model: parsed.data.preferred_ai_model,
    default_min_rr: parsed.data.default_min_rr,
  });

  if (!updated) {
    return c.json(
      {
        error: {
          code: "USER_NOT_FOUND",
          message: "Account not found.",
        },
      },
      404
    );
  }

  return c.json(toUserProfile(updated), 200);
});

usersRoute.get("/preferences", requireAuth, async (c) => {
  const authUser = c.get("authUser");
  const result = await getUserPreferencesWithStats(authUser.id, c.env);
  return c.json(result, 200);
});

usersRoute.patch("/preferences", requireAuth, async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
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

  const parsed = UserPreferencesUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid preferences update.",
        },
      },
      400
    );
  }

  const authUser = c.get("authUser");
  const preferences = await updateUserPreferencesRecord(
    authUser.id,
    parsed.data,
    c.env
  );
  const { storage } = await getUserPreferencesWithStats(authUser.id, c.env);
  return c.json({ preferences, storage }, 200);
});

usersRoute.post("/preferences/cleanup-news", requireAuth, async (c) => {
  const authUser = c.get("authUser");
  const { preferences } = await getUserPreferencesWithStats(authUser.id, c.env);
  const cleanup = await purgeOldNewsData({
    retentionDays: preferences.news_retention_days,
    candlesRetentionDays: preferences.candles_retention_days,
    env: c.env,
  });
  const { storage } = await getUserPreferencesWithStats(authUser.id, c.env);
  return c.json({ cleanup, storage }, 200);
});
