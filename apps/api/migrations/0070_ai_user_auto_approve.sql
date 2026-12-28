ALTER TABLE "ai_user_preference" ADD COLUMN IF NOT EXISTS "auto_approve_danger" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_agent_config" DROP COLUMN IF EXISTS "auto_approve_danger";
