import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";

import type { Env } from "../types/env";
import * as schema from "./schema";

export interface DatabaseCheckResult {
  connected: boolean;
  timescaledbEnabled: boolean;
  error: string | null;
}

function createPgClient(databaseUrl: string, useSsl: boolean): Client {
  return new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10_000,
    ssl: useSsl ? true : false,
  });
}

export async function createDb(databaseUrl: string) {
  const isLocal =
    databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1");
  const client = createPgClient(databaseUrl, !isLocal);
  await client.connect();
  return { client, db: drizzle(client, { schema }) };
}

async function checkPgConnection(
  connectionString: string,
  useSsl: boolean
): Promise<DatabaseCheckResult> {
  const client = createPgClient(connectionString, useSsl);
  try {
    await client.connect();
    await client.query("SELECT 1");
    const extResult = await client.query(
      "SELECT 1 FROM pg_extension WHERE extname = 'timescaledb'"
    );
    return {
      connected: true,
      timescaledbEnabled: (extResult.rowCount ?? 0) > 0,
      error: null,
    };
  } catch (err) {
    return {
      connected: false,
      timescaledbEnabled: false,
      error: err instanceof Error ? err.message : "Unknown database error",
    };
  } finally {
    await client.end().catch(() => {});
  }
}

async function checkSupabaseHttps(
  supabaseUrl: string,
  publishableKey: string
): Promise<DatabaseCheckResult> {
  const baseUrl = supabaseUrl.replace(/\/$/, "");
  try {
    const res = await fetch(`${baseUrl}/auth/v1/health`, {
      method: "GET",
      headers: {
        apikey: publishableKey,
      },
    });
    if (res.ok) {
      return {
        connected: true,
        timescaledbEnabled: false,
        error: null,
      };
    }
    return {
      connected: false,
      timescaledbEnabled: false,
      error: `Supabase health responded with HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      connected: false,
      timescaledbEnabled: false,
      error: err instanceof Error ? err.message : "Supabase HTTPS check failed",
    };
  }
}

export async function checkDatabaseConnection(
  env?: Env
): Promise<DatabaseCheckResult> {
  // 1. Prefer Cloudflare Hyperdrive when bound (full TLS + pooled Postgres in Workers)
  if (env?.HYPERDRIVE?.connectionString) {
    return checkPgConnection(env.HYPERDRIVE.connectionString, false);
  }

  // 2. Local Docker PostgreSQL
  const databaseUrl = env?.DATABASE_URL;
  if (
    databaseUrl &&
    (databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1"))
  ) {
    return checkPgConnection(databaseUrl, false);
  }

  // 3. Supabase over HTTPS (works natively in Cloudflare Workers without custom CA issues)
  if (env?.SUPABASE_URL && env?.SUPABASE_PUBLISHABLE_KEY) {
    return checkSupabaseHttps(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY);
  }

  // 4. Fallback direct Postgres over TLS
  if (databaseUrl) {
    return checkPgConnection(databaseUrl, true);
  }

  return {
    connected: false,
    timescaledbEnabled: false,
    error: "No database configuration found (set SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY or DATABASE_URL)",
  };
}
