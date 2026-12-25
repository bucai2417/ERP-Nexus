ALTER TABLE "sso_config" ADD COLUMN "client_secret" text;--> statement-breakpoint
ALTER TABLE "sso_config" ADD COLUMN "authorization_url" varchar(500);--> statement-breakpoint
ALTER TABLE "sso_config" ADD COLUMN "token_url" varchar(500);--> statement-breakpoint
ALTER TABLE "sso_config" ADD COLUMN "userinfo_url" varchar(500);--> statement-breakpoint
ALTER TABLE "sso_config" ADD COLUMN "redirect_uri" varchar(500);--> statement-breakpoint
ALTER TABLE "sso_config" ADD COLUMN "scopes" varchar(300);--> statement-breakpoint
ALTER TABLE "sso_config" ADD COLUMN "auto_create_user" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD COLUMN "cost_center_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD COLUMN "profit_center_id" uuid;--> statement-breakpoint
CREATE TABLE "fx_revaluation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"period" varchar(7) NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"total_gain_loss" numeric(20, 6) DEFAULT '0' NOT NULL,
	"journal_entry_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_at" timestamp with time zone,
	"posted_by" uuid
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_fx_revaluation_period" ON "fx_revaluation" ("tenant_id","legal_entity_id","period");--> statement-breakpoint
CREATE TABLE "fx_revaluation_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"revaluation_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"currency" varchar(3) NOT NULL,
	"foreign_balance" numeric(20, 6) DEFAULT '0' NOT NULL,
	"book_balance" numeric(20, 6) DEFAULT '0' NOT NULL,
	"closing_rate" numeric(20, 8) DEFAULT '1' NOT NULL,
	"revalued_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"adjustment" numeric(20, 6) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "idx_fx_revaluation_line_revaluation" ON "fx_revaluation_line" ("tenant_id","revaluation_id");--> statement-breakpoint
CREATE TABLE "budget_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"budget_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"department_id" uuid,
	"account_code" varchar(20),
	"category" varchar(50) DEFAULT '其他' NOT NULL,
	"annual_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_budget_line_no" ON "budget_line" ("tenant_id","budget_id","line_no");--> statement-breakpoint
CREATE TABLE "budget_adjustment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"budget_id" uuid NOT NULL,
	"adjustment_no" varchar(50) NOT NULL,
	"adjustment_date" date NOT NULL,
	"before_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"change_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"after_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"reason" varchar(500) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_budget_adjustment_no" ON "budget_adjustment" ("tenant_id","adjustment_no");--> statement-breakpoint
CREATE TABLE "bad_debt_provision" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"period" varchar(7) NOT NULL,
	"provision_no" varchar(50) NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"total_provision" numeric(20, 6) DEFAULT '0' NOT NULL,
	"journal_entry_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_at" timestamp with time zone,
	"posted_by" uuid
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_bad_debt_provision_period" ON "bad_debt_provision" ("tenant_id","legal_entity_id","period");--> statement-breakpoint
CREATE TABLE "bad_debt_provision_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"provision_id" uuid NOT NULL,
	"source_type" varchar(20) DEFAULT 'SALES_ORDER' NOT NULL,
	"source_id" uuid NOT NULL,
	"source_no" varchar(50),
	"party_name" varchar(200),
	"outstanding_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"age_days" integer DEFAULT 0 NOT NULL,
	"bucket" varchar(20) DEFAULT '0-30' NOT NULL,
	"provision_rate" numeric(20, 6) DEFAULT '0' NOT NULL,
	"provision_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "idx_bad_debt_provision_line_provision" ON "bad_debt_provision_line" ("tenant_id","provision_id");--> statement-breakpoint
CREATE TABLE "collection_task" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"task_no" varchar(50) NOT NULL,
	"source_type" varchar(20) DEFAULT 'SALES_ORDER' NOT NULL,
	"source_id" uuid,
	"source_no" varchar(50),
	"customer_name" varchar(200),
	"outstanding_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"age_days" integer DEFAULT 0 NOT NULL,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"owner_name" varchar(100),
	"next_follow_up_date" date,
	"note" text,
	"created_by" uuid
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_collection_task_no" ON "collection_task" ("tenant_id","task_no");--> statement-breakpoint
CREATE TABLE "collection_record" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"action_date" date NOT NULL,
	"content" varchar(500) NOT NULL,
	"promised_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"promised_date" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "idx_collection_record_task" ON "collection_record" ("tenant_id","task_id");--> statement-breakpoint
CREATE TABLE "standard_cost" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"material_id" uuid NOT NULL,
	"period" varchar(7) NOT NULL,
	"standard_unit_cost" numeric(20, 6) DEFAULT '0' NOT NULL,
	"material_cost" numeric(20, 6) DEFAULT '0' NOT NULL,
	"labor_cost" numeric(20, 6) DEFAULT '0' NOT NULL,
	"overhead_cost" numeric(20, 6) DEFAULT '0' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"created_by" uuid
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_standard_cost" ON "standard_cost" ("tenant_id","legal_entity_id","material_id","period");--> statement-breakpoint
CREATE TABLE "cost_center" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"center_code" varchar(50) NOT NULL,
	"center_name" varchar(200) NOT NULL,
	"center_type" varchar(20) DEFAULT 'PRODUCTION' NOT NULL,
	"manager_name" varchar(100),
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"remark" text
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_cost_center_code" ON "cost_center" ("tenant_id","legal_entity_id","center_code");--> statement-breakpoint
CREATE TABLE "profit_center" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"center_code" varchar(50) NOT NULL,
	"center_name" varchar(200) NOT NULL,
	"manager_name" varchar(100),
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"remark" text
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_profit_center_code" ON "profit_center" ("tenant_id","legal_entity_id","center_code");--> statement-breakpoint
CREATE TABLE "income_tax_settlement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"fiscal_year" varchar(4) NOT NULL,
	"settlement_no" varchar(50) NOT NULL,
	"accounting_profit" numeric(20, 6) DEFAULT '0' NOT NULL,
	"tax_adjustment_add" numeric(20, 6) DEFAULT '0' NOT NULL,
	"tax_adjustment_deduct" numeric(20, 6) DEFAULT '0' NOT NULL,
	"taxable_income" numeric(20, 6) DEFAULT '0' NOT NULL,
	"tax_rate" numeric(20, 6) DEFAULT '0.25' NOT NULL,
	"tax_payable" numeric(20, 6) DEFAULT '0' NOT NULL,
	"prepaid_tax" numeric(20, 6) DEFAULT '0' NOT NULL,
	"payable_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"journal_entry_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_at" timestamp with time zone,
	"posted_by" uuid
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_income_tax_settlement_year" ON "income_tax_settlement" ("tenant_id","legal_entity_id","fiscal_year");--> statement-breakpoint
CREATE TABLE "tax_adjustment_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"settlement_id" uuid NOT NULL,
	"item_name" varchar(200) NOT NULL,
	"category" varchar(20) DEFAULT 'ADD' NOT NULL,
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"reason" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "idx_tax_adjustment_item_settlement" ON "tax_adjustment_item" ("tenant_id","settlement_id");--> statement-breakpoint
CREATE TABLE "input_tax_transfer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"period" varchar(7) NOT NULL,
	"transfer_no" varchar(50) NOT NULL,
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"reason" varchar(500) NOT NULL,
	"journal_entry_id" uuid,
	"status" varchar(20) DEFAULT 'POSTED' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_input_tax_transfer_no" ON "input_tax_transfer" ("tenant_id","transfer_no");--> statement-breakpoint
CREATE TABLE "tax_surcharge" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"period" varchar(7) NOT NULL,
	"calculation_no" varchar(50) NOT NULL,
	"vat_payable" numeric(20, 6) DEFAULT '0' NOT NULL,
	"city_tax_rate" numeric(20, 6) DEFAULT '0.07' NOT NULL,
	"education_rate" numeric(20, 6) DEFAULT '0.03' NOT NULL,
	"local_education_rate" numeric(20, 6) DEFAULT '0.02' NOT NULL,
	"city_tax" numeric(20, 6) DEFAULT '0' NOT NULL,
	"education_tax" numeric(20, 6) DEFAULT '0' NOT NULL,
	"local_education_tax" numeric(20, 6) DEFAULT '0' NOT NULL,
	"total_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"journal_entry_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_at" timestamp with time zone,
	"posted_by" uuid
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_tax_surcharge_period" ON "tax_surcharge" ("tenant_id","legal_entity_id","period");--> statement-breakpoint
ALTER TABLE "fx_revaluation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_fx_revaluation" ON "fx_revaluation" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "fx_revaluation_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_fx_revaluation_line" ON "fx_revaluation_line" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "budget_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_budget_line" ON "budget_line" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "budget_adjustment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_budget_adjustment" ON "budget_adjustment" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "bad_debt_provision" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_bad_debt_provision" ON "bad_debt_provision" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "bad_debt_provision_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_bad_debt_provision_line" ON "bad_debt_provision_line" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "collection_task" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_collection_task" ON "collection_task" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "collection_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_collection_record" ON "collection_record" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "standard_cost" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_standard_cost" ON "standard_cost" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "cost_center" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_cost_center" ON "cost_center" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "profit_center" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_profit_center" ON "profit_center" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "income_tax_settlement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_income_tax_settlement" ON "income_tax_settlement" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "tax_adjustment_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_tax_adjustment_item" ON "tax_adjustment_item" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "input_tax_transfer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_input_tax_transfer" ON "input_tax_transfer" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "tax_surcharge" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_tax_surcharge" ON "tax_surcharge" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
