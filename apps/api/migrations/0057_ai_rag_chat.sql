ALTER TABLE "ai_conversation" ADD COLUMN "context_summary" text;--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD COLUMN "compacted_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD COLUMN "pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD COLUMN "model" varchar(200);--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD COLUMN "rag_mode" varchar(16) DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD COLUMN "kb_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD COLUMN "output_style" varchar(24) DEFAULT 'concise' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_conversation" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_query_log" ADD COLUMN "citations" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_query_log" ADD COLUMN "rag_stats" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_user_preference" ADD COLUMN "provider_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_user_preference" ADD COLUMN "rag_mode" varchar(16) DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_user_preference" ADD COLUMN "output_style" varchar(24) DEFAULT 'concise' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_user_preference" ADD COLUMN "kb_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE TABLE "ai_model_provider" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"base_url" varchar(500) NOT NULL,
	"model" varchar(200) NOT NULL,
	"api_key_encrypted" text,
	"context_window" integer DEFAULT 32768 NOT NULL,
	"temperature" varchar(20) DEFAULT '0' NOT NULL,
	"max_tokens" integer DEFAULT 2048 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_test_at" timestamp with time zone,
	"last_test_status" varchar(200),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_model_provider" ADD CONSTRAINT "ai_model_provider_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_model_provider" ADD CONSTRAINT "ai_model_provider_created_by_user_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_model_provider_tenant_name" ON "ai_model_provider" USING btree ("tenant_id","name");--> statement-breakpoint
ALTER TABLE "ai_model_provider" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_model_provider_tenant" ON "ai_model_provider" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TABLE "ai_kb_space" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"embedding_provider" varchar(40) DEFAULT 'local_hash' NOT NULL,
	"embedding_dim" integer DEFAULT 384 NOT NULL,
	"chunk_size" integer DEFAULT 700 NOT NULL,
	"chunk_overlap" integer DEFAULT 80 NOT NULL,
	"acl" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_kb_space" ADD CONSTRAINT "ai_kb_space_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_space" ADD CONSTRAINT "ai_kb_space_created_by_user_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_kb_space_tenant_name" ON "ai_kb_space" USING btree ("tenant_id","name");--> statement-breakpoint
ALTER TABLE "ai_kb_space" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_kb_space_tenant" ON "ai_kb_space" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TABLE "ai_kb_document" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"space_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"title" varchar(200) NOT NULL,
	"category" varchar(60) DEFAULT 'general' NOT NULL,
	"source_type" varchar(24) DEFAULT 'text' NOT NULL,
	"source_name" varchar(260),
	"file_size" integer DEFAULT 0 NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"content" text NOT NULL,
	"status" varchar(24) DEFAULT 'READY' NOT NULL,
	"chunk_count" integer DEFAULT 0 NOT NULL,
	"active_version" integer DEFAULT 1 NOT NULL,
	"index_version" integer DEFAULT 1 NOT NULL,
	"acl" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"effective_from" timestamp with time zone,
	"effective_to" timestamp with time zone,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD CONSTRAINT "ai_kb_document_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD CONSTRAINT "ai_kb_document_space_id_ai_kb_space_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."ai_kb_space"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD CONSTRAINT "ai_kb_document_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD CONSTRAINT "ai_kb_document_created_by_user_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ai_kb_document_space" ON "ai_kb_document" USING btree ("tenant_id","space_id","enabled","updated_at");--> statement-breakpoint
ALTER TABLE "ai_kb_document" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_kb_document_tenant" ON "ai_kb_document" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TABLE "ai_kb_chunk" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"space_id" uuid NOT NULL,
	"doc_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"chunk_index" integer NOT NULL,
	"heading" varchar(200),
	"content" text NOT NULL,
	"tokens" integer DEFAULT 0 NOT NULL,
	"embedding" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"embedding_model" varchar(80) DEFAULT 'local_hash:384' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_kb_chunk" ADD CONSTRAINT "ai_kb_chunk_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_chunk" ADD CONSTRAINT "ai_kb_chunk_space_id_ai_kb_space_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."ai_kb_space"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_chunk" ADD CONSTRAINT "ai_kb_chunk_doc_id_ai_kb_document_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."ai_kb_document"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_chunk" ADD CONSTRAINT "ai_kb_chunk_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_kb_chunk_version" ON "ai_kb_chunk" USING btree ("tenant_id","doc_id","version","chunk_index");--> statement-breakpoint
CREATE INDEX "idx_ai_kb_chunk_doc" ON "ai_kb_chunk" USING btree ("tenant_id","doc_id","version");--> statement-breakpoint
ALTER TABLE "ai_kb_chunk" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_kb_chunk_tenant" ON "ai_kb_chunk" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TABLE "ai_kb_sync_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"space_id" uuid NOT NULL,
	"doc_id" uuid,
	"action" varchar(40) NOT NULL,
	"status" varchar(24) NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_kb_sync_log" ADD CONSTRAINT "ai_kb_sync_log_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_sync_log" ADD CONSTRAINT "ai_kb_sync_log_space_id_ai_kb_space_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."ai_kb_space"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ai_kb_sync_log_tenant" ON "ai_kb_sync_log" USING btree ("tenant_id","created_at");--> statement-breakpoint
ALTER TABLE "ai_kb_sync_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_kb_sync_log_tenant" ON "ai_kb_sync_log" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
