CREATE TABLE "field_change_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_type" varchar(40) NOT NULL,
	"entity_id" uuid NOT NULL,
	"entity_no" varchar(80),
	"field" varchar(100) NOT NULL,
	"field_label" varchar(100),
	"old_value" text,
	"new_value" text,
	"changed_by" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file_attachment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_type" varchar(40) NOT NULL,
	"entity_id" uuid NOT NULL,
	"file_name" varchar(200) NOT NULL,
	"mime_type" varchar(100) DEFAULT 'application/octet-stream' NOT NULL,
	"size" integer NOT NULL,
	"storage_key" varchar(100) NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "print_record" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"template_id" uuid,
	"template_name" varchar(100),
	"entity_type" varchar(40) NOT NULL,
	"entity_id" uuid NOT NULL,
	"entity_no" varchar(80),
	"printed_by" uuid,
	"printed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "print_template" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_type" varchar(40) NOT NULL,
	"name" varchar(100) NOT NULL,
	"config" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduled_job" (
	"id" uuid PRIMARY KEY NOT NULL,
	"job_code" varchar(60) NOT NULL,
	"job_name" varchar(100) NOT NULL,
	"description" varchar(500),
	"interval_seconds" integer DEFAULT 600 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_status" varchar(20),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduled_job_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"job_code" varchar(60) NOT NULL,
	"trigger_type" varchar(20) DEFAULT 'MANUAL' NOT NULL,
	"status" varchar(20) DEFAULT 'SUCCESS' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	"message" varchar(500),
	"triggered_by" uuid,
	"result" jsonb
);
--> statement-breakpoint
ALTER TABLE "user_account" ADD COLUMN "mfa_secret" varchar(64);--> statement-breakpoint
ALTER TABLE "user_account" ADD COLUMN "mfa_enabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "field_change_log" ADD CONSTRAINT "field_change_log_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_attachment" ADD CONSTRAINT "file_attachment_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_record" ADD CONSTRAINT "print_record_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_template" ADD CONSTRAINT "print_template_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_field_change_entity" ON "field_change_log" USING btree ("tenant_id","entity_type","entity_id","changed_at");--> statement-breakpoint
CREATE INDEX "idx_file_attachment_entity" ON "file_attachment" USING btree ("tenant_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_print_record_entity" ON "print_record" USING btree ("tenant_id","entity_type","entity_id","printed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_print_template_name" ON "print_template" USING btree ("tenant_id","entity_type","name");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_scheduled_job_code" ON "scheduled_job" USING btree ("job_code");--> statement-breakpoint
CREATE INDEX "idx_scheduled_job_run_job" ON "scheduled_job_run" USING btree ("job_code","started_at");
--> statement-breakpoint
ALTER TABLE "field_change_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_field_change_log" ON "field_change_log" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "print_template" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_print_template" ON "print_template" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "print_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_print_record" ON "print_record" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "file_attachment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_file_attachment" ON "file_attachment" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint