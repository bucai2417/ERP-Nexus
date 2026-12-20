CREATE TABLE "bom" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"bom_code" varchar(50) NOT NULL,
	"product_name" varchar(200) NOT NULL,
	"version" varchar(20) DEFAULT 'V1' NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "budget" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"budget_code" varchar(50) NOT NULL,
	"budget_name" varchar(200) NOT NULL,
	"fiscal_year" integer NOT NULL,
	"total_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"used_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "contract" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"contract_code" varchar(50) NOT NULL,
	"title" varchar(200) NOT NULL,
	"party_type" varchar(20) DEFAULT 'CUSTOMER' NOT NULL,
	"party_name" varchar(200),
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"start_date" date,
	"end_date" date,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "ec_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_no" varchar(50) NOT NULL,
	"channel" varchar(20) DEFAULT 'OTHER' NOT NULL,
	"platform_order_no" varchar(100),
	"customer_name" varchar(200),
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"order_date" date,
	"status" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "employee" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"employee_no" varchar(50) NOT NULL,
	"employee_name" varchar(100) NOT NULL,
	"department" varchar(100),
	"position" varchar(100),
	"phone" varchar(50),
	"email" varchar(200),
	"hire_date" date,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "fixed_asset" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"asset_code" varchar(50) NOT NULL,
	"asset_name" varchar(200) NOT NULL,
	"category" varchar(100),
	"original_value" numeric(20, 6) DEFAULT '0' NOT NULL,
	"useful_life_months" integer DEFAULT 60 NOT NULL,
	"purchase_date" date,
	"department" varchar(100),
	"custodian" varchar(100),
	"status" varchar(20) DEFAULT 'IN_USE' NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "production_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"production_no" varchar(50) NOT NULL,
	"product_name" varchar(200) NOT NULL,
	"bom_code" varchar(50),
	"quantity" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'PLANNED' NOT NULL,
	"planned_start_date" date,
	"planned_end_date" date,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "project" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_code" varchar(50) NOT NULL,
	"project_name" varchar(200) NOT NULL,
	"manager_name" varchar(100),
	"start_date" date,
	"end_date" date,
	"budget_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"status" varchar(20) DEFAULT 'PLANNING' NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "quality_inspection" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"inspection_no" varchar(50) NOT NULL,
	"inspection_type" varchar(20) DEFAULT 'IQC' NOT NULL,
	"material_name" varchar(200),
	"batch_no" varchar(100),
	"quantity" numeric(20, 6) DEFAULT '0' NOT NULL,
	"qualified_qty" numeric(20, 6) DEFAULT '0' NOT NULL,
	"result" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"inspector_name" varchar(100),
	"inspected_date" date,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "retail_store" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"store_code" varchar(50) NOT NULL,
	"store_name" varchar(200) NOT NULL,
	"address" varchar(500),
	"manager_name" varchar(100),
	"phone" varchar(50),
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"remark" text
);
--> statement-breakpoint
ALTER TABLE "bom" ADD CONSTRAINT "bom_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget" ADD CONSTRAINT "budget_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ec_order" ADD CONSTRAINT "ec_order_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee" ADD CONSTRAINT "employee_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_asset" ADD CONSTRAINT "fixed_asset_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_order" ADD CONSTRAINT "production_order_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_inspection" ADD CONSTRAINT "quality_inspection_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retail_store" ADD CONSTRAINT "retail_store_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_bom_code" ON "bom" USING btree ("tenant_id","bom_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_budget_code" ON "budget" USING btree ("tenant_id","budget_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_contract_code" ON "contract" USING btree ("tenant_id","contract_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ec_order_no" ON "ec_order" USING btree ("tenant_id","order_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_employee_no" ON "employee" USING btree ("tenant_id","employee_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_fixed_asset_code" ON "fixed_asset" USING btree ("tenant_id","asset_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_production_order_no" ON "production_order" USING btree ("tenant_id","production_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_project_code" ON "project" USING btree ("tenant_id","project_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_quality_inspection_no" ON "quality_inspection" USING btree ("tenant_id","inspection_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_retail_store_code" ON "retail_store" USING btree ("tenant_id","store_code");--> statement-breakpoint
ALTER TABLE "contract" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_contract" ON "contract" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "project" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_project" ON "project" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "budget" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_budget" ON "budget" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "quality_inspection" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_quality_inspection" ON "quality_inspection" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "fixed_asset" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_fixed_asset" ON "fixed_asset" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "employee" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_employee" ON "employee" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "bom" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_bom" ON "bom" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "production_order" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_production_order" ON "production_order" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "retail_store" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_retail_store" ON "retail_store" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "ec_order" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_ec_order" ON "ec_order" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));