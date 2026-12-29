CREATE TABLE IF NOT EXISTS "file_blob" (
	"sha256" varchar(64) NOT NULL,
	"tenant_id" uuid NOT NULL,
	"size" integer NOT NULL,
	"mime_type" varchar(100) NOT NULL,
	"storage_key" varchar(200) NOT NULL,
	"ref_count" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "file_blob_tenant_sha256_pk" PRIMARY KEY("tenant_id","sha256")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_blob_tenant" ON "file_blob" USING btree ("tenant_id","sha256");
--> statement-breakpoint
ALTER TABLE "file_blob" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'file_blob' AND policyname = 'tenant_isolation_file_blob') THEN
    CREATE POLICY "tenant_isolation_file_blob" ON "file_blob" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_attachment_tenant_recent" ON "file_attachment" USING btree ("tenant_id","created_at" desc,"id" desc);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_file_attachment_entity_recent" ON "file_attachment" USING btree ("tenant_id","entity_type","entity_id","created_at" desc);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_audit_event_tenant_recent" ON "audit_event" USING btree ("tenant_id","occurred_at" desc,"id" desc);
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'ai_kb_vector') THEN
    CREATE INDEX IF NOT EXISTS "idx_ai_kb_vector_tenant_space_fp" ON "ai_kb_vector" USING btree ("tenant_id","space_id","model_fp");
  END IF;
END $$;
