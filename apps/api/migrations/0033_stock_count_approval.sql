ALTER TABLE "stock_count" ADD COLUMN "status" varchar(30) DEFAULT 'APPROVED' NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_count" ADD COLUMN "reviewed_by" uuid;--> statement-breakpoint
ALTER TABLE "stock_count" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stock_count" ADD COLUMN "review_note" varchar(500);--> statement-breakpoint
ALTER TABLE "stock_count" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;