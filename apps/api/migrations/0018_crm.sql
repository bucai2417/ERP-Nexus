CREATE TABLE "crm_activity" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activity_code" varchar(50) NOT NULL,
	"activity_type" varchar(20) DEFAULT 'CALL' NOT NULL,
	"subject" varchar(200) NOT NULL,
	"customer_name" varchar(200),
	"owner_name" varchar(100),
	"activity_date" date,
	"status" varchar(20) DEFAULT 'PLANNED' NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "crm_lead" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lead_code" varchar(50) NOT NULL,
	"lead_name" varchar(200) NOT NULL,
	"company_name" varchar(200),
	"contact_name" varchar(100),
	"phone" varchar(50),
	"email" varchar(200),
	"source" varchar(30) DEFAULT 'OTHER' NOT NULL,
	"status" varchar(20) DEFAULT 'NEW' NOT NULL,
	"converted_customer_id" uuid,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "crm_opportunity" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opportunity_code" varchar(50) NOT NULL,
	"opportunity_name" varchar(200) NOT NULL,
	"customer_name" varchar(200),
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"stage" varchar(30) DEFAULT 'INITIAL' NOT NULL,
	"expected_close_date" date,
	"owner_name" varchar(100),
	"remark" text
);
--> statement-breakpoint
ALTER TABLE "crm_activity" ADD CONSTRAINT "crm_activity_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_lead" ADD CONSTRAINT "crm_lead_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_opportunity" ADD CONSTRAINT "crm_opportunity_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_crm_activity_code" ON "crm_activity" USING btree ("tenant_id","activity_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_crm_lead_code" ON "crm_lead" USING btree ("tenant_id","lead_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_crm_opportunity_code" ON "crm_opportunity" USING btree ("tenant_id","opportunity_code");--> statement-breakpoint
ALTER TABLE "crm_lead" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_crm_lead" ON "crm_lead" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "crm_opportunity" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_crm_opportunity" ON "crm_opportunity" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "crm_activity" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_crm_activity" ON "crm_activity" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));