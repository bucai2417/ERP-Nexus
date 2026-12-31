ALTER TABLE notification_channel ADD COLUMN smtp_host varchar(200);--> statement-breakpoint
ALTER TABLE notification_channel ADD COLUMN smtp_port integer;--> statement-breakpoint
ALTER TABLE notification_channel ADD COLUMN smtp_user varchar(200);--> statement-breakpoint
ALTER TABLE notification_channel ADD COLUMN smtp_secret_encrypted varchar(1200);--> statement-breakpoint
ALTER TABLE notification_channel ADD COLUMN smtp_from varchar(200);--> statement-breakpoint
ALTER TABLE notification_channel ADD COLUMN smtp_secure boolean NOT NULL DEFAULT false;--> statement-breakpoint
ALTER TABLE notification_dispatch ADD COLUMN recipient_email varchar(200);--> statement-breakpoint
ALTER TABLE user_account ADD COLUMN notify_email varchar(200);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_notification_dispatch_recipient ON notification_dispatch (tenant_id, status, recipient_email);--> statement-breakpoint
