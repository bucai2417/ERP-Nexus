ALTER TABLE "workflow_definition" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_definition_version" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_instance" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_task" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_task_action" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_variable" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_delegation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_cc_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_workflow_definition" ON "workflow_definition" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation_workflow_definition_version" ON "workflow_definition_version" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation_workflow_instance" ON "workflow_instance" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation_workflow_task" ON "workflow_task" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation_workflow_task_action" ON "workflow_task_action" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation_workflow_variable" ON "workflow_variable" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation_workflow_delegation" ON "workflow_delegation" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation_workflow_cc_record" ON "workflow_cc_record" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
