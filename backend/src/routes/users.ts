import { Hono } from "hono";

import { type AuthVariables, requireAuth } from "../middleware/auth";
import { UpdateUserSettingsSchema, type UserProfile } from "../schemas/auth";
import {
  AI_MODEL_CATALOG,
  normalizeGeminiModelId,
} from "../services/ai/gemini";
import {
  createAuthRepository,
  type UserRecord,
} from "../services/auth/repository";
import type { Env } from "../types/env";

export const usersRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

function toUserProfile(user: UserRecord): UserProfile {
  const parsedMinRr = Number(user.default_min_rr);
  return {
    id: user.id,
    email: user.email,
    auth_provider: user.auth_provider,
    is_verified: user.is_verified,
    two_factor_enabled: user.two_factor_enabled,
    two_factor_method: user.two_factor_method,
    preferred_ai_model: normalizeGeminiModelId(user.preferred_ai_model),
    default_min_rr:
      Number.isFinite(parsedMinRr) && parsedMinRr >= 1 ? parsedMinRr : 1.5,
    available_models: AI_MODEL_CATALOG,
    created_at: user.created_at,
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

  return c.json(toUserProfile(user), 200);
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
