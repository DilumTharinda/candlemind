import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

export interface DatabaseCheckResult {
  connected: boolean;
  timescaledbEnabled: boolean;
  error: string | null;
}

function buildPostgresOptions(databaseUrl: string) {
  const isLocal =
    databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1");

  return {
    prepare: false,
    fetch_types: false,
    max: 1,
    connect_timeout: 10,
    ...(isLocal ? {} : { ssl: "require" as const }),
  };
}

export function createDb(databaseUrl: string) {
  const client = postgres(databaseUrl, buildPostgresOptions(databaseUrl));
  return { client, db: drizzle(client, { schema }) };
}

export async function checkDatabaseConnection(
  databaseUrl?: string
): Promise<DatabaseCheckResult> {
  if (!databaseUrl) {
    return {
      connected: false,
      timescaledbEnabled: false,
      error: "DATABASE_URL is not configured",
    };
  }

  const client = postgres(databaseUrl, buildPostgresOptions(databaseUrl));

  try {
    await client`SELECT 1`;
    const rows = await client`
      SELECT 1 FROM pg_extension WHERE extname = 'timescaledb'
    `;
    return {
      connected: true,
      timescaledbEnabled: rows.length > 0,
      error: null,
    };
  } catch (err) {
    return {
      connected: false,
      timescaledbEnabled: false,
      error: err instanceof Error ? err.message : "Unknown database error",
    };
  } finally {
    await client.end({ timeout: 2 }).catch(() => {});
  }
}
