CREATE TABLE IF NOT EXISTS "ai_scheduled_task" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenant"("id"),
	"created_by" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"question" varchar(2000) NOT NULL,
	"schedule_type" varchar(20) NOT NULL,
	"cron_expr" varchar(120),
	"interval_seconds" integer,
	"run_at" timestamp with time zone,
	"next_run_at" timestamp with time zone NOT NULL,
	"last_run_at" timestamp with time zone,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"conversation_id" uuid,
	"rag_mode" varchar(20),
	"output_style" varchar(20),
	"kb_ids" jsonb,
	"notify_user_id" uuid,
	"notify_on_success" boolean DEFAULT true NOT NULL,
	"notify_on_failure" boolean DEFAULT true NOT NULL,
	"timeout_seconds" integer DEFAULT 120 NOT NULL,
	"max_runs" integer,
	"run_count" integer DEFAULT 0 NOT NULL,
	"last_error" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uk_ai_scheduled_task_name" ON "ai_scheduled_task" USING btree ("tenant_id","created_by","name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ai_scheduled_task_due" ON "ai_scheduled_task" USING btree ("tenant_id","status","next_run_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_scheduled_task_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenant"("id"),
	"task_id" uuid NOT NULL REFERENCES "ai_scheduled_task"("id") ON DELETE cascade,
	"trigger_type" varchar(20) DEFAULT 'SCHEDULED' NOT NULL,
	"status" varchar(20) DEFAULT 'SUCCESS' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	"answer_summary" varchar(2000),
	"error" varchar(500),
	"tokens" integer,
	"conversation_id" uuid,
	"turn_id" uuid
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ai_scheduled_task_run_time" ON "ai_scheduled_task_run" USING btree ("tenant_id","task_id","started_at");
--> statement-breakpoint
ALTER TABLE "ai_scheduled_task" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ai_scheduled_task_run" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation_ai_scheduled_task" ON "ai_scheduled_task" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
--> statement-breakpoint
CREATE POLICY "tenant_isolation_ai_scheduled_task_run" ON "ai_scheduled_task_run" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
