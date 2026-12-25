ALTER TABLE "sso_config" ADD COLUMN "saml_entity_id" varchar(500);--> statement-breakpoint
ALTER TABLE "sso_config" ADD COLUMN "saml_sso_url" varchar(500);--> statement-breakpoint
ALTER TABLE "sso_config" ADD COLUMN "saml_certificate" text;--> statement-breakpoint
