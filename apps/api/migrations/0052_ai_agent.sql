ALTER TABLE "ai_conversation" ADD COLUMN "settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_query_log" ADD COLUMN "trace" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_query_log" ADD COLUMN "usage" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE TABLE "ai_provider_config" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"base_url" varchar(500) NOT NULL,
	"model" varchar(200) NOT NULL,
	"secrets_encrypted" text,
	"temperature" varchar(20) DEFAULT '0' NOT NULL,
	"max_tokens" integer DEFAULT 1500 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_test_at" timestamp with time zone,
	"last_test_status" varchar(200),
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "ai_agent_config" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"system_prompt" text,
	"max_steps" integer DEFAULT 6 NOT NULL,
	"daily_token_limit" integer DEFAULT 200000 NOT NULL,
	"auto_approve_danger" boolean DEFAULT false NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "ai_tool_policy" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"tool_name" varchar(200) NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"require_confirm" boolean DEFAULT false NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "ai_usage_daily" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"usage_date" varchar(10) NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"request_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "ai_user_preference" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"model" varchar(200),
	"max_steps" integer,
	"streaming" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "ai_run_checkpoint" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"conversation_id" uuid,
	"status" varchar(24) DEFAULT 'SUSPENDED' NOT NULL,
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pending_confirm" jsonb,
	"usage" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "ai_tool_call" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"conversation_id" uuid,
	"query_id" uuid,
	"run_id" uuid,
	"tool_name" varchar(200) NOT NULL,
	"source" varchar(16) NOT NULL,
	"args" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"result" jsonb,
	"status" varchar(24) NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_provider_config" ADD CONSTRAINT "ai_provider_config_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_provider_config" ADD CONSTRAINT "ai_provider_config_updated_by_user_account_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_agent_config" ADD CONSTRAINT "ai_agent_config_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_agent_config" ADD CONSTRAINT "ai_agent_config_updated_by_user_account_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_tool_policy" ADD CONSTRAINT "ai_tool_policy_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_tool_policy" ADD CONSTRAINT "ai_tool_policy_updated_by_user_account_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_daily" ADD CONSTRAINT "ai_usage_daily_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_daily" ADD CONSTRAINT "ai_usage_daily_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_user_preference" ADD CONSTRAINT "ai_user_preference_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_user_preference" ADD CONSTRAINT "ai_user_preference_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_run_checkpoint" ADD CONSTRAINT "ai_run_checkpoint_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_run_checkpoint" ADD CONSTRAINT "ai_run_checkpoint_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_run_checkpoint" ADD CONSTRAINT "ai_run_checkpoint_conversation_id_ai_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."ai_conversation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_tool_call" ADD CONSTRAINT "ai_tool_call_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_tool_call" ADD CONSTRAINT "ai_tool_call_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_tool_call" ADD CONSTRAINT "ai_tool_call_conversation_id_ai_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."ai_conversation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_tool_call" ADD CONSTRAINT "ai_tool_call_query_id_ai_query_log_id_fk" FOREIGN KEY ("query_id") REFERENCES "public"."ai_query_log"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_provider_tenant" ON "ai_provider_config" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_agent_config_tenant" ON "ai_agent_config" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_tool_policy_tenant_name" ON "ai_tool_policy" USING btree ("tenant_id","tool_name");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_usage_daily_actor_day" ON "ai_usage_daily" USING btree ("tenant_id","user_id","usage_date");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_user_preference_actor" ON "ai_user_preference" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_ai_checkpoint_owner" ON "ai_run_checkpoint" USING btree ("tenant_id","user_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "idx_ai_tool_call_owner" ON "ai_tool_call" USING btree ("tenant_id","user_id","created_at");--> statement-breakpoint
ALTER TABLE "ai_provider_config" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_agent_config" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_tool_policy" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_usage_daily" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_user_preference" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_run_checkpoint" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_tool_call" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_provider_tenant" ON "ai_provider_config" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "ai_agent_config_tenant" ON "ai_agent_config" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "ai_tool_policy_tenant" ON "ai_tool_policy" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "ai_usage_daily_owner" ON "ai_usage_daily" USING (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "ai_user_preference_owner" ON "ai_user_preference" USING (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "ai_checkpoint_owner" ON "ai_run_checkpoint" USING (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "ai_tool_call_owner" ON "ai_tool_call" USING (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true) AND user_id::text = current_setting('app.user_id', true));--> statement-breakpoint
