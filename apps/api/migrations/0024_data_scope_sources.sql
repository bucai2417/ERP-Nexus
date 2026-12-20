CREATE TABLE "data_source" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" varchar(50) NOT NULL,
	"name" varchar(100) NOT NULL,
	"source_type" varchar(20) DEFAULT 'REST_JSON' NOT NULL,
	"url" varchar(500) NOT NULL,
	"auth_type" varchar(20) DEFAULT 'NONE' NOT NULL,
	"auth_token" varchar(500),
	"target_kind" varchar(20) DEFAULT 'customers' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_source_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"data_source_id" uuid NOT NULL,
	"status" varchar(20) DEFAULT 'SUCCESS' NOT NULL,
	"fetched" integer DEFAULT 0 NOT NULL,
	"imported" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"message" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "role" ALTER COLUMN "scope_type" SET DEFAULT 'ALL';--> statement-breakpoint
ALTER TABLE "user_tenant_membership" ADD COLUMN "org_unit_id" uuid;--> statement-breakpoint
ALTER TABLE "data_source" ADD CONSTRAINT "data_source_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_source_run" ADD CONSTRAINT "data_source_run_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_source_run" ADD CONSTRAINT "data_source_run_data_source_id_data_source_id_fk" FOREIGN KEY ("data_source_id") REFERENCES "public"."data_source"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_data_source_code" ON "data_source" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "idx_data_source_run" ON "data_source_run" USING btree ("tenant_id","data_source_id","created_at");--> statement-breakpoint
ALTER TABLE "user_tenant_membership" ADD CONSTRAINT "user_tenant_membership_org_unit_id_org_unit_id_fk" FOREIGN KEY ("org_unit_id") REFERENCES "public"."org_unit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE "role" SET "scope_type" = 'ALL' WHERE "scope_type" = 'TENANT';--> statement-breakpoint
ALTER TABLE "data_source" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_data_source" ON "data_source" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "data_source_run" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_data_source_run" ON "data_source_run" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
