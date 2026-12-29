CREATE TABLE IF NOT EXISTS "ai_external_access" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenant"("id"),
	"user_id" uuid NOT NULL REFERENCES "user_account"("id"),
	"enabled" boolean DEFAULT false NOT NULL,
	"tool_names" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"require_confirm_for_all" boolean DEFAULT false NOT NULL,
	"rate_limit_per_minute" integer DEFAULT 30 NOT NULL,
	"created_at" timestamptz DEFAULT now() NOT NULL,
	"updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uk_ai_external_access_actor" ON "ai_external_access" ("tenant_id","user_id");
--> statement-breakpoint
ALTER TABLE "ai_external_access" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_ai_external_access" ON "ai_external_access";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_ai_external_access" ON "ai_external_access"
  USING ("tenant_id"::text = current_setting('app.tenant_id', true))
  WITH CHECK ("tenant_id"::text = current_setting('app.tenant_id', true));
--> statement-breakpoint
ALTER TABLE "ai_tool_call" ADD COLUMN IF NOT EXISTS "channel" varchar(16) DEFAULT 'web' NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_tool_call" ADD COLUMN IF NOT EXISTS "api_token_id" uuid;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ai_tool_call_channel" ON "ai_tool_call" ("tenant_id","channel","created_at");
