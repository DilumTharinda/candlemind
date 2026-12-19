CREATE TABLE "prediction_chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prediction_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"model_used" text,
	"revised_prediction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "predictions" ADD COLUMN "agent_steps" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "predictions" ADD COLUMN "input_fingerprint" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "preferred_ai_model" text DEFAULT 'gemini-3.5-flash-lite' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "default_min_rr" numeric DEFAULT '1.5' NOT NULL;--> statement-breakpoint
ALTER TABLE "prediction_chat_messages" ADD CONSTRAINT "prediction_chat_messages_prediction_id_predictions_id_fk" FOREIGN KEY ("prediction_id") REFERENCES "public"."predictions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_chat_messages" ADD CONSTRAINT "prediction_chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prediction_chat_messages_pred_created_idx" ON "prediction_chat_messages" USING btree ("prediction_id","created_at");
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON TABLE "public"."prediction_chat_messages" TO "service_role";
  END IF;
END
$$;
--> statement-breakpoint
ALTER TABLE "public"."prediction_chat_messages" ENABLE ROW LEVEL SECURITY;