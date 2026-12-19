import type {
  AuthRepository,
  EmailOtpRecord,
  RefreshTokenRecord,
  UserRecord,
} from "../../src/services/auth/repository";

export function createInMemoryAuthRepo(): {
  repo: AuthRepository;
  users: Map<string, UserRecord>;
  tokens: Map<string, RefreshTokenRecord>;
  otps: EmailOtpRecord[];
} {
  const users = new Map<string, UserRecord>();
  const tokens = new Map<string, RefreshTokenRecord>();
  const otps: EmailOtpRecord[] = [];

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
    async findUserByGoogleId(googleId) {
      for (const user of users.values()) {
        if (user.google_id === googleId) return user;
      }
      return null;
    },
    async createUser(input) {
      const user: UserRecord = {
        id: crypto.randomUUID(),
        email: input.email,
        password_hash: input.password_hash,
        auth_provider: input.auth_provider,
        google_id: input.google_id ?? null,
        is_verified: input.is_verified ?? false,
        two_factor_enabled: false,
        two_factor_method: null,
        two_factor_secret: null,
        created_at: new Date().toISOString(),
      };
      users.set(user.id, user);
      return user;
    },
    async linkGoogleAccount(userId, googleId) {
      const user = users.get(userId);
      if (!user) throw new Error("User not found");
      const updated: UserRecord = {
        ...user,
        google_id: googleId,
        is_verified: true,
      };
      users.set(userId, updated);
      return updated;
    },
    async updateUserTwoFactor(userId, input) {
      const user = users.get(userId);
      if (!user) throw new Error("User not found");
      const updated: UserRecord = {
        ...user,
        two_factor_enabled: input.two_factor_enabled,
        two_factor_method: input.two_factor_method,
        two_factor_secret: input.two_factor_secret,
      };
      users.set(userId, updated);
      return updated;
    },
    async updateUserPreferences(userId, prefs) {
      const user = users.get(userId);
      if (!user) return null;
      const updated: UserRecord = {
        ...user,
        ...(prefs.preferred_ai_model !== undefined
          ? { preferred_ai_model: prefs.preferred_ai_model }
          : {}),
        ...(prefs.default_min_rr !== undefined
          ? { default_min_rr: prefs.default_min_rr }
          : {}),
      };
      users.set(userId, updated);
      return updated;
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
    async storeEmailOtp(input) {
      const record: EmailOtpRecord = {
        id: crypto.randomUUID(),
        user_id: input.user_id,
        code_hash: input.code_hash,
        purpose: input.purpose,
        expires_at: input.expires_at,
        created_at: new Date().toISOString(),
      };
      otps.push(record);
      return record;
    },
    async findLatestEmailOtp(userId, purpose) {
      const matching = otps.filter(
        (o) => o.user_id === userId && o.purpose === purpose
      );
      return matching.length > 0 ? matching[matching.length - 1] : null;
    },
    async deleteEmailOtpsForUser(userId, purpose) {
      for (let i = otps.length - 1; i >= 0; i--) {
        if (otps[i].user_id === userId && otps[i].purpose === purpose) {
          otps.splice(i, 1);
        }
      }
    },
  };

  return { repo, users, tokens, otps };
}
