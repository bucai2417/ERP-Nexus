ALTER TABLE "fixed_asset" ADD COLUMN "disposal_date" date;--> statement-breakpoint
ALTER TABLE "fixed_asset" ADD COLUMN "disposal_amount" numeric(20, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "fixed_asset" ADD COLUMN "disposal_reason" varchar(500);--> statement-breakpoint
ALTER TABLE "fixed_asset" ADD COLUMN "disposal_entry_id" uuid REFERENCES "journal_entry"("id");
