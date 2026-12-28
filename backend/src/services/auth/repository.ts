import { createSupabaseAdminClient } from "../../db/supabase";
import type { Env } from "../../types/env";

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string | null;
  auth_provider: string;
  google_id: string | null;
  is_verified: boolean;
  two_factor_enabled: boolean;
  two_factor_method: string | null;
  two_factor_secret: string | null;
  mfa_methods?: string[] | null;
  mfa_preferred_method?: string | null;
  preferred_ai_model?: string;
  default_min_rr?: number | string;
  created_at: string;
}

export interface RefreshTokenRecord {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

export interface EmailOtpRecord {
  id: string;
  user_id: string;
  code_hash: string;
  purpose: string;
  attempts?: number;
  expires_at: string;
  created_at: string;
}

export interface PasskeyRecord {
  id: string;
  user_id: string;
  credential_id: string;
  public_key: string;
  algorithm: number;
  counter: number;
  transports: string[];
  device_name: string;
  backed_up: boolean;
  last_used_at: string | null;
  created_at: string;
}

export interface MfaChallengeRecord {
  id: string;
  user_id: string | null;
  challenge: string;
  purpose: string;
  expires_at: string;
  created_at: string;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  findUserByGoogleId(googleId: string): Promise<UserRecord | null>;
  createUser(input: {
    email: string;
    password_hash: string | null;
    auth_provider: "email" | "google";
    google_id?: string | null;
    is_verified?: boolean;
  }): Promise<UserRecord>;
  linkGoogleAccount(userId: string, googleId: string): Promise<UserRecord>;
  updateUserPassword(userId: string, passwordHash: string): Promise<UserRecord>;
  updateUserTwoFactor(
    userId: string,
    input: {
      two_factor_enabled: boolean;
      two_factor_method: "totp" | "email_otp" | "passkey" | null;
      two_factor_secret: string | null;
    }
  ): Promise<UserRecord>;
  updateUserMfaState(
    userId: string,
    input: {
      mfa_methods: string[];
      mfa_preferred_method?: string;
      two_factor_enabled: boolean;
      two_factor_method: string | null;
      two_factor_secret?: string | null;
    }
  ): Promise<UserRecord>;
  updateUserPreferences(
    userId: string,
    prefs: {
      preferred_ai_model?: string;
      default_min_rr?: number;
    }
  ): Promise<UserRecord | null>;
  storeRefreshToken(input: {
    user_id: string;
    token_hash: string;
    expires_at: string;
  }): Promise<RefreshTokenRecord>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  deleteRefreshTokenByHash(tokenHash: string): Promise<void>;
  deleteAllRefreshTokensForUser(userId: string): Promise<void>;
  storeEmailOtp(input: {
    user_id: string;
    code_hash: string;
    purpose: string;
    expires_at: string;
  }): Promise<EmailOtpRecord>;
  findLatestEmailOtp(
    userId: string,
    purpose: string
  ): Promise<EmailOtpRecord | null>;
  incrementEmailOtpAttempts(otpId: string): Promise<number>;
  deleteEmailOtpsForUser(userId: string, purpose: string): Promise<void>;
  listUserPasskeys(userId: string): Promise<PasskeyRecord[]>;
  findPasskeyByCredentialId(credentialId: string): Promise<PasskeyRecord | null>;
  createUserPasskey(
    input: Omit<PasskeyRecord, "id" | "created_at" | "last_used_at">
  ): Promise<PasskeyRecord>;
  updatePasskeyUsage(passkeyId: string, counter: number): Promise<void>;
  deleteUserPasskey(userId: string, passkeyId: string): Promise<boolean>;
  storeMfaChallenge(input: {
    user_id: string | null;
    challenge: string;
    purpose: string;
    expires_at: string;
  }): Promise<MfaChallengeRecord>;
  consumeMfaChallenge(
    challenge: string,
    purpose: string
  ): Promise<MfaChallengeRecord | null>;
}

function isSchemaMissingError(message?: string): boolean {
  if (!message) return false;
  return (
    message.includes("schema cache") ||
    message.includes("does not exist") ||
    message.includes("mfa_methods") ||
    message.includes("mfa_preferred_method") ||
    message.includes("attempts") ||
    message.includes("user_passkeys") ||
    message.includes("mfa_challenges")
  );
}

export function createAuthRepository(env?: Env): AuthRepository {
  const supabase = createSupabaseAdminClient(env);

  return {
    async findUserByEmail(email: string): Promise<UserRecord | null> {
      const { data, error } = await supabase
        .from("users")
        .select("*")
        .eq("email", email)
        .maybeSingle();

      if (error) throw new Error(`Database error: ${error.message}`);
      return (data as UserRecord | null) ?? null;
    },

    async findUserById(id: string): Promise<UserRecord | null> {
      const { data, error } = await supabase
        .from("users")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (error) throw new Error(`Database error: ${error.message}`);
      return (data as UserRecord | null) ?? null;
    },

    async findUserByGoogleId(googleId: string): Promise<UserRecord | null> {
      const { data, error } = await supabase
        .from("users")
        .select("*")
        .eq("google_id", googleId)
        .maybeSingle();

      if (error) throw new Error(`Database error: ${error.message}`);
      return (data as UserRecord | null) ?? null;
    },

    async createUser(input): Promise<UserRecord> {
      const { data, error } = await supabase
        .from("users")
        .insert({
          email: input.email,
          password_hash: input.password_hash,
          auth_provider: input.auth_provider,
          google_id: input.google_id ?? null,
          is_verified: input.is_verified ?? false,
        })
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as UserRecord;
    },

    async linkGoogleAccount(
      userId: string,
      googleId: string
    ): Promise<UserRecord> {
      const { data, error } = await supabase
        .from("users")
        .update({ google_id: googleId, is_verified: true })
        .eq("id", userId)
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as UserRecord;
    },

    async updateUserPassword(
      userId: string,
      passwordHash: string
    ): Promise<UserRecord> {
      const { data, error } = await supabase
        .from("users")
        .update({ password_hash: passwordHash })
        .eq("id", userId)
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as UserRecord;
    },

    async updateUserTwoFactor(userId, input): Promise<UserRecord> {
      const { data, error } = await supabase
        .from("users")
        .update({
          two_factor_enabled: input.two_factor_enabled,
          two_factor_method: input.two_factor_method,
          two_factor_secret: input.two_factor_secret,
        })
        .eq("id", userId)
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as UserRecord;
    },

    async updateUserMfaState(userId, input): Promise<UserRecord> {
      const updatePayload: Record<string, unknown> = {
        two_factor_enabled: input.two_factor_enabled,
        two_factor_method: input.two_factor_method,
        mfa_methods: input.mfa_methods,
      };
      if (input.mfa_preferred_method !== undefined) {
        updatePayload.mfa_preferred_method = input.mfa_preferred_method;
      }
      if (input.two_factor_secret !== undefined) {
        updatePayload.two_factor_secret = input.two_factor_secret;
      }

      const { data, error } = await supabase
        .from("users")
        .update(updatePayload)
        .eq("id", userId)
        .select("*")
        .single();

      if (error) {
        if (isSchemaMissingError(error.message)) {
          const fallbackPayload: Record<string, unknown> = {
            two_factor_enabled: input.two_factor_enabled,
            two_factor_method: input.two_factor_method,
          };
          if (input.two_factor_secret !== undefined) {
            fallbackPayload.two_factor_secret = input.two_factor_secret;
          }
          const { data: fbData, error: fbError } = await supabase
            .from("users")
            .update(fallbackPayload)
            .eq("id", userId)
            .select("*")
            .single();
          if (fbError) throw new Error(`Database error: ${fbError.message}`);
          return {
            ...(fbData as UserRecord),
            mfa_methods: input.mfa_methods,
            ...(input.mfa_preferred_method !== undefined
              ? { mfa_preferred_method: input.mfa_preferred_method }
              : {}),
          };
        }
        throw new Error(`Database error: ${error.message}`);
      }
      return data as UserRecord;
    },

    async updateUserPreferences(
      userId: string,
      prefs: { preferred_ai_model?: string; default_min_rr?: number }
    ): Promise<UserRecord | null> {
      const updatePayload: Record<string, unknown> = {};
      if (prefs.preferred_ai_model !== undefined) {
        updatePayload.preferred_ai_model = prefs.preferred_ai_model;
      }
      if (prefs.default_min_rr !== undefined) {
        updatePayload.default_min_rr = String(prefs.default_min_rr);
      }
      if (Object.keys(updatePayload).length === 0) {
        return this.findUserById(userId);
      }

      const { data, error } = await supabase
        .from("users")
        .update(updatePayload)
        .eq("id", userId)
        .select("*")
        .maybeSingle();

      if (error) {
        const msg = error.message || "";
        if (
          msg.includes("preferred_ai_model") ||
          msg.includes("default_min_rr") ||
          msg.includes("schema cache")
        ) {
          const existing = await this.findUserById(userId);
          if (!existing) return null;
          return {
            ...existing,
            ...(prefs.preferred_ai_model !== undefined
              ? { preferred_ai_model: prefs.preferred_ai_model }
              : {}),
            ...(prefs.default_min_rr !== undefined
              ? { default_min_rr: prefs.default_min_rr }
              : {}),
          };
        }
        throw new Error(`Database error: ${error.message}`);
      }
      return (data as UserRecord | null) ?? null;
    },

    async storeRefreshToken(input): Promise<RefreshTokenRecord> {
      const { data, error } = await supabase
        .from("refresh_tokens")
        .insert({
          user_id: input.user_id,
          token_hash: input.token_hash,
          expires_at: input.expires_at,
        })
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as RefreshTokenRecord;
    },

    async findRefreshTokenByHash(
      tokenHash: string
    ): Promise<RefreshTokenRecord | null> {
      const { data, error } = await supabase
        .from("refresh_tokens")
        .select("*")
        .eq("token_hash", tokenHash)
        .maybeSingle();

      if (error) throw new Error(`Database error: ${error.message}`);
      return (data as RefreshTokenRecord | null) ?? null;
    },

    async deleteRefreshTokenByHash(tokenHash: string): Promise<void> {
      const { error } = await supabase
        .from("refresh_tokens")
        .delete()
        .eq("token_hash", tokenHash);

      if (error) throw new Error(`Database error: ${error.message}`);
    },

    async deleteAllRefreshTokensForUser(userId: string): Promise<void> {
      const { error } = await supabase
        .from("refresh_tokens")
        .delete()
        .eq("user_id", userId);

      if (error) throw new Error(`Database error: ${error.message}`);
    },

    async storeEmailOtp(input): Promise<EmailOtpRecord> {
      const { data, error } = await supabase
        .from("email_otp_codes")
        .insert({
          user_id: input.user_id,
          code_hash: input.code_hash,
          purpose: input.purpose,
          expires_at: input.expires_at,
        })
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as EmailOtpRecord;
    },

    async findLatestEmailOtp(
      userId: string,
      purpose: string
    ): Promise<EmailOtpRecord | null> {
      const { data, error } = await supabase
        .from("email_otp_codes")
        .select("*")
        .eq("user_id", userId)
        .eq("purpose", purpose)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw new Error(`Database error: ${error.message}`);
      return (data as EmailOtpRecord | null) ?? null;
    },

    async incrementEmailOtpAttempts(otpId: string): Promise<number> {
      const { data: current, error: readErr } = await supabase
        .from("email_otp_codes")
        .select("attempts")
        .eq("id", otpId)
        .maybeSingle();

      if (readErr) {
        if (isSchemaMissingError(readErr.message)) return 1;
        return 1;
      }

      const nextAttempts = Number(current?.attempts ?? 0) + 1;
      const { error: updErr } = await supabase
        .from("email_otp_codes")
        .update({ attempts: nextAttempts })
        .eq("id", otpId);

      if (updErr && !isSchemaMissingError(updErr.message)) {
        console.warn("Failed to update OTP attempt count:", updErr.message);
      }
      return nextAttempts;
    },

    async deleteEmailOtpsForUser(
      userId: string,
      purpose: string
    ): Promise<void> {
      const { error } = await supabase
        .from("email_otp_codes")
        .delete()
        .eq("user_id", userId)
        .eq("purpose", purpose);

      if (error) throw new Error(`Database error: ${error.message}`);
    },

    async listUserPasskeys(userId: string): Promise<PasskeyRecord[]> {
      const { data, error } = await supabase
        .from("user_passkeys")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (error) {
        if (isSchemaMissingError(error.message)) return [];
        throw new Error(`Database error: ${error.message}`);
      }
      return (data as PasskeyRecord[] | null) ?? [];
    },

    async findPasskeyByCredentialId(
      credentialId: string
    ): Promise<PasskeyRecord | null> {
      const { data, error } = await supabase
        .from("user_passkeys")
        .select("*")
        .eq("credential_id", credentialId)
        .maybeSingle();

      if (error) {
        if (isSchemaMissingError(error.message)) return null;
        throw new Error(`Database error: ${error.message}`);
      }
      return (data as PasskeyRecord | null) ?? null;
    },

    async createUserPasskey(input): Promise<PasskeyRecord> {
      const { data, error } = await supabase
        .from("user_passkeys")
        .insert({
          user_id: input.user_id,
          credential_id: input.credential_id,
          public_key: input.public_key,
          algorithm: input.algorithm,
          counter: input.counter,
          transports: input.transports,
          device_name: input.device_name,
          backed_up: input.backed_up,
        })
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as PasskeyRecord;
    },

    async updatePasskeyUsage(passkeyId: string, counter: number): Promise<void> {
      const { error } = await supabase
        .from("user_passkeys")
        .update({ counter, last_used_at: new Date().toISOString() })
        .eq("id", passkeyId);

      if (error && !isSchemaMissingError(error.message)) {
        throw new Error(`Database error: ${error.message}`);
      }
    },

    async deleteUserPasskey(userId: string, passkeyId: string): Promise<boolean> {
      const { data, error } = await supabase
        .from("user_passkeys")
        .delete()
        .eq("user_id", userId)
        .eq("id", passkeyId)
        .select("id");

      if (error) {
        if (isSchemaMissingError(error.message)) return false;
        throw new Error(`Database error: ${error.message}`);
      }
      return Array.isArray(data) && data.length > 0;
    },

    async storeMfaChallenge(input): Promise<MfaChallengeRecord> {
      const { data, error } = await supabase
        .from("mfa_challenges")
        .insert({
          user_id: input.user_id,
          challenge: input.challenge,
          purpose: input.purpose,
          expires_at: input.expires_at,
        })
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as MfaChallengeRecord;
    },

    async consumeMfaChallenge(
      challenge: string,
      purpose: string
    ): Promise<MfaChallengeRecord | null> {
      const { data, error } = await supabase
        .from("mfa_challenges")
        .delete()
        .eq("challenge", challenge)
        .eq("purpose", purpose)
        .select("*")
        .maybeSingle();

      if (error) {
        if (isSchemaMissingError(error.message)) return null;
        throw new Error(`Database error: ${error.message}`);
      }
      if (!data) return null;
      const record = data as MfaChallengeRecord;
      if (new Date(record.expires_at).getTime() <= Date.now()) {
        return null;
      }
      return record;
    },
  };
}
