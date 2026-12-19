CREATE TABLE "prediction_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prediction_id" uuid NOT NULL,
	"target_index" integer NOT NULL,
	"label" text NOT NULL,
	"price" numeric NOT NULL,
	"risk_reward" numeric NOT NULL
);
--> statement-breakpoint
CREATE TABLE "predictions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"symbol" text NOT NULL,
	"market" text DEFAULT 'spot' NOT NULL,
	"timeframe" text NOT NULL,
	"direction" text NOT NULL,
	"entry_price" numeric NOT NULL,
	"stop_loss" numeric,
	"risk_reward" numeric,
	"confidence" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"model_used" text NOT NULL,
	"headline" text NOT NULL,
	"explanation" text NOT NULL,
	"invalidation_basis" text,
	"no_trade_reason" text,
	"risk_warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"key_factors" jsonb DEFAULT '{"bullish":[],"bearish":[]}'::jsonb NOT NULL,
	"signals_snapshot" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prediction_targets" ADD CONSTRAINT "prediction_targets_prediction_id_predictions_id_fk" FOREIGN KEY ("prediction_id") REFERENCES "public"."predictions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prediction_targets_prediction_id_idx" ON "prediction_targets" USING btree ("prediction_id");--> statement-breakpoint
CREATE INDEX "predictions_user_created_idx" ON "predictions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "predictions_symbol_tf_idx" ON "predictions" USING btree ("symbol","timeframe");
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON TABLE "public"."predictions" TO "service_role";
    GRANT ALL ON TABLE "public"."prediction_targets" TO "service_role";
  END IF;
END
$$;
--> statement-breakpoint
ALTER TABLE "public"."predictions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "public"."prediction_targets" ENABLE ROW LEVEL SECURITY;
