ALTER TABLE "quality_inspection" ADD COLUMN "material_id" uuid REFERENCES "material"("id");--> statement-breakpoint
ALTER TABLE "quality_inspection" ADD COLUMN "warehouse_id" uuid REFERENCES "warehouse"("id");--> statement-breakpoint
ALTER TABLE "quality_inspection" ADD COLUMN "disposition_date" date;--> statement-breakpoint
ALTER TABLE "quality_inspection" ADD COLUMN "posted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quality_inspection" ADD COLUMN "posted_by" uuid;--> statement-breakpoint
ALTER TABLE "quality_inspection" ADD COLUMN "stock_tx_id" uuid REFERENCES "inventory_transaction"("id");--> statement-breakpoint
ALTER TABLE "quality_inspection" ADD COLUMN "entry_id" uuid REFERENCES "journal_entry"("id");
