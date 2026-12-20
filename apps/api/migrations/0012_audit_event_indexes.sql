DROP INDEX "idx_audit_tenant_time";--> statement-breakpoint
DROP INDEX "idx_outbox_status";--> statement-breakpoint
CREATE INDEX "idx_audit_tenant_time" ON "audit_event" USING btree ("tenant_id","occurred_at");--> statement-breakpoint
CREATE INDEX "idx_outbox_status" ON "outbox_event" USING btree ("status","created_at");