ALTER TABLE api_token ADD COLUMN rate_limit_per_minute integer;--> statement-breakpoint
ALTER TABLE api_token ADD COLUMN daily_quota integer;--> statement-breakpoint
ALTER TABLE api_token ADD COLUMN call_count bigint NOT NULL DEFAULT 0;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS api_token_usage_log (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenant(id),
  token_id uuid NOT NULL,
  method varchar(10) NOT NULL,
  route varchar(300) NOT NULL,
  status_code integer NOT NULL,
  duration_ms integer NOT NULL DEFAULT 0,
  request_id varchar(100),
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_api_token_usage_tenant_token ON api_token_usage_log (tenant_id, token_id, created_at DESC);--> statement-breakpoint
ALTER TABLE api_token_usage_log ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation_api_token_usage_log ON api_token_usage_log
  FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
