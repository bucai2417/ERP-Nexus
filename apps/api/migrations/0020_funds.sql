CREATE TABLE "bank_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"account_code" varchar(50) NOT NULL,
	"account_name" varchar(100) NOT NULL,
	"account_type" varchar(20) DEFAULT 'BANK' NOT NULL,
	"bank_name" varchar(200),
	"account_no" varchar(100),
	"currency" varchar(3) DEFAULT 'CNY' NOT NULL,
	"opening_balance" numeric(20, 6) DEFAULT '0' NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "bank_statement_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"transaction_date" date NOT NULL,
	"direction" varchar(10) NOT NULL,
	"amount" numeric(20, 6) NOT NULL,
	"counterparty_name" varchar(200),
	"summary" varchar(300),
	"bank_ref" varchar(100),
	"status" varchar(20) DEFAULT 'UNMATCHED' NOT NULL,
	"matched_payment_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exchange_rate" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"currency" varchar(3) NOT NULL,
	"rate" numeric(20, 8) NOT NULL,
	"effective_date" date NOT NULL,
	"remark" text
);
--> statement-breakpoint
CREATE TABLE "fund_transfer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"transfer_no" varchar(50) NOT NULL,
	"from_account_id" uuid NOT NULL,
	"to_account_id" uuid NOT NULL,
	"amount" numeric(20, 6) NOT NULL,
	"transfer_date" date NOT NULL,
	"remark" text,
	"created_by" uuid
);
--> statement-breakpoint
ALTER TABLE "finance_payment" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "bank_account" ADD CONSTRAINT "bank_account_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_line" ADD CONSTRAINT "bank_statement_line_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_line" ADD CONSTRAINT "bank_statement_line_account_id_bank_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."bank_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_rate" ADD CONSTRAINT "exchange_rate_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fund_transfer" ADD CONSTRAINT "fund_transfer_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fund_transfer" ADD CONSTRAINT "fund_transfer_from_account_id_bank_account_id_fk" FOREIGN KEY ("from_account_id") REFERENCES "public"."bank_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fund_transfer" ADD CONSTRAINT "fund_transfer_to_account_id_bank_account_id_fk" FOREIGN KEY ("to_account_id") REFERENCES "public"."bank_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_bank_account_code" ON "bank_account" USING btree ("tenant_id","account_code");--> statement-breakpoint
CREATE INDEX "idx_bank_statement_account" ON "bank_statement_line" USING btree ("tenant_id","account_id","status");--> statement-breakpoint
CREATE INDEX "idx_bank_statement_date" ON "bank_statement_line" USING btree ("tenant_id","transaction_date");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_exchange_rate" ON "exchange_rate" USING btree ("tenant_id","currency","effective_date");--> statement-breakpoint
CREATE INDEX "idx_exchange_rate_currency" ON "exchange_rate" USING btree ("tenant_id","currency");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_fund_transfer_no" ON "fund_transfer" USING btree ("tenant_id","transfer_no");--> statement-breakpoint
CREATE INDEX "idx_fund_transfer_from" ON "fund_transfer" USING btree ("tenant_id","from_account_id");--> statement-breakpoint
CREATE INDEX "idx_fund_transfer_to" ON "fund_transfer" USING btree ("tenant_id","to_account_id");--> statement-breakpoint
ALTER TABLE "bank_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_bank_account" ON "bank_account" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "fund_transfer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_fund_transfer" ON "fund_transfer" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "bank_statement_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_bank_statement_line" ON "bank_statement_line" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "exchange_rate" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_exchange_rate" ON "exchange_rate" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
