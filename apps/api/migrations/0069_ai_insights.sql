ALTER TABLE "ai_query_log" ADD COLUMN IF NOT EXISTS "tool_sources" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_model" ADD COLUMN IF NOT EXISTS "input_price" numeric(12,4) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_model" ADD COLUMN IF NOT EXISTS "output_price" numeric(12,4) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_agent_config" ALTER COLUMN "max_steps" SET DEFAULT 0;--> statement-breakpoint
UPDATE "ai_agent_config" SET "max_steps" = 0 WHERE "max_steps" = 6;--> statement-breakpoint
CREATE TABLE "ai_feedback" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"query_id" uuid NOT NULL,
	"rating" varchar(8) NOT NULL,
	"reason" varchar(32),
	"comment" varchar(1000),
	"status" varchar(16) DEFAULT 'OPEN' NOT NULL,
	"note" varchar(1000),
	"handled_by" uuid,
	"handled_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_query_id_ai_query_log_id_fk" FOREIGN KEY ("query_id") REFERENCES "public"."ai_query_log"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_handled_by_user_account_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_feedback_turn_user" ON "ai_feedback" USING btree ("tenant_id","query_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_ai_feedback_tenant" ON "ai_feedback" USING btree ("tenant_id","status","created_at");--> statement-breakpoint
ALTER TABLE "ai_feedback" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_feedback_tenant" ON "ai_feedback" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TABLE "ai_model_usage_daily" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"usage_date" varchar(10) NOT NULL,
	"provider_key" varchar(80) NOT NULL,
	"provider_id" uuid,
	"provider_name" varchar(120) DEFAULT '' NOT NULL,
	"model" varchar(200) NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"request_count" integer DEFAULT 0 NOT NULL,
	"cost_micros" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_model_usage_daily" ADD CONSTRAINT "ai_model_usage_daily_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_model_usage_daily" ADD CONSTRAINT "ai_model_usage_daily_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_model_usage_actor_day" ON "ai_model_usage_daily" USING btree ("tenant_id","user_id","usage_date","provider_key","model");--> statement-breakpoint
CREATE INDEX "idx_ai_model_usage_tenant" ON "ai_model_usage_daily" USING btree ("tenant_id","usage_date");--> statement-breakpoint
ALTER TABLE "ai_model_usage_daily" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_model_usage_daily_tenant" ON "ai_model_usage_daily" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TABLE "ai_prompt_library" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"title" varchar(120) NOT NULL,
	"description" varchar(500),
	"content" text NOT NULL,
	"kind" varchar(16) DEFAULT 'prompt' NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"usage_count" integer DEFAULT 0 NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_prompt_library" ADD CONSTRAINT "ai_prompt_library_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_prompt_library" ADD CONSTRAINT "ai_prompt_library_created_by_user_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_prompt_library" ADD CONSTRAINT "ai_prompt_library_updated_by_user_account_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ai_prompt_library_tenant" ON "ai_prompt_library" USING btree ("tenant_id","enabled","updated_at");--> statement-breakpoint
ALTER TABLE "ai_prompt_library" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_prompt_library_tenant" ON "ai_prompt_library" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TABLE "ai_conversation_share" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"token" varchar(80) NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"view_count" integer DEFAULT 0 NOT NULL,
	"last_viewed_at" timestamp with time zone
);--> statement-breakpoint
ALTER TABLE "ai_conversation_share" ADD CONSTRAINT "ai_conversation_share_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_conversation_share" ADD CONSTRAINT "ai_conversation_share_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_conversation_share" ADD CONSTRAINT "ai_conversation_share_conversation_id_ai_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."ai_conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_share_token" ON "ai_conversation_share" USING btree ("token");--> statement-breakpoint
CREATE INDEX "idx_ai_share_conv" ON "ai_conversation_share" USING btree ("tenant_id","conversation_id");--> statement-breakpoint
CREATE INDEX "idx_ai_share_owner" ON "ai_conversation_share" USING btree ("tenant_id","user_id");--> statement-breakpoint
ALTER TABLE "ai_conversation_share" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_conversation_share_tenant" ON "ai_conversation_share" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
