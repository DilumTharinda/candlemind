CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"prediction_id" uuid,
	"symbol" text NOT NULL,
	"market" text DEFAULT 'spot' NOT NULL,
	"condition" text NOT NULL,
	"target_price" numeric NOT NULL,
	"proximity_percent" numeric DEFAULT '1.0' NOT NULL,
	"is_triggered" boolean DEFAULT false NOT NULL,
	"triggered_at" timestamp with time zone,
	"message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prediction_outcomes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prediction_id" uuid NOT NULL,
	"outcome_status" text NOT NULL,
	"hit_stop_loss" boolean DEFAULT false NOT NULL,
	"highest_target_hit" integer DEFAULT 0 NOT NULL,
	"closed_price" numeric,
	"realized_r" numeric,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ai_review_text" text,
	CONSTRAINT "prediction_outcomes_prediction_id_unique" UNIQUE("prediction_id")
);
--> statement-breakpoint
ALTER TABLE "prediction_targets" ADD COLUMN "hit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "prediction_targets" ADD COLUMN "hit_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_prediction_id_predictions_id_fk" FOREIGN KEY ("prediction_id") REFERENCES "public"."predictions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_outcomes" ADD CONSTRAINT "prediction_outcomes_prediction_id_predictions_id_fk" FOREIGN KEY ("prediction_id") REFERENCES "public"."predictions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alerts_user_created_idx" ON "alerts" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "alerts_triggered_idx" ON "alerts" USING btree ("user_id","is_triggered");--> statement-breakpoint
CREATE INDEX "prediction_outcomes_status_idx" ON "prediction_outcomes" USING btree ("outcome_status");
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON TABLE "public"."prediction_outcomes" TO "service_role";
    GRANT ALL ON TABLE "public"."alerts" TO "service_role";
  END IF;
END
$$;
--> statement-breakpoint
ALTER TABLE "public"."prediction_outcomes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "public"."alerts" ENABLE ROW LEVEL SECURITY;