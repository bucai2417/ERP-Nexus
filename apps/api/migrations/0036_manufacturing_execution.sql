CREATE TABLE "bom_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"bom_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"material_id" uuid NOT NULL,
	"quantity" numeric(20, 6) DEFAULT '0' NOT NULL,
	"remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "material_id" uuid;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "warehouse_id" uuid;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "completed_qty" numeric(20, 6);--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "issued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "issued_by" uuid;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "completed_by" uuid;--> statement-breakpoint
ALTER TABLE "bom_line" ADD CONSTRAINT "bom_line_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_line" ADD CONSTRAINT "bom_line_bom_id_bom_id_fk" FOREIGN KEY ("bom_id") REFERENCES "public"."bom"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_line" ADD CONSTRAINT "bom_line_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_bom_line_no" ON "bom_line" USING btree ("tenant_id","bom_id","line_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_bom_line_material" ON "bom_line" USING btree ("tenant_id","bom_id","material_id");--> statement-breakpoint
ALTER TABLE "production_order" ADD CONSTRAINT "production_order_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_order" ADD CONSTRAINT "production_order_warehouse_id_warehouse_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouse"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_bom_line" ON "bom_line" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
