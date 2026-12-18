export interface Env {
  APP_NAME?: string;
  APP_VERSION?: string;
  APP_ENV?: string;
  CORS_ORIGINS?: string;
  DATABASE_URL?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  HYPERDRIVE?: { connectionString: string };
  JWT_SECRET?: string;
  EXCHANGE_KEY_ENCRYPTION_SECRET?: string;
}
