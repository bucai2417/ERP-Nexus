CREATE TABLE "accounting_period" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"period" varchar(7) NOT NULL,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"reason" varchar(500),
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"reopened_at" timestamp with time zone,
	"reopened_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "journal_entry" ADD COLUMN "reversal_of_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD COLUMN "reversal_reason" varchar(500);--> statement-breakpoint
ALTER TABLE "journal_entry" ADD COLUMN "reversed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD COLUMN "reversed_by" uuid;--> statement-breakpoint
ALTER TABLE "accounting_period" ADD CONSTRAINT "accounting_period_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_accounting_period" ON "accounting_period" USING btree ("tenant_id","period");--> statement-breakpoint
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_reversal_of_id_journal_entry_id_fk" FOREIGN KEY ("reversal_of_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_journal_reversal" ON "journal_entry" USING btree ("tenant_id","reversal_of_id");--> statement-breakpoint
ALTER TABLE "accounting_period" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_accounting_period" ON "accounting_period" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
