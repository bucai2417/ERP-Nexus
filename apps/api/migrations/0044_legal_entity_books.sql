CREATE TABLE "user_legal_entity_grant" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"legal_entity_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ledger_account" ADD COLUMN "legal_entity_id" uuid;--> statement-breakpoint
ALTER TABLE "accounting_period" ADD COLUMN "legal_entity_id" uuid;--> statement-breakpoint
ALTER TABLE "year_closing" ADD COLUMN "legal_entity_id" uuid;--> statement-breakpoint
ALTER TABLE "period_closing" ADD COLUMN "legal_entity_id" uuid;--> statement-breakpoint
ALTER TABLE "asset_depreciation_posting" ADD COLUMN "legal_entity_id" uuid;--> statement-breakpoint
ALTER TABLE "user_legal_entity_grant" ADD CONSTRAINT "user_legal_entity_grant_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_legal_entity_grant" ADD CONSTRAINT "user_legal_entity_grant_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_legal_entity_grant" ADD CONSTRAINT "user_legal_entity_grant_legal_entity_id_legal_entity_id_fk" FOREIGN KEY ("legal_entity_id") REFERENCES "public"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_user_legal_entity_grant" ON "user_legal_entity_grant" USING btree ("tenant_id","user_id","legal_entity_id");--> statement-breakpoint
ALTER TABLE "user_legal_entity_grant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_user_legal_entity_grant" ON "user_legal_entity_grant" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
-- 折旧入账记录先于凭证删除：回填历史记录时按 entry 的账套对齐，避免跨账套凭证引用导致置 NULL
UPDATE "asset_depreciation_posting" p SET "legal_entity_id" = e."legal_entity_id" FROM "journal_entry" e WHERE e."id" = p."entry_id" AND p."legal_entity_id" IS NULL;--> statement-breakpoint
DROP INDEX "uk_ledger_account_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ledger_account_code" ON "ledger_account" USING btree ("tenant_id","legal_entity_id","account_code") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_accounting_period";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_accounting_period" ON "accounting_period" USING btree ("tenant_id","legal_entity_id","period") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_journal_voucher_no";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_journal_voucher_no" ON "journal_entry" USING btree ("tenant_id","legal_entity_id","voucher_no") NULLS NOT DISTINCT;--> statement-breakpoint
CREATE INDEX "idx_journal_legal_date" ON "journal_entry" USING btree ("tenant_id","legal_entity_id","voucher_date");--> statement-breakpoint
CREATE INDEX "idx_ledger_account_legal" ON "ledger_account" USING btree ("tenant_id","legal_entity_id");--> statement-breakpoint
DROP INDEX "uk_year_closing";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_year_closing" ON "year_closing" USING btree ("tenant_id","legal_entity_id","fiscal_year") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_period_closing";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_period_closing" ON "period_closing" USING btree ("tenant_id","legal_entity_id","period") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_asset_depreciation_posting";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_asset_depreciation_posting" ON "asset_depreciation_posting" USING btree ("tenant_id","legal_entity_id","period") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_fixed_asset_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_fixed_asset_code" ON "fixed_asset" USING btree ("tenant_id","legal_entity_id","asset_code") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_production_order_no";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_production_order_no" ON "production_order" USING btree ("tenant_id","legal_entity_id","production_no") NULLS NOT DISTINCT;
