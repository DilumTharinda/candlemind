import type { MiddlewareHandler } from "hono";

import { verifyAccessToken } from "../services/auth/tokens";
import type { Env } from "../types/env";

export interface AuthVariables {
  authUser: {
    id: string;
    email: string;
  };
}

export const requireAuth: MiddlewareHandler<{
  Bindings: Env;
  Variables: AuthVariables;
}> = async (c, next) => {
  const authHeader = c.req.header("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return c.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Please sign in to access this resource.",
        },
      },
      401
    );
  }

  const token = authHeader.slice("Bearer ".length).trim();
  const secret = c.env?.JWT_SECRET;
  if (!secret) {
    return c.json(
      {
        error: {
          code: "SERVER_CONFIG_ERROR",
          message: "Authentication is temporarily unavailable.",
        },
      },
      500
    );
  }

  try {
    const payload = await verifyAccessToken(token, secret);
    c.set("authUser", { id: payload.sub, email: payload.email });
    await next();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_TOKEN",
          message: "Your session has expired or is invalid. Please sign in again.",
        },
      },
      401
    );
  }
};
