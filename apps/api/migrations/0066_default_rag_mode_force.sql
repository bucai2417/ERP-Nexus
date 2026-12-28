ALTER TABLE "ai_conversation" ALTER COLUMN "rag_mode" SET DEFAULT 'force';--> statement-breakpoint
ALTER TABLE "ai_user_preference" ALTER COLUMN "rag_mode" SET DEFAULT 'force';--> statement-breakpoint
UPDATE "ai_conversation" SET "rag_mode" = 'force' WHERE "rag_mode" = 'auto';--> statement-breakpoint
UPDATE "ai_user_preference" SET "rag_mode" = 'force' WHERE "rag_mode" = 'auto';
