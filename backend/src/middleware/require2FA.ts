import type { MiddlewareHandler } from "hono";

import { createAuthRepository } from "../services/auth/repository";
import type { Env } from "../types/env";
import type { AuthVariables } from "./auth";

/**
 * Enforces FR-4: Two-Factor Authentication must be enabled before linking
 * an exchange API key (or accessing other 2FA-protected actions).
 * Must be mounted after `requireAuth`.
 */
export const require2FA: MiddlewareHandler<{
  Bindings: Env;
  Variables: AuthVariables;
}> = async (c, next) => {
  const authUser = c.get("authUser");
  if (!authUser) {
    return c.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Please sign in to continue.",
        },
      },
      401
    );
  }

  const repo = createAuthRepository(c.env);
  const user = await repo.findUserById(authUser.id);
  if (!user || !user.two_factor_enabled) {
    return c.json(
      {
        error: {
          code: "TWO_FACTOR_REQUIRED",
          message:
            "Please enable Two-Factor Authentication in Settings before linking an exchange API key.",
        },
      },
      403
    );
  }

  await next();
};
