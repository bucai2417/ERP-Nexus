CREATE TABLE "ai_kb_connector" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"provider" varchar(32) DEFAULT 'feishu' NOT NULL,
	"space_id" uuid NOT NULL,
	"app_id" varchar(120) NOT NULL,
	"app_secret_encrypted" text NOT NULL,
	"wiki_space_id" varchar(200),
	"root_node_token" varchar(200),
	"category" varchar(60) DEFAULT 'general' NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"acl" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sync_interval_minutes" integer DEFAULT 360 NOT NULL,
	"max_documents" integer DEFAULT 200 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_synced_at" timestamp with time zone,
	"next_sync_at" timestamp with time zone,
	"last_sync_status" varchar(24),
	"last_sync_error" varchar(500),
	"last_test_at" timestamp with time zone,
	"last_test_status" varchar(200),
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "ai_kb_connector" ADD CONSTRAINT "ai_kb_connector_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_connector" ADD CONSTRAINT "ai_kb_connector_space_id_ai_kb_space_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."ai_kb_space"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_kb_connector" ADD CONSTRAINT "ai_kb_connector_created_by_user_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uk_ai_kb_connector_tenant_name" ON "ai_kb_connector" USING btree ("tenant_id","name");--> statement-breakpoint
CREATE INDEX "idx_ai_kb_connector_sync" ON "ai_kb_connector" USING btree ("tenant_id","enabled","next_sync_at");--> statement-breakpoint
ALTER TABLE "ai_kb_connector" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_kb_connector_tenant" ON "ai_kb_connector" USING (tenant_id::text = current_setting('app.tenant_id', true));
