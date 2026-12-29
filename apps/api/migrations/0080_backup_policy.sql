CREATE TABLE IF NOT EXISTS "backup_policy" (
  "tenant_id" uuid PRIMARY KEY REFERENCES "tenant"("id"),
  "enabled" boolean DEFAULT false NOT NULL,
  "interval_hours" integer DEFAULT 24 NOT NULL,
  "keep_count" integer DEFAULT 14 NOT NULL,
  "last_run_at" timestamptz,
  "last_status" varchar(20),
  "last_error" varchar(300),
  "updated_by" uuid,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_backup_policy_due" ON "backup_policy" ("enabled","last_run_at");
--> statement-breakpoint
ALTER TABLE "backup_policy" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_backup_policy" ON "backup_policy";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_backup_policy" ON "backup_policy"
  USING ("tenant_id"::text = current_setting('app.tenant_id', true))
  WITH CHECK ("tenant_id"::text = current_setting('app.tenant_id', true));
