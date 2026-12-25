ALTER TABLE "journal_entry" ADD COLUMN "counterparty_legal_entity_id" uuid;--> statement-breakpoint
CREATE TABLE "consolidation_elimination" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"period" varchar(7) NOT NULL,
	"description" varchar(300) NOT NULL,
	"debit_account_code" varchar(20) NOT NULL,
	"credit_account_code" varchar(20) NOT NULL,
	"amount" numeric(20, 6) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "consolidation_elimination" ADD CONSTRAINT "consolidation_elimination_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_counterparty_legal_entity_id_legal_entity_id_fk" FOREIGN KEY ("counterparty_legal_entity_id") REFERENCES "public"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_consolidation_elimination_period" ON "consolidation_elimination" USING btree ("tenant_id","period");--> statement-breakpoint
ALTER TABLE "consolidation_elimination" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_consolidation_elimination" ON "consolidation_elimination" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
