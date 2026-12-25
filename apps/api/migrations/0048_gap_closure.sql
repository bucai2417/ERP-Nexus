ALTER TABLE "fixed_asset" ADD COLUMN "impairment_amount" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "fixed_asset" ADD COLUMN "impairment_date" date;--> statement-breakpoint
ALTER TABLE "fixed_asset" ADD COLUMN "impairment_reason" varchar(500);--> statement-breakpoint
ALTER TABLE "fixed_asset" ADD COLUMN "impairment_entry_id" uuid;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "rework_cost" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
CREATE TABLE "attendance_record" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"employee_no" varchar(50) NOT NULL,
	"employee_name" varchar(100),
	"work_date" date NOT NULL,
	"status" varchar(20) DEFAULT 'PRESENT' NOT NULL,
	"work_hours" numeric(20, 6) DEFAULT '8' NOT NULL,
	"overtime_hours" numeric(20, 6) DEFAULT '0' NOT NULL,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "budget_occupation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"budget_id" uuid NOT NULL,
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"description" varchar(500),
	"occurred_date" date,
	"status" varchar(20) DEFAULT 'OCCUPIED' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "contract_change" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"contract_id" uuid NOT NULL,
	"change_no" varchar(50) NOT NULL,
	"change_date" date,
	"change_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"description" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "industry_plugin" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"plugin_code" varchar(50) NOT NULL,
	"plugin_name" varchar(100) NOT NULL,
	"category" varchar(50),
	"version" varchar(20) DEFAULT '1.0.0' NOT NULL,
	"status" varchar(20) DEFAULT 'AVAILABLE' NOT NULL,
	"description" varchar(500)
);--> statement-breakpoint
CREATE TABLE "manufacturing_overhead" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"period" varchar(7) NOT NULL,
	"description" varchar(300) NOT NULL,
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"allocated_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'COLLECTED' NOT NULL,
	"allocations" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"allocated_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE "payroll_record" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"employee_no" varchar(50) NOT NULL,
	"employee_name" varchar(100),
	"period" varchar(7) NOT NULL,
	"base_salary" numeric(20, 6) DEFAULT '0' NOT NULL,
	"allowance" numeric(20, 6) DEFAULT '0' NOT NULL,
	"overtime_pay" numeric(20, 6) DEFAULT '0' NOT NULL,
	"deduction" numeric(20, 6) DEFAULT '0' NOT NULL,
	"social_insurance" numeric(20, 6) DEFAULT '0' NOT NULL,
	"tax" numeric(20, 6) DEFAULT '0' NOT NULL,
	"net_pay" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"paid_date" date,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "performance_review" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"employee_no" varchar(50) NOT NULL,
	"employee_name" varchar(100),
	"period" varchar(7) NOT NULL,
	"score" integer DEFAULT 0 NOT NULL,
	"grade" varchar(20),
	"reviewer_name" varchar(100),
	"review_date" date,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "pos_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_no" varchar(50) NOT NULL,
	"store_name" varchar(200),
	"member_name" varchar(100),
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"payment_method" varchar(20) DEFAULT 'CASH' NOT NULL,
	"order_date" date,
	"status" varchar(20) DEFAULT 'COMPLETED' NOT NULL,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "production_output" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"production_order_id" uuid NOT NULL,
	"output_type" varchar(20) DEFAULT 'CO_PRODUCT' NOT NULL,
	"product_name" varchar(200) NOT NULL,
	"material_id" uuid,
	"quantity" numeric(20, 6) DEFAULT '0' NOT NULL,
	"allocated_cost" numeric(20, 6) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "production_rework" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"production_order_id" uuid NOT NULL,
	"quantity" numeric(20, 6) DEFAULT '0' NOT NULL,
	"reason" varchar(500) NOT NULL,
	"cost" numeric(20, 6) DEFAULT '0' NOT NULL,
	"business_date" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "project_cost" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"project_id" uuid NOT NULL,
	"category" varchar(20) DEFAULT 'OTHER' NOT NULL,
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"cost_date" date,
	"description" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "project_task" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"task_name" varchar(200) NOT NULL,
	"assignee" varchar(100),
	"start_date" date,
	"due_date" date,
	"status" varchar(20) DEFAULT 'TODO' NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "recruitment_candidate" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"candidate_name" varchar(100) NOT NULL,
	"position" varchar(200),
	"phone" varchar(50),
	"stage" varchar(20) DEFAULT 'APPLIED' NOT NULL,
	"interview_date" date,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "recruitment_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"request_no" varchar(50) NOT NULL,
	"position" varchar(200) NOT NULL,
	"department" varchar(100),
	"headcount" integer DEFAULT 1 NOT NULL,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "retail_daily_closing" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"store_name" varchar(200) NOT NULL,
	"close_date" date NOT NULL,
	"total_sales" numeric(20, 6) DEFAULT '0' NOT NULL,
	"total_refund" numeric(20, 6) DEFAULT '0' NOT NULL,
	"cash_total" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "retail_member" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"member_no" varchar(50) NOT NULL,
	"member_name" varchar(100) NOT NULL,
	"phone" varchar(50),
	"level" varchar(20) DEFAULT 'NORMAL' NOT NULL,
	"points" integer DEFAULT 0 NOT NULL,
	"total_spent" numeric(20, 6) DEFAULT '0' NOT NULL,
	"join_date" date,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "saas_bill" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"bill_no" varchar(50) NOT NULL,
	"customer_name" varchar(200),
	"period" varchar(7) NOT NULL,
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'UNPAID' NOT NULL,
	"due_date" date,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "saas_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"plan_code" varchar(50) NOT NULL,
	"plan_name" varchar(100) NOT NULL,
	"monthly_price" numeric(20, 6) DEFAULT '0' NOT NULL,
	"user_limit" integer DEFAULT 0 NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"remark" text
);--> statement-breakpoint
ALTER TABLE "attendance_record" ADD CONSTRAINT "attendance_record_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_occupation" ADD CONSTRAINT "budget_occupation_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_occupation" ADD CONSTRAINT "budget_occupation_budget_id_budget_id_fk" FOREIGN KEY ("budget_id") REFERENCES "public"."budget"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_change" ADD CONSTRAINT "contract_change_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_change" ADD CONSTRAINT "contract_change_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "industry_plugin" ADD CONSTRAINT "industry_plugin_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manufacturing_overhead" ADD CONSTRAINT "manufacturing_overhead_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_record" ADD CONSTRAINT "payroll_record_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "performance_review" ADD CONSTRAINT "performance_review_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_order" ADD CONSTRAINT "pos_order_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_output" ADD CONSTRAINT "production_output_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_output" ADD CONSTRAINT "production_output_production_order_id_production_order_id_fk" FOREIGN KEY ("production_order_id") REFERENCES "public"."production_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_output" ADD CONSTRAINT "production_output_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_rework" ADD CONSTRAINT "production_rework_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_rework" ADD CONSTRAINT "production_rework_production_order_id_production_order_id_fk" FOREIGN KEY ("production_order_id") REFERENCES "public"."production_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_cost" ADD CONSTRAINT "project_cost_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_cost" ADD CONSTRAINT "project_cost_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_task" ADD CONSTRAINT "project_task_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitment_candidate" ADD CONSTRAINT "recruitment_candidate_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitment_request" ADD CONSTRAINT "recruitment_request_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retail_daily_closing" ADD CONSTRAINT "retail_daily_closing_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retail_member" ADD CONSTRAINT "retail_member_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saas_bill" ADD CONSTRAINT "saas_bill_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saas_plan" ADD CONSTRAINT "saas_plan_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_asset" ADD CONSTRAINT "fixed_asset_impairment_entry_id_journal_entry_id_fk" FOREIGN KEY ("impairment_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_attendance_employee_date" ON "attendance_record" USING btree ("tenant_id","legal_entity_id","employee_no","work_date");--> statement-breakpoint
CREATE INDEX "idx_budget_occupation_budget" ON "budget_occupation" USING btree ("tenant_id","budget_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_contract_change_no" ON "contract_change" USING btree ("tenant_id","contract_id","change_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_industry_plugin_code" ON "industry_plugin" USING btree ("tenant_id","plugin_code");--> statement-breakpoint
CREATE INDEX "idx_manufacturing_overhead_period" ON "manufacturing_overhead" USING btree ("tenant_id","period");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_payroll_employee_period" ON "payroll_record" USING btree ("tenant_id","legal_entity_id","employee_no","period");--> statement-breakpoint
CREATE INDEX "idx_performance_review_employee" ON "performance_review" USING btree ("tenant_id","employee_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_pos_order_no" ON "pos_order" USING btree ("tenant_id","legal_entity_id","order_no");--> statement-breakpoint
CREATE INDEX "idx_production_output_order" ON "production_output" USING btree ("tenant_id","production_order_id");--> statement-breakpoint
CREATE INDEX "idx_production_rework_order" ON "production_rework" USING btree ("tenant_id","production_order_id");--> statement-breakpoint
CREATE INDEX "idx_project_cost_project" ON "project_cost" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE INDEX "idx_project_task_project" ON "project_task" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE INDEX "idx_recruitment_candidate_stage" ON "recruitment_candidate" USING btree ("tenant_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_recruitment_request_no" ON "recruitment_request" USING btree ("tenant_id","legal_entity_id","request_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_retail_daily_closing" ON "retail_daily_closing" USING btree ("tenant_id","legal_entity_id","store_name","close_date");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_retail_member_no" ON "retail_member" USING btree ("tenant_id","legal_entity_id","member_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_saas_bill_no" ON "saas_bill" USING btree ("tenant_id","bill_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_saas_plan_code" ON "saas_plan" USING btree ("tenant_id","plan_code");--> statement-breakpoint
ALTER TABLE "attendance_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_attendance_record" ON "attendance_record" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "budget_occupation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_budget_occupation" ON "budget_occupation" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "contract_change" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_contract_change" ON "contract_change" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "industry_plugin" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_industry_plugin" ON "industry_plugin" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "manufacturing_overhead" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_manufacturing_overhead" ON "manufacturing_overhead" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "payroll_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_payroll_record" ON "payroll_record" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "performance_review" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_performance_review" ON "performance_review" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "pos_order" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_pos_order" ON "pos_order" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "production_output" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_production_output" ON "production_output" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "production_rework" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_production_rework" ON "production_rework" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "project_cost" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_project_cost" ON "project_cost" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "project_task" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_project_task" ON "project_task" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "recruitment_candidate" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_recruitment_candidate" ON "recruitment_candidate" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "recruitment_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_recruitment_request" ON "recruitment_request" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "retail_daily_closing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_retail_daily_closing" ON "retail_daily_closing" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "retail_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_retail_member" ON "retail_member" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "saas_bill" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_saas_bill" ON "saas_bill" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "saas_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_saas_plan" ON "saas_plan" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
