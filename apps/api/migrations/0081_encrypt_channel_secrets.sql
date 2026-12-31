ALTER TABLE notification_channel ADD COLUMN secret_encrypted varchar(1200);--> statement-breakpoint
ALTER TABLE notification_dispatch ADD COLUMN next_retry_at timestamptz;--> statement-breakpoint
ALTER TABLE data_source ADD COLUMN auth_token_encrypted varchar(1200);--> statement-breakpoint
UPDATE notification_channel SET secret_encrypted = secret WHERE secret IS NOT NULL;--> statement-breakpoint
UPDATE data_source SET auth_token_encrypted = auth_token WHERE auth_token IS NOT NULL;--> statement-breakpoint
CREATE INDEX idx_notification_channel_secret_enc ON notification_channel (tenant_id) WHERE secret_encrypted IS NOT NULL;--> statement-breakpoint
CREATE INDEX idx_data_source_token_enc ON data_source (tenant_id) WHERE auth_token_encrypted IS NOT NULL;
