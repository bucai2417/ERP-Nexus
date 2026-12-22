CREATE TABLE "period_closing" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"period" varchar(7) NOT NULL,
	"entry_id" uuid NOT NULL,
	"total_revenue" numeric(20, 6) DEFAULT '0' NOT NULL,
	"total_expense" numeric(20, 6) DEFAULT '0' NOT NULL,
	"net_profit" numeric(20, 6) DEFAULT '0' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "journal_entry" ADD COLUMN "reviewed_by" uuid;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "period_closing" ADD CONSTRAINT "period_closing_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "period_closing" ADD CONSTRAINT "period_closing_entry_id_journal_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_period_closing" ON "period_closing" USING btree ("tenant_id","period");--> statement-breakpoint
ALTER TABLE "period_closing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_period_closing" ON "period_closing" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
