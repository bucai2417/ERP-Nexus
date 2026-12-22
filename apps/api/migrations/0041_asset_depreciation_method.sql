ALTER TABLE "fixed_asset" ADD COLUMN "residual_value" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "fixed_asset" ADD COLUMN "depreciation_method" varchar(30) DEFAULT 'STRAIGHT_LINE' NOT NULL;
