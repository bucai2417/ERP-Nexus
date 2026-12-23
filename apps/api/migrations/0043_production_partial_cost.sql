ALTER TABLE "production_order" ADD COLUMN "issued_qty" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "labor_cost" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "production_order" ADD COLUMN "overhead_cost" numeric(20, 6) DEFAULT '0' NOT NULL;
