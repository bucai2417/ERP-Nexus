DROP INDEX "uk_contract_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_contract_code" ON "contract" USING btree ("tenant_id","legal_entity_id","contract_code") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_project_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_project_code" ON "project" USING btree ("tenant_id","legal_entity_id","project_code") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_budget_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_budget_code" ON "budget" USING btree ("tenant_id","legal_entity_id","budget_code") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_quality_inspection_no";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_quality_inspection_no" ON "quality_inspection" USING btree ("tenant_id","legal_entity_id","inspection_no") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_employee_no";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_employee_no" ON "employee" USING btree ("tenant_id","legal_entity_id","employee_no") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_bom_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_bom_code" ON "bom" USING btree ("tenant_id","legal_entity_id","bom_code") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_retail_store_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_retail_store_code" ON "retail_store" USING btree ("tenant_id","legal_entity_id","store_code") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_ec_order_no";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ec_order_no" ON "ec_order" USING btree ("tenant_id","legal_entity_id","order_no") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_crm_lead_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_crm_lead_code" ON "crm_lead" USING btree ("tenant_id","legal_entity_id","lead_code") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_crm_opportunity_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_crm_opportunity_code" ON "crm_opportunity" USING btree ("tenant_id","legal_entity_id","opportunity_code") NULLS NOT DISTINCT;--> statement-breakpoint
DROP INDEX "uk_crm_activity_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uk_crm_activity_code" ON "crm_activity" USING btree ("tenant_id","legal_entity_id","activity_code") NULLS NOT DISTINCT;
