CREATE TABLE "finance_payment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"payment_no" varchar(50) NOT NULL,
	"direction" varchar(20) NOT NULL,
	"source_type" varchar(30) NOT NULL,
	"source_id" uuid NOT NULL,
	"source_no" varchar(50) NOT NULL,
	"counterparty_name" varchar(200),
	"amount" numeric(20, 6) NOT NULL,
	"payment_date" date NOT NULL,
	"method" varchar(30) DEFAULT 'TRANSFER' NOT NULL,
	"remark" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance_payment" ADD CONSTRAINT "finance_payment_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_finance_payment_no" ON "finance_payment" USING btree ("tenant_id","payment_no");--> statement-breakpoint
CREATE INDEX "idx_finance_payment_source" ON "finance_payment" USING btree ("tenant_id","source_type","source_id");--> statement-breakpoint
CREATE INDEX "idx_finance_payment_date" ON "finance_payment" USING btree ("tenant_id","payment_date");--> statement-breakpoint
ALTER TABLE "finance_payment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_finance_payment" ON "finance_payment" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));