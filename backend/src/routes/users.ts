import { Hono } from "hono";

import { type AuthVariables, requireAuth } from "../middleware/auth";
import type { UserProfile } from "../schemas/auth";
import { createAuthRepository } from "../services/auth/repository";
import type { Env } from "../types/env";

export const usersRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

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

  const profile: UserProfile = {
    id: user.id,
    email: user.email,
    auth_provider: user.auth_provider,
    is_verified: user.is_verified,
    two_factor_enabled: user.two_factor_enabled,
    two_factor_method: user.two_factor_method,
    created_at: user.created_at,
  };

  return c.json(profile, 200);
});
