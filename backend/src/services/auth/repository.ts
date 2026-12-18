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
  created_at: string;
}

export interface RefreshTokenRecord {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  createUser(input: {
    email: string;
    password_hash: string;
    auth_provider: "email" | "google";
  }): Promise<UserRecord>;
  storeRefreshToken(input: {
    user_id: string;
    token_hash: string;
    expires_at: string;
  }): Promise<RefreshTokenRecord>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  deleteRefreshTokenByHash(tokenHash: string): Promise<void>;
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

    async createUser(input): Promise<UserRecord> {
      const { data, error } = await supabase
        .from("users")
        .insert({
          email: input.email,
          password_hash: input.password_hash,
          auth_provider: input.auth_provider,
        })
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as UserRecord;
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
  };
}
