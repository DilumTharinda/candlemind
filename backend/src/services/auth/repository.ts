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
  updateUserTwoFactor(
    userId: string,
    input: {
      two_factor_enabled: boolean;
      two_factor_method: "totp" | "email_otp" | null;
      two_factor_secret: string | null;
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
  deleteEmailOtpsForUser(userId: string, purpose: string): Promise<void>;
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
        // Graceful fallback if migration 0006 hasn't been applied to the DB yet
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
  };
}
