import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "../types/env";

export function createSupabaseAdminClient(env?: Env): SupabaseClient {
  const url = env?.SUPABASE_URL;
  const secretKey = env?.SUPABASE_SECRET_KEY;

  if (!url || !secretKey) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_SECRET_KEY must be configured on the server"
    );
  }

  return createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
