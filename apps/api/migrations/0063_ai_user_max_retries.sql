ALTER TABLE "ai_user_preference" ADD COLUMN IF NOT EXISTS "max_retries" integer DEFAULT 2 NOT NULL;
