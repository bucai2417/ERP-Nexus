ALTER TABLE "journal_entry" ADD COLUMN "currency" varchar(3) DEFAULT 'CNY' NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD COLUMN "exchange_rate" numeric(20, 8) DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_line" ADD COLUMN "original_debit" numeric(20, 6);--> statement-breakpoint
ALTER TABLE "journal_line" ADD COLUMN "original_credit" numeric(20, 6);--> statement-breakpoint
ALTER TABLE "journal_line" ADD COLUMN "currency" varchar(3) DEFAULT 'CNY' NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_line" ADD COLUMN "exchange_rate" numeric(20, 8) DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_line" ADD COLUMN "department_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_line" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_line" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_line" ADD COLUMN "supplier_id" uuid;--> statement-breakpoint
ALTER TABLE "tenant" ADD COLUMN "voucher_review_mode" varchar(20) DEFAULT 'IMMEDIATE' NOT NULL;--> statement-breakpoint
ALTER TABLE "material" ADD COLUMN "lead_time_days" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "material" ADD COLUMN "safety_stock" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "material" ADD COLUMN "min_order_qty" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD COLUMN "budget_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_requisition" ADD COLUMN "budget_id" uuid;--> statement-breakpoint
ALTER TABLE "sales_order" ADD COLUMN "gross_margin_rate" numeric(20, 6);--> statement-breakpoint
ALTER TABLE "sales_order" ADD COLUMN "requires_margin_approval" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_order" ADD COLUMN "margin_approved_by" uuid;--> statement-breakpoint
ALTER TABLE "sales_order" ADD COLUMN "margin_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "finance_payment" ADD COLUMN "batch_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_payment" ADD COLUMN "receipt_no" varchar(50);--> statement-breakpoint
ALTER TABLE "finance_payment" ADD COLUMN "receipt_date" date;--> statement-breakpoint
ALTER TABLE "role" ADD COLUMN "scope_config" jsonb;--> statement-breakpoint
CREATE TABLE "finance_settlement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"settlement_no" varchar(50) NOT NULL,
	"direction" varchar(20) NOT NULL,
	"counterparty_name" varchar(200),
	"settlement_date" date NOT NULL,
	"total_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'POSTED' NOT NULL,
	"remark" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "finance_settlement_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"settlement_id" uuid NOT NULL,
	"line_no" integer DEFAULT 1 NOT NULL,
	"source_type" varchar(30) NOT NULL,
	"source_id" uuid NOT NULL,
	"source_no" varchar(50),
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "finance_advance" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"advance_no" varchar(50) NOT NULL,
	"direction" varchar(20) NOT NULL,
	"counterparty_name" varchar(200),
	"amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"remaining_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"advance_date" date NOT NULL,
	"remark" text,
	"created_by" uuid
);--> statement-breakpoint
CREATE TABLE "tax_code" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(100) NOT NULL,
	"rate" numeric(20, 6) DEFAULT '0' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL
);--> statement-breakpoint
CREATE TABLE "tax_filing" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"period" varchar(7) NOT NULL,
	"filing_no" varchar(50) NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"output_tax" numeric(20, 6) DEFAULT '0' NOT NULL,
	"input_tax" numeric(20, 6) DEFAULT '0' NOT NULL,
	"payable_tax" numeric(20, 6) DEFAULT '0' NOT NULL,
	"credit_carry" numeric(20, 6) DEFAULT '0' NOT NULL,
	"filed_at" timestamp with time zone,
	"filed_by" uuid,
	"created_by" uuid
);--> statement-breakpoint
CREATE TABLE "fund_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"period" varchar(7) NOT NULL,
	"category" varchar(20) DEFAULT 'INFLOW' NOT NULL,
	"description" varchar(200) NOT NULL,
	"planned_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"actual_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"created_by" uuid
);--> statement-breakpoint
CREATE TABLE "payment_batch" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"batch_no" varchar(50) NOT NULL,
	"batch_date" date NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"total_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"payment_count" integer DEFAULT 0 NOT NULL,
	"remark" text,
	"created_by" uuid,
	"submitted_at" timestamp with time zone,
	"paid_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE "payment_batch_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "purchase_inquiry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"inquiry_no" varchar(50) NOT NULL,
	"title" varchar(200) NOT NULL,
	"deadline" date,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"created_by" uuid
);--> statement-breakpoint
CREATE TABLE "purchase_inquiry_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"inquiry_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"material_id" uuid NOT NULL,
	"quantity" numeric(20, 6) DEFAULT '0' NOT NULL,
	"remark" text
);--> statement-breakpoint
CREATE TABLE "purchase_quote" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"inquiry_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"unit_price" numeric(20, 6) DEFAULT '0' NOT NULL,
	"lead_time_days" integer DEFAULT 0 NOT NULL,
	"valid_until" date,
	"remark" text,
	"selected" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "supplier_evaluation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"supplier_id" uuid NOT NULL,
	"period" varchar(7) NOT NULL,
	"quality_score" numeric(20, 2) DEFAULT '0' NOT NULL,
	"delivery_score" numeric(20, 2) DEFAULT '0' NOT NULL,
	"service_score" numeric(20, 2) DEFAULT '0' NOT NULL,
	"total_score" numeric(20, 2) DEFAULT '0' NOT NULL,
	"grade" varchar(10),
	"comment" text,
	"evaluator" varchar(100)
);--> statement-breakpoint
CREATE TABLE "purchase_order_revision" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"reason" varchar(500),
	"snapshot" jsonb NOT NULL,
	"changed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "work_center" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"work_center_code" varchar(50) NOT NULL,
	"work_center_name" varchar(200) NOT NULL,
	"daily_capacity_hours" numeric(20, 6) DEFAULT '8' NOT NULL,
	"workdays" varchar(20) DEFAULT '1-5' NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL
);--> statement-breakpoint
CREATE TABLE "work_center_calendar" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"work_center_id" uuid NOT NULL,
	"calendar_date" date NOT NULL,
	"capacity_hours" numeric(20, 6) DEFAULT '8' NOT NULL,
	"is_working" boolean DEFAULT true NOT NULL
);--> statement-breakpoint
CREATE TABLE "routing" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"routing_code" varchar(50) NOT NULL,
	"routing_name" varchar(200) NOT NULL,
	"material_id" uuid,
	"version" varchar(20) DEFAULT 'V1' NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL
);--> statement-breakpoint
CREATE TABLE "routing_operation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"routing_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"operation_name" varchar(200) NOT NULL,
	"work_center_id" uuid,
	"setup_minutes" integer DEFAULT 0 NOT NULL,
	"run_minutes_per_unit" numeric(20, 6) DEFAULT '0' NOT NULL,
	"description" text
);--> statement-breakpoint
CREATE TABLE "production_report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"production_order_id" uuid NOT NULL,
	"routing_operation_id" uuid,
	"report_date" date NOT NULL,
	"quantity" numeric(20, 6) DEFAULT '0' NOT NULL,
	"qualified_qty" numeric(20, 6) DEFAULT '0' NOT NULL,
	"work_hours" numeric(20, 6) DEFAULT '0' NOT NULL,
	"reported_by" varchar(100),
	"remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "warehouse_location" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"location_code" varchar(50) NOT NULL,
	"location_name" varchar(200) NOT NULL,
	"zone" varchar(100),
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL
);--> statement-breakpoint
CREATE TABLE "inventory_serial" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"serial_no" varchar(100) NOT NULL,
	"batch_no" varchar(100),
	"status" varchar(20) DEFAULT 'IN_STOCK' NOT NULL,
	"inbound_date" date,
	"outbound_date" date,
	"source_type" varchar(30),
	"source_id" uuid
);--> statement-breakpoint
CREATE TABLE "price_list" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" varchar(200) NOT NULL,
	"customer_id" uuid,
	"currency" varchar(3) DEFAULT 'CNY' NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"valid_from" date,
	"valid_to" date
);--> statement-breakpoint
CREATE TABLE "price_list_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"price_list_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"unit_price" numeric(20, 6) DEFAULT '0' NOT NULL,
	"min_qty" numeric(20, 6) DEFAULT '1' NOT NULL
);--> statement-breakpoint
CREATE TABLE "discount_policy" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" varchar(200) NOT NULL,
	"customer_id" uuid,
	"discount_rate" numeric(20, 6) DEFAULT '0' NOT NULL,
	"min_margin_rate" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"valid_from" date,
	"valid_to" date
);--> statement-breakpoint
CREATE TABLE "asset_transfer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"from_department" varchar(100),
	"to_department" varchar(100),
	"from_location" varchar(200),
	"to_location" varchar(200),
	"transfer_date" date NOT NULL,
	"reason" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "asset_count" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"count_date" date NOT NULL,
	"result" varchar(20) DEFAULT 'FOUND' NOT NULL,
	"remark" varchar(500),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "asset_repair" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"repair_date" date NOT NULL,
	"description" varchar(500),
	"cost" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "shift_schedule" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"employee_no" varchar(50) NOT NULL,
	"work_date" date NOT NULL,
	"shift_code" varchar(20) DEFAULT 'DAY' NOT NULL,
	"start_time" varchar(5),
	"end_time" varchar(5),
	"status" varchar(20) DEFAULT 'PLANNED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "leave_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"employee_no" varchar(50) NOT NULL,
	"leave_type" varchar(20) DEFAULT 'ANNUAL' NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"days" numeric(20, 2) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"reason" varchar(500)
);--> statement-breakpoint
CREATE TABLE "project_milestone" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"milestone_name" varchar(200) NOT NULL,
	"due_date" date,
	"status" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"completed_date" date
);--> statement-breakpoint
CREATE TABLE "project_timesheet" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"employee_name" varchar(100) NOT NULL,
	"work_date" date NOT NULL,
	"hours" numeric(20, 2) DEFAULT '0' NOT NULL,
	"description" varchar(500),
	"status" varchar(20) DEFAULT 'SUBMITTED' NOT NULL
);--> statement-breakpoint
CREATE TABLE "retail_promotion" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" varchar(200) NOT NULL,
	"promotion_type" varchar(20) DEFAULT 'DISCOUNT' NOT NULL,
	"discount_rate" numeric(20, 6) DEFAULT '0' NOT NULL,
	"start_date" date,
	"end_date" date,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL
);--> statement-breakpoint
CREATE TABLE "ecommerce_reconciliation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"period" varchar(7) NOT NULL,
	"channel" varchar(30) NOT NULL,
	"order_count" integer DEFAULT 0 NOT NULL,
	"sales_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"platform_fee" numeric(20, 6) DEFAULT '0' NOT NULL,
	"settlement_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"difference" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'PENDING' NOT NULL
);--> statement-breakpoint
CREATE TABLE "portal_asn" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"portal_token_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"asn_no" varchar(50) NOT NULL,
	"ship_date" date,
	"expected_date" date,
	"status" varchar(20) DEFAULT 'ANNOUNCED' NOT NULL,
	"remark" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "api_token" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"token_prefix" varchar(16) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"scopes" jsonb,
	"legal_entity_id" uuid,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "sso_config" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_type" varchar(20) DEFAULT 'OIDC' NOT NULL,
	"name" varchar(100) NOT NULL,
	"issuer" varchar(500),
	"client_id" varchar(200),
	"entry_url" varchar(500),
	"enabled" boolean DEFAULT false NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_finance_settlement_no" ON "finance_settlement" USING btree ("tenant_id","legal_entity_id","settlement_no");--> statement-breakpoint
CREATE INDEX "idx_finance_settlement_direction" ON "finance_settlement" USING btree ("tenant_id","direction","settlement_date");--> statement-breakpoint
CREATE INDEX "idx_finance_settlement_line_settlement" ON "finance_settlement_line" USING btree ("tenant_id","settlement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_finance_advance_no" ON "finance_advance" USING btree ("tenant_id","legal_entity_id","advance_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_tax_code_version" ON "tax_code" USING btree ("tenant_id","code","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_tax_filing_period" ON "tax_filing" USING btree ("tenant_id","legal_entity_id","period");--> statement-breakpoint
CREATE INDEX "idx_fund_plan_period" ON "fund_plan" USING btree ("tenant_id","period");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_payment_batch_no" ON "payment_batch" USING btree ("tenant_id","legal_entity_id","batch_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_payment_batch_item" ON "payment_batch_item" USING btree ("tenant_id","batch_id","payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_purchase_inquiry_no" ON "purchase_inquiry" USING btree ("tenant_id","legal_entity_id","inquiry_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_purchase_inquiry_line" ON "purchase_inquiry_line" USING btree ("tenant_id","inquiry_id","line_no");--> statement-breakpoint
CREATE INDEX "idx_purchase_quote_inquiry" ON "purchase_quote" USING btree ("tenant_id","inquiry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_supplier_evaluation_period" ON "supplier_evaluation" USING btree ("tenant_id","supplier_id","period");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_purchase_order_revision" ON "purchase_order_revision" USING btree ("tenant_id","order_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_work_center_code" ON "work_center" USING btree ("tenant_id","legal_entity_id","work_center_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_work_center_calendar" ON "work_center_calendar" USING btree ("tenant_id","work_center_id","calendar_date");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_routing_code" ON "routing" USING btree ("tenant_id","legal_entity_id","routing_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_routing_operation" ON "routing_operation" USING btree ("tenant_id","routing_id","sequence");--> statement-breakpoint
CREATE INDEX "idx_production_report_order" ON "production_report" USING btree ("tenant_id","production_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_warehouse_location" ON "warehouse_location" USING btree ("tenant_id","warehouse_id","location_code");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_inventory_serial_no" ON "inventory_serial" USING btree ("tenant_id","serial_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_price_list_name" ON "price_list" USING btree ("tenant_id","legal_entity_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_price_list_item" ON "price_list_item" USING btree ("tenant_id","price_list_id","material_id","min_qty");--> statement-breakpoint
CREATE INDEX "idx_discount_policy_customer" ON "discount_policy" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "idx_asset_transfer_asset" ON "asset_transfer" USING btree ("tenant_id","asset_id");--> statement-breakpoint
CREATE INDEX "idx_asset_count_asset" ON "asset_count" USING btree ("tenant_id","asset_id");--> statement-breakpoint
CREATE INDEX "idx_asset_repair_asset" ON "asset_repair" USING btree ("tenant_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_shift_schedule" ON "shift_schedule" USING btree ("tenant_id","employee_no","work_date");--> statement-breakpoint
CREATE INDEX "idx_leave_request_employee" ON "leave_request" USING btree ("tenant_id","employee_no");--> statement-breakpoint
CREATE INDEX "idx_project_milestone_project" ON "project_milestone" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE INDEX "idx_project_timesheet_project" ON "project_timesheet" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE INDEX "idx_retail_promotion_status" ON "retail_promotion" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "idx_ecommerce_reconciliation_period" ON "ecommerce_reconciliation" USING btree ("tenant_id","period","channel");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_portal_asn_no" ON "portal_asn" USING btree ("tenant_id","asn_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_api_token_hash" ON "api_token" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "idx_api_token_tenant" ON "api_token" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_sso_config_name" ON "sso_config" USING btree ("tenant_id","name");--> statement-breakpoint
ALTER TABLE "finance_settlement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_finance_settlement" ON "finance_settlement" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "finance_settlement_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_finance_settlement_line" ON "finance_settlement_line" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "finance_advance" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_finance_advance" ON "finance_advance" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "tax_code" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_tax_code" ON "tax_code" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "tax_filing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_tax_filing" ON "tax_filing" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "fund_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_fund_plan" ON "fund_plan" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "payment_batch" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_payment_batch" ON "payment_batch" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "payment_batch_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_payment_batch_item" ON "payment_batch_item" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "purchase_inquiry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_purchase_inquiry" ON "purchase_inquiry" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "purchase_inquiry_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_purchase_inquiry_line" ON "purchase_inquiry_line" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "purchase_quote" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_purchase_quote" ON "purchase_quote" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "supplier_evaluation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_supplier_evaluation" ON "supplier_evaluation" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "purchase_order_revision" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_purchase_order_revision" ON "purchase_order_revision" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "work_center" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_work_center" ON "work_center" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "work_center_calendar" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_work_center_calendar" ON "work_center_calendar" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "routing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_routing" ON "routing" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "routing_operation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_routing_operation" ON "routing_operation" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "production_report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_production_report" ON "production_report" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "warehouse_location" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_warehouse_location" ON "warehouse_location" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "inventory_serial" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_inventory_serial" ON "inventory_serial" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "price_list" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_price_list" ON "price_list" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "price_list_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_price_list_item" ON "price_list_item" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "discount_policy" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_discount_policy" ON "discount_policy" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "asset_transfer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_asset_transfer" ON "asset_transfer" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "asset_count" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_asset_count" ON "asset_count" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "asset_repair" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_asset_repair" ON "asset_repair" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "shift_schedule" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_shift_schedule" ON "shift_schedule" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "leave_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_leave_request" ON "leave_request" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "project_milestone" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_project_milestone" ON "project_milestone" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "project_timesheet" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_project_timesheet" ON "project_timesheet" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "retail_promotion" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_retail_promotion" ON "retail_promotion" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "ecommerce_reconciliation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_ecommerce_reconciliation" ON "ecommerce_reconciliation" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "portal_asn" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_portal_asn" ON "portal_asn" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "api_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_api_token" ON "api_token" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "sso_config" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_sso_config" ON "sso_config" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
