ALTER TABLE "ai_agent_config" ADD COLUMN IF NOT EXISTS "prompt_overrides" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_run_checkpoint" ADD COLUMN IF NOT EXISTS "context" jsonb DEFAULT '{}'::jsonb NOT NULL;
