ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "mfa_methods" text[] NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "mfa_preferred_method" text NOT NULL DEFAULT 'auto';
--> statement-breakpoint
UPDATE "users"
SET "mfa_methods" = ARRAY["two_factor_method"]
WHERE "two_factor_enabled" = true
  AND "two_factor_method" IS NOT NULL
  AND cardinality("mfa_methods") = 0;
--> statement-breakpoint
ALTER TABLE "email_otp_codes"
  ADD COLUMN IF NOT EXISTS "attempts" integer NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_passkeys" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "credential_id" text NOT NULL UNIQUE,
  "public_key" text NOT NULL,
  "algorithm" integer NOT NULL DEFAULT -7,
  "counter" bigint NOT NULL DEFAULT 0,
  "transports" text[] NOT NULL DEFAULT '{}',
  "device_name" text NOT NULL DEFAULT 'Passkey',
  "backed_up" boolean NOT NULL DEFAULT false,
  "last_used_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_passkeys_user_id_idx"
  ON "user_passkeys" ("user_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mfa_challenges" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid REFERENCES "users"("id") ON DELETE CASCADE,
  "challenge" text NOT NULL UNIQUE,
  "purpose" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mfa_challenges_user_id_idx"
  ON "mfa_challenges" ("user_id");
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL PRIVILEGES ON TABLE "user_passkeys" TO service_role;
    GRANT ALL PRIVILEGES ON TABLE "mfa_challenges" TO service_role;
  END IF;
END
$$;
--> statement-breakpoint
ALTER TABLE "user_passkeys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "mfa_challenges" ENABLE ROW LEVEL SECURITY;
