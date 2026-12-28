ALTER TABLE "ai_agent_config" ADD COLUMN IF NOT EXISTS "default_rag_mode" varchar(16) DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_agent_config" ADD COLUMN IF NOT EXISTS "default_output_style" varchar(24) DEFAULT 'concise' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_agent_config" ADD COLUMN IF NOT EXISTS "default_streaming" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_agent_config" ADD COLUMN IF NOT EXISTS "default_max_retries" integer DEFAULT 2 NOT NULL;
