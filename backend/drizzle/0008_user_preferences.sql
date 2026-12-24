CREATE TABLE IF NOT EXISTS "user_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"preferred_ai_model" text DEFAULT 'gemini-3.5-flash-lite' NOT NULL,
	"default_min_rr" numeric DEFAULT '1.5' NOT NULL,
	"default_market" text DEFAULT 'spot' NOT NULL,
	"default_exchange" text DEFAULT 'auto' NOT NULL,
	"default_timeframe" text DEFAULT '1h' NOT NULL,
	"news_retention_days" integer DEFAULT 14 NOT NULL,
	"candles_retention_days" integer DEFAULT 30 NOT NULL,
	"risk_account_balance" numeric DEFAULT '10000' NOT NULL,
	"risk_per_trade_percent" numeric DEFAULT '1.0' NOT NULL,
	"daily_loss_limit_percent" numeric DEFAULT '3.0' NOT NULL,
	"theme" text DEFAULT 'dark' NOT NULL,
	"timezone" text DEFAULT 'auto' NOT NULL,
	"chart_auto_zoom_ai" boolean DEFAULT true NOT NULL,
	"show_entry_checklist" boolean DEFAULT true NOT NULL,
	"email_alerts_enabled" boolean DEFAULT true NOT NULL,
	"alert_default_proximity_pct" numeric DEFAULT '1.0' NOT NULL,
	"notify_on_tp_sl_hit" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_preferences_user_id_users_id_fk'
  ) THEN
    ALTER TABLE "user_preferences"
      ADD CONSTRAINT "user_preferences_user_id_users_id_fk"
      FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
      ON DELETE cascade ON UPDATE no action;
  END IF;
END
$$;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON TABLE "public"."user_preferences" TO "service_role";
  END IF;
END
$$;
--> statement-breakpoint
ALTER TABLE "public"."user_preferences" ENABLE ROW LEVEL SECURITY;
