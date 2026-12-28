ALTER TABLE "ai_kb_space" ALTER COLUMN "embedding_provider" SET DEFAULT 'builtin';--> statement-breakpoint
ALTER TABLE "ai_kb_space" ADD COLUMN "embedding_provider_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_kb_space" ADD COLUMN "embedding_model" varchar(200) DEFAULT 'local_hash' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_kb_space" ADD COLUMN "embedding_fingerprint" varchar(80) DEFAULT 'local_hash:03fdb6f3' NOT NULL;--> statement-breakpoint
UPDATE "ai_kb_space" SET "embedding_provider" = 'builtin', "embedding_fingerprint" = 'local_hash:03fdb6f3' WHERE "embedding_provider" = 'local_hash';--> statement-breakpoint
ALTER TABLE "ai_kb_chunk" ALTER COLUMN "embedding_model" SET DEFAULT 'local_hash:03fdb6f3';--> statement-breakpoint
CREATE TABLE "ai_embedding_provider" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"base_url" varchar(500) NOT NULL,
	"model" varchar(200) NOT NULL,
	"api_key_encrypted" text,
	"dim" integer DEFAULT 384 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_test_at" timestamp with time zone,
	"last_test_status" varchar(200),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_embedding_provider" ADD CONSTRAINT "ai_embedding_provider_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_embedding_provider" ADD CONSTRAINT "ai_embedding_provider_created_by_user_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_embedding_provider_tenant_name" ON "ai_embedding_provider" USING btree ("tenant_id","name");--> statement-breakpoint
ALTER TABLE "ai_embedding_provider" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_embedding_provider_tenant" ON "ai_embedding_provider" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "kind" varchar(16) DEFAULT 'doc' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "external_id" varchar(200);--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "source_url" varchar(1000);--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "sync_interval_minutes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "last_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "next_sync_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "last_sync_status" varchar(24);--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "last_sync_error" varchar(500);--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "file_storage_key" varchar(260);--> statement-breakpoint
ALTER TABLE "ai_kb_document" ADD COLUMN "file_mime" varchar(120);--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_kb_document_external" ON "ai_kb_document" USING btree ("tenant_id","space_id","external_id") WHERE "external_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_ai_kb_document_sync" ON "ai_kb_document" USING btree ("tenant_id","next_sync_at") WHERE "next_sync_at" IS NOT NULL;--> statement-breakpoint
CREATE TABLE "ai_kb_document_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"doc_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"title" varchar(200) NOT NULL,
	"category" varchar(60) DEFAULT 'general' NOT NULL,
	"content" text NOT NULL,
	"source_type" varchar(24) DEFAULT 'text' NOT NULL,
	"source_name" varchar(260),
	"source_url" varchar(1000),
	"file_size" integer DEFAULT 0 NOT NULL,
	"acl" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"note" varchar(200),
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_kb_document_version" ADD CONSTRAINT "ai_kb_document_version_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_document_version" ADD CONSTRAINT "ai_kb_document_version_doc_id_ai_kb_document_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."ai_kb_document"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_document_version" ADD CONSTRAINT "ai_kb_document_version_user_id_user_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_document_version" ADD CONSTRAINT "ai_kb_document_version_created_by_user_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_kb_document_version" ON "ai_kb_document_version" USING btree ("tenant_id","doc_id","version");--> statement-breakpoint
CREATE INDEX "idx_ai_kb_document_version_doc" ON "ai_kb_document_version" USING btree ("tenant_id","doc_id");--> statement-breakpoint
ALTER TABLE "ai_kb_document_version" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_kb_document_version_tenant" ON "ai_kb_document_version" USING (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
INSERT INTO "ai_kb_document_version" (
	"id", "tenant_id", "doc_id", "user_id", "version", "title", "category", "content", "source_type",
	"source_name", "file_size", "acl", "metadata", "created_by", "created_at"
)
SELECT gen_random_uuid(), d."tenant_id", d."id", d."user_id", d."active_version", d."title", d."category", d."content",
	d."source_type", d."source_name", d."file_size", d."acl", d."metadata", d."created_by", d."updated_at"
FROM "ai_kb_document" d
WHERE NOT EXISTS (
	SELECT 1 FROM "ai_kb_document_version" v WHERE v."doc_id" = d."id" AND v."version" = d."active_version"
);--> statement-breakpoint
DO $$
BEGIN
	BEGIN
		CREATE EXTENSION IF NOT EXISTS vector;
	EXCEPTION WHEN OTHERS THEN
		NULL;
	END;
	IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
		CREATE TABLE IF NOT EXISTS "ai_kb_vector" (
			"chunk_id" uuid PRIMARY KEY NOT NULL,
			"tenant_id" uuid NOT NULL,
			"space_id" uuid NOT NULL,
			"doc_id" uuid NOT NULL,
			"version" integer NOT NULL,
			"dim" integer NOT NULL,
			"model_fp" varchar(80) NOT NULL,
			"embedding" vector(1536) NOT NULL,
			"created_at" timestamp with time zone DEFAULT now() NOT NULL
		);
		CREATE INDEX IF NOT EXISTS "idx_ai_kb_vector_tenant_fp" ON "ai_kb_vector" USING btree ("tenant_id","model_fp");
		CREATE INDEX IF NOT EXISTS "idx_ai_kb_vector_doc" ON "ai_kb_vector" USING btree ("doc_id","version");
		ALTER TABLE "ai_kb_vector" ENABLE ROW LEVEL SECURITY;
		IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_kb_vector' AND policyname = 'ai_kb_vector_tenant') THEN
			CREATE POLICY "ai_kb_vector_tenant" ON "ai_kb_vector" USING (tenant_id::text = current_setting('app.tenant_id', true));
		END IF;
		BEGIN
			CREATE INDEX IF NOT EXISTS "idx_ai_kb_vector_hnsw" ON "ai_kb_vector" USING hnsw ("embedding" vector_cosine_ops);
		EXCEPTION WHEN OTHERS THEN
			NULL;
		END;
	END IF;
END $$;
