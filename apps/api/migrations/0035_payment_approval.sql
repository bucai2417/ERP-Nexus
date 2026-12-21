ALTER TABLE "finance_payment" ADD COLUMN "status" varchar(30) DEFAULT 'APPROVED' NOT NULL;--> statement-breakpoint
ALTER TABLE "finance_payment" ADD COLUMN "reviewed_by" uuid;--> statement-breakpoint
ALTER TABLE "finance_payment" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "finance_payment" ADD COLUMN "review_note" varchar(500);--> statement-breakpoint
ALTER TABLE "finance_payment" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;