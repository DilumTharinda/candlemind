import { Hono } from "hono";

import { type AuthVariables, requireAuth } from "../middleware/auth";
import {
  type AuthTokenResponse,
  LoginRequestSchema,
  LogoutRequestSchema,
  RefreshRequestSchema,
  SignupRequestSchema,
  type UserProfile,
} from "../schemas/auth";
import { hashPassword, verifyPassword } from "../services/auth/password";
import {
  type UserRecord,
  createAuthRepository,
} from "../services/auth/repository";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  generateRefreshToken,
  hashToken,
  signAccessToken,
} from "../services/auth/tokens";
import type { Env } from "../types/env";

function toUserProfile(user: UserRecord): UserProfile {
  return {
    id: user.id,
    email: user.email,
    auth_provider: user.auth_provider,
    is_verified: user.is_verified,
    two_factor_enabled: user.two_factor_enabled,
    two_factor_method: user.two_factor_method,
    created_at: user.created_at,
  };
}

async function issueSessionTokens(
  user: UserRecord,
  env: Env
): Promise<AuthTokenResponse> {
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error("JWT_SECRET is not configured");
  }

  const repo = createAuthRepository(env);
  const accessToken = await signAccessToken(
    { sub: user.id, email: user.email },
    jwtSecret
  );
  const refreshToken = generateRefreshToken();
  const tokenHash = await hashToken(refreshToken);
  const expiresAt = new Date(
    Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000
  ).toISOString();

  await repo.storeRefreshToken({
    user_id: user.id,
    token_hash: tokenHash,
    expires_at: expiresAt,
  });

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    user: toUserProfile(user),
  };
}

export const authRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

authRoute.post("/signup", async (c) => {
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

  const parsed = SignupRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid signup details.",
        },
      },
      400
    );
  }

  const { email, password } = parsed.data;
  const repo = createAuthRepository(c.env);

  const existing = await repo.findUserByEmail(email);
  if (existing) {
    return c.json(
      {
        error: {
          code: "EMAIL_ALREADY_EXISTS",
          message: "An account with this email already exists.",
        },
      },
      409
    );
  }

  const passwordHash = await hashPassword(password);
  const user = await repo.createUser({
    email,
    password_hash: passwordHash,
    auth_provider: "email",
  });

  const tokens = await issueSessionTokens(user, c.env);
  return c.json(tokens, 201);
});

authRoute.post("/login", async (c) => {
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

  const parsed = LoginRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid login details.",
        },
      },
      400
    );
  }

  const { email, password } = parsed.data;
  const repo = createAuthRepository(c.env);
  const user = await repo.findUserByEmail(email);

  const valid = user ? await verifyPassword(password, user.password_hash) : false;
  if (!user || !valid) {
    return c.json(
      {
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Incorrect email or password.",
        },
      },
      401
    );
  }

  const tokens = await issueSessionTokens(user, c.env);
  return c.json(tokens, 200);
});

authRoute.post("/refresh", async (c) => {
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

  const parsed = RefreshRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Refresh token is required.",
        },
      },
      400
    );
  }

  const repo = createAuthRepository(c.env);
  const tokenHash = await hashToken(parsed.data.refresh_token);
  const stored = await repo.findRefreshTokenByHash(tokenHash);

  if (!stored) {
    return c.json(
      {
        error: {
          code: "INVALID_REFRESH_TOKEN",
          message: "Your session is no longer valid. Please sign in again.",
        },
      },
      401
    );
  }

  // Always revoke the used refresh token (rotation)
  await repo.deleteRefreshTokenByHash(tokenHash);

  if (new Date(stored.expires_at).getTime() <= Date.now()) {
    return c.json(
      {
        error: {
          code: "REFRESH_TOKEN_EXPIRED",
          message: "Your session has expired. Please sign in again.",
        },
      },
      401
    );
  }

  const user = await repo.findUserById(stored.user_id);
  if (!user) {
    return c.json(
      {
        error: {
          code: "USER_NOT_FOUND",
          message: "Account not found. Please sign in again.",
        },
      },
      401
    );
  }

  const tokens = await issueSessionTokens(user, c.env);
  return c.json(tokens, 200);
});

authRoute.post("/logout", requireAuth, async (c) => {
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

  const parsed = LogoutRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Refresh token is required.",
        },
      },
      400
    );
  }

  const repo = createAuthRepository(c.env);
  const tokenHash = await hashToken(parsed.data.refresh_token);
  await repo.deleteRefreshTokenByHash(tokenHash);

  return c.json({ message: "Signed out successfully." }, 200);
});
