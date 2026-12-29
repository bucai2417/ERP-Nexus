ALTER TABLE "automation_rule" ADD COLUMN IF NOT EXISTS "action_config" jsonb;
--> statement-breakpoint
ALTER TABLE "automation_run" ADD COLUMN IF NOT EXISTS "retry_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "automation_run" ADD COLUMN IF NOT EXISTS "attempt_no" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "automation_run" ADD COLUMN IF NOT EXISTS "event_payload" jsonb;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_automation_run_status" ON "automation_run" USING btree ("tenant_id","status","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_automation_run_rule" ON "automation_run" USING btree ("tenant_id","rule_id","created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "automation_dead_letter" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenant"("id"),
	"rule_id" uuid,
	"rule_name" varchar(100) NOT NULL,
	"run_id" uuid,
	"trigger_type" varchar(40),
	"entity_type" varchar(40),
	"entity_id" uuid,
	"entity_no" varchar(80),
	"action_type" varchar(40) NOT NULL,
	"event_payload" jsonb,
	"error" varchar(500),
	"attempts" integer DEFAULT 1 NOT NULL,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_automation_dead_letter_tenant" ON "automation_dead_letter" USING btree ("tenant_id","status","created_at");
--> statement-breakpoint
ALTER TABLE "automation_dead_letter" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation_automation_dead_letter" ON "automation_dead_letter" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
--> statement-breakpoint
ALTER TABLE "ai_scheduled_task" ADD COLUMN IF NOT EXISTS "create_todo_on_success" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_scheduled_task" ADD COLUMN IF NOT EXISTS "emit_event_on_success" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ai_scheduled_task_run_status" ON "ai_scheduled_task_run" USING btree ("tenant_id","status","started_at");
