export interface Env {
  APP_NAME?: string;
  APP_VERSION?: string;
  APP_ENV?: string;
  CORS_ORIGINS?: string;
  FRONTEND_URL?: string;
  DATABASE_URL?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  HYPERDRIVE?: { connectionString: string };
  JWT_SECRET?: string;
  EXCHANGE_KEY_ENCRYPTION_SECRET?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_REDIRECT_URI?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  CRYPTOPANIC_API_KEY?: string;
  NEWSAPI_API_KEY?: string;
  COINGECKO_API_KEY?: string;
  FINNHUB_API_KEY?: string;
  MARKETAUX_API_KEY?: string;
  ALPHAVANTAGE_API_KEY?: string;
  GLASSNODE_API_KEY?: string;
  LUNARCRUSH_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
}
