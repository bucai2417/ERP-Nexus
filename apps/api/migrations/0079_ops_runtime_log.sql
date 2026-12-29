CREATE TABLE IF NOT EXISTS "ops_runtime_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenant"("id"),
	"user_id" uuid,
	"request_id" varchar(64) NOT NULL,
	"level" varchar(12) DEFAULT 'info' NOT NULL,
	"category" varchar(24) DEFAULT 'http' NOT NULL,
	"method" varchar(12),
	"route" varchar(300),
	"status_code" integer,
	"duration_ms" integer,
	"message" varchar(500),
	"details" jsonb,
	"occurred_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ops_runtime_log_tenant_time" ON "ops_runtime_log" ("tenant_id","occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ops_runtime_log_request" ON "ops_runtime_log" ("tenant_id","request_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ops_runtime_log_route" ON "ops_runtime_log" ("tenant_id","route","occurred_at");
--> statement-breakpoint
ALTER TABLE "ops_runtime_log" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_ops_runtime_log" ON "ops_runtime_log";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_ops_runtime_log" ON "ops_runtime_log"
  USING ("tenant_id"::text = current_setting('app.tenant_id', true))
  WITH CHECK ("tenant_id"::text = current_setting('app.tenant_id', true));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ops_anomaly" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenant"("id"),
	"user_id" uuid,
	"rule_code" varchar(60) NOT NULL,
	"severity" varchar(12) DEFAULT 'warning' NOT NULL,
	"title" varchar(200) NOT NULL,
	"detail" varchar(500),
	"request_id" varchar(64),
	"route" varchar(300),
	"status_code" integer,
	"metric_value" integer,
	"threshold" integer,
	"acknowledged" boolean DEFAULT false NOT NULL,
	"acknowledged_by" uuid,
	"acknowledged_at" timestamptz,
	"occurred_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ops_anomaly_tenant_time" ON "ops_anomaly" ("tenant_id","occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ops_anomaly_state" ON "ops_anomaly" ("tenant_id","acknowledged","severity","occurred_at");
--> statement-breakpoint
ALTER TABLE "ops_anomaly" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_ops_anomaly" ON "ops_anomaly";
--> statement-breakpoint
CREATE POLICY "tenant_isolation_ops_anomaly" ON "ops_anomaly"
  USING ("tenant_id"::text = current_setting('app.tenant_id', true))
  WITH CHECK ("tenant_id"::text = current_setting('app.tenant_id', true));
