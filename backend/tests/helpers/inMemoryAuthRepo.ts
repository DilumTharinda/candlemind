import type {
  AuthRepository,
  EmailOtpRecord,
  MfaChallengeRecord,
  PasskeyRecord,
  RefreshTokenRecord,
  UserRecord,
} from "../../src/services/auth/repository";

export function createInMemoryAuthRepo(): {
  repo: AuthRepository;
  users: Map<string, UserRecord>;
  tokens: Map<string, RefreshTokenRecord>;
  otps: EmailOtpRecord[];
  passkeys: Map<string, PasskeyRecord>;
  challenges: Map<string, MfaChallengeRecord>;
} {
  const users = new Map<string, UserRecord>();
  const tokens = new Map<string, RefreshTokenRecord>();
  const otps: EmailOtpRecord[] = [];
  const passkeys = new Map<string, PasskeyRecord>();
  const challenges = new Map<string, MfaChallengeRecord>();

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
        mfa_methods: [],
        mfa_preferred_method: "auto",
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
    async updateUserPassword(userId, passwordHash) {
      const user = users.get(userId);
      if (!user) throw new Error("User not found");
      const updated: UserRecord = {
        ...user,
        password_hash: passwordHash,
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
    async updateUserMfaState(userId, input) {
      const user = users.get(userId);
      if (!user) throw new Error("User not found");
      const updated: UserRecord = {
        ...user,
        two_factor_enabled: input.two_factor_enabled,
        two_factor_method: input.two_factor_method,
        mfa_methods: [...input.mfa_methods],
        ...(input.mfa_preferred_method !== undefined
          ? { mfa_preferred_method: input.mfa_preferred_method }
          : {}),
        ...(input.two_factor_secret !== undefined
          ? { two_factor_secret: input.two_factor_secret }
          : {}),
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
    async deleteAllRefreshTokensForUser(userId) {
      for (const [hash, rec] of tokens.entries()) {
        if (rec.user_id === userId) tokens.delete(hash);
      }
    },
    async storeEmailOtp(input) {
      const record: EmailOtpRecord = {
        id: crypto.randomUUID(),
        user_id: input.user_id,
        code_hash: input.code_hash,
        purpose: input.purpose,
        attempts: 0,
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
    async incrementEmailOtpAttempts(otpId) {
      const found = otps.find((o) => o.id === otpId);
      if (!found) return 1;
      found.attempts = (found.attempts ?? 0) + 1;
      return found.attempts;
    },
    async deleteEmailOtpsForUser(userId, purpose) {
      for (let i = otps.length - 1; i >= 0; i--) {
        if (otps[i].user_id === userId && otps[i].purpose === purpose) {
          otps.splice(i, 1);
        }
      }
    },
    async listUserPasskeys(userId) {
      return Array.from(passkeys.values())
        .filter((p) => p.user_id === userId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async findPasskeyByCredentialId(credentialId) {
      for (const pk of passkeys.values()) {
        if (pk.credential_id === credentialId) return pk;
      }
      return null;
    },
    async createUserPasskey(input) {
      const record: PasskeyRecord = {
        id: crypto.randomUUID(),
        ...input,
        last_used_at: null,
        created_at: new Date().toISOString(),
      };
      passkeys.set(record.id, record);
      return record;
    },
    async updatePasskeyUsage(passkeyId, counter) {
      const existing = passkeys.get(passkeyId);
      if (!existing) return;
      passkeys.set(passkeyId, {
        ...existing,
        counter,
        last_used_at: new Date().toISOString(),
      });
    },
    async deleteUserPasskey(userId, passkeyId) {
      const existing = passkeys.get(passkeyId);
      if (!existing || existing.user_id !== userId) return false;
      passkeys.delete(passkeyId);
      return true;
    },
    async storeMfaChallenge(input) {
      const record: MfaChallengeRecord = {
        id: crypto.randomUUID(),
        user_id: input.user_id,
        challenge: input.challenge,
        purpose: input.purpose,
        expires_at: input.expires_at,
        created_at: new Date().toISOString(),
      };
      challenges.set(record.challenge, record);
      return record;
    },
    async consumeMfaChallenge(challenge, purpose) {
      const found = challenges.get(challenge);
      if (!found || found.purpose !== purpose) return null;
      challenges.delete(challenge);
      if (new Date(found.expires_at).getTime() <= Date.now()) {
        return null;
      }
      return found;
    },
  };

  return { repo, users, tokens, otps, passkeys, challenges };
}
