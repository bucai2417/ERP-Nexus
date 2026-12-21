CREATE TABLE "purchase_requisition" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid,
	"requisition_no" varchar(50) NOT NULL,
	"supplier_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"currency" varchar(3) DEFAULT 'CNY' NOT NULL,
	"status" varchar(30) DEFAULT 'DRAFT' NOT NULL,
	"total_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"remark" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" varchar(500),
	"converted_order_id" uuid,
	"created_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_requisition_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"requisition_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"material_id" uuid NOT NULL,
	"quantity" numeric(20, 6) NOT NULL,
	"unit_price" numeric(20, 6) NOT NULL,
	"tax_rate" numeric(9, 6) DEFAULT '0' NOT NULL,
	"amount" numeric(20, 6) NOT NULL,
	"tax_amount" numeric(20, 6) DEFAULT '0' NOT NULL,
	"remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "purchase_requisition" ADD CONSTRAINT "purchase_requisition_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition" ADD CONSTRAINT "purchase_requisition_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition" ADD CONSTRAINT "purchase_requisition_converted_order_id_purchase_order_id_fk" FOREIGN KEY ("converted_order_id") REFERENCES "public"."purchase_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_line" ADD CONSTRAINT "purchase_requisition_line_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_line" ADD CONSTRAINT "purchase_requisition_line_requisition_id_purchase_requisition_id_fk" FOREIGN KEY ("requisition_id") REFERENCES "public"."purchase_requisition"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requisition_line" ADD CONSTRAINT "purchase_requisition_line_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_purchase_requisition_no" ON "purchase_requisition" USING btree ("tenant_id","requisition_no");--> statement-breakpoint
CREATE INDEX "idx_purchase_requisition_supplier" ON "purchase_requisition" USING btree ("tenant_id","supplier_id");--> statement-breakpoint
CREATE INDEX "idx_purchase_requisition_status" ON "purchase_requisition" USING btree ("tenant_id","status","business_date");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_purchase_requisition_line" ON "purchase_requisition_line" USING btree ("tenant_id","requisition_id","line_no");--> statement-breakpoint
ALTER TABLE "purchase_requisition" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "purchase_requisition_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_purchase_requisition" ON "purchase_requisition" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "tenant_isolation_purchase_requisition_line" ON "purchase_requisition_line" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));