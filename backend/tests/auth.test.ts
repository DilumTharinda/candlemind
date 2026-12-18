import { beforeEach, describe, expect, it, vi } from "vitest";

import app from "../src/index";
import * as authRepoModule from "../src/services/auth/repository";
import type {
  AuthRepository,
  RefreshTokenRecord,
  UserRecord,
} from "../src/services/auth/repository";
import { signAccessToken } from "../src/services/auth/tokens";

const TEST_ENV = {
  APP_ENV: "test",
  JWT_SECRET: "super-secret-test-jwt-key-at-least-32-chars",
};

function createInMemoryRepo(): {
  repo: AuthRepository;
  users: Map<string, UserRecord>;
  tokens: Map<string, RefreshTokenRecord>;
} {
  const users = new Map<string, UserRecord>();
  const tokens = new Map<string, RefreshTokenRecord>();

  const repo: AuthRepository = {
    async findUserByEmail(email) {
      for (const user of users.values()) {
        if (user.email === email) return user;
      }
      return null;
    },
    async findUserById(id) {
      return users.get(id) ?? null;
    },
    async createUser(input) {
      const user: UserRecord = {
        id: crypto.randomUUID(),
        email: input.email,
        password_hash: input.password_hash,
        auth_provider: input.auth_provider,
        google_id: null,
        is_verified: false,
        two_factor_enabled: false,
        two_factor_method: null,
        two_factor_secret: null,
        created_at: new Date().toISOString(),
      };
      users.set(user.id, user);
      return user;
    },
    async storeRefreshToken(input) {
      const record: RefreshTokenRecord = {
        id: crypto.randomUUID(),
        user_id: input.user_id,
        token_hash: input.token_hash,
        expires_at: input.expires_at,
        created_at: new Date().toISOString(),
      };
      tokens.set(record.token_hash, record);
      return record;
    },
    async findRefreshTokenByHash(tokenHash) {
      return tokens.get(tokenHash) ?? null;
    },
    async deleteRefreshTokenByHash(tokenHash) {
      tokens.delete(tokenHash);
    },
  };

  return { repo, users, tokens };
}

describe("Phase 1 — Authentication & Account Management (FR-1, FR-5, FR-6)", () => {
  let store: ReturnType<typeof createInMemoryRepo>;

  beforeEach(() => {
    store = createInMemoryRepo();
    vi.restoreAllMocks();
    vi.spyOn(authRepoModule, "createAuthRepository").mockReturnValue(
      store.repo
    );
  });

  it("signs up a new user, hashes password (FR-5), and issues JWT + refresh token", async () => {
    const res = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "Trader@Example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );

    expect(res.status).toBe(201);
    const data = (await res.json()) as {
      access_token: string;
      refresh_token: string;
      token_type: string;
      user: { email: string; id: string };
    };
    expect(data.token_type).toBe("bearer");
    expect(data.access_token).toBeTruthy();
    expect(data.refresh_token).toBeTruthy();
    expect(data.user.email).toBe("trader@example.com");

    // Password must be hashed, never stored in plain text
    const saved = store.users.get(data.user.id);
    expect(saved?.password_hash).toBeTruthy();
    expect(saved?.password_hash).not.toBe("StrongPassword123");
    expect(saved?.password_hash?.startsWith("pbkdf2$")).toBe(true);

    // Raw refresh token must never be stored directly
    expect(store.tokens.has(data.refresh_token)).toBe(false);
    expect(store.tokens.size).toBe(1);
  });

  it("rejects duplicate email signup with 409", async () => {
    await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "dup@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );

    const res = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "dup@example.com",
          password: "AnotherPassword123",
        }),
      },
      TEST_ENV
    );

    expect(res.status).toBe(409);
    const data = (await res.json()) as { error: { code: string } };
    expect(data.error.code).toBe("EMAIL_ALREADY_EXISTS");
  });

  it("logs in with valid credentials and rejects wrong password", async () => {
    await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "user@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );

    const badRes = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "user@example.com",
          password: "WrongPassword",
        }),
      },
      TEST_ENV
    );
    expect(badRes.status).toBe(401);

    const okRes = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "user@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );
    expect(okRes.status).toBe(200);
    const data = (await okRes.json()) as { access_token: string };
    expect(data.access_token).toBeTruthy();
  });

  it("protects /api/v1/users/me and rejects missing, invalid, or expired JWTs", async () => {
    const signupRes = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "me@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );
    const { access_token, user } = (await signupRes.json()) as {
      access_token: string;
      user: { id: string; email: string };
    };

    // Valid token -> 200
    const meRes = await app.request(
      "/api/v1/users/me",
      { headers: { Authorization: `Bearer ${access_token}` } },
      TEST_ENV
    );
    expect(meRes.status).toBe(200);
    const profile = (await meRes.json()) as { email: string };
    expect(profile.email).toBe("me@example.com");

    // Missing header -> 401
    const noAuth = await app.request("/api/v1/users/me", {}, TEST_ENV);
    expect(noAuth.status).toBe(401);

    // Invalid token -> 401
    const badAuth = await app.request(
      "/api/v1/users/me",
      { headers: { Authorization: "Bearer not-a-valid-jwt" } },
      TEST_ENV
    );
    expect(badAuth.status).toBe(401);

    // Expired token -> 401
    const expiredJwt = await signAccessToken(
      { sub: user.id, email: user.email },
      TEST_ENV.JWT_SECRET,
      -10
    );
    const expiredRes = await app.request(
      "/api/v1/users/me",
      { headers: { Authorization: `Bearer ${expiredJwt}` } },
      TEST_ENV
    );
    expect(expiredRes.status).toBe(401);
  });

  it("rotates refresh tokens on /refresh and invalidates on /logout", async () => {
    const signupRes = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "rotate@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );
    const first = (await signupRes.json()) as {
      access_token: string;
      refresh_token: string;
    };

    // Refresh succeeds and issues a new refresh token
    const refreshRes = await app.request(
      "/api/v1/auth/refresh",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: first.refresh_token }),
      },
      TEST_ENV
    );
    expect(refreshRes.status).toBe(200);
    const second = (await refreshRes.json()) as {
      access_token: string;
      refresh_token: string;
    };
    expect(second.refresh_token).not.toBe(first.refresh_token);

    // Reusing the old refresh token fails (rotated)
    const reuseRes = await app.request(
      "/api/v1/auth/refresh",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: first.refresh_token }),
      },
      TEST_ENV
    );
    expect(reuseRes.status).toBe(401);

    // Logout revokes the new refresh token
    const logoutRes = await app.request(
      "/api/v1/auth/logout",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${second.access_token}`,
        },
        body: JSON.stringify({ refresh_token: second.refresh_token }),
      },
      TEST_ENV
    );
    expect(logoutRes.status).toBe(200);

    // Refresh after logout fails
    const postLogoutRefresh = await app.request(
      "/api/v1/auth/refresh",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: second.refresh_token }),
      },
      TEST_ENV
    );
    expect(postLogoutRefresh.status).toBe(401);
  });

  it("rejects an expired refresh token with 401", async () => {
    const signupRes = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "expired@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );
    const { refresh_token } = (await signupRes.json()) as {
      refresh_token: string;
    };

    // Expire all stored refresh tokens
    for (const token of store.tokens.values()) {
      token.expires_at = new Date(Date.now() - 60_000).toISOString();
    }

    const res = await app.request(
      "/api/v1/auth/refresh",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token }),
      },
      TEST_ENV
    );
    expect(res.status).toBe(401);
    const data = (await res.json()) as { error: { code: string } };
    expect(data.error.code).toBe("REFRESH_TOKEN_EXPIRED");
  });
});
