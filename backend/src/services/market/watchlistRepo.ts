import { createSupabaseAdminClient } from "../../db/supabase";
import type { Env } from "../../types/env";

export interface WatchlistRecord {
  id: string;
  user_id: string;
  symbol: string;
  added_at: string;
}

export interface WatchlistRepository {
  listByUser(userId: string): Promise<WatchlistRecord[]>;
  addSymbol(userId: string, symbol: string): Promise<WatchlistRecord>;
  removeSymbol(userId: string, symbol: string): Promise<void>;
}

export function createWatchlistRepository(env?: Env): WatchlistRepository {
  const supabase = createSupabaseAdminClient(env);

  return {
    async listByUser(userId: string): Promise<WatchlistRecord[]> {
      const { data, error } = await supabase
        .from("watchlists")
        .select("*")
        .eq("user_id", userId)
        .order("added_at", { ascending: true });

      if (error) throw new Error(`Database error: ${error.message}`);
      return (data as WatchlistRecord[] | null) ?? [];
    },

    async addSymbol(userId: string, symbol: string): Promise<WatchlistRecord> {
      const { data, error } = await supabase
        .from("watchlists")
        .upsert(
          { user_id: userId, symbol },
          { onConflict: "user_id,symbol" }
        )
        .select("*")
        .single();

      if (error) throw new Error(`Database error: ${error.message}`);
      return data as WatchlistRecord;
    },

    async removeSymbol(userId: string, symbol: string): Promise<void> {
      const { error } = await supabase
        .from("watchlists")
        .delete()
        .eq("user_id", userId)
        .eq("symbol", symbol);

      if (error) throw new Error(`Database error: ${error.message}`);
    },
  };
}
