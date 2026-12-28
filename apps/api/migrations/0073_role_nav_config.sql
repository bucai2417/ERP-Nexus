CREATE TABLE "role_nav_config" (
	"tenant_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"entries" jsonb NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "role_nav_config" ADD CONSTRAINT "role_nav_config_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_nav_config" ADD CONSTRAINT "role_nav_config_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."role"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_nav_config" ADD CONSTRAINT "role_nav_config_updated_by_user_account_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_nav_config" ADD CONSTRAINT "pk_role_nav_config" PRIMARY KEY ("tenant_id","role_id");--> statement-breakpoint
ALTER TABLE "role_nav_config" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "role_nav_config_tenant" ON "role_nav_config" USING (tenant_id::text = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
