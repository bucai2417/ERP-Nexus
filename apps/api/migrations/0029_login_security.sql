ALTER TABLE "user_account" ADD COLUMN "failed_login_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_account" ADD COLUMN "locked_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_account" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;