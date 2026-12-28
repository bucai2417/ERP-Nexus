ALTER TABLE "ai_model_provider" ADD COLUMN "models_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_model_provider" ADD COLUMN "models_sync_status" varchar(200);--> statement-breakpoint
CREATE TABLE "ai_model" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"provider_id" uuid NOT NULL,
	"model_id" varchar(200) NOT NULL,
	"display_name" varchar(200),
	"source" varchar(16) DEFAULT 'manual' NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"context_window" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_model" ADD CONSTRAINT "ai_model_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_model" ADD CONSTRAINT "ai_model_provider_id_ai_model_provider_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."ai_model_provider"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_model_provider_model" ON "ai_model" USING btree ("tenant_id","provider_id","model_id");--> statement-breakpoint
CREATE INDEX "idx_ai_model_tenant" ON "ai_model" USING btree ("tenant_id","enabled");--> statement-breakpoint
ALTER TABLE "ai_model" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_model_tenant" ON "ai_model" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
INSERT INTO "ai_model" ("id","tenant_id","provider_id","model_id","source","enabled","is_default")
SELECT gen_random_uuid(), p."tenant_id", p."id", p."model", 'legacy', true, p."is_default"
FROM "ai_model_provider" p
WHERE p."model" <> '' AND NOT EXISTS (
	SELECT 1 FROM "ai_model" m WHERE m."tenant_id" = p."tenant_id" AND m."provider_id" = p."id" AND m."model_id" = p."model"
);--> statement-breakpoint
