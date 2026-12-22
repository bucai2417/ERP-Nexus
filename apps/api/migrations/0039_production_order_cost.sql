ALTER TABLE "production_order" ADD COLUMN "material_cost" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "completed_cost" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "unit_cost" numeric(20, 6) DEFAULT '0' NOT NULL;
