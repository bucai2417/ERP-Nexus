CREATE TABLE "portal_record" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"party_type" varchar(20) NOT NULL,
	"party_id" uuid NOT NULL,
	"action" varchar(30) NOT NULL,
	"order_type" varchar(30),
	"order_id" uuid,
	"order_no" varchar(50),
	"remark" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "portal_token" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"party_type" varchar(20) NOT NULL,
	"party_id" uuid NOT NULL,
	"token" varchar(64) NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"expires_at" timestamp with time zone,
	"remark" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "portal_record" ADD CONSTRAINT "portal_record_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_token" ADD CONSTRAINT "portal_token_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_portal_record_party" ON "portal_record" USING btree ("tenant_id","party_id","action");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_portal_token_token" ON "portal_token" USING btree ("token");--> statement-breakpoint
CREATE INDEX "idx_portal_token_party" ON "portal_token" USING btree ("tenant_id","party_type","party_id");--> statement-breakpoint
ALTER TABLE "portal_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_portal_token" ON "portal_token" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
ALTER TABLE "portal_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tenant_isolation_portal_record" ON "portal_record" FOR ALL USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));--> statement-breakpoint
